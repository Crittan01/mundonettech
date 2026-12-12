import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { CatalogService, PricingService, createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";
import { disconnectChannelAccounts } from "./canonical-state";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let productId: string;
let couponId: string;

async function authenticateAdmin(
  page: Page,
  mfaAgeSeconds = 20,
  profile: { authUserId: string; email: string } = adminProfile,
) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: profile.authUserId,
    secret: Buffer.from(secret, "base64"),
    idleSeconds: 1800,
    absoluteSeconds: 43_200,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: "__Host-admin_activity",
    value: activity,
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    sourceScheme: "Secure",
  });
  await cdp.detach();
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: encodeSupabaseFixtureCookie(session),
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function expectAccessibleAndNoOverflow(page: Page, label: string) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations, `${label} axe violations`).toEqual([]);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${label} horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u2-e2e-${randomUUID()}@example.test`,
      displayName: "Admin U2 Comercial",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const product = await db.product.findFirstOrThrow({
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  productId = product.id;
  const existingCoupon = await db.coupon.findFirst({
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existingCoupon) {
    couponId = existingCoupon.id;
  } else {
    const fixture = await new PricingService(db).upsertCoupon(
      null,
      {
        code: `U2-FIXTURE-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
        name: "Cupón de accesibilidad U2",
        discountType: "PERCENTAGE",
        status: "DRAFT",
        percentageBps: 1550,
        minimumSubtotalCents: "0",
      },
      {
        actorAdminUserId: adminProfile.id,
        ipHash: Uint8Array.from(randomBytes(32)),
        userAgentHash: null,
      },
    );
    couponId = fixture.id;
  }
});

test.afterAll(async () => {
  if (db) await db.$disconnect();
});

test("U2 catalog creates and edits a variant with exact money, GS1 and dimensions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await authenticateAdmin(page);
  const [brand, category, taxGroup] = await Promise.all([
    db.brand.findFirstOrThrow({ where: { deletedAt: null }, select: { id: true } }),
    db.category.findFirstOrThrow({ where: { deletedAt: null }, select: { id: true } }),
    db.taxGroup.findFirstOrThrow({ select: { id: true } }),
  ]);
  const suffix = randomUUID().replaceAll("-", "");
  const slug = `u2-catalog-${suffix}`;
  const sku = `U2-${suffix.toUpperCase()}`;
  await page.goto("/admin/catalogo/nuevo", { waitUntil: "domcontentloaded" });
  await page.locator("#product-slug").fill(slug);
  await page.locator("#product-name").fill(`Producto comercial U2 ${suffix.slice(0, 8)}`);
  await page.locator("#product-brand").selectOption(brand.id);
  await page.locator("#product-category").selectOption(category.id);
  await page.locator("#product-tax").selectOption(taxGroup.id);
  await page.locator("#product-warranty").fill("12");
  await page.locator("#initial-variant-sku").fill(sku);

  const gtin = page.locator("#initial-variant-gtin");
  await gtin.fill("5901234123458");
  await expect(gtin).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#initial-variant-gtin-error")).toContainText(
    "El dígito de control GS1 no coincide",
  );
  await gtin.fill("");
  await gtin.pressSequentially("5901ab234123457");
  await expect(gtin).toHaveValue("5901234123457");
  await expect(page.locator("#initial-variant-gtin-valid")).toContainText(
    "Dígito de control GS1 válido",
  );
  await page.locator("#initial-variant-ean").fill("96385074");
  const initialPrice = page.locator("#initial-variant-price");
  await initialPrice.pressSequentially("1e0-0a0");
  await expect(initialPrice).toHaveValue("1000");
  await page.locator("#initial-variant-cost").fill("700");
  const margin = page.getByRole("region", { name: "Rentabilidad en vivo" });
  await expect(margin).toContainText("30 %");
  await expect(margin).toContainText("$ 300");
  await page.locator("#initial-variant-compare").fill("999");
  await expect(page.locator("#initial-variant-compare-error")).toContainText(
    "no puede ser menor que el precio de venta",
  );
  await page.locator("#initial-variant-compare").fill("1200");
  await page.locator("#initial-variant-weight").pressSequentially("25ab0");
  await expect(page.locator("#initial-variant-weight")).toHaveValue("250");
  await page.locator("#initial-variant-length").fill("0");
  await page.locator("#initial-variant-length-remainder").fill("5");
  await expect(page.locator('input[name="lengthMillimeters"]')).toHaveValue("5");
  await page.locator("#initial-variant-length").fill("20");
  await page.locator("#initial-variant-length-remainder").fill("0");
  await page.locator("#initial-variant-width").fill("18");
  await page.locator("#initial-variant-height").fill("8");
  await expect(page.locator('input[name="priceCents"]')).toHaveValue("100000");
  await expect(page.locator('input[name="costCents"]')).toHaveValue("70000");
  await expect(page.locator('input[name="compareAtPriceCents"]')).toHaveValue("120000");
  await expect(page.locator('input[name="lengthMillimeters"]')).toHaveValue("200");
  await expect(page.locator('input[name="widthMillimeters"]')).toHaveValue("180");
  await expect(page.locator('input[name="heightMillimeters"]')).toHaveValue("80");
  await page.getByRole("button", { name: "Crear producto", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/catalogo\/[0-9a-f-]+\?created=1$/);

  const created = await db.product.findFirstOrThrow({
    where: { slug },
    include: { variants: true },
  });
  expect(created.variants).toHaveLength(1);
  expect(created.variants[0]).toMatchObject({
    sku,
    priceCents: 100000n,
    costCents: 70000n,
    compareAtPriceCents: 120000n,
    weightGrams: 250,
    lengthMillimeters: 200,
    widthMillimeters: 180,
    heightMillimeters: 80,
  });

  await page.getByRole("tab", { name: /^Variantes/ }).click();
  const editVariant = page.locator("form").filter({
    has: page.getByRole("button", { name: "Guardar variante", exact: true }),
  });
  const editMargin = editVariant.getByRole("region", { name: "Rentabilidad en vivo" });
  await expect(editVariant.getByLabel("Precio de venta (COP)")).toHaveValue("1.000");
  await expect(editVariant.getByLabel("Costo unitario (COP)")).toHaveValue("700");
  await editVariant.getByLabel("Precio de venta (COP)").fill("1100");
  await expect(editMargin).toContainText("36,36 %");
  await expect(editMargin).toContainText("$ 400");
  await editVariant.getByRole("button", { name: "Guardar variante", exact: true }).click();
  await expect(page.getByText("Variante guardada y cambio registrado en auditoría.")).toBeVisible();
  expect((await db.productVariant.findFirstOrThrow({ where: { sku } })).priceCents).toBe(110000n);

  const seoTitle = `SEO U2 ${suffix.slice(0, 8)}`;
  await page.getByRole("tab", { name: "General", exact: true }).click();
  await page.getByLabel("Título SEO", { exact: true }).fill(seoTitle);
  await page.getByRole("tab", { name: /^Variantes/ }).click();
  await page.getByRole("tab", { name: "General", exact: true }).click();
  await expect(page.getByLabel("Título SEO", { exact: true })).toHaveValue(seoTitle);
});

test("U2 catalog preserves existing fractional dimensions through an unchanged save", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const variants = await db.productVariant.findMany({
    where: { deletedAt: null },
    select: { id: true, productId: true, lengthMillimeters: true },
    take: 50,
  });
  const variant = variants.find((item) => item.lengthMillimeters % 10 !== 0);
  if (!variant) throw new Error("A fractional-dimension variant is required.");
  await authenticateAdmin(page);
  await page.goto(`/admin/catalogo/${variant.productId}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Variantes/ }).click();
  const form = page.locator(`form:has(input[name="variantId"][value="${variant.id}"])`);
  const centimeters = form.locator(`[id="${variant.id}-length"]`);
  const remainder = form.locator(`[id="${variant.id}-length-remainder"]`);
  await expect(centimeters).toHaveValue(String(Math.floor(variant.lengthMillimeters / 10)));
  await expect(remainder).toHaveValue(String(variant.lengthMillimeters % 10));
  await expect(centimeters).not.toHaveAttribute("aria-invalid", "true");
  await expect(form.locator('input[name="lengthMillimeters"]')).toHaveValue(
    String(variant.lengthMillimeters),
  );
  await form.getByRole("button", { name: "Guardar variante", exact: true }).click();
  await expect(page.getByText("Variante guardada y cambio registrado en auditoría.")).toBeVisible();
  expect(
    (await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).lengthMillimeters,
  ).toBe(variant.lengthMillimeters);
});

test("U2 catalog tabs preserve accessibility and avoid overflow at 375px and 1440px", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await authenticateAdmin(page);
  await page.goto(`/admin/catalogo/${productId}`, { waitUntil: "domcontentloaded" });
  const tabs = [
    { name: "General", exact: true },
    { name: /^Variantes/, exact: false },
    { name: /^Medios/, exact: false },
    { name: /^Ficha técnica/, exact: false },
    { name: /^Compatibilidad/, exact: false },
    { name: /^Resumen de variantes/, exact: false },
  ] as const;
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const item of tabs) {
      const tab = page.getByRole("tab", { name: item.name, exact: item.exact });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const panelId = await tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
      const slug = String(item.name).replaceAll(/[^a-zA-Z0-9]+/g, "-");
      await expectAccessibleAndNoOverflow(page, `${String(item.name)} ${viewport.label}`);
      await capture(page, testInfo, `admin-catalogo-tab-${slug}-${viewport.label}`);
    }
  }
});

test("U2 inventory blocks invalid quantities and persists then restores a real adjustment", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const result = await new CatalogService(db).adminList({ page: 1, pageSize: 50 });
  let product: (typeof result.items)[number] | undefined;
  let stock: (typeof result.items)[number]["defaultVariantStock"] | undefined = undefined;
  for (const candidate of result.items) {
    const candidateStock = candidate.defaultVariantStock;
    if (candidate.trackSerial || !candidateStock?.locationId) continue;
    const level = await db.stockLevel.findFirst({
      where: { variantId: candidateStock.variantId, locationId: candidateStock.locationId },
    });
    if (!level || level.onHand >= 1_000_000) continue;
    product = candidate;
    stock = {
      ...candidateStock,
      onHand: level.onHand,
      committed: level.committed,
      safetyStock: level.safetyStock,
    };
    break;
  }
  if (!product || !stock?.locationId) {
    throw new Error("An editable inventory fixture is required.");
  }
  const original = {
    onHand: stock.onHand,
    safetyStock: stock.safetyStock,
    committed: stock.committed,
  };
  let adjustmentStarted = false;
  await authenticateAdmin(page);
  await page.goto(`/admin/inventario?q=${encodeURIComponent(stock.sku)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByTestId(`inventory-adjust-${product.id}`).click();
  const stockDrawer = page.getByTestId("inventory-stock-drawer");
  const form = stockDrawer.locator("form").filter({
    has: page.getByRole("button", { name: "Guardar stock", exact: true }),
  });
  const onHand = form.getByLabel("Físico");
  const safetyStock = form.getByLabel("Colchón");
  const submit = form.getByRole("button", { name: "Guardar stock", exact: true });
  try {
    await onHand.fill(original.committed > 0 ? String(original.committed - 1) : "1000001");
    await expect(onHand).toHaveAttribute("aria-invalid", "true");
    await expect(submit).toBeDisabled();
    expect(
      (
        await db.stockLevel.findFirstOrThrow({
          where: { variantId: stock.variantId, locationId: stock.locationId },
        })
      ).onHand,
    ).toBe(original.onHand);

    await onHand.fill(String(original.onHand + 1));
    await onHand.press("x");
    await expect(onHand).toHaveValue(String(original.onHand + 1));
    await safetyStock.fill(String(original.safetyStock));
    await form.getByLabel("Motivo (opcional)").fill("Ajuste y restauración U2");
    await expect(submit).toBeEnabled();
    await submit.click();
    adjustmentStarted = true;
    await expect
      .poll(
        async () =>
          (
            await db.stockLevel.findFirstOrThrow({
              where: { variantId: stock.variantId, locationId: stock.locationId },
            })
          ).onHand,
      )
      .toBe(original.onHand + 1);
    await expect(page.getByText(/Inventario actualizado:/)).toBeVisible();
  } finally {
    if (adjustmentStarted) {
      await onHand.fill(String(original.onHand));
      await safetyStock.fill(String(original.safetyStock));
      await form.getByLabel("Motivo (opcional)").fill("Restauración U2");
      await submit.click();
      await expect
        .poll(
          async () =>
            (
              await db.stockLevel.findFirstOrThrow({
                where: { variantId: stock.variantId, locationId: stock.locationId },
              })
            ).onHand,
        )
        .toBe(original.onHand);
    }
  }
});

test("U2 channel formula validates commission, previews exact COP and persists a draft", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const accountLabel = `Mercado Libre U2 ${randomUUID().slice(0, 8)}`;
  const variant = await db.productVariant.findFirstOrThrow({
    where: { sku: "SONY-WH1000XM5-BLACK", deletedAt: null },
    select: { id: true, productId: true },
  });
  const createdMedia = await db.productMedia.create({
    data: {
      productId: variant.productId,
      variantId: variant.id,
      mediaType: "IMAGE",
      status: "READY",
      storageKey: `e2e/u2/channels/${randomUUID()}/picture.webp`,
      mimeType: "image/webp",
      altText: "Producto comercial U2",
      width: 1200,
      height: 1200,
    },
  });
  let createdCredentialId: string | null = null;
  let createdAccountId: string | null = null;
  try {
    const credential = await db.integrationCredential.create({
      data: {
        provider: "mercado-libre",
        environment: "LOCAL",
        accountName: accountLabel,
        keyVersion: 1,
        nonce: randomBytes(12),
        ciphertext: randomBytes(32),
        authTag: randomBytes(16),
        createdByAdminUserId: adminProfile.id,
      },
    });
    createdCredentialId = credential.id;
    const account = await db.channelAccount.create({
      data: {
        provider: "MERCADO_LIBRE",
        siteId: "MCO",
        environment: "LOCAL",
        credentialId: credential.id,
        externalAccountId: String(9_100_000_000_000 + Math.floor(Math.random() * 1_000_000)),
        label: accountLabel,
        status: "ACTIVE",
        scopes: ["offline_access", "read", "write"],
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
        createdByAdminUserId: adminProfile.id,
      },
    });
    createdAccountId = account.id;
    await authenticateAdmin(page);
    await page.goto("/admin/canales", { waitUntil: "domcontentloaded" });

    const publicationsTab = page.getByRole("tab", { name: /^Publicaciones y precios/ });
    await publicationsTab.click();
    await expect(publicationsTab).toHaveAttribute("aria-selected", "true");
    const openCreateButton = page.getByRole("button", { name: "Preparar una publicación" });
    await expect(openCreateButton).toBeEnabled();
    await openCreateButton.click();
    const createForm = page.getByTestId("channel-listing-drawer");
    await createForm.getByLabel("Cuenta vendedora").selectOption(account.id);
    await createForm.getByLabel("Variante del catálogo").selectOption(variant.id);
    await createForm.getByLabel("Categoría MCO de Mercado Libre").fill("MCO12345");
    await createForm.getByLabel("Neto objetivo por unidad").fill("1000");
    const commission = createForm.getByLabel("Comisión de Mercado Libre");
    await commission.fill("50,01");
    await expect(
      createForm.getByText("La comisión no puede superar 50 %.", { exact: true }).first(),
    ).toBeVisible();
    const prepare = createForm.getByRole("button", { name: "Preparar publicación", exact: true });
    await expect(prepare).toBeDisabled();
    await commission.press("Enter");
    expect(await db.channelListing.count({ where: { accountId: account.id } })).toBe(0);
    await commission.fill("");
    await commission.pressSequentially("1e0.a");
    await expect(commission).toHaveValue("10");
    await expect(createForm.locator('input[name="commissionBps"]')).toHaveValue("1000");
    await createForm.getByLabel("Cargo fijo para precios menores a $60.000").fill("500");
    await createForm.getByLabel("Flete asumido para precios desde $60.000").fill("9000");
    await expect(createForm.locator('input[name="fixedFeeCents"]')).toHaveValue("50000");
    await expect(createForm.locator('input[name="shippingCostCents"]')).toHaveValue("900000");
    await expect(createForm.getByText("$ 1.000,30", { exact: true }).first()).toBeVisible();
    await expect(prepare).toBeEnabled();
    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expectAccessibleAndNoOverflow(page, `U2 channel formula ${viewport.label}`);
      await capture(page, testInfo, `admin-canales-formula-${viewport.label}`);
    }
    await prepare.click();
    await expect(page.getByText(/El job quedó persistido/)).toBeVisible();
    const listing = await db.channelListing.findFirstOrThrow({
      where: { accountId: account.id, variantId: variant.id },
      include: { offers: true },
    });
    expect(listing.status).toBe("DRAFT");
    expect(listing.offers).toHaveLength(1);
    expect(listing.offers[0]).toMatchObject({
      commissionBps: 1000,
      targetNetCents: 100000n,
      fixedFeeCents: 50000n,
      shippingCostCents: 900000n,
      priceCents: 166700n,
    });
  } finally {
    await disconnectChannelAccounts(
      db,
      createdAccountId ? [createdAccountId] : [],
      createdCredentialId ? [createdCredentialId] : [],
    ).catch(() => undefined);
    await db.productMedia.delete({ where: { id: createdMedia.id } }).catch(() => undefined);
  }
});

test("U2 channel tabs keep every operational domain accessible and responsive", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto("/admin/canales", { waitUntil: "domcontentloaded" });
  const tabs = ["Cuentas y conexión", "Publicaciones y precios", "Pedidos y conciliación"] as const;
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const label of tabs) {
      const tab = page.getByRole("tab", { name: new RegExp(`^${label}(?: \\d+)?$`) });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const panelId = await tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
      await expectAccessibleAndNoOverflow(page, `${label} ${viewport.label}`);
      await capture(
        page,
        testInfo,
        `admin-canales-tab-${label.replaceAll(" ", "-")}-${viewport.label}`,
      );
    }
  }
});

test("U2 coupon controls validate inline and persist exact amounts through the real action", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await authenticateAdmin(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/cupones/nuevo", { waitUntil: "domcontentloaded" });
  const code = `U2-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  await page.getByLabel("Código").fill(code);
  await page.getByLabel("Nombre interno").fill("Cupón inteligente U2");

  const percentage = page.getByLabel("Porcentaje de descuento");
  await percentage.fill("15,5");
  await expect(page.locator('input[name="percentageBps"]')).toHaveValue("1550");
  await expect(page.getByLabel("Monto fijo del cupón")).toHaveCount(0);
  await page.getByLabel("Tipo de descuento").selectOption("FIXED_AMOUNT");
  await expect(percentage).toHaveCount(0);
  await expect(page.locator('input[name="percentageBps"]')).toHaveCount(0);

  const amount = page.getByLabel("Monto fijo del cupón");
  await amount.fill("0");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#coupon-amount-error")).toHaveText(
    "El monto fijo debe ser mayor que $ 0.",
  );
  await page.locator("#coupon-start").fill("2027-01-02T10:00");
  await page.locator("#coupon-end").fill("2027-01-02T10:00");
  await expect(page.locator("#coupon-end-error")).toHaveText(
    "La fecha y hora de fin deben ser posteriores a la fecha y hora de inicio.",
  );
  await page.getByRole("button", { name: "Crear cupón", exact: true }).click();
  await expect(page).toHaveURL("/admin/cupones/nuevo");
  expect(await db.coupon.count({ where: { code } })).toBe(0);

  await page.locator("#coupon-end").fill("2027-01-03T10:00");
  await expect(page.locator("#coupon-end-error")).toHaveCount(0);
  await amount.fill("5000");
  await expect(page.locator('input[name="amountCents"]')).toHaveValue("500000");
  await page.getByLabel("Tope de descuento").fill("1000");
  await expect(page.locator('input[name="maximumDiscountCents"]')).toHaveValue("100000");
  await page.getByLabel("Subtotal mínimo").fill("10000");
  await expect(page.locator('input[name="minimumSubtotalCents"]')).toHaveValue("1000000");
  await page.getByLabel("Límite total de usos").pressSequentially("1e2");
  await expect(page.getByLabel("Límite total de usos")).toHaveValue("12");
  await page.getByLabel("Límite por cliente").fill("3");
  await page.getByRole("button", { name: "Crear cupón", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/cupones\/[0-9a-f-]+\?creado=1/);

  const saved = await db.coupon.findFirstOrThrow({ where: { code } });
  expect(saved.discountType).toBe("FIXED_AMOUNT");
  expect(saved.percentageBps).toBeNull();
  expect(saved.amountCents).toBe(500000n);
  expect(saved.maximumDiscountCents).toBe(100000n);
  expect(saved.minimumSubtotalCents).toBe(1000000n);
  expect(saved.maximumUsages).toBe(12);
  expect(saved.perCustomerUsages).toBe(3);
  await expect(page.getByLabel("Monto fijo del cupón")).toHaveValue("5.000");
  await expect(page.locator('input[name="amountCents"]')).toHaveValue("500000");
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expectAccessibleAndNoOverflow(page, `Persisted U2 coupon ${viewport.label}`);
    await capture(page, testInfo, `admin-precios-cupon-persisted-${viewport.label}`);
  }
});

test("U2 inventory enforces RBAC read-only/unauthorized roles and stale MFA step-up", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const readOnlyUser = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u2-cms-${randomUUID()}@example.test`,
      displayName: "Editor CMS U2",
      role: "CMS_EDITOR",
      status: "ACTIVE",
    },
  });
  const unauthorizedUser = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u2-fin-${randomUUID()}@example.test`,
      displayName: "Finanzas U2",
      role: "FINANCE_ANALYST",
      status: "ACTIVE",
    },
  });

  await authenticateAdmin(page, 20, readOnlyUser);
  const readOnlyResponse = await page.goto("/admin/inventario", { waitUntil: "domcontentloaded" });
  expect(readOnlyResponse?.status()).toBe(200);
  await expect(
    page.getByText(/Tu rol permite consultar inventario, pero no modificarlo/),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar stock", exact: true })).toHaveCount(0);

  await authenticateAdmin(page, 20, unauthorizedUser);
  await page.goto("/admin/inventario", { waitUntil: "domcontentloaded" });
  await expect(page).not.toHaveURL(/\/admin\/inventario$/);

  const editable = await new CatalogService(db).adminList({ page: 1, pageSize: 50 });
  const candidate = editable.items.find(
    (item) =>
      item.status === "ACTIVE" &&
      !item.trackSerial &&
      item.defaultVariantStock?.locationId &&
      item.defaultVariantStock.onHand < 1_000_000,
  );
  if (!candidate?.defaultVariantStock?.locationId) {
    throw new Error("An editable inventory fixture is required for stale MFA test.");
  }
  const before = await db.stockLevel.findFirstOrThrow({
    where: {
      variantId: candidate.defaultVariantStock.variantId,
      locationId: candidate.defaultVariantStock.locationId,
    },
  });
  await authenticateAdmin(page, 900);
  await page.goto(`/admin/inventario?q=${encodeURIComponent(candidate.defaultVariantStock.sku)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByTestId(`inventory-adjust-${candidate.id}`).click();
  const staleDrawer = page.getByTestId("inventory-stock-drawer");
  const form = staleDrawer.locator("form").filter({
    has: page.getByRole("button", { name: "Guardar stock", exact: true }),
  });
  const onHand = form.getByLabel("Físico");
  await onHand.fill(String(before.onHand + 1));
  await form.getByRole("button", { name: "Guardar stock", exact: true }).click();
  await expect(page.getByText(/Confirma tu autenticador/)).toBeVisible();
  const after = await db.stockLevel.findFirstOrThrow({
    where: {
      variantId: candidate.defaultVariantStock.variantId,
      locationId: candidate.defaultVariantStock.locationId,
    },
  });
  expect(after.onHand).toBe(before.onHand);
});

test("U2 commercial routes pass WCAG 2.1 AA, avoid internal units and fit both viewports", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await authenticateAdmin(page);
  const routes = [
    "/admin/catalogo",
    "/admin/catalogo/nuevo",
    `/admin/catalogo/${productId}`,
    "/admin/cupones",
    "/admin/cupones/nuevo",
    `/admin/cupones/${couponId}`,
    "/admin/mayorista",
    "/admin/mayorista/nuevo",
    "/admin/paquetes",
    "/admin/paquetes/nuevo",
    "/admin/inventario",
    "/admin/canales",
  ] as const;

  for (const route of routes) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `Status for ${route}`).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText, `${route} must avoid internal accounting jargon`).not.toMatch(
        /centavos|\bbps\b|puntos básicos/i,
      );
      const name = `${route.replaceAll(/[^a-zA-Z0-9]+/g, "-").replaceAll(/^-|-$/g, "")}-${viewport.label}`;
      await expectAccessibleAndNoOverflow(page, `${route} ${viewport.label}`);
      await capture(page, testInfo, name);
    }
  }
});
