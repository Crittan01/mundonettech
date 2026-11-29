import AxeBuilder from "@axe-core/playwright";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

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
  const numericOrderCode = String(100_000 + (parseInt(runSuffix.slice(0, 5), 16) % 899_999));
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
      requestIpHash: createHmac(
        "sha256",
        Buffer.from(process.env.SECURITY_EVENT_PEPPER ?? "", "base64"),
      )
        .update("127.0.0.1", "utf8")
        .digest(),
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

test("P4 Cart 2+1 steppers, real cross-sell, and Checkout Ley 1480 retracto notice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/producto/${seededProductA.slug}`);
  await page.getByRole("button", { name: "Añadir al carrito" }).click();
  await expect(page.getByText(/Producto añadido/)).toBeVisible();

  await page.goto("/carrito");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu carrito");
  await expect(page.getByText(seededProductA.sku)).toBeVisible();

  // Cross-sell block excludes productA and allows adding productB
  const crossSell = page.getByTestId("cart-cross-sell");
  await expect(crossSell).toBeVisible();
  await expect(crossSell.getByTestId(`cart-cross-sell-card-${seededProductA.slug}`)).toHaveCount(0);

  // Increment stepper (+) to 2
  await page.getByRole("button", { name: `Aumentar cantidad de ${seededProductA.name}` }).click();
  await expect(page.getByText(/Cantidad actualizada/)).toBeVisible();
  await expect(page.getByLabel("Cantidad", { exact: true })).toHaveValue("2");

  // Add cross-sell product B if present in the top-4 newest in-stock items
  const crossSellBtnB = page.getByTestId(`cart-cross-sell-add-${seededProductB.variantId}`);
  if ((await crossSellBtnB.count()) > 0) {
    await crossSellBtnB.click();
    await expect(page.getByText(seededProductB.sku)).toBeVisible();
  }

  await expectAccessibleAndNoOverflow(page, "Cart 1440px");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Cart 375px");

  // Proceed to Checkout and inspect Step 1 -> Step 2 -> Step 3 retracto notice
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Finalizar compra" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Finalizar compra");

  await page.getByLabel("Correo electrónico").fill("p4-checkout@example.test");
  await page.getByLabel("Nombres", { exact: true }).fill("Sofía");
  await page.getByLabel("Apellidos", { exact: true }).fill("Giraldo");
  await page.getByLabel("Persona que recibe").fill("Sofía Giraldo");
  await page.getByLabel("Teléfono", { exact: true }).fill("3105550199");
  await page.getByLabel("Número de documento").fill("1020304050");
  await page.getByLabel("Departamento", { exact: true }).selectOption("11");
  await page.getByLabel("Municipio o territorio").selectOption("11001");
  await page.getByLabel("Dirección", { exact: true }).fill("Calle 100 # 15-20");

  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await expect(page.getByText(/Destino DANE:/)).toBeVisible();

  await page.getByRole("button", { name: "Continuar al paso 3" }).click();
  const retractoNotice = page.getByTestId("checkout-retracto-notice");
  await expect(retractoNotice).toBeVisible();
  await expect(retractoNotice).toContainText("5 días hábiles");
  await expect(retractoNotice).toContainText("Ley 1480 de 2011");

  await expectAccessibleAndNoOverflow(page, "Checkout Step 3 1440px");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Checkout Step 3 375px");
});

test("P4 Account tabs, visual timeline, quick reorder, and public /rastrear OTP", async ({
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
  await expectAccessibleAndNoOverflow(page, "Mi Cuenta Resumen 1440px");

  // Orders list: compact timeline + quick reorder
  await page.goto("/mi-cuenta/pedidos");
  await expect(page.getByTestId("order-timeline-compact").first()).toBeVisible();
  const reorderButton = page.getByTestId(`reorder-order-${seededOrder.id}`);
  await expect(reorderButton).toBeVisible();
  await reorderButton.click();
  await expect(page.getByText(/Agregamos 1 unidad/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Ir al carrito" })).toBeVisible();

  // Order detail: full timeline + carrier/tracking
  await page.goto(`/mi-cuenta/pedidos/${seededOrder.id}`);
  const timeline = page.getByTestId("order-timeline");
  await expect(timeline).toBeVisible();
  await expect(timeline).toContainText("Coordinadora");
  await expect(timeline).toContainText(`GUIA-P4-${runSuffix}`);
  await expectAccessibleAndNoOverflow(page, "Mi Cuenta Pedido Detalle 1440px");

  // Benefits: generate code + 1-click copy
  await page.goto("/mi-cuenta/beneficios");
  await page.getByRole("button", { name: "Generar mi código de referidos" }).click();
  await expect(page.getByRole("button", { name: /Copiar enlace/ })).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Mi Cuenta Beneficios 1440px");

  // Public /rastrear OTP (anti-enumeration + full seeded OTP sign-in & sign-out)
  await page.context().clearCookies();
  await page.goto("/rastrear");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rastrea tu pedido");

  await page.getByLabel("Número de pedido", { exact: true }).fill("MNT-2026-999999");
  await page.getByLabel("Correo electrónico", { exact: true }).fill("nadie@example.test");
  await page.getByRole("button", { name: "Enviar código de seguimiento" }).click();
  await expect(
    page.getByText(/Si el número de pedido y el correo coinciden con una compra activa/),
  ).toBeVisible();

  // Verify with seeded OTP on Step 2
  await page.getByLabel("Número de pedido", { exact: true }).fill(seededOrder.orderNumber);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(seededOrder.guestEmail);
  await page.getByLabel("Código de seis dígitos").fill("000000");
  await page.getByRole("button", { name: "Consultar pedido" }).click();
  await expect(page.getByText(/No pudimos validar el código/)).toBeVisible();

  await page.getByLabel("Código de seis dígitos").fill(trackGuestCode);
  await page.getByRole("button", { name: "Consultar pedido" }).click();

  await expect(page.getByText(`Pedido ${seededOrder.orderNumber}`)).toBeVisible();
  await expect(page.getByTestId("order-timeline")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Rastrear Autenticado 1440px");

  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Rastrear Autenticado 375px");

  await page.getByTestId("order-tracking-signout").click();
  await expect(page.getByRole("button", { name: "Enviar código de seguimiento" })).toBeVisible();
});

test("P4 Help FAQ search, .cms-markdown on Help/Legal, and B2B /empresas & /propuesta/[token]", async ({
  page,
}) => {
  // Help FAQ live filter
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ayuda");
  const faqInput = page.getByLabel("Filtrar preguntas frecuentes");
  await expect(faqInput).toBeVisible();
  await faqInput.fill("devolucion");
  await expect(page.getByText(/1 de \d+ pregunta frecuente/)).toBeVisible();
  await page.getByRole("button", { name: "Limpiar" }).click();
  await expectAccessibleAndNoOverflow(page, "Ayuda 1440px");

  // Help article & Legal document .cms-markdown
  await page.goto("/ayuda/comprar-y-pagar");
  await expect(page.locator("article .cms-markdown").first()).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Ayuda Articulo 1440px");

  await page.goto("/legal/privacidad");
  await expect(page.locator("article .cms-markdown").first()).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Legal Privacidad 1440px");

  // B2B /empresas 2-column & WhatsApp
  await page.goto("/empresas");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tecnología para tu operación");
  await expect(page.getByTestId("b2b-whatsapp-link")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Empresas 1440px");

  // B2B /propuesta/[token] masked PII + contextual WhatsApp
  await page.goto(`/propuesta/${seededProposalToken}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(seededOrgName);
  await expect(
    page.getByRole("link", { name: /Consultar con asesoría B2B por WhatsApp/ }),
  ).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(`compras-${runSuffix.toLowerCase()}@example.test`);
  await expectAccessibleAndNoOverflow(page, "Propuesta 1440px");

  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Propuesta 375px");
});
