import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  createUniqueColombianIdentity,
  installCheckoutTurnstileRoute,
  passCheckoutTurnstile,
  registerCheckoutTurnstileHooks,
} from "./checkout-turnstile";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const zoneTabLabel = "Zonas de entrega propia en Bogotá";
const dispatchTabLabel = "Despachos y guías";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: adminProfile.authUserId,
    email: adminProfile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: adminProfile.authUserId,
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

async function openCreateZoneForm(page: Page): Promise<Locator> {
  await page.getByRole("tab", { name: new RegExp(`^${zoneTabLabel}(?: \\d+)?$`) }).click();
  const drawer = page.getByTestId("logistics-zone-drawer");
  if (!(await drawer.isVisible())) {
    const trigger = page.getByRole("button", { name: "Crear una zona de entrega propia" });
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(drawer).toBeVisible();
  }
  return drawer.locator("form");
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u3-logistics-${randomUUID()}@example.test`,
      displayName: "Admin logística U3",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const municipalities = await db.daneMunicipality.findMany({
    where: { code: { in: ["11001", "25754"] } },
    select: { code: true },
  });
  expect(municipalities.map((municipality) => municipality.code).sort()).toEqual([
    "11001",
    "25754",
  ]);
});

test.afterAll(async () => {
  if (db && adminProfile) {
    await db.localDeliveryZone.deleteMany({
      where: { createdByAdminUserId: adminProfile.id },
    });
    await db.adminUser.update({
      where: { id: adminProfile.id },
      data: { status: "SUSPENDED", deletedAt: new Date() },
    });
  }
  if (db) await db.$disconnect();
});

test("U3 logistics validates inline and persists exact COP, minutes and DANE through the real action", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const code = `U3E2E-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const polygon = "4.600000,-74.200000;4.600000,-74.000000;4.800000,-74.000000;4.800000,-74.200000";
  await authenticateAdmin(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/logistica", { waitUntil: "domcontentloaded" });
  const form = await openCreateZoneForm(page);
  const create = form.getByRole("button", { name: "Crear zona", exact: true });
  const codeInput = form.locator("#zone-code-new");
  const combobox = form.locator("#zone-municipalities-new");

  try {
    await codeInput.fill(`${code}!`);
    await create.click();
    await expect(codeInput).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#zone-code-new-error")).toContainText(
      "Usa letras, números, guiones o guiones bajos",
    );
    expect(await db.localDeliveryZone.count({ where: { code } })).toBe(0);

    await codeInput.fill(code.toLowerCase());
    await form.locator("#zone-name-new").fill("Cobertura logística U3");
    await expect(codeInput).toHaveValue(code);
    const polygonInput = form.locator("#zone-polygon-new");
    await polygonInput.fill("0,0;1,1;2,2");
    await create.click();
    await expect(page.locator("#zone-polygon-new-error")).toContainText(
      "El polígono debe tener área",
    );
    await polygonInput.fill(polygon);
    await create.click();
    await expect(combobox).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#zone-municipalities-new-error")).toHaveText(
      "Selecciona al menos un municipio.",
    );
    expect(await db.localDeliveryZone.count({ where: { code } })).toBe(0);

    const baseFee = form.locator("#zone-fee-new");
    await baseFee.fill("");
    await baseFee.pressSequentially("12ab345,67");
    await expect(baseFee).toHaveValue("12345,67");
    await expect(form.locator('input[name="baseFeeCents"]')).toHaveValue("1234567");
    await form.locator("#zone-free-new").fill("200000");
    await expect(form.locator('input[name="freeShippingThresholdCents"]')).toHaveValue("20000000");

    const cutoff = form.locator("#zone-cutoff-new");
    await cutoff.fill("25:00");
    await expect(cutoff).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator('input[name="cutoffMinutes"]')).toHaveValue("");
    await cutoff.fill("14:35");
    await expect(form.locator('input[name="cutoffMinutes"]')).toHaveValue("875");

    const durationUnit = form.locator("#zone-promise-new-unit");
    const duration = form.locator("#zone-promise-new");
    await durationUnit.selectOption("minutes");
    await duration.fill("4");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator('input[name="deliveryPromiseMinutes"]')).toHaveValue("");
    await durationUnit.selectOption("hours");
    await duration.fill("3");
    await expect(form.locator('input[name="deliveryPromiseMinutes"]')).toHaveValue("180");

    await combobox.fill("bogota");
    await combobox.press("ArrowDown");
    await combobox.press("Enter");
    await expect(form.locator('input[name="municipalityCodes"]')).toHaveValue("11001");
    const chips = form.getByRole("list", { name: "Municipios seleccionados" });
    await expect(chips).toContainText(/Bogotá, D.C./i);
    await combobox.fill("soacha");
    await combobox.press("ArrowDown");
    await combobox.press("Enter");
    await expect(form.locator('input[name="municipalityCodes"]')).toHaveValue("11001,25754");
    await expect(chips).toContainText(/Soacha, Cundinamarca/i);
    await chips.getByRole("button", { name: /Quitar Soacha, Cundinamarca/i }).click();
    await expect(form.locator('input[name="municipalityCodes"]')).toHaveValue("11001");
    await expect(chips.getByRole("button", { name: /Quitar Soacha, Cundinamarca/i })).toHaveCount(
      0,
    );

    await create.click();
    await expect(
      page.getByText("Zona de entrega propia creada y disponible para cotización.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect
      .poll(async () => (await db.localDeliveryZone.findFirst({ where: { code } })) !== null)
      .toBe(true);
    const saved = await db.localDeliveryZone.findFirstOrThrow({ where: { code } });
    expect(saved).toMatchObject({
      code,
      name: "Cobertura logística U3",
      active: true,
      municipalityCodes: ["11001"],
      baseFeeCents: 1234567n,
      freeShippingThresholdCents: 20000000n,
      cutoffMinutes: 875,
      deliveryPromiseMinutes: 180,
      createdByAdminUserId: adminProfile.id,
      updatedByAdminUserId: adminProfile.id,
    });
    expect(saved.polygon).toEqual([
      { latitudeE6: 4600000, longitudeE6: -74200000 },
      { latitudeE6: 4600000, longitudeE6: -74000000 },
      { latitudeE6: 4800000, longitudeE6: -74000000 },
      { latitudeE6: 4800000, longitudeE6: -74200000 },
    ]);
    const audit = await db.adminActionLog.findFirstOrThrow({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "LOCAL_DELIVERY_ZONE_CREATED",
        targetType: "LocalDeliveryZone",
        targetId: saved.id,
      },
    });
    expect(audit.requestId).not.toBeNull();
    await capture(page, testInfo, "admin-logistica-zone-persisted-1440px");

    await page.reload({ waitUntil: "domcontentloaded" });
    const zoneCard = page.locator("li").filter({ hasText: code }).first();
    const editButton = zoneCard.getByRole("button", { name: "Editar cobertura y tarifa" });
    await expect(editButton).toBeEnabled();
    await editButton.click();
    const editForm = page.getByTestId("logistics-zone-drawer").locator("form");
    await expect(editForm.locator('input[name="zoneId"]')).toHaveValue(saved.id);
    await expect(editForm.locator('input[name="municipalityCodes"]')).toHaveValue("11001");
    await expect(editForm.getByRole("list", { name: "Municipios seleccionados" })).toContainText(
      /Bogotá, D.C./i,
    );
    await editForm.locator(`#zone-fee-${saved.id}`).fill("15000");
    await editForm.locator(`#zone-free-${saved.id}`).fill("");
    await editForm.locator(`#zone-cutoff-${saved.id}`).fill("16:00");
    await editForm.locator(`#zone-promise-${saved.id}-unit`).selectOption("hours");
    await editForm.locator(`#zone-promise-${saved.id}`).fill("4");
    await editForm.getByRole("button", { name: "Guardar zona", exact: true }).click();
    await expect(
      editForm.getByText("Zona de entrega propia actualizada con control optimista.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const updated = await db.localDeliveryZone.findUniqueOrThrow({ where: { id: saved.id } });
        return updated.baseFeeCents === 1500000n && updated.freeShippingThresholdCents === null;
      })
      .toBe(true);
    const updatedZone = await db.localDeliveryZone.findUniqueOrThrow({ where: { id: saved.id } });
    expect(updatedZone).toMatchObject({
      baseFeeCents: 1500000n,
      freeShippingThresholdCents: null,
      cutoffMinutes: 960,
      deliveryPromiseMinutes: 240,
    });
  } finally {
    const created = await db.localDeliveryZone.findMany({ where: { code }, select: { id: true } });
    const ids = created.map((zone) => zone.id);
    if (ids.length > 0) {
      await db.localDeliveryZone.deleteMany({ where: { id: { in: ids } } });
    }
  }
});

test("U3 logistics tabs support keyboard, WCAG 2.1 AA and zero overflow at 375px and 1440px", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await authenticateAdmin(page);
  await page.goto("/admin/logistica", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab")).toHaveCount(3);
  const zonesTab = page.getByRole("tab", { name: new RegExp(`^${zoneTabLabel}(?: \\d+)?$`) });
  const dispatchTab = page.getByRole("tab", {
    name: new RegExp(`^${dispatchTabLabel}(?: \\d+)?$`),
  });
  const aveonlineTab = page.getByRole("tab", { name: "Aveonline", exact: true });

  await zonesTab.focus();
  await zonesTab.press("ArrowRight");
  await expect(dispatchTab).toHaveAttribute("aria-selected", "true");
  await expect(dispatchTab).toBeFocused();
  await dispatchTab.press("End");
  await expect(aveonlineTab).toHaveAttribute("aria-selected", "true");
  await aveonlineTab.press("Home");
  await expect(zonesTab).toHaveAttribute("aria-selected", "true");

  const tabs = [
    { id: "zonas", label: zoneTabLabel, locator: zonesTab },
    { id: "despachos", label: dispatchTabLabel, locator: dispatchTab },
    { id: "aveonline", label: "Aveonline", locator: aveonlineTab },
  ] as const;
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const item of tabs) {
      await item.locator.click();
      await expect(item.locator).toHaveAttribute("aria-selected", "true");
      const panelId = await item.locator.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
      if (item.id === "zonas") await openCreateZoneForm(page);
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText).not.toMatch(/centavos|minutos desde medianoche|DANE separados por coma/i);
      await expectAccessibleAndNoOverflow(page, `${item.label} ${viewport.label}`);
      await capture(page, testInfo, `admin-logistica-${item.id}-${viewport.label}`);
      if (item.id === "zonas") {
        await page
          .getByTestId("logistics-zone-drawer")
          .getByRole("button", { name: "Cerrar panel lateral" })
          .click();
        await expect(page.getByTestId("logistics-zone-drawer")).toBeHidden();
      }
    }
  }

  await aveonlineTab.click();
  await page.getByRole("link", { name: "Abrir envíos de Aveonline", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/logistica\?tab=despachos&proveedor=AVEONLINE$/);
  await expect(dispatchTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Filtrar por proveedor", { exact: true })).toHaveValue("AVEONLINE");
});

test("PR2 own-carrier localities config in Admin drives live Checkout quoting, COD gating and receipt", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const previousSettings = await db.storeSettings.findUnique({
    where: { key: "default" },
    select: { shippingConfig: true, codEnabled: true },
  });
  try {
    await db.storeSettings.updateMany({
      where: { key: "default" },
      data: { codEnabled: true, shippingConfig: {} },
    });

    // 1. Admin configures Own Carrier for Chapinero & Usaquén with $15.000 COP and COD disabled
    await authenticateAdmin(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/admin/logistica", { waitUntil: "domcontentloaded" });

    const ownForm = page.getByTestId("own-carrier-form");
    await expect(ownForm).toBeVisible();
    await ownForm.locator("#own-carrier-label").fill("Mensajería Express Propia");
    await ownForm.locator("#own-carrier-price").fill("15000");
    await ownForm.getByTestId("own-carrier-enabled-checkbox").check();
    await ownForm.getByTestId("own-carrier-cod-checkbox").uncheck();
    await ownForm.getByTestId("own-zone-11001-chapinero").check();
    await ownForm.getByTestId("own-zone-11001-usaquen").check();
    await ownForm.getByTestId("own-carrier-save-button").click();

    await expect(page.getByText(/2 localidades cubiertas/i)).toBeVisible();
    await expect(page.getByText("Activo en checkout")).toBeVisible();

    // 2. Storefront shopper selects Bogotá + Chapinero → Step 2 quotes Own Carrier ($15.000) and Step 3 hides COD
    const shopperContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // Explicitly enforce zero live Cloudflare dependency on secondary context (abort fallback + local mock)
    await shopperContext.route("https://challenges.cloudflare.com/**", (route) => route.abort());
    await installCheckoutTurnstileRoute(shopperContext);
    const shopperPage = await shopperContext.newPage();
    const shopperIdentity = createUniqueColombianIdentity();
    try {
      await shopperPage.goto("/producto/sony-wh-1000xm5");
      await shopperPage.getByLabel("Cantidad").fill("1");
      await shopperPage.getByRole("button", { name: "Añadir al carrito" }).click();
      await expect(shopperPage.getByText(/Producto añadido/)).toBeVisible();
      await shopperPage.goto("/checkout");

      await shopperPage
        .getByLabel("Correo electrónico")
        .fill(`own-carrier-${randomUUID().slice(0, 8)}@example.test`);
      await shopperPage.getByLabel("Nombres").fill("Camila");
      await shopperPage.getByLabel("Apellidos").fill("Gómez");
      await shopperPage.getByLabel("Persona que recibe").fill("Camila Gómez");
      await shopperPage.getByLabel("Teléfono").fill(shopperIdentity.phone);
      await shopperPage.getByLabel("Documento de identidad").fill(shopperIdentity.documentNumber);
      await shopperPage.getByLabel("Ciudad o municipio").fill("bogota");
      await shopperPage.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
      await shopperPage.locator("#checkout-via-type").selectOption("Carrera");
      await shopperPage.locator("#checkout-via-number").fill("7");
      await shopperPage.locator("#checkout-cruce-number").fill("71-21");
      await expect(shopperPage.locator("#checkout-locality")).toHaveValue("chapinero");
      await shopperPage.getByRole("button", { name: "Continuar al paso 2" }).click();

      await expect(shopperPage.getByTestId("shipping-offer-own_carrier")).toBeVisible({
        timeout: 15_000,
      });
      await expect(shopperPage.getByTestId("shipping-offer-own_carrier")).toContainText(
        "Mensajería Express Propia",
      );
      await expect(shopperPage.getByTestId("shipping-offer-own_carrier")).toContainText("15.000");

      // Step 3 hides COD because Own Carrier has codEnabled=false
      await shopperPage.getByRole("button", { name: "Continuar al paso 3" }).click();
      await expect(shopperPage.getByTestId("cod-disabled-for-carrier")).toBeVisible();
      await expect(shopperPage.locator('input[name="paymentMethod"][value="COD"]')).toHaveCount(0);

      // 3. Admin enables COD on Own Carrier → shopper refreshes quotes and completes COD order
      await ownForm.getByTestId("own-carrier-cod-checkbox").check();
      await ownForm.getByTestId("own-carrier-save-button").click();
      await expect(page.getByText(/Permitido/)).toBeVisible();

      await shopperPage.getByRole("button", { name: "Anterior" }).click();
      await shopperPage.getByRole("button", { name: "Actualizar tarifas" }).click();
      await expect(shopperPage.getByTestId("shipping-offer-own_carrier")).toContainText(
        "Admite contraentrega",
        { timeout: 15_000 },
      );

      await shopperPage.getByRole("button", { name: "Continuar al paso 3" }).click();
      const codRadio = shopperPage.locator('input[name="paymentMethod"][value="COD"]');
      await expect(codRadio).toBeVisible();
      await codRadio.check();
      await shopperPage.getByLabel(/Acepto los/).check();
      await shopperPage.getByLabel(/Autorizo el tratamiento/).check();
      await passCheckoutTurnstile(shopperPage);
      await shopperPage.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();

      await expect(shopperPage).toHaveURL(/\/recibo\/[A-Za-z0-9_-]{43}\?confirmado=1/);
      await expect(
        shopperPage.getByText(/Transportadora: Mensajería Express Propia/),
      ).toBeVisible();
      await expect(shopperPage.getByText(/Envío \(Mensajería Express Propia\)/)).toBeVisible();

      const savedOrder = await db.order.findFirst({
        where: { shippingCarrierCode: "own_carrier" },
        orderBy: { createdAt: "desc" },
        select: {
          shippingCarrierCode: true,
          shippingCarrierName: true,
          shippingCents: true,
        },
      });
      expect(savedOrder).toEqual({
        shippingCarrierCode: "own_carrier",
        shippingCarrierName: "Mensajería Express Propia",
        shippingCents: 1_500_000n,
      });
    } finally {
      await shopperContext.close();
    }
  } finally {
    await db.storeSettings.updateMany({
      where: { key: "default" },
      data: {
        shippingConfig: (previousSettings?.shippingConfig ?? {}) as object,
        codEnabled: previousSettings?.codEnabled ?? true,
      },
    });
  }
});
