import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { passCheckoutTurnstile, registerCheckoutTurnstileHooks } from "./checkout-turnstile";
import {
  captureStoreSettingsSnapshot,
  restoreStoreSettingsSnapshot,
  retireTemporaryStockLocation,
  type StoreSettingsSnapshot,
} from "./canonical-state";

registerCheckoutTurnstileHooks();

test.describe.configure({ mode: "serial" });

import { createTimeoutToken, isValidImei } from "../packages/core/dist/index.js";
import {
  CatalogService,
  IntegrationEnvironment,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import {
  IntegrationCredentialVault,
  ShippingService,
  createCredentialKeyRing,
} from "../packages/integrations/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let orderId: string;
let orderNumber: string;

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

async function refreshCatalogInventoryCache(page: Page) {
  await authenticateAdmin(page);
  await page.goto("/admin/inventario?q=SONY-WH1000XM5-BLACK", {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("button", { name: "Ajustar stock" }).first().click();
  const form = page
    .getByTestId("inventory-stock-drawer")
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Guardar stock", exact: true }) })
    .first();
  const onHand = await form.getByLabel("Físico").inputValue();
  const safetyStock = await form.getByLabel("Colchón").inputValue();
  await form.getByLabel("Físico").fill(onHand);
  await form.getByLabel("Colchón").fill(safetyStock);
  await form.getByLabel("Motivo (opcional)").fill("Invalidación de caché para fixture U3");
  await form.getByRole("button", { name: "Guardar stock", exact: true }).click();
  await expect(page.getByText(/Inventario actualizado:/)).toBeVisible();
  await page.context().clearCookies();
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

function uniqueValidImei(): string {
  const random = BigInt(`0x${randomUUID().replaceAll("-", "")}`);
  const prefix = (10_000_000_000_000n + (random % 90_000_000_000_000n)).toString();
  for (let checkDigit = 0; checkDigit <= 9; checkDigit += 1) {
    const candidate = `${prefix}${checkDigit}`;
    if (isValidImei(candidate)) return candidate;
  }
  throw new Error("Unable to generate a valid IMEI fixture.");
}

let storeSettingsSnapshot: StoreSettingsSnapshot | null = null;
let tempLocationId: string | null = null;

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  storeSettingsSnapshot = await captureStoreSettingsSnapshot(db);
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u3-e2e-${randomUUID()}@example.test`,
      displayName: "Admin U3 Pedidos y Facturación",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const variant = await db.productVariant.findFirstOrThrow({
    where: { sku: "APPLE-MBAIR-M3-13-8-256", deletedAt: null },
    select: { id: true },
  });
  const location = await db.stockLocation.create({
    data: {
      code: `E2E-U3-${runSuffix}`,
      name: `Punto U3 ${runSuffix}`,
      type: "CLICK_COLLECT",
      addressLine1: "Calle 93 # 13-24",
      departmentCode: "11",
      municipalityCode: "11001",
      phoneE164: "+573001234567",
      pickupInstructions: "Presenta tu documento y el número de pedido.",
    },
  });
  tempLocationId = location.id;
  await db.stockLevel.create({
    data: {
      locationId: location.id,
      variantId: variant.id,
      onHand: 2,
      safetyStock: 0,
      weightedAvgCostCents: 112_000_000n,
    },
  });
  await db.serializedUnit.createMany({
    data: [
      {
        variantId: variant.id,
        locationId: location.id,
        serial: `U3-SERIAL-${runSuffix}-A`,
        imei: uniqueValidImei(),
      },
      {
        variantId: variant.id,
        locationId: location.id,
        serial: `U3-SERIAL-${runSuffix}-B`,
      },
    ],
  });
  await db.$executeRaw`
    INSERT INTO "InventoryLedger" (
      "locationId", "variantId", "entryType", "quantityDelta", "committedDelta",
      "onHandAfter", "committedAfter", "safetyStockAfter", "weightedAvgCostAfterCents",
      "operationKey", "operationHash", "operationSequence", "metadata"
    ) VALUES (
      ${location.id}::uuid, ${variant.id}::uuid, 'OPENING', 2, 0, 2, 0, 0, 112000000,
      ${`e2e-u3-opening-${randomUUID()}`}, ${Uint8Array.from(randomBytes(32))}, 0,
      '{"source":"u3-orders-invoicing-e2e"}'::jsonb
    )
  `;
  await db.storeSettings.upsert({
    where: { key: "default" },
    update: { clickAndCollectEnabled: true, standardShippingCents: 0n },
    create: {
      key: "default",
      taxRegime: "NO_RESPONSABLE_IVA",
      annualRevenueAlertUvt: 3500,
      currency: "COP",
      timeZone: "America/Bogota",
      orderNumberPrefix: "MNT",
      orderNumberPadding: 4,
      uvtValueCents: 5_237_400n,
      uvtYear: 2026,
      standardShippingCents: 0n,
      deliveryPromiseDays: 30,
      reservationMinutes: 120,
      clickAndCollectEnabled: true,
      localDeliveryEnabled: false,
    },
  });
  const catalogProduct = await new CatalogService(db).getProductBySlug("macbook-air-m3-13-256gb");
  const catalogVariant = catalogProduct?.variants.find((item) => item.id === variant.id);
  expect(catalogVariant?.available).toBeGreaterThanOrEqual(2);
});

test.afterAll(async () => {
  if (db) {
    await retireTemporaryStockLocation(db, tempLocationId).catch(() => undefined);
    await restoreStoreSettingsSnapshot(db, storeSettingsSnapshot).catch(() => undefined);
    await db.$disconnect();
  }
});

test("U3 blocks invalid refunds and persists serial assignment and exact refund through real actions", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = `u3-checkout-${randomUUID()}@example.test`;
  await refreshCatalogInventoryCache(page);
  await page.goto("/producto/macbook-air-m3-13-256gb");
  await page.getByLabel("Cantidad").fill("1");
  await page.getByRole("button", { name: "Añadir al carrito" }).click();
  await expect(page.getByText(/Producto añadido/)).toBeVisible();
  await page.goto("/checkout");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Nombres").fill("Laura");
  await page.getByLabel("Apellidos").fill("Rodríguez");
  await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
  await page.getByLabel("Teléfono").fill("3001234567");
  await page.getByLabel("Documento de identidad").fill("1020304050");
  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await page.getByRole("radio", { name: /Click & Collect/ }).check();
  await page.getByRole("radio", { name: new RegExp(`Punto U3 ${runSuffix}`) }).check();
  await page.getByRole("button", { name: "Continuar al paso 3" }).click();
  await page.getByRole("radio", { name: /Transferencia bancaria/ }).check();
  await page.getByLabel(/Acepto los términos/).check();
  await page.getByLabel(/Autorizo el tratamiento/).check();
  await passCheckoutTurnstile(page);
  await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
  await expect(page).toHaveURL(/\/recibo\//);

  const order = await db.order.findFirstOrThrow({
    where: { emailSnapshot: email },
    include: { shipments: true, items: true },
  });
  orderId = order.id;
  orderNumber = order.orderNumber;
  const shipmentId = order.shipments[0]?.id;
  const orderItemId = order.items[0]?.id;
  if (!shipmentId || !orderItemId) throw new Error("The U3 order fixture is incomplete.");

  await authenticateAdmin(page);
  await page.goto(`/admin/pagos?q=${encodeURIComponent(order.orderNumber)}`, {
    waitUntil: "domcontentloaded",
  });
  const bankCard = page.locator("li").filter({ hasText: order.orderNumber }).first();
  const openBankDrawer = bankCard.getByRole("button", { name: "Confirmar transferencia" });
  await expect(openBankDrawer).toBeEnabled();
  await openBankDrawer.click();
  const bankDrawer = page.getByTestId("payment-drawer-bank");
  await bankDrawer.getByLabel("Referencia bancaria verificada").fill(`U3-BANK-${runSuffix}`);
  await bankDrawer.getByRole("button", { name: "Confirmar transferencia" }).click();
  await expect
    .poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus)
    .toBe("PAID");

  const keyRing = createCredentialKeyRing({
    environment: IntegrationEnvironment.LOCAL,
    activeVersion: 1,
    serializedKeys: JSON.stringify({ 1: randomBytes(32).toString("base64") }),
  });
  const vault = new IntegrationCredentialVault(db, keyRing).forSystemProvider("aveonline");
  const shipping = new ShippingService(db, {
    environment: IntegrationEnvironment.LOCAL,
    vault,
  });
  await shipping.ensureFulfillments(order.id, undefined, {
    actorAdminUserId: adminProfile.id,
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: Uint8Array.from(randomBytes(32)),
    requestId: randomUUID(),
  });

  await page.goto(`/admin/logistica?tab=despachos&q=${encodeURIComponent(order.orderNumber)}`, {
    waitUntil: "domcontentloaded",
  });
  const shipmentCard = page.locator("li").filter({ hasText: order.orderNumber }).first();
  await shipmentCard.getByRole("button", { name: "Iniciar alistamiento" }).click();
  await shipmentCard.getByLabel("Peso (g)").fill("1250");
  await shipmentCard.getByLabel("Largo (mm)").fill("300");
  await shipmentCard.getByLabel("Ancho (mm)").fill("200");
  await shipmentCard.getByLabel("Alto (mm)").fill("100");
  await shipmentCard.getByRole("button", { name: "Sellar bultos y cuadrar contenido" }).click();
  await expect
    .poll(
      async () => (await db.orderFulfillment.findFirstOrThrow({ where: { shipmentId } })).status,
    )
    .toBe("LABELLED");

  const soldUnit = await db.serializedUnit.findFirstOrThrow({
    where: { orderId: order.id, variantId: order.items[0]!.variantId },
  });
  await page.goto(`/admin/pedidos/${order.id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(order.orderNumber);
  await expect(page.getByText(email)).toHaveCount(0);
  await page.locator(`#serial-unit-${soldUnit.id}`).check();
  await page.getByRole("button", { name: "Guardar asignación de seriales" }).click();
  await expect
    .poll(
      async () =>
        (await db.serializedUnit.findUniqueOrThrow({ where: { id: soldUnit.id } })).shipmentId,
    )
    .toBe(shipmentId);
  expect((await db.serializedUnit.findUniqueOrThrow({ where: { id: soldUnit.id } })).status).toBe(
    "SOLD",
  );

  const refundForm = page.getByTestId("request-refund-form");
  const quantity = refundForm.locator(`#refund-quantity-${orderItemId}`);
  const submit = refundForm.getByRole("button", { name: "Solicitar reembolso con MFA" });
  await quantity.fill("2");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await expect(refundForm.locator(`#refund-quantity-${orderItemId}-error`)).toHaveText(
    "Ingresa una cantidad entera entre 0 y 1.",
  );
  await expect(submit).toBeDisabled();
  const actionPosts: string[] = [];
  const collectActionPost = (request: import("@playwright/test").Request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === `/admin/pedidos/${order.id}`
    ) {
      actionPosts.push(request.url());
    }
  };
  page.on("request", collectActionPost);
  await refundForm.evaluate((form) => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(300);
  page.off("request", collectActionPost);
  expect(actionPosts).toEqual([]);
  expect(await db.orderRefund.count({ where: { orderId: order.id } })).toBe(0);

  await quantity.fill("");
  await quantity.pressSequentially("1e.a+-");
  await expect(quantity).toHaveValue("1");
  await expect(quantity).not.toHaveAttribute("aria-invalid", "true");
  await refundForm.getByLabel(/Incluir el flete restante/).check();
  const note = `Solicitud U3 ${runSuffix}: revisión y persistencia exacta.`;
  await refundForm.getByLabel("Nota auditable (opcional)").fill(note);
  await expect(refundForm.getByText(`${note.length}/500`)).toBeVisible();
  await expect(refundForm.locator('input[name="items"]')).toHaveValue(
    JSON.stringify([{ orderItemId, quantity: 1 }]),
  );
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect.poll(async () => db.orderRefund.count({ where: { orderId: order.id } })).toBe(1);
  await expect(page.getByText(note)).toBeVisible();

  const refund = await db.orderRefund.findFirstOrThrow({
    where: { orderId: order.id },
    include: { items: true },
  });
  expect(refund).toMatchObject({
    orderId: order.id,
    reason: "CUSTOMER_SUPPORT",
    status: "REQUESTED",
    note,
    requestedByAdminUserId: adminProfile.id,
    totalCents: order.totalCents,
  });
  expect(refund.items).toHaveLength(1);
  expect(refund.items[0]).toMatchObject({ orderItemId, quantity: 1 });
  expect(refund.subtotalCents + refund.taxCents + refund.shippingCents).toBe(refund.totalCents);
  expect(refund.idempotencyKey).toMatch(/^admin-refund:/);
  expect(refund.requestHash).toHaveLength(32);
});

test("U3 order sections preserve forms, WCAG 2.1 AA and both responsive widths", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto(`/admin/pedidos/${orderId}`, { waitUntil: "domcontentloaded" });
  const navigation = page.getByRole("navigation", {
    name: "Secciones de la vista 360° del pedido",
  });
  const sections = [
    { name: /^Líneas(?: y WAC)?/, id: "lineas" },
    { name: /^Envíos/, id: "envios" },
    { name: /^Seriales/, id: "seriales" },
    { name: /^Pagos/, id: "pagos" },
    { name: /^Reembolsos/, id: "reembolsos" },
    { name: /^Línea de tiempo/, id: "linea-tiempo" },
  ] as const;
  for (const section of sections) {
    await navigation.getByRole("link", { name: section.name }).click();
    await expect(page.locator(`#${section.id}`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#${section.id}$`));
  }
  await expect(page.getByText("0/500").first()).toBeVisible();

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const visibleText = await page.locator("#admin-content").innerText();
    expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos|entrega local flex/i);
    expect(visibleText).toContain(orderNumber);
    await expectAccessibleAndNoOverflow(page, `U3 order ${viewport.label}`);
    await capture(page, testInfo, `admin-pedido-detalle-${viewport.label}`);
  }

  await page.goto("/admin/pedidos", { waitUntil: "domcontentloaded" });
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const visibleText = await page.locator("#admin-content").innerText();
    expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos|entrega local flex/i);
    await expectAccessibleAndNoOverflow(page, `U3 orders list ${viewport.label}`);
  }
});

test("U3 invoicing sections preserve DIAN contracts, WCAG 2.1 AA and both responsive widths", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  const response = await page.goto("/admin/facturacion", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const navigation = page.getByRole("navigation", { name: "Secciones de facturación electrónica" });
  const sections = [
    { name: /^Por facturar/, id: "ordenes-por-facturar" },
    { name: /^Facturas/, id: "facturas" },
    { name: /^Notas por preparar/, id: "reembolsos-nota-credito" },
    { name: /^Notas crédito/, id: "notas-credito" },
  ] as const;
  for (const section of sections) {
    await navigation.getByRole("link", { name: section.name }).click();
    await expect(page.locator(`#${section.id}`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#${section.id}$`));
  }
  const operationForms = page.locator("form[data-fiscal-operation]");
  for (const form of await operationForms.all()) {
    await expect(form.locator('input:not([type="hidden"])')).toHaveCount(0);
    await expect(form.locator('input[type="hidden"]')).toHaveCount(1);
  }

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const visibleText = await page.locator("#admin-content").innerText();
    expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos|entrega local flex/i);
    await expectAccessibleAndNoOverflow(page, `U3 invoicing ${viewport.label}`);
    await capture(page, testInfo, `admin-facturacion-${viewport.label}`);
  }
});
