import AxeBuilder from "@axe-core/playwright";
import { createHash, createHmac, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { passCheckoutTurnstile, registerCheckoutTurnstileHooks } from "./checkout-turnstile";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const productSlug = "sony-wh-1000xm5";
const credentials = {
  publicKey: "pub_test_e2e1234567890abcdef",
  privateKey: "prv_test_e2e1234567890abcdef",
  integritySecret: "test_integrity_e2e1234567890abcdef",
  eventsSecret: "test_events_e2e1234567890abcdef",
};
const runSuffix = randomUUID().slice(0, 8);
const primaryAccountName = `Cuenta Wompi E2E ${runSuffix}`;
const secondaryAccountName = `Cuenta Wompi Secundaria ${runSuffix}`;
let db: ReturnType<typeof createDatabaseClient>;
let admin: { id: string; authUserId: string; email: string };
let credentialId: string;
const createdCredentialIds = new Set<string>();

async function authenticateAdmin(page: Page, mfaAgeSeconds = 30) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for authenticated E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: admin.authUserId,
    email: admin.email,
    factorId: randomUUID(),
    aal: "aal2",
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: admin.authUserId,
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
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function addProduct(page: Page) {
  await page.goto(`/producto/${productSlug}`);
  await page.getByLabel("Cantidad").fill("1");
  await page.getByRole("button", { name: "Añadir al carrito" }).click();
  await expect(page.getByText(/Producto añadido/)).toBeVisible();
  await page.goto("/checkout");
}

async function fillCheckout(page: Page, email = `wompi-${randomUUID()}@example.test`) {
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Nombres").fill("Laura");
  await page.getByLabel("Apellidos").fill("Rodríguez");
  await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
  await page.getByLabel("Teléfono").fill("3001234567");
  await page.getByLabel("Documento de identidad").fill("1020304050");
  const municipality = page.getByLabel("Ciudad o municipio");
  await municipality.fill("bogota");
  await page.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
  await page.locator("#checkout-via-type").selectOption("Carrera");
  await page.locator("#checkout-via-number").fill("7");
  await page.locator("#checkout-cruce-number").fill("71-21");
  await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");
  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await expect(page.locator('input[name="selectedShippingQuoteId"]:checked')).toHaveCount(1, {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Continuar al paso 3" }).click();
}

function signedWebhook(attempt: { reference: string; amountCents: bigint }, externalId: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const transaction = {
    id: externalId,
    amount_in_cents: Number(attempt.amountCents),
    reference: attempt.reference,
    currency: "COP",
    status: "APPROVED",
    status_message: "Aprobada en E2E",
  };
  const properties = [
    "transaction.id",
    "transaction.status",
    "transaction.amount_in_cents",
    "transaction.reference",
    "transaction.currency",
  ];
  const signedValues = [
    externalId,
    "APPROVED",
    transaction.amount_in_cents,
    attempt.reference,
    "COP",
  ];
  const checksum = createHash("sha256")
    .update(`${signedValues.join("")}${timestamp}${credentials.eventsSecret}`)
    .digest("hex");
  return {
    checksum,
    body: JSON.stringify({
      event: "transaction.updated",
      data: { transaction },
      environment: "test",
      signature: { properties, checksum },
      timestamp,
      sent_at: new Date(timestamp * 1000).toISOString(),
    }),
  };
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `payments-admin-${randomUUID()}@example.test`,
      displayName: "Administrador de pagos E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
});

test.afterAll(async () => {
  if (db) {
    if (createdCredentialIds.size > 0) {
      await db.integrationCredential.updateMany({
        where: {
          id: { in: [...createdCredentialIds] },
          provider: "wompi",
          environment: "LOCAL",
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }
    await db.$disconnect();
  }
});

test("integration wizard seals Wompi credentials and keeps an accessible MFA vault", async ({
  page,
}) => {
  await authenticateAdmin(page);
  await page.goto("/admin/integraciones");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integraciones y bóveda");
  const initialAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(initialAxe.violations).toEqual([]);
  const connectWompi = page.getByRole("button", {
    name: /^(?:Conectar Wompi|Otra cuenta de Wompi)$/,
  });
  await expect(connectWompi).toBeEnabled();
  await connectWompi.click();
  const wompiDrawer = page.getByTestId("integration-drawer-wompi");
  await wompiDrawer.getByLabel("Nombre operativo de la cuenta").fill(primaryAccountName);
  await wompiDrawer.getByLabel("Llave pública Wompi").fill(credentials.publicKey);
  await wompiDrawer.getByRole("button", { name: "Continuar", exact: true }).click();
  await wompiDrawer.getByLabel("Llave privada Wompi").fill(credentials.privateKey);
  await wompiDrawer
    .getByLabel(/^Secreto de integridad(?:\s*\*)?$/)
    .fill(credentials.integritySecret);
  await wompiDrawer.getByLabel(/^Secreto de eventos(?:\s*\*)?$/).fill(credentials.eventsSecret);
  await wompiDrawer.getByRole("button", { name: "Continuar", exact: true }).click();
  await wompiDrawer.getByLabel(/Confirmo que las llaves/).check();
  await wompiDrawer.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
  await expect(wompiDrawer.getByText(/cifrada y registrada en LOCAL/)).toBeVisible();
  await wompiDrawer.getByRole("button", { name: "Cerrar panel lateral" }).click();
  await expect(wompiDrawer).toBeHidden();
  const credential = await db.integrationCredential.findFirstOrThrow({
    where: { provider: "wompi", accountName: primaryAccountName, environment: "LOCAL" },
  });
  credentialId = credential.id;
  createdCredentialIds.add(credential.id);
  expect(credential.nonce).toHaveLength(12);
  expect(credential.authTag).toHaveLength(16);
  const serialized = JSON.stringify(credential);
  expect(serialized).not.toContain(credentials.privateKey);
  expect(serialized).not.toContain(credentials.integritySecret);
  expect(serialized).not.toContain(credentials.eventsSecret);
  expect(page.url()).not.toContain(credentials.privateKey);
  await page.getByRole("tab", { name: "Credenciales registradas", exact: true }).click();
  await expect(page.getByText(`Credencial ${credentialId}`).first()).toBeVisible();
  await page.goto("/admin/pagos");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Operación de pagos");
  const operationsAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(operationsAxe.violations).toEqual([]);
});

test("Wompi checkout uses only the hosted signed URL and its signed webhook settles once", async ({
  page,
}) => {
  expect(credentialId).toBeTruthy();
  const widgetRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url() === "https://checkout.wompi.co/widget.js") {
      widgetRequests.push(request.url());
    }
  });
  await page.route("https://checkout.wompi.co/p/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: '<!doctype html><html lang="es"><title>Wompi alojado E2E</title><main>Checkout alojado</main></html>',
    });
  });
  await addProduct(page);
  await fillCheckout(page);
  await expect(page.getByRole("radio", { name: /^Wompi/ })).toBeChecked();
  const accountSelector = page.getByLabel("Cuenta Wompi");
  if (await accountSelector.isVisible()) {
    await accountSelector.selectOption(credentialId);
  }
  await page.getByLabel(/Acepto los/).check();
  await page.getByLabel(/Autorizo el tratamiento/).check();
  await passCheckoutTurnstile(page);
  await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
  await expect(page).toHaveURL(/https:\/\/checkout\.wompi\.co\/p\//);
  const hostedUrl = new URL(page.url());
  expect(hostedUrl.searchParams.has("redirect-url")).toBe(false);
  expect(
    [...hostedUrl.searchParams.keys()].filter((key) => key.startsWith("customer-data:")),
  ).toEqual([]);
  expect(widgetRequests).toEqual([]);
  const attempt = await db.paymentAttempt.findFirstOrThrow({
    where: { provider: "WOMPI", credentialId },
    include: { order: true },
    orderBy: { createdAt: "desc" },
  });
  expect(attempt.status).toBe("REQUIRES_ACTION");
  expect(attempt.order.paymentStatus).toBe("UNPAID");
  expect(hostedUrl.toString()).not.toContain(attempt.order.emailSnapshot ?? "missing-email");
  expect(hostedUrl.toString()).not.toContain("1020304050");
  expect(hostedUrl.toString()).not.toContain("3001234567");
  expect(hostedUrl.searchParams.get("reference")).toBe(attempt.reference);

  const sessionSecret = process.env.SESSION_TIMEOUT_SECRET;
  if (!sessionSecret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  const submissionId = attempt.idempotencyKey.replace(/^checkout:/, "");
  const receiptToken = createHmac("sha256", Buffer.from(sessionSecret, "base64"))
    .update(`order-receipt:${submissionId}`, "utf8")
    .digest("base64url");
  const receiptResponse = await page.goto(`/recibo/${receiptToken}`, {
    waitUntil: "domcontentloaded",
  });
  expect(receiptResponse?.status()).toBe(200);
  expect(receiptResponse?.headers()["content-security-policy"] ?? "").not.toContain("wompi.co");
  const resumeButton = page.getByRole("button", { name: "Continuar pago en Wompi" });
  await expect(resumeButton).toBeEnabled();
  await resumeButton.click();
  await expect(page).toHaveURL(/https:\/\/checkout\.wompi\.co\/p\//);
  const resumedUrl = new URL(page.url());
  expect(resumedUrl.searchParams.get("reference")).toBe(attempt.reference);
  expect(resumedUrl.searchParams.has("redirect-url")).toBe(false);
  expect(
    [...resumedUrl.searchParams.keys()].filter((key) => key.startsWith("customer-data:")),
  ).toEqual([]);
  expect(resumedUrl.toString()).not.toContain(attempt.order.emailSnapshot ?? "missing-email");
  expect(resumedUrl.toString()).not.toContain("1020304050");
  expect(resumedUrl.toString()).not.toContain("3001234567");
  expect(widgetRequests).toEqual([]);

  const externalId = `trx-e2e-${randomUUID()}`;
  const webhook = signedWebhook(attempt, externalId);
  const signatureBurstStart = new Date(Date.now() - 2_000);
  for (let attemptIndex = 0; attemptIndex < 5; attemptIndex += 1) {
    const rejected = await page.request.post(`/api/webhooks/wompi?credentialId=${credentialId}`, {
      data: webhook.body.replace(externalId, "trx-tampered"),
      headers: { "content-type": "application/json", "x-event-checksum": webhook.checksum },
    });
    expect(rejected.status()).toBe(400);
  }
  const rejectedEvents = await db.securityEvent.findMany({
    where: {
      eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
      occurredAt: { gte: signatureBurstStart },
    },
    orderBy: { occurredAt: "desc" },
  });
  expect(rejectedEvents.length).toBeGreaterThanOrEqual(1);
  expect(rejectedEvents[0]?.metadata).toEqual({
    provider: "wompi",
    reason: "INVALID_SIGNATURE",
  });
  expect(rejectedEvents.reduce((sum, item) => sum + item.occurrences, 0)).toBeGreaterThanOrEqual(5);
  const response = await page.request.post(`/api/webhooks/wompi?credentialId=${credentialId}`, {
    data: webhook.body,
    headers: { "content-type": "application/json", "x-event-checksum": webhook.checksum },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect((await response.json()).status).toBe("PROCESSED");
  const replay = await page.request.post(`/api/webhooks/wompi?credentialId=${credentialId}`, {
    data: webhook.body,
    headers: { "content-type": "application/json", "x-event-checksum": webhook.checksum },
  });
  expect((await replay.json()).replayed).toBe(true);
  const paidAttempt = await db.paymentAttempt.findUniqueOrThrow({
    where: { id: attempt.id },
    include: { order: true, transactions: true, webhookEvents: true },
  });
  expect(paidAttempt.status).toBe("SUCCEEDED");
  expect(paidAttempt.order.paymentStatus).toBe("PAID");
  expect(paidAttempt.transactions).toHaveLength(1);
  expect(paidAttempt.webhookEvents).toHaveLength(1);
  expect(paidAttempt.transactions[0]?.externalId).toBe(externalId);
  const outbox = await db.domainOutbox.findUniqueOrThrow({
    where: { deduplicationKey: `order:${attempt.orderId}:paid:v1` },
  });
  expect(JSON.stringify(outbox.payload)).not.toContain(attempt.order.emailSnapshot ?? "missing");
  const methodNotAllowed = await page.request.get("/api/webhooks/wompi");
  expect(methodNotAllowed.status()).toBe(405);
});

test("enforces recent MFA on financial actions, blocks COD pre-checkout without losing the cart, and routes multi-account webhooks by reference", async ({
  page,
}) => {
  expect(credentialId).toBeTruthy();
  const blockedEmail = `blocked-${randomUUID()}@example.test`;
  const previousShipping = await db.storeSettings.findUnique({
    where: { key: "default" },
    select: { shippingConfig: true, codEnabled: true },
  });
  const shippingConfig = {
    ownCarrier: {
      enabled: true,
      label: "Envío propio pagos E2E",
      priceCents: "0",
      cutoffHour: 14,
      codEnabled: true,
      zones: { "11001": ["chapinero"] },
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
    await authenticateAdmin(page, 900);
    await page.goto("/admin/pagos");
    await page.getByRole("tab", { name: /^Bloqueos COD/ }).click();
    const staleBlockBtn = page.getByRole("button", { name: "Bloquear identidad COD" });
    await expect(staleBlockBtn).toBeEnabled();
    await staleBlockBtn.click();
    const staleBlockDrawer = page.getByTestId("payment-drawer-block-identity");
    await staleBlockDrawer.getByLabel("Identidad a bloquear").fill(blockedEmail);
    await staleBlockDrawer.getByLabel(/^Motivo(?:\s*\*)?$/).fill("Intento fallido reiterado");
    await staleBlockDrawer.getByRole("button", { name: "Bloquear para COD" }).click();
    await expect(staleBlockDrawer.getByText(/Confirma tu autenticador/)).toBeVisible();

    await authenticateAdmin(page, 30);
    await page.goto("/admin/integraciones");
    const addAnotherWompi = page.getByRole("button", { name: "Otra cuenta de Wompi" });
    await expect(addAnotherWompi).toBeEnabled();
    await addAnotherWompi.click();
    const secondaryWompiDrawer = page.getByTestId("integration-drawer-wompi");
    await secondaryWompiDrawer
      .getByLabel("Nombre operativo de la cuenta")
      .fill(secondaryAccountName);
    await secondaryWompiDrawer.getByLabel("Llave pública Wompi").fill(credentials.publicKey);
    await secondaryWompiDrawer.getByRole("button", { name: "Continuar", exact: true }).click();
    await secondaryWompiDrawer.getByLabel("Llave privada Wompi").fill(credentials.privateKey);
    await secondaryWompiDrawer
      .getByLabel(/^Secreto de integridad(?:\s*\*)?$/)
      .fill(credentials.integritySecret);
    await secondaryWompiDrawer
      .getByLabel(/^Secreto de eventos(?:\s*\*)?$/)
      .fill(credentials.eventsSecret);
    await secondaryWompiDrawer.getByRole("button", { name: "Continuar", exact: true }).click();
    await secondaryWompiDrawer.getByLabel(/Confirmo que las llaves/).check();
    await secondaryWompiDrawer.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
    await expect(secondaryWompiDrawer.getByText(/cifrada y registrada en LOCAL/)).toBeVisible();
    const secondaryCredential = await db.integrationCredential.findFirstOrThrow({
      where: { provider: "wompi", accountName: secondaryAccountName, environment: "LOCAL" },
    });
    createdCredentialIds.add(secondaryCredential.id);

    await page.goto("/admin/pagos");
    await page.getByRole("tab", { name: /^Bloqueos COD/ }).click();
    const blockBtn = page.getByRole("button", { name: "Bloquear identidad COD" });
    await expect(blockBtn).toBeEnabled();
    await blockBtn.click();
    const blockDrawer = page.getByTestId("payment-drawer-block-identity");
    await blockDrawer.getByLabel("Identidad a bloquear").fill(blockedEmail);
    await blockDrawer.getByLabel(/^Motivo(?:\s*\*)?$/).fill("Fraude COD confirmado");
    await blockDrawer.getByRole("button", { name: "Bloquear para COD" }).click();
    await expect(blockDrawer.getByText(/Identidad bloqueada para COD/)).toBeVisible();

    await page.context().clearCookies();
    await page.route("https://checkout.wompi.co/p/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: '<!doctype html><html lang="es"><title>Wompi alojado E2E</title><main>Checkout alojado</main></html>',
      });
    });
    await addProduct(page);
    await fillCheckout(page, blockedEmail);
    await page.getByRole("radio", { name: /^Pago contraentrega/ }).check();
    await page.getByLabel(/Acepto los/).check();
    await page.getByLabel(/Autorizo el tratamiento/).check();
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
    await expect(
      page.getByText(/El pago contraentrega no está disponible para tus datos de contacto/),
    ).toBeVisible();
    expect(await db.order.count({ where: { emailSnapshot: blockedEmail } })).toBe(0);

    await page.getByRole("radio", { name: /^Wompi/ }).check();
    await page.getByLabel("Cuenta Wompi").selectOption(secondaryCredential.id);
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
    await expect(page).toHaveURL(/https:\/\/checkout\.wompi\.co\/p\//);

    const attempt = await db.paymentAttempt.findFirstOrThrow({
      where: { provider: "WOMPI", order: { emailSnapshot: blockedEmail } },
      include: { order: true },
    });
    const externalId = `trx-multi-${randomUUID()}`;
    const webhook = signedWebhook(attempt, externalId);
    const response = await page.request.post("/api/webhooks/wompi", {
      data: webhook.body,
      headers: { "content-type": "application/json", "x-event-checksum": webhook.checksum },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).status).toBe("PROCESSED");
    const paidOrder = await db.order.findUniqueOrThrow({ where: { id: attempt.orderId } });
    expect(paidOrder.paymentStatus).toBe("PAID");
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

test("admin can toggle COD on and off directly from /admin/pagos and checkout reflects it immediately", async ({
  page,
}) => {
  await authenticateAdmin(page, 30);
  await page.goto("/admin/pagos");
  const toggleBtn = page.getByTestId("toggle-cod-button");
  await expect(toggleBtn).toBeVisible();
  await expect(toggleBtn).toHaveText("Desactivar contraentrega");
  await toggleBtn.click();
  await expect(page.getByText(/Pago contraentrega desactivado/)).toBeVisible();
  await expect(toggleBtn).toHaveText("Activar contraentrega");

  try {
    await page.context().clearCookies();
    await addProduct(page);
    await fillCheckout(page);
    await expect(page.locator('input[name="paymentMethod"][value="COD"]')).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /^Wompi/ })).toBeChecked();
  } finally {
    await authenticateAdmin(page, 30);
    await page.goto("/admin/pagos");
    const restoreBtn = page.getByTestId("toggle-cod-button");
    if ((await restoreBtn.textContent())?.includes("Activar")) {
      await restoreBtn.click();
      await expect(page.getByText(/Pago contraentrega activado/)).toBeVisible();
    }
  }
});
