import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import {
  createDatabaseClient,
  PostSaleAdminService,
  PostSaleService,
} from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
const exactUnitCents = 123_456_789n;

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let customer: { id: string; email: string };
let fixtureSequence = 0;

interface DeliveredOrderFixture {
  orderId: string;
  orderNumber: string;
  orderItemId: string;
  shipmentItemId: string;
  serializedUnitId: string | null;
  productSlug: string;
}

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

function audit() {
  return {
    actorAdminUserId: adminProfile.id,
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: null,
    requestId: randomUUID(),
  };
}

async function createDeliveredOrder(trackSerial: boolean): Promise<DeliveredOrderFixture> {
  const variant = await db.productVariant.findFirstOrThrow({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      product: {
        status: "ACTIVE",
        deletedAt: null,
        trackSerial,
        ...(trackSerial ? { warrantyMonths: { gt: 0 } } : {}),
      },
    },
    include: { product: true },
    orderBy: { createdAt: "asc" },
  });
  const sequence = ++fixtureSequence;
  const orderNumber = `U3-${runSuffix}-${sequence}`;
  const order = await db.order.create({
    data: {
      orderNumber,
      customerId: customer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Cliente U3",
      phoneE164Snapshot: "+573001234567",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      subtotalCents: exactUnitCents,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: exactUnitCents,
      confirmedAt: new Date(),
    },
  });
  const item = await db.orderItem.create({
    data: {
      orderId: order.id,
      variantId: variant.id,
      quantity: 1,
      titleSnapshot: variant.product.name,
      productSlugSnapshot: variant.product.slug,
      skuSnapshot: variant.sku,
      unitPriceCents: exactUnitCents,
      unitCostWacCents: variant.costCents,
      discountCents: 0n,
      lineTotalCents: exactUnitCents,
      taxCents: 0n,
    },
  });
  const location = await db.stockLocation.create({
    data: {
      code: `U3-${runSuffix}-${sequence}`,
      name: `Bodega U3 ${sequence}`,
      type: "LOCAL_MAIN",
    },
  });
  const shipment = await db.shipment.create({
    data: {
      orderId: order.id,
      originLocationId: location.id,
      kind: "DELIVERY",
      promisedAt: new Date(Date.now() + 86_400_000),
    },
  });
  const shipmentItem = await db.shipmentItem.create({
    data: {
      shipmentId: shipment.id,
      orderItemId: item.id,
      quantity: 1,
      declaredValueCents: exactUnitCents,
    },
  });
  const serializedUnit = trackSerial
    ? await db.serializedUnit.create({
        data: {
          variantId: variant.id,
          locationId: location.id,
          orderId: order.id,
          shipmentId: shipment.id,
          serial: `U3-SERIAL-${runSuffix}-${sequence}`,
          status: "SOLD",
          soldAt: new Date(),
        },
      })
    : null;
  await db.shipment.update({
    where: { id: shipment.id },
    data: { status: "READY", readyAt: new Date() },
  });
  await db.shipment.update({
    where: { id: shipment.id },
    data: { status: "SHIPPED", shippedAt: new Date() },
  });
  await db.shipment.update({
    where: { id: shipment.id },
    data: { status: "DELIVERED", deliveredAt: new Date() },
  });
  return {
    orderId: order.id,
    orderNumber,
    orderItemId: item.id,
    shipmentItemId: shipmentItem.id,
    serializedUnitId: serializedUnit?.id ?? null,
    productSlug: variant.product.slug,
  };
}

async function createReturn(fixture: DeliveredOrderFixture) {
  return new PostSaleService(db).requestReturn(
    { kind: "CUSTOMER", customerId: customer.id },
    {
      orderId: fixture.orderId,
      kind: "REFUND",
      reason: "Solicito retracto dentro de los cinco días hábiles para esta unidad.",
      idempotencyKey: `u3-return-${runSuffix}-${randomUUID()}`,
      items: [
        {
          shipmentItemId: fixture.shipmentItemId,
          quantity: 1,
          serializedUnitIds: [],
        },
      ],
    },
  );
}

async function createWarranty(fixture: DeliveredOrderFixture, approved: boolean) {
  if (!fixture.serializedUnitId) throw new Error("A serialized warranty fixture is required.");
  const created = await new PostSaleService(db).requestWarranty(
    { kind: "CUSTOMER", customerId: customer.id },
    {
      orderId: fixture.orderId,
      serializedUnitId: fixture.serializedUnitId,
      issueDescription: "El equipo presenta una falla técnica reproducible durante su uso normal.",
      remedy: "REPAIR",
      idempotencyKey: `u3-warranty-${runSuffix}-${randomUUID()}`,
    },
  );
  if (approved) {
    await new PostSaleAdminService(db).transitionWarranty({
      warrantyClaimId: created.id,
      transition: "APPROVE",
      expectedVersion: 0,
      note: "Garantía aprobada tras verificar la falla técnica.",
      audit: audit(),
    });
  }
  return created;
}

async function createTicket(fixture: DeliveredOrderFixture) {
  return new PostSaleService(db).createSupportTicket(
    { kind: "CUSTOMER", customerId: customer.id },
    {
      orderId: fixture.orderId,
      kind: "CLAIM",
      subject: `Seguimiento U3 ${runSuffix} ${fixtureSequence}`,
      message: "Solicito confirmación escrita del estado de mi caso de posventa.",
      idempotencyKey: `u3-ticket-${runSuffix}-${randomUUID()}`,
    },
  );
}

async function createReview(fixture: DeliveredOrderFixture, title: string) {
  return new PostSaleService(db).createReview(
    { kind: "CUSTOMER", customerId: customer.id },
    {
      orderId: fixture.orderId,
      orderItemId: fixture.orderItemId,
      rating: 5,
      title,
      body: "La entrega fue oportuna y el producto coincide exactamente con la compra realizada.",
      authorDisplayName: "Cliente U3",
      idempotencyKey: `u3-review-${runSuffix}-${randomUUID()}`,
    },
  );
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  const createdAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u3-admin-${runSuffix.toLowerCase()}@example.test`,
      displayName: "Administrador U3",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = {
    id: createdAdmin.id,
    authUserId: createdAdmin.authUserId,
    email: createdAdmin.email,
  };
  customer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `u3-customer-${runSuffix.toLowerCase()}@example.test`,
      givenName: "Cliente",
      familyName: "U3",
      status: "ACTIVE",
    },
  });
});

test.afterAll(async () => {
  if (!db) return;
  try {
    await db.review.updateMany({
      where: { idempotencyKey: { startsWith: `u3-review-${runSuffix}-` } },
      data: {
        status: "REJECTED",
        featured: false,
        moderationNote: "Cierre de datos temporales U3 después de las verificaciones.",
        moderatedByAdminUserId: adminProfile.id,
        moderatedAt: new Date(),
      },
    });
  } finally {
    await db.$disconnect();
  }
});

test("U3 post-sale tabs block invalid notes and persist exact real transitions", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const returnFixture = await createDeliveredOrder(false);
  const returnRequest = await createReturn(returnFixture);
  const ticket = await createTicket(returnFixture);
  const warrantyFixture = await createDeliveredOrder(true);
  const warranty = await createWarranty(warrantyFixture, true);
  await authenticateAdmin(page);

  await page.goto(`/admin/retractos?q=${returnFixture.orderNumber}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Retractos y cambios");
  await page.getByTestId(`return-manage-${returnRequest.id}`).click();
  const returnDrawer = page.getByTestId("postsale-case-drawer");
  const returnForm = returnDrawer.locator(`form:has(#return-note-${returnRequest.id})`);
  const returnNote = returnDrawer.locator(`#return-note-${returnRequest.id}`);
  await returnNote.fill("Retracto aprobado dentro de la ventana legal.");
  await expect(returnNote).toHaveValue("Retracto aprobado dentro de la ventana legal.");

  await returnForm.getByRole("button", { name: "Aplicar transición", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aprobar devolución" }).click();
  await expect
    .poll(
      async () =>
        (await db.returnRequest.findUniqueOrThrow({ where: { id: returnRequest.id } })).status,
    )
    .toBe("AWAITING_RETURN");
  const approvedReturn = await db.returnRequest.findUniqueOrThrow({
    where: { id: returnRequest.id },
    include: { refund: true },
  });
  expect(approvedReturn.resolutionNote).toBe("Retracto aprobado dentro de la ventana legal.");
  expect(approvedReturn.refund).toMatchObject({
    status: "REQUESTED",
    subtotalCents: exactUnitCents,
    taxCents: 0n,
    shippingCents: 0n,
    totalCents: exactUnitCents,
  });
  expect(
    await db.adminActionLog.count({
      where: {
        targetType: "ReturnRequest",
        targetId: returnRequest.id,
        action: "RETURN_REQUEST_APPROVE",
      },
    }),
  ).toBe(1);

  await returnForm.locator('select[name="transition"]').selectOption("CANCEL");
  await returnNote.fill("Cancelación de limpieza con reverso atómico del reembolso.");
  await returnForm.getByRole("button", { name: "Aplicar transición", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar solicitud" }).click();
  await expect
    .poll(
      async () =>
        (await db.returnRequest.findUniqueOrThrow({ where: { id: returnRequest.id } })).status,
    )
    .toBe("CANCELLED");
  expect(
    (await db.orderRefund.findUniqueOrThrow({ where: { id: approvedReturn.refund!.id } })).status,
  ).toBe("CANCELLED");

  await page.goto(`/admin/soporte?q=${returnFixture.orderNumber}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Soporte y PQR");
  await page.getByTestId(`ticket-manage-${ticket.id}`).click();
  const ticketDrawer = page.getByTestId("postsale-case-drawer");
  const reply = ticketDrawer.locator(`#admin-reply-${ticket.id}`);
  const replyForm = ticketDrawer.locator(`form:has(#admin-reply-${ticket.id})`);
  await reply.fill("x");
  await expect(reply).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(`#admin-reply-${ticket.id}-error`)).toContainText(
    "al menos 2 caracteres",
  );
  await expect(replyForm.getByRole("button", { name: "Responder con MFA" })).toBeDisabled();
  await replyForm.evaluate((element) => (element as HTMLFormElement).requestSubmit());
  expect(await db.supportTicketMessage.count({ where: { ticketId: ticket.id } })).toBe(1);
  const replyBody = "Ya validamos tu caso y dejamos la resolución registrada.";
  await reply.fill(replyBody);
  await expect(page.locator(`#admin-reply-${ticket.id}-count`)).toHaveText(
    `${replyBody.length} de 5000 caracteres`,
  );
  await replyForm.locator('select[name="status"]').selectOption("RESOLVED");
  await replyForm.getByRole("button", { name: "Responder con MFA" }).click();
  await expect
    .poll(
      async () => (await db.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).status,
    )
    .toBe("RESOLVED");
  expect(
    await db.supportTicketMessage.count({ where: { ticketId: ticket.id, body: replyBody } }),
  ).toBe(1);
  await page.getByRole("button", { name: "Cerrar PQR resuelta", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cerrar PQR definitivamente" })
    .click();
  await expect
    .poll(
      async () => (await db.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).status,
    )
    .toBe("CLOSED");

  await page.goto(`/admin/posventa?q=${warrantyFixture.orderNumber}&tipo=WARRANTIES`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page).toHaveURL(new RegExp(`/admin/garantias\\?q=${warrantyFixture.orderNumber}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Garantías por serial");
  await page.getByTestId(`warranty-manage-${warranty.id}`).click();
  const warrantyDrawer = page.getByTestId("postsale-case-drawer");
  const warrantyNote = warrantyDrawer.locator(`#warranty-note-${warranty.id}`);
  const warrantyForm = warrantyDrawer.locator(`form:has(#warranty-note-${warranty.id})`);
  await warrantyForm.getByRole("button", { name: "Aplicar transición" }).click();
  await expect(warrantyNote).toHaveAttribute("aria-invalid", "true");
  await expect(warrantyNote).toBeFocused();
  await expect(page.locator(`#warranty-note-${warranty.id}-error`)).toContainText(
    "al menos 10 caracteres",
  );
  await warrantyNote.fill("          ");
  await expect(warrantyNote).toHaveAttribute("aria-invalid", "true");
  await expect(warrantyForm.getByRole("button", { name: "Aplicar transición" })).toBeDisabled();
  await warrantyForm.evaluate((element) => (element as HTMLFormElement).requestSubmit());
  expect((await db.warrantyClaim.findUniqueOrThrow({ where: { id: warranty.id } })).status).toBe(
    "APPROVED",
  );
  await warrantyNote.fill("corta");
  await expect(warrantyNote).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(`#warranty-note-${warranty.id}-error`)).toContainText(
    "al menos 10 caracteres",
  );
  await expect(warrantyForm.getByRole("button", { name: "Aplicar transición" })).toBeDisabled();
  await warrantyForm.evaluate((element) => (element as HTMLFormElement).requestSubmit());
  expect((await db.warrantyClaim.findUniqueOrThrow({ where: { id: warranty.id } })).status).toBe(
    "APPROVED",
  );
  const resolution = "Reparación completada y verificada con el serial de la unidad.";
  await warrantyNote.fill(resolution);
  await expect(page.locator(`#warranty-note-${warranty.id}-count`)).toHaveText(
    `${resolution.length} de 500 caracteres`,
  );
  await warrantyForm.getByRole("button", { name: "Aplicar transición" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Resolver y cerrar garantía" })
    .click();
  await expect
    .poll(
      async () => (await db.warrantyClaim.findUniqueOrThrow({ where: { id: warranty.id } })).status,
    )
    .toBe("RESOLVED");
  expect(
    (await db.warrantyClaim.findUniqueOrThrow({ where: { id: warranty.id } })).resolutionNote,
  ).toBe(resolution);
});

test("U3 review moderation validates without mutation and publishes verified content", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const fixture = await createDeliveredOrder(false);
  const title = `Reseña U3 ${runSuffix} ${fixtureSequence}`;
  const review = await createReview(fixture, title);
  await authenticateAdmin(page);
  await page.goto(`/admin/resenas?q=${encodeURIComponent(title)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByTestId(`review-moderate-${review.id}`).click();
  const card = page.getByTestId("review-moderation-drawer");
  const note = card.locator(`#review-note-${review.id}`);
  const form = card.locator(`form:has(#review-note-${review.id})`);
  const submit = form.getByRole("button", { name: "Aplicar decisión" });
  await expect(submit).toBeEnabled();
  await card.locator('select[name="status"]').selectOption("REJECTED");
  await note.fill("corta");
  await expect(note).toHaveAttribute("aria-invalid", "true");
  await expect(card.locator(`#review-note-${review.id}-error`)).toContainText(
    "al menos 10 caracteres",
  );
  await expect(form.getByRole("button", { name: "Aplicar decisión" })).toBeDisabled();
  await form.evaluate((element) => (element as HTMLFormElement).requestSubmit());
  expect(await db.review.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({
    status: "PENDING",
    moderationNote: null,
  });
  expect(
    await db.adminActionLog.count({
      where: { targetType: "Review", targetId: review.id, action: "REVIEW_REJECTED" },
    }),
  ).toBe(0);

  const moderationNote = "Compra entregada y contenido verificado para publicación.";
  await card.locator('select[name="status"]').selectOption("PUBLISHED");
  await note.fill(moderationNote);
  await expect(card.locator(`#review-note-${review.id}-count`)).toHaveText(
    `${moderationNote.length} de 500 caracteres`,
  );
  await card.getByLabel("Destacar en la sección de reseñas del Home").check();
  await form.getByRole("button", { name: "Aplicar decisión" }).click();
  await expect
    .poll(async () => (await db.review.findUniqueOrThrow({ where: { id: review.id } })).status)
    .toBe("PUBLISHED");
  expect(await db.review.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({
    status: "PUBLISHED",
    featured: true,
    moderationNote,
    moderatedByAdminUserId: adminProfile.id,
  });
  expect(
    await db.adminActionLog.count({
      where: { targetType: "Review", targetId: review.id, action: "REVIEW_PUBLISHED" },
    }),
  ).toBe(1);

  await page.goto(`/producto/${fixture.productSlug}#resenas`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#resenas").getByRole("heading", { name: title })).toBeVisible();

  await page.goto(`/admin/resenas?q=${encodeURIComponent(title)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByTestId(`review-moderate-${review.id}`).click();
  const cleanupCard = page.getByTestId("review-moderation-drawer");
  await cleanupCard.getByRole("button", { name: "Quitar de destacadas (MFA)" }).click();
  await expect(cleanupCard.getByRole("button", { name: "Destacar en Home (MFA)" })).toBeVisible();
  await expect
    .poll(async () => (await db.review.findUniqueOrThrow({ where: { id: review.id } })).featured)
    .toBe(false);
  const cleanupSubmit = cleanupCard.getByRole("button", { name: "Aplicar decisión" });
  await expect(cleanupSubmit).toBeEnabled();
  const cleanupStatus = cleanupCard.locator('select[name="status"]');
  await cleanupStatus.selectOption("REJECTED");
  await expect(cleanupStatus).toHaveValue("REJECTED");
  await cleanupCard
    .locator(`#review-note-${review.id}`)
    .fill("Retiro la reseña de prueba después de verificar su publicación real.");
  await cleanupSubmit.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Rechazar reseña" }).click();
  await expect
    .poll(async () => (await db.review.findUniqueOrThrow({ where: { id: review.id } })).status)
    .toBe("REJECTED");
  expect((await db.review.findUniqueOrThrow({ where: { id: review.id } })).featured).toBe(false);
});

test("U3 post-sale and review interfaces pass axe and fit 375px and 1440px", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  const returnFixture = await createDeliveredOrder(false);
  await createReturn(returnFixture);
  await createTicket(returnFixture);
  await createReview(returnFixture, `Reseña visual U3 ${runSuffix} ${fixtureSequence}`);
  const warrantyFixture = await createDeliveredOrder(true);
  await createWarranty(warrantyFixture, false);
  await authenticateAdmin(page);

  const queues = [
    { label: "Retractos", path: `/admin/retractos?q=${runSuffix}` },
    { label: "Garantías", path: `/admin/garantias?q=${runSuffix}` },
    { label: "Soporte", path: `/admin/soporte?q=${runSuffix}` },
  ] as const;
  for (const queue of queues) {
    await page.goto(queue.path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1").first()).toBeVisible();
    for (const viewport of [
      { width: 375, height: 812, label: "375px" },
      { width: 1440, height: 900, label: "1440px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
      await expectAccessibleAndNoOverflow(page, `${queue.label} ${viewport.label}`);
      await capture(
        page,
        testInfo,
        `admin-posventa-${queue.label.toLowerCase()}-${viewport.label}`,
      );
    }
  }

  await page.goto(`/admin/resenas?q=${encodeURIComponent(`Reseña visual U3 ${runSuffix}`)}`, {
    waitUntil: "domcontentloaded",
  });
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.locator("#admin-content")).not.toContainText(/centavos|\bbps\b/i);
    await expectAccessibleAndNoOverflow(page, `Reseñas ${viewport.label}`);
    await capture(page, testInfo, `admin-resenas-${viewport.label}`);
  }
});
