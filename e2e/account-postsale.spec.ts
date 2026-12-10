import AxeBuilder from "@axe-core/playwright";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import { createPublishedReviewFixtures } from "../tests/helpers/public-review-fixture.mjs";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toUpperCase();
const guestCode = "654321";
let db: ReturnType<typeof createDatabaseClient>;
let customer: { id: string; authUserId: string; email: string };
let erasableCustomer: { id: string; authUserId: string; email: string };
let admin: { id: string; authUserId: string; email: string };
let fulfillmentAdmin: { id: string; authUserId: string; email: string };
let cmsAdmin: { id: string; authUserId: string; email: string };
let order: {
  id: string;
  orderNumber: string;
  token: string;
  shipmentItemId: string;
  orderItemId: string;
  productSlug: string;
};
let erasableOrderToken: string;

function secret(): Buffer {
  const value = process.env.SESSION_TIMEOUT_SECRET;
  if (!value) throw new Error("SESSION_TIMEOUT_SECRET is required for authenticated E2E.");
  return Buffer.from(value, "base64");
}

async function authenticate(
  page: Page,
  profile: { authUserId: string; email: string },
  kind: "admin" | "customer",
) {
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
    mfaAgeSeconds: 30,
  });
  const activity = createTimeoutToken({
    kind,
    subject: profile.authUserId,
    secret: secret(),
    idleSeconds: kind === "admin" ? 1800 : 2_592_000,
    absoluteSeconds: kind === "admin" ? 43_200 : 2_592_000,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: `__Host-${kind}_activity`,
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
      name: `${kind}_activity`,
      value: activity,
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "sb-127-auth-token",
      value: encodeSupabaseFixtureCookie(session),
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function expectAccessible(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations).toEqual([]);
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 8 });
  const createdCustomer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `account-${randomUUID()}@example.test`,
      status: "ACTIVE",
      givenName: "Cuenta",
      familyName: "E2E",
    },
  });
  customer = {
    id: createdCustomer.id,
    authUserId: createdCustomer.authUserId!,
    email: createdCustomer.email,
  };
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `postsale-admin-${randomUUID()}@example.test`,
      displayName: "Administrador posventa E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  fulfillmentAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `postsale-fulfillment-${randomUUID()}@example.test`,
      displayName: "Alistamiento posventa E2E",
      role: "FULFILLMENT",
      status: "ACTIVE",
    },
  });
  cmsAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `postsale-cms-${randomUUID()}@example.test`,
      displayName: "Editor CMS posventa E2E",
      role: "CMS_EDITOR",
      status: "ACTIVE",
    },
  });
  const createdErasable = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `erase-e2e-${randomUUID()}@example.test`,
      status: "ACTIVE",
      givenName: "Cliente",
      familyName: "Anonimizable",
    },
  });
  erasableCustomer = {
    id: createdErasable.id,
    authUserId: createdErasable.authUserId!,
    email: createdErasable.email,
  };
  erasableOrderToken = randomBytes(32).toString("base64url");
  const erasableOrder = await db.order.create({
    data: {
      orderNumber: `E2E-ERASE-${runSuffix}`,
      customerId: erasableCustomer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "CLICK_COLLECT",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: erasableCustomer.email,
      recipientNameSnapshot: "Cliente Anonimizable",
      phoneE164Snapshot: "+573001234567",
      subtotalCents: 50_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 50_000_000n,
      confirmedAt: new Date(),
    },
  });
  await db.orderReceipt.create({
    data: {
      orderId: erasableOrder.id,
      receiptNumber: `R-E2E-ERASE-${runSuffix}`,
      accessTokenHash: createHash("sha256").update(erasableOrderToken).digest(),
      taxRegime: "NO_RESPONSABLE_IVA",
      currency: "COP",
      subtotalCents: 50_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 50_000_000n,
      contentHash: randomBytes(32),
    },
  });
  const variant = await db.productVariant.findFirstOrThrow({
    where: { sku: "LENOVO-X1C-G12-U7-16-512", deletedAt: null },
    include: { product: true },
  });
  const reviewCreatedAt = Date.now();
  await createPublishedReviewFixtures(db, {
    customerId: erasableCustomer.id,
    moderatedByAdminUserId: admin.id,
    productSlug: variant.product.slug,
    reviews: Array.from({ length: 11 }, (_, index) => ({
      authorDisplayName: `Nombre privado ${runSuffix}`,
      title: `Reseña privada ${runSuffix} ${index + 1}`,
      createdAt: new Date(reviewCreatedAt - index * 1_000),
    })),
  });
  const location = await db.stockLocation.create({
    data: {
      code: `E2E-POSTSALE-${runSuffix}`,
      name: "Punto posventa E2E",
      type: "CLICK_COLLECT",
      addressLine1: "Calle 93 # 13-24",
      departmentCode: "11",
      municipalityCode: "11001",
    },
  });
  const orderId = randomUUID();
  const orderNumber = `E2E-PS-${runSuffix}`;
  const token = randomBytes(32).toString("base64url");
  const createdOrder = await db.order.create({
    data: {
      id: orderId,
      orderNumber,
      customerId: customer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Cuenta E2E",
      phoneE164Snapshot: "+573001234567",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      subtotalCents: 100_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 100_000_000n,
      confirmedAt: new Date(),
    },
  });
  const item = await db.orderItem.create({
    data: {
      orderId,
      variantId: variant.id,
      quantity: 1,
      titleSnapshot: variant.product.name,
      productSlugSnapshot: variant.product.slug,
      skuSnapshot: variant.sku,
      unitPriceCents: 100_000_000n,
      unitCostWacCents: 90_000_000n,
      discountCents: 0n,
      lineTotalCents: 100_000_000n,
      taxCents: 0n,
    },
  });
  await db.orderReceipt.create({
    data: {
      orderId,
      receiptNumber: `R-${orderNumber}`,
      accessTokenHash: createHash("sha256").update(token).digest(),
      taxRegime: "NO_RESPONSABLE_IVA",
      currency: "COP",
      subtotalCents: 100_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 100_000_000n,
      contentHash: randomBytes(32),
    },
  });
  const shipment = await db.shipment.create({
    data: {
      orderId,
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
      declaredValueCents: 100_000_000n,
    },
  });
  await db.serializedUnit.create({
    data: {
      variantId: variant.id,
      locationId: location.id,
      orderId,
      shipmentId: shipment.id,
      serial: `E2E-POSTSALE-SERIAL-${runSuffix}`,
      status: "SOLD",
      soldAt: new Date(),
    },
  });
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
  order = {
    id: createdOrder.id,
    orderNumber: createdOrder.orderNumber,
    token,
    shipmentItemId: shipmentItem.id,
    orderItemId: item.id,
    productSlug: variant.product.slug,
  };
  const challengeId = randomUUID();
  await db.guestOrderChallenge.create({
    data: {
      id: challengeId,
      orderId,
      idempotencyKey: `e2e-guest-${runSuffix}`,
      codeHash: createHmac("sha256", secret())
        .update(`guest-order-access:v1:${challengeId}:${orderId}:${guestCode}`)
        .digest(),
      requestIpHash: createHmac(
        "sha256",
        Buffer.from(process.env.SECURITY_EVENT_PEPPER ?? "", "base64"),
      )
        .update("127.0.0.1", "utf8")
        .digest(),
      status: "SENT",
      lastSentAt: new Date(),
      providerMessageId: `msg_e2e_${runSuffix}`,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
});

test.afterAll(async () => {
  await db.$disconnect();
});

test("customer manages profile, DANE addresses and full post-sale from the standalone server", async ({
  page,
}) => {
  await authenticate(page, customer, "customer");
  await page.goto("/mi-cuenta");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mi cuenta");
  await page.getByLabel("Nombres").fill("Cuenta Actualizada");
  await page.getByLabel(/^Teléfono/).fill("+573001234567");
  await page.getByLabel("Tipo de documento").selectOption("NIT");
  const profileDocument = page.getByLabel("Número de documento");
  await profileDocument.fill("800197268-0");
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(profileDocument).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#documentNumber-error")).toContainText("esperado es 4");
  expect(
    (await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).documentNumber,
  ).toBeNull();
  await profileDocument.fill("800197268");
  await profileDocument.blur();
  await expect(profileDocument).toHaveValue("800197268-4");
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Perfil y preferencias" })).toBeVisible();
  expect(await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({
    documentType: "31",
    documentNumber: "800197268-4",
  });

  await page.goto("/mi-cuenta/direcciones");
  await page.getByLabel("Nombre de la dirección").fill("Casa E2E");
  await page.getByLabel("Persona que recibe").fill("Cuenta Actualizada E2E");
  await page.getByLabel(/^Teléfono/).fill("+573001234567");
  await page.getByLabel("Dirección principal").fill("Carrera 7 # 71-21");
  await page.getByRole("button", { name: "Agregar dirección" }).click();
  await expect(page.getByRole("status")).toContainText("Dirección creada y validada con DANE");
  await expect(page.getByText("Casa E2E", { exact: false })).toBeVisible();

  await page.goto("/mi-cuenta/pedidos");
  await page.getByRole("link", { name: new RegExp(order.orderNumber) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(order.orderNumber);
  await page.getByLabel(/^Cantidad(?:\s*\*)?$/).fill("1");
  await page.getByRole("checkbox").first().check();
  await page
    .getByLabel("Motivo detallado")
    .fill("Solicito retracto de la única unidad dentro de los cinco días hábiles.");
  await page.getByRole("button", { name: "Radicar solicitud de posventa" }).click();
  await expect(page.getByText("Retracto · Solicitud recibida")).toBeVisible();

  await page.getByLabel("Nombre público").fill("Cliente E2E");
  await page.getByLabel(/^Título(?:\s*\*)?$/).fill("Compra verificada E2E");
  await page
    .getByLabel("Experiencia verificada")
    .fill("La entrega fue oportuna y el producto coincide con la compra realizada.");
  await page.getByRole("button", { name: "Enviar reseña a moderación" }).click();
  await expect(page.getByText(/Compra verificada E2E.*Pendiente/)).toBeVisible();

  await page.getByLabel("Asunto").fill("Solicito seguimiento de posventa E2E");
  await page
    .getByLabel("Describe tu solicitud")
    .fill("Quiero recibir confirmación escrita del estado de mi devolución y garantía.");
  await page.getByRole("button", { name: "Radicar PQR con constancia" }).click();
  await expect(
    page.getByText("Solicito seguimiento de posventa E2E", { exact: false }),
  ).toBeVisible();
  await expectAccessible(page);
});

test("guest requires OTP, binds the session and can create a PQR without account cookies", async ({
  page,
}) => {
  await page.goto(`/pedido/${order.token}`);
  await expect(page.getByRole("heading", { name: "Acceso seguro a tu pedido" })).toBeVisible();
  await expect(page.getByText(order.orderNumber)).toHaveCount(0);
  await page.locator('input[name="idempotencyKey"]').evaluate((input, value) => {
    (input as HTMLInputElement).value = value;
  }, `e2e-guest-${runSuffix}`);
  await page.getByRole("button", { name: "Enviar código de acceso" }).click();
  await expect(page.getByLabel("Dígito 1 de 6", { exact: true })).toBeEnabled();
  await page.getByLabel("Dígito 1 de 6", { exact: true }).fill("000000");
  await page.getByRole("button", { name: "Acceder a posventa" }).click();
  await expect(page.locator('p[role="alert"]')).toContainText("El código no es válido o expiró");
  await page.getByLabel("Dígito 1 de 6", { exact: true }).fill(guestCode);
  await page.getByRole("button", { name: "Acceder a posventa" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(order.orderNumber);
  await expect(page.getByText("Solicitud recibida").first()).toBeVisible();
  await page.getByLabel("Asunto").fill("PQR invitado E2E");
  await page
    .getByLabel("Describe tu solicitud")
    .fill("Necesito consultar el estado de mi devolución como invitado verificado.");
  await page.getByRole("button", { name: "Radicar PQR con constancia" }).click();
  await expect(page.getByText("PQR invitado E2E", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar acceso de invitado" }).click();
  await expect(page.getByRole("heading", { name: "Acceso seguro a tu pedido" })).toBeVisible();
});

test("admin moderates RMA, reviews and support with recent MFA and publishes only verified content", async ({
  page,
}) => {
  await authenticate(page, admin, "admin");
  await page.goto("/admin/retractos");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Retractos y cambios");
  await page.locator("tbody tr").first().getByRole("button", { name: "Gestionar" }).click();
  const returnDrawer = page.getByTestId("postsale-case-drawer");
  const transitionSelect = returnDrawer.locator('select[id^="return-transition-"]').first();
  const htmlId = (await transitionSelect.getAttribute("id"))!;
  const rmaId = htmlId.replace("return-transition-", "");
  const returnForm = returnDrawer.locator(`form:has(#${htmlId})`);
  await transitionSelect.selectOption("APPROVE");
  await returnDrawer
    .locator(`#return-note-${rmaId}`)
    .fill("Retracto aprobado dentro de la ventana legal.");
  await returnForm.getByRole("button", { name: "Aplicar transición" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aprobar devolución" }).click();
  await expect(returnDrawer.getByText("Esperando devolución").first()).toBeVisible();
  await transitionSelect.selectOption("RECEIVE");
  await returnDrawer.locator(`#return-note-${rmaId}`).fill("Unidad recibida y serial verificado.");
  await returnForm.getByRole("button", { name: "Aplicar transición" }).click();
  await expect(returnDrawer.getByText("Recibida en bodega").first()).toBeVisible();

  await page.goto("/admin/resenas");
  const reviewRow = page.locator("tbody tr").filter({ hasText: "Compra verificada E2E" });
  await reviewRow.getByRole("button", { name: "Moderar" }).click();
  const reviewDrawer = page.getByTestId("review-moderation-drawer");
  await reviewDrawer.getByLabel("Decisión con MFA").selectOption("PUBLISHED");
  await reviewDrawer
    .getByLabel("Nota de moderación")
    .fill("Reseña real y apropiada para publicación.");
  await reviewDrawer.getByRole("button", { name: "Aplicar decisión" }).click();
  await expect(reviewDrawer).toContainText("Publicada");
  await page.goto(`/producto/${order.productSlug}#resenas`);
  await expect(page.getByRole("heading", { name: "Compra verificada E2E" })).toBeVisible();
  const publicReviewCard = page
    .locator("#resenas article")
    .filter({ hasText: "Compra verificada E2E" });
  await expect(publicReviewCard.getByText("5/5", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.goto(`/producto/${order.productSlug}?reviewCursor=not-a-valid-uuid#resenas`);
  await expect(page.getByRole("heading", { name: "Compra verificada E2E" })).toBeVisible();
  await page.goto(`/producto/${order.productSlug}?reviewCursor=${randomUUID()}#resenas`);
  await expect(page.getByRole("heading", { name: "Compra verificada E2E" })).toBeVisible();

  await authenticate(page, fulfillmentAdmin, "admin");
  await page.goto("/admin/retractos");
  await expect(page.getByText("Vista de solo lectura para tu rol actual.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aplicar transición" })).toHaveCount(0);
  await expectAccessible(page);
  await page.goto("/admin/resenas");
  await expect(page.getByText("Vista de solo lectura para tu rol actual.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aplicar decisión" })).toHaveCount(0);

  await authenticate(page, cmsAdmin, "admin");
  await page.goto("/admin/retractos");
  await expect(page).toHaveURL(/\/admin\/login\?.*reason=security/);
  await authenticate(page, cmsAdmin, "admin");
  await page.goto("/admin/resenas");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reseñas verificadas");
});

test("customer account validates bad cursors and anonymizes irreversibly with clean session sign-out", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const review = await db.review.findFirstOrThrow({
    where: { requesterCustomerId: erasableCustomer.id },
    select: { product: { select: { slug: true } } },
  });
  const productPath = `/producto/${review.product.slug}`;
  const privateName = `Nombre privado ${runSuffix}`;
  await expect
    .poll(async () => {
      const response = await page.request.get(productPath);
      return (await response.text()).includes(privateName);
    })
    .toBe(true);
  await page.goto(`${productPath}#resenas`);
  await expect(page.locator("#resenas").getByText(privateName).first()).toBeVisible();
  const cursorPath = await page
    .getByRole("link", { name: "Ver siguiente página de reseñas" })
    .getAttribute("href");
  expect(cursorPath).toContain("reviewCursor=");
  await page.goto(cursorPath!);
  await expect(page.locator("#resenas").getByText(privateName).first()).toBeVisible();

  await authenticate(page, erasableCustomer, "customer");
  await page.goto(`/mi-cuenta/pedidos?cursor=${randomUUID()}`);
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "El cursor de paginación no es válido",
  );
  await expectAccessible(page);

  await page.goto("/mi-cuenta");
  await page.getByLabel("Autorizo correos comerciales opcionales", { exact: false }).check();
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(page.getByRole("status")).toContainText("Perfil y preferencias");
  await page.getByLabel("Autorizo correos comerciales opcionales", { exact: false }).uncheck();
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(page.getByRole("status")).toContainText("Perfil y preferencias");

  await page.goto("/mi-cuenta/privacidad");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacidad y eliminación");
  await expect(page.getByText("Comunicaciones comerciales por correo").first()).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("Escribe ELIMINAR MI CUENTA para confirmar").fill("ELIMINAR MI CUENTA");
  await page.getByRole("button", { name: "Anonimizar mi cuenta definitivamente" }).click();
  await expect(page).toHaveURL(/\/ingresar\?reason=anonymized/);
  await expect(page.getByRole("status")).toContainText("Tu cuenta quedó anonimizada");
  await expectAccessible(page);

  await page.goto("/mi-cuenta");
  await expect(page).toHaveURL(/\/ingresar\?.*reason=security/);
  await page.goto(`/pedido/${erasableOrderToken}`);
  await page.getByRole("button", { name: "Enviar código de acceso" }).click();
  await expect(page.getByLabel("Dígito 1 de 6", { exact: true })).toBeDisabled();

  for (const path of [`${productPath}#resenas`, cursorPath!]) {
    await page.goto(path);
    await expect(page.locator("#resenas").getByText("Cliente verificado").first()).toBeVisible();
    await expect(page.locator("#resenas").getByText(privateName)).toHaveCount(0);
  }
});

test("review pagination preserves only the validated non-default variant", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const productSlug = `resenas-paginadas-${suffix}`;
  const secondarySku = `E2E-REVIEW-SECONDARY-${suffix.toUpperCase()}`;
  const template = await db.product.findFirstOrThrow({
    where: { status: "ACTIVE", deletedAt: null },
    select: { brandId: true, categoryId: true, taxGroupId: true },
  });
  const createdProduct = await db.product.create({
    data: {
      slug: productSlug,
      name: `Producto con reseñas paginadas ${suffix}`,
      brandId: template.brandId,
      categoryId: template.categoryId,
      taxGroupId: template.taxGroupId,
      status: "ACTIVE",
      authenticity: "ORIGINAL",
      warrantyMonths: 12,
      trackSerial: false,
      variants: {
        create: [
          {
            sku: `E2E-REVIEW-PRIMARY-${suffix.toUpperCase()}`,
            isDefault: true,
            status: "ACTIVE",
            priceCents: 45_000_000n,
            costCents: 30_000_000n,
            weightGrams: 200,
            lengthMillimeters: 100,
            widthMillimeters: 80,
            heightMillimeters: 40,
          },
          {
            sku: secondarySku,
            isDefault: false,
            status: "ACTIVE",
            priceCents: 52_000_000n,
            costCents: 35_000_000n,
            weightGrams: 210,
            lengthMillimeters: 100,
            widthMillimeters: 80,
            heightMillimeters: 40,
          },
        ],
      },
    },
    include: { variants: true },
  });
  const secondaryVariant = createdProduct.variants.find((variant) => variant.sku === secondarySku)!;
  const reviewCreatedAt = Date.now();
  await createPublishedReviewFixtures(db, {
    customerId: customer.id,
    moderatedByAdminUserId: admin.id,
    productSlug,
    reviews: Array.from({ length: 11 }, (_, index) => ({
      authorDisplayName: "Comprador verificado E2E",
      rating: 4,
      title: `Reseña paginada ${index}`,
      body: `Contenido verificado de la reseña número ${index} para comprobar la paginación.`,
      createdAt: new Date(reviewCreatedAt - index * 1000),
    })),
  });

  await page.goto(
    `/producto/${productSlug}?variant=${secondaryVariant.id}&queryArbitraria=descartada#resenas`,
  );
  const selectedVariantDetails = page.getByTestId("pdp-variant-metadata");
  await expect(selectedVariantDetails).toContainText(secondarySku);
  await expect(page.getByRole("button", { name: secondarySku, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#resenas > ol > li")).toHaveCount(10);
  const moreReviews = page.getByRole("link", { name: "Ver siguiente página de reseñas" });
  const href = await moreReviews.getAttribute("href");
  expect(href).toBeTruthy();
  const nextUrl = new URL(href!, "http://127.0.0.1:4110");
  expect(nextUrl.searchParams.get("variant")).toBe(secondaryVariant.id);
  expect(nextUrl.searchParams.get("reviewCursor")).toMatch(/^[0-9a-f-]{36}$/i);
  expect(nextUrl.searchParams.get("queryArbitraria")).toBeNull();
  expect([...nextUrl.searchParams.keys()].sort()).toEqual(["reviewCursor", "variant"]);

  await moreReviews.click();
  await expect(page).toHaveURL(
    new RegExp(`/producto/${productSlug}\\?variant=${secondaryVariant.id}&reviewCursor=`),
  );
  await expect(page.locator("#resenas > ol > li")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Reseña paginada 10" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reseña paginada 0" })).toHaveCount(0);
  await expect(selectedVariantDetails).toContainText(secondarySku);
  await expect(page.getByRole("button", { name: secondarySku, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("exchange form discards stale quantities from lines without replacement variants", async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const template = await db.product.findFirstOrThrow({
    where: { status: "ACTIVE", deletedAt: null },
    select: { brandId: true, categoryId: true, taxGroupId: true },
  });
  const createProduct = async (kind: "exchangeable" | "single") => {
    const slug = `a6-${kind}-${suffix}`;
    const product = await db.product.create({
      data: {
        slug,
        name: kind === "exchangeable" ? `Producto cambiable ${suffix}` : `Producto único ${suffix}`,
        brandId: template.brandId,
        categoryId: template.categoryId,
        taxGroupId: template.taxGroupId,
        status: "ACTIVE",
        authenticity: "ORIGINAL",
        warrantyMonths: 12,
        trackSerial: false,
        variants: {
          create: [
            {
              sku: `A6-${kind}-ORIGINAL-${suffix}`.toUpperCase(),
              isDefault: true,
              status: "ACTIVE",
              priceCents: kind === "exchangeable" ? 40_000_000n : 25_000_000n,
              costCents: 20_000_000n,
              weightGrams: 200,
              lengthMillimeters: 100,
              widthMillimeters: 80,
              heightMillimeters: 40,
            },
            ...(kind === "exchangeable"
              ? [
                  {
                    sku: `A6-${kind}-ALTERNATE-${suffix}`.toUpperCase(),
                    isDefault: false,
                    status: "ACTIVE" as const,
                    priceCents: 40_000_000n,
                    costCents: 21_000_000n,
                    weightGrams: 210,
                    lengthMillimeters: 100,
                    widthMillimeters: 80,
                    heightMillimeters: 40,
                  },
                ]
              : []),
          ],
        },
      },
      include: { variants: true },
    });
    return product;
  };
  const [exchangeable, single] = await Promise.all([
    createProduct("exchangeable"),
    createProduct("single"),
  ]);
  const totalCents = 65_000_000n;
  const createdOrder = await db.order.create({
    data: {
      orderNumber: `E2E-A6-EXCHANGE-${suffix}`.toUpperCase(),
      customerId: customer.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Cuenta E2E",
      phoneE164Snapshot: "+573001234567",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      subtotalCents: totalCents,
      totalCents,
      confirmedAt: new Date(),
    },
  });
  const createItem = async (
    product: typeof exchangeable,
    titleSnapshot: string,
    unitPriceCents: bigint,
  ) => {
    const variant = product.variants.find((candidate) => candidate.isDefault)!;
    return db.orderItem.create({
      data: {
        orderId: createdOrder.id,
        variantId: variant.id,
        quantity: 1,
        titleSnapshot,
        productSlugSnapshot: product.slug,
        skuSnapshot: variant.sku,
        unitPriceCents,
        unitCostWacCents: variant.costCents,
        discountCents: 0n,
        lineTotalCents: unitPriceCents,
        taxCents: 0n,
      },
    });
  };
  const [exchangeableItem, singleItem] = await Promise.all([
    createItem(exchangeable, exchangeable.name, 40_000_000n),
    createItem(single, single.name, 25_000_000n),
  ]);
  const location = await db.stockLocation.create({
    data: {
      code: `E2E-A6-EXCHANGE-${suffix}`.toUpperCase(),
      name: "Origen de cambios E2E",
      type: "LOCAL_MAIN",
    },
  });
  await db.stockLevel.createMany({
    data: [...exchangeable.variants, ...single.variants].map((variant) => ({
      locationId: location.id,
      variantId: variant.id,
      onHand: 10,
      committed: 0,
      safetyStock: 0,
      weightedAvgCostCents: variant.costCents,
    })),
  });
  const shipment = await db.shipment.create({
    data: {
      orderId: createdOrder.id,
      originLocationId: location.id,
      kind: "DELIVERY",
      promisedAt: new Date(Date.now() + 86_400_000),
      items: {
        create: [
          {
            orderItemId: exchangeableItem.id,
            quantity: 1,
            declaredValueCents: 40_000_000n,
          },
          { orderItemId: singleItem.id, quantity: 1, declaredValueCents: 25_000_000n },
        ],
      },
    },
    include: { items: true },
  });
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

  await authenticate(page, customer, "customer");
  await page.goto(`/mi-cuenta/pedidos/${createdOrder.id}`);
  const quantities = page.getByLabel(/^Cantidad(?:\s*\*)?$/);
  await expect(quantities).toHaveCount(2);
  await quantities.nth(0).fill("1");
  await quantities.nth(1).fill("1");
  await page.getByLabel("Tipo de solicitud").selectOption("EXCHANGE");

  const selectedItems = JSON.parse(await page.locator('input[name="items"]').inputValue()) as {
    shipmentItemId: string;
    quantity: number;
    replacementVariantId?: string;
  }[];
  expect(selectedItems).toHaveLength(1);
  expect(selectedItems[0]).toMatchObject({
    shipmentItemId: shipment.items.find((item) => item.orderItemId === exchangeableItem.id)!.id,
    quantity: 1,
    replacementVariantId: exchangeable.variants.find((variant) => !variant.isDefault)!.id,
  });
  await page
    .getByLabel("Motivo detallado")
    .fill("Solicito cambiar únicamente la línea que tiene una variante alterna disponible.");
  await page.getByRole("button", { name: "Radicar solicitud de posventa" }).click();
  await expect(page.getByText("Cambio · Solicitud recibida")).toBeVisible();
  const persisted = await db.returnRequest.findFirstOrThrow({
    where: { orderId: createdOrder.id },
    include: { items: true },
  });
  expect(persisted.kind).toBe("EXCHANGE");
  expect(persisted.items).toHaveLength(1);
  expect(persisted.items[0]).toMatchObject({ orderItemId: exchangeableItem.id, quantity: 1 });
});
