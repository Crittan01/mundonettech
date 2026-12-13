import AxeBuilder from "@axe-core/playwright";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  createUniqueColombianIdentity,
  passCheckoutTurnstile,
  registerCheckoutTurnstileHooks,
} from "./checkout-turnstile";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { B2bService, createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toUpperCase();
const trackGuestCode = "482913";

let db: ReturnType<typeof createDatabaseClient>;
let customer: { id: string; authUserId: string; email: string };
let seededProductA: { id: string; slug: string; name: string; variantId: string; sku: string };
let seededProductB: { id: string; slug: string; name: string; variantId: string; sku: string };
let seededOrder: { id: string; orderNumber: string; guestEmail: string };
let seededProposalToken: string;
let seededOrgName: string;

function secret(): Buffer {
  const value = process.env.SESSION_TIMEOUT_SECRET;
  if (!value) throw new Error("SESSION_TIMEOUT_SECRET is required for authenticated E2E.");
  return Buffer.from(value, "base64");
}

function pepper(): Buffer {
  const value = process.env.SECURITY_EVENT_PEPPER;
  if (!value) throw new Error("SECURITY_EVENT_PEPPER is required for authenticated E2E.");
  return Buffer.from(value, "base64");
}

async function expectAccessibleResponsive(page: Page, label: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectAccessibleAndNoOverflow(page, `${label} 1440px`);
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, `${label} 375px`);
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function authenticateCustomer(page: Page, profile: { authUserId: string; email: string }) {
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal1",
    hasVerifiedFactor: false,
    mfaAgeSeconds: 20,
  });
  const activity = createTimeoutToken({
    kind: "customer",
    subject: profile.authUserId,
    secret: secret(),
    idleSeconds: 2_592_000,
    absoluteSeconds: 2_592_000,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: "__Host-customer_activity",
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
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "customer_activity",
      value: activity,
      url: "http://127.0.0.1:4110/",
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

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });

  const admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p4-e2e-admin-${runSuffix.toLowerCase()}@example.test`,
      displayName: "Admin P4 E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });

  const createdCustomer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p4-e2e-buyer-${runSuffix.toLowerCase()}@example.test`,
      givenName: "Sofía",
      familyName: "Giraldo",
      phoneE164: "+573105550199",
      status: "ACTIVE",
    },
  });
  customer = {
    id: createdCustomer.id,
    authUserId: createdCustomer.authUserId!,
    email: createdCustomer.email,
  };

  const brand = await db.brand.create({
    data: { name: `Marca P4 ${runSuffix}`, slug: `marca-p4-${runSuffix.toLowerCase()}` },
  });
  const category = await db.category.create({
    data: {
      name: `Periféricos P4 ${runSuffix}`,
      slug: `perifericos-p4-${runSuffix.toLowerCase()}`,
      depth: 0,
      materializedPath: `/p4-${runSuffix.toLowerCase()}`,
    },
  });
  const taxGroup = await db.taxGroup.findFirstOrThrow();
  const location = await db.stockLocation.findFirstOrThrow({
    where: { deletedAt: null, type: "LOCAL_MAIN" },
  });

  const prodA = await db.product.create({
    data: {
      slug: `p4-hub-usbc-${runSuffix.toLowerCase()}`,
      name: `Hub USB-C P4 ${runSuffix}`,
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      status: "ACTIVE",
    },
  });
  const varA = await db.productVariant.create({
    data: {
      productId: prodA.id,
      sku: `P4-HUB-${runSuffix}`,
      priceCents: 18_000_000n,
      costCents: 10_000_000n,
      weightGrams: 180,
      lengthMillimeters: 120,
      widthMillimeters: 60,
      heightMillimeters: 20,
      isDefault: true,
      status: "ACTIVE",
    },
  });
  await db.stockLevel.create({
    data: { variantId: varA.id, locationId: location.id, onHand: 8, committed: 0, safetyStock: 0 },
  });
  seededProductA = {
    id: prodA.id,
    slug: prodA.slug,
    name: prodA.name,
    variantId: varA.id,
    sku: varA.sku,
  };

  const prodB = await db.product.create({
    data: {
      slug: `p4-soporte-aluminio-${runSuffix.toLowerCase()}`,
      name: `Soporte Aluminio P4 ${runSuffix}`,
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      status: "ACTIVE",
    },
  });
  const varB = await db.productVariant.create({
    data: {
      productId: prodB.id,
      sku: `P4-SUP-${runSuffix}`,
      priceCents: 14_500_000n,
      costCents: 8_000_000n,
      weightGrams: 350,
      lengthMillimeters: 220,
      widthMillimeters: 180,
      heightMillimeters: 45,
      isDefault: true,
      status: "ACTIVE",
    },
  });
  await db.stockLevel.create({
    data: { variantId: varB.id, locationId: location.id, onHand: 5, committed: 0, safetyStock: 0 },
  });
  seededProductB = {
    id: prodB.id,
    slug: prodB.slug,
    name: prodB.name,
    variantId: varB.id,
    sku: varB.sku,
  };

  const orderId = randomUUID();
  const orderItemId = randomUUID();
  const numericOrderCode = String(100_000 + (parseInt(runSuffix.slice(0, 6), 16) % 900_000));
  const orderNumber = `MNT-2026-${numericOrderCode}`;
  const guestEmail = customer.email;
  await db.order.create({
    data: {
      id: orderId,
      orderNumber,
      customerId: customer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: guestEmail,
      recipientNameSnapshot: "Sofía Giraldo",
      phoneE164Snapshot: "+573105550199",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      buyerTaxRegimeSnapshot: "NO_RESPONSABLE_IVA",
      departmentCode: "11",
      departmentNameSnapshot: "Bogotá, D.C.",
      municipalityCode: "11001",
      municipalityNameSnapshot: "Bogotá, D.C.",
      addressLine1Snapshot: "Calle 100 # 15-20",
      subtotalCents: 18_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 18_000_000n,
      confirmedAt: new Date(),
      deliveryPromiseAt: new Date(Date.now() + 3 * 86_400_000),
      items: {
        create: {
          id: orderItemId,
          variantId: varA.id,
          titleSnapshot: prodA.name,
          productSlugSnapshot: prodA.slug,
          skuSnapshot: varA.sku,
          quantity: 1,
          unitPriceCents: 18_000_000n,
          unitCostWacCents: 10_000_000n,
          discountCents: 0n,
          taxCents: 0n,
          lineTotalCents: 18_000_000n,
        },
      },
      shipments: {
        create: {
          originLocationId: location.id,
          kind: "DELIVERY",
          status: "SHIPPED",
          carrier: "Coordinadora",
          trackingCode: `GUIA-P4-${runSuffix}`,
          promisedAt: new Date(Date.now() + 3 * 86_400_000),
          readyAt: new Date(Date.now() - 3_600_000),
          shippedAt: new Date(),
        },
      },
      statusEvents: {
        create: [
          {
            orderStatus: "PENDING",
            paymentStatus: "UNPAID",
            fulfillmentStatus: "UNFULFILLED",
            reason: "Pedido registrado en checkout",
          },
          {
            orderStatus: "CONFIRMED",
            paymentStatus: "PAID",
            fulfillmentStatus: "FULFILLED",
            reason: "Pago confirmado y guía despachada",
          },
        ],
      },
    },
  });
  seededOrder = { id: orderId, orderNumber, guestEmail };

  const challengeId = randomUUID();
  await db.guestOrderChallenge.create({
    data: {
      id: challengeId,
      orderId,
      idempotencyKey: `e2e-p4-track-${runSuffix}`,
      codeHash: createHmac("sha256", secret())
        .update(`guest-order-access:v1:${challengeId}:${orderId}:${trackGuestCode}`)
        .digest(),
      requestIpHash: createHmac("sha256", pepper()).update("127.0.0.1", "utf8").digest(),
      status: "SENT",
      lastSentAt: new Date(),
      providerMessageId: `msg_p4_${runSuffix}`,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });

  // Seed B2B proposal via B2bService for /propuesta/[token] visual & WhatsApp check
  seededOrgName = `Ingeniería P4 ${runSuffix} S.A.S.`;
  const b2b = new B2bService(db, {
    taxRegime: "NO_RESPONSABLE_IVA",
    currency: "COP",
    timeZone: "America/Bogota",
    orderNumberPrefix: "MNT",
    orderNumberPadding: 4,
    uvtValueCents: 5_237_400n,
    uvtYear: 2026,
    standardShippingCents: 0n,
    deliveryPromiseDays: 5,
    reservationMinutes: 30,
    clickAndCollectEnabled: true,
  });
  const b2bEmail = `compras-${runSuffix.toLowerCase()}@example.test`;
  const lead = await b2b.captureOpportunity({
    legalName: seededOrgName,
    commercialName: `Ing P4 ${runSuffix}`,
    taxId: `901${runSuffix}`,
    givenName: "Andrés",
    familyName: "Mejía",
    email: b2bEmail,
    phoneE164: "+573009998877",
    requirements: "Dotación de hubs USB-C con entrega nacional verificada.",
    privacyPolicyVersion: "1.1.0",
    acceptanceProofHash: randomBytes(32),
    idempotency: {
      keyHash: randomBytes(32),
      subjectHash: randomBytes(32),
      requestHash: randomBytes(32),
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  const adminAudit = {
    actorAdminUserId: admin.id,
    ipHash: randomBytes(32),
    userAgentHash: randomBytes(32),
    mfaVerifiedAt: new Date(),
  };
  const proposal = await b2b.createProposal({
    opportunityId: lead.opportunityId,
    expectedVersion: 0,
    expiresAt: new Date(Date.now() + 7 * 86_400_000),
    commercialNotes: "Entrega nacional incluida en Bogotá D.C.",
    items: [{ sku: varA.sku, quantity: 1 }],
    audit: adminAudit,
  });
  const issued = await b2b.issueProposal(proposal.id, 1, adminAudit);
  seededProposalToken = issued.token;
});

test.afterAll(async () => {
  await db.$disconnect();
});

test("P4 Cart 2+1 steppers, real cross-sell, focused Checkout (COD + Ley 1480 retracto), and printable /recibo/[token]", async ({
  page,
}) => {
  const previousShipping = await db.storeSettings.findUnique({
    where: { key: "default" },
    select: { shippingConfig: true, codEnabled: true },
  });
  const shippingConfig = {
    ownCarrier: {
      enabled: true,
      label: "Envío propio P4",
      priceCents: "0",
      cutoffHour: 14,
      codEnabled: true,
      zones: { "11001": ["usaquen"] },
    },
  };
  await db.storeSettings.upsert({
    where: { key: "default" },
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
      codEnabled: true,
      shippingConfig,
    },
    update: { codEnabled: true, shippingConfig },
  });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/producto/${seededProductA.slug}`);
    await page.getByRole("button", { name: "Añadir al carrito" }).click();
    await expect(page.getByText(/Producto añadido/)).toBeVisible();

    await page.goto("/carrito");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu carrito");
    const cardA = page.locator("article", { hasText: seededProductA.sku });
    await expect(cardA).toBeVisible();

    // Cross-sell block excludes productA and deterministically exposes productB from same category
    const crossSell = page.getByTestId("cart-cross-sell");
    await expect(crossSell).toBeVisible();
    await expect(crossSell.getByTestId(`cart-cross-sell-card-${seededProductA.slug}`)).toHaveCount(
      0,
    );

    // Increment stepper (+) to 2, then decrement (-) back to 1
    await cardA
      .getByRole("button", { name: `Aumentar cantidad de ${seededProductA.name}` })
      .click();
    await expect(page.getByText(/Cantidad actualizada/)).toBeVisible();
    await expect(cardA.getByLabel(/^Cantidad(?:\s*\*)?$/)).toHaveValue("2");
    await cardA
      .getByRole("button", { name: `Disminuir cantidad de ${seededProductA.name}` })
      .click();
    await expect(cardA.getByLabel(/^Cantidad(?:\s*\*)?$/)).toHaveValue("1");

    // Add cross-sell product B deterministically (no silent skip)
    const crossSellBtnB = page.getByTestId(`cart-cross-sell-add-${seededProductB.variantId}`);
    await expect(crossSellBtnB).toBeVisible();
    await crossSellBtnB.click();
    await expect(page.locator("article", { hasText: seededProductB.sku })).toBeVisible();
    await expect(crossSell.getByTestId(`cart-cross-sell-card-${seededProductB.slug}`)).toHaveCount(
      0,
    );

    await expectAccessibleResponsive(page, "Cart");

    // Proceed to focused Checkout shell (no commercial header/footer/WhatsApp floating widget)
    await page.getByRole("link", { name: "Finalizar compra" }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Finalizar compra");
    await expect(page.getByTestId("store-footer")).toHaveCount(0);
    await expect(page.getByTestId("whatsapp-floating-button")).toHaveCount(0);

    const buyerIdentity = createUniqueColombianIdentity();
    await page
      .getByLabel(/^Correo electrónico(?:\s*\*)?$/)
      .fill(`p4-checkout-${randomUUID().slice(0, 8)}@example.test`);
    await page.getByLabel("Nombres").fill("Sofía");
    await page.getByLabel("Apellidos").fill("Giraldo");
    await page.getByLabel("Persona que recibe").fill("Sofía Giraldo");
    await page.getByLabel(/^Teléfono/).fill(buyerIdentity.phone);
    await page.getByLabel("Documento de identidad").fill(buyerIdentity.documentNumber);
    const municipality = page.getByLabel("Ciudad o municipio");
    await municipality.fill("bogota");
    await page.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
    await expect(page.locator('input[name="departmentCode"]')).toHaveValue("11");
    await page.locator("#checkout-via-type").selectOption("Calle");
    await page.locator("#checkout-via-number").fill("100");
    await page.locator("#checkout-cruce-number").fill("15-20");
    await expect(page.locator("#checkout-locality")).toHaveValue("usaquen");

    await page.getByRole("button", { name: "Continuar al paso 2" }).click();
    await expect(page.getByText(/Destino:/)).toBeVisible();
    await expect(page.locator('input[name="selectedShippingQuoteId"]:checked')).toHaveCount(1, {
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Continuar al paso 3" }).click();
    const retractoNotice = page.getByTestId("checkout-retracto-notice");
    await expect(retractoNotice).toBeVisible();
    await expect(retractoNotice).toContainText("5 días hábiles");
    await expect(retractoNotice).toContainText("Ley 1480 de 2011");

    // Verify COD conditional option matches StoreSettings.codEnabled
    const settings = await db.storeSettings.findFirst({ select: { codEnabled: true } });
    const codEnabled = settings?.codEnabled ?? true;
    const codRadio = page.locator('input[name="paymentMethod"][value="COD"]');
    if (codEnabled) {
      await expect(codRadio).toBeVisible();
      await codRadio.check();
    } else {
      await expect(codRadio).toHaveCount(0);
    }

    await expectAccessibleResponsive(page, "Checkout Step 3");

    // Complete Checkout Step 3 -> /recibo/[token] printable receipt
    await page.locator('input[name="termsAccepted"]').check();
    await page.locator('input[name="dataProcessingAccepted"]').check();
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
    await expect(page).toHaveURL(/\/recibo\/[A-Za-z0-9_-]+/);
    await expect(page.getByRole("button", { name: "Imprimir comprobante" })).toBeVisible();
    await expect(page.getByText(/Este documento no acredita ningún cobro/)).toBeVisible();
    await expectAccessibleResponsive(page, "Receipt");
  } finally {
    await db.storeSettings.updateMany({
      where: { key: "default" },
      data: {
        codEnabled: previousShipping?.codEnabled ?? true,
        shippingConfig: previousShipping?.shippingConfig ?? {},
      },
    });
  }
});

test("P4 Account 7 tabs, visual timeline, quick reorder, and public /rastrear OTP", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await authenticateCustomer(page, customer);

  await page.goto("/mi-cuenta");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mi cuenta");
  const accountNav = page.getByRole("navigation", { name: "Mi cuenta" });
  for (const label of [
    "Resumen",
    "Pedidos",
    "Favoritos",
    "Direcciones",
    "Beneficios y Referidos",
    "Soporte",
    "Privacidad",
  ]) {
    await expect(accountNav.getByRole("link", { name: label })).toBeVisible();
  }
  await expectAccessibleResponsive(page, "Mi Cuenta Resumen");

  // Orders list: compact timeline + quick reorder -> verify in /carrito
  await page.goto("/mi-cuenta/pedidos");
  await expect(page.getByTestId("order-timeline-compact").first()).toBeVisible();
  await expectAccessibleResponsive(page, "Mi Cuenta Pedidos");
  const reorderButton = page.getByTestId(`reorder-order-${seededOrder.id}`);
  await expect(reorderButton).toBeVisible();
  await reorderButton.click();
  await expect(page.getByText(/Agregamos 1 unidad/)).toBeVisible();
  const goToCartLink = page.getByRole("link", { name: "Ir al carrito" });
  await expect(goToCartLink).toBeVisible();
  await goToCartLink.click();
  await expect(page).toHaveURL(/\/carrito$/);
  await expect(page.getByText(seededProductA.sku)).toBeVisible();

  // Order detail: full timeline + carrier/tracking
  await page.goto(`/mi-cuenta/pedidos/${seededOrder.id}`);
  const timeline = page.getByTestId("order-timeline");
  await expect(timeline).toBeVisible();
  await expect(timeline).toContainText("Coordinadora");
  await expect(timeline).toContainText(`GUIA-P4-${runSuffix}`);
  await expectAccessibleResponsive(page, "Mi Cuenta Pedido Detalle");

  // Benefits: generate code + 1-click copy
  await page.goto("/mi-cuenta/beneficios");
  await page.getByRole("button", { name: "Generar mi código de referidos" }).click();
  await expect(page.getByRole("button", { name: /Copiar enlace/ })).toBeVisible();
  await expectAccessibleResponsive(page, "Mi Cuenta Beneficios");

  // Remaining account tabs: Favoritos, Direcciones, Soporte, Privacidad (1440px + 375px)
  for (const [route, label] of [
    ["/mi-cuenta/favoritos", "Mi Cuenta Favoritos"],
    ["/mi-cuenta/direcciones", "Mi Cuenta Direcciones"],
    ["/mi-cuenta/soporte", "Mi Cuenta Soporte"],
    ["/mi-cuenta/privacidad", "Mi Cuenta Privacidad"],
  ] as const) {
    await page.goto(route);
    await expectAccessibleResponsive(page, label);
  }

  // Public /rastrear OTP (anti-enumeration + full seeded OTP sign-in, private no-store header & sign-out)
  await page.context().clearCookies();
  await page.goto("/rastrear");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rastrea tu pedido");
  await expectAccessibleResponsive(page, "Rastrear Sin Sesion");

  await page.getByLabel("Número de pedido").fill("MNT-2026-999999");
  await page.getByLabel(/^Correo electrónico(?:\s*\*)?$/).fill("nadie@example.test");
  await page.getByRole("button", { name: "Enviar código de seguimiento" }).click();
  await expect(
    page.getByText(/Si el número de pedido y el correo coinciden con una compra activa/),
  ).toBeVisible();

  // Verify with seeded OTP on Step 2
  await page.getByLabel("Número de pedido").fill(seededOrder.orderNumber);
  await page.getByLabel(/^Correo electrónico(?:\s*\*)?$/).fill(seededOrder.guestEmail);
  await page.getByLabel("Dígito 1 de 6").fill("000000");
  await page.getByRole("button", { name: "Consultar pedido" }).click();
  await expect(page.getByText(/No pudimos validar el código/)).toBeVisible();

  await page.getByLabel("Dígito 1 de 6").fill(trackGuestCode);
  await page.getByRole("button", { name: "Consultar pedido" }).click();

  await expect(page.getByText(`Pedido ${seededOrder.orderNumber}`)).toBeVisible();
  await expect(page.getByTestId("order-timeline")).toBeVisible();

  // Verify Cache-Control: private, no-store on authenticated /rastrear reload
  const authTrackRes = await page.reload();
  expect(authTrackRes?.headers()["cache-control"] ?? "").toContain("no-store");
  expect(authTrackRes?.headers()["cache-control"] ?? "").toContain("private");
  await expectAccessibleResponsive(page, "Rastrear Autenticado");

  await page.getByTestId("order-tracking-signout").click();
  await expect(page.getByRole("button", { name: "Enviar código de seguimiento" })).toBeVisible();
  // Confirm sign-out persisted across reload
  await page.reload();
  await expect(page.getByRole("button", { name: "Enviar código de seguimiento" })).toBeVisible();
  await expect(page.getByTestId("order-timeline")).toHaveCount(0);
});

test("P4 Help FAQ search, .cms-markdown on Help/Legal, and B2B /empresas & /propuesta/[token]", async ({
  page,
}) => {
  // Help FAQ live filter + empty state
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ayuda");
  const faqInput = page.getByLabel("Filtrar preguntas frecuentes");
  await expect(faqInput).toBeVisible();
  await faqInput.fill("devolucion");
  await expect(page.getByText(/1 de \d+ pregunta frecuente/)).toBeVisible();
  await faqInput.fill("sin-coincidencia-p4-xyz");
  await expect(page.getByText(/No encontramos preguntas frecuentes/)).toBeVisible();
  await page.getByRole("button", { name: "Limpiar" }).first().click();
  await expectAccessibleResponsive(page, "Ayuda");

  // Help article & Legal index/document .cms-markdown
  await page.goto("/ayuda/comprar-y-pagar");
  await expect(page.locator("article .cms-markdown").first()).toBeVisible();
  await expectAccessibleResponsive(page, "Ayuda Articulo");

  await page.goto("/legal");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectAccessibleResponsive(page, "Legal Index");

  await page.goto("/legal/privacidad");
  await expect(page.locator("article .cms-markdown").first()).toBeVisible();
  await expectAccessibleResponsive(page, "Legal Privacidad");

  // B2B /empresas 2-column & WhatsApp
  await page.goto("/empresas");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tecnología para tu operación");
  await expect(page.getByTestId("b2b-whatsapp-link")).toBeVisible();
  await expectAccessibleResponsive(page, "Empresas");

  // B2B /propuesta/[token] masked PII + contextual WhatsApp
  await page.goto(`/propuesta/${seededProposalToken}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(seededOrgName);
  await expect(
    page.getByRole("link", { name: /Consultar con asesoría B2B por WhatsApp/ }),
  ).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(`compras-${runSuffix.toLowerCase()}@example.test`);
  expect(html).not.toContain("+573009998877");
  await expectAccessibleResponsive(page, "Propuesta");
});
