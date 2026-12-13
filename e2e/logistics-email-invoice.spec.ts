import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test, type Page } from "@playwright/test";
import {
  createUniqueColombianIdentity,
  passCheckoutTurnstile,
  registerCheckoutTurnstileHooks,
} from "./checkout-turnstile";
import {
  captureStoreSettingsSnapshot,
  restoreStoreSettingsSnapshot,
  type StoreSettingsSnapshot,
} from "./canonical-state";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  DianInvoiceProvider,
  EmailService,
  parseDianCredentials,
  PaymentService,
} from "../packages/integrations/dist/index.js";
import { createXmlDsigSigner, signFiscalDocument } from "../tests/helpers/xml-dsig-fixtures.mjs";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const dianSigner = createXmlDsigSigner("E2E DIAN Signer");
let db: ReturnType<typeof createDatabaseClient>;
let admin: { id: string; authUserId: string; email: string };
const credentialIds = new Set<string>();
const createdZoneCodes = new Set<string>();
let storeSettingsSnapshot: StoreSettingsSnapshot | null = null;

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

async function approveCodRiskForFulfillment(orderId: string): Promise<void> {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { codRiskStatus: true },
  });
  if (order.codRiskStatus === "APPROVED") return;
  if (order.codRiskStatus !== "PENDING_REVIEW") {
    throw new Error(`Unexpected COD risk state: ${order.codRiskStatus ?? "null"}.`);
  }
  await new PaymentService(db).reviewCodRisk({
    orderId,
    operationId: randomUUID(),
    decision: "APPROVED",
    audit: {
      actorAdminUserId: admin.id,
      ipHash: Uint8Array.from(randomBytes(32)),
      userAgentHash: Uint8Array.from(randomBytes(32)),
    },
  });
}

async function openGeminiConnector(page: Page): Promise<void> {
  const card = page.getByTestId("integration-status-gemini");
  await expect(card).toContainText("Sin configurar");
  await card.getByRole("button", { name: "Conectar Gemini", exact: true }).click();
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  storeSettingsSnapshot = await captureStoreSettingsSnapshot(db);
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `logistics-admin-${randomUUID()}@example.test`,
      displayName: "Administrador logístico E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  await db.storeSettings.upsert({
    where: { key: "default" },
    update: { localDeliveryEnabled: true },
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
      localDeliveryEnabled: true,
    },
  });
});

test.afterAll(async () => {
  if (db) {
    if (credentialIds.size > 0) {
      await db.integrationCredential.updateMany({
        where: { id: { in: [...credentialIds] }, environment: "LOCAL", revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (createdZoneCodes.size > 0) {
      await db.localDeliveryZone
        .updateMany({
          where: { code: { in: [...createdZoneCodes] }, deletedAt: null },
          data: { active: false, deletedAt: new Date() },
        })
        .catch(() => undefined);
    }
    await restoreStoreSettingsSnapshot(db, storeSettingsSnapshot).catch(() => undefined);
    await db.$disconnect();
  }
});

test("operational vault, communications and fiscal views stay accessible with MFA", async ({
  page,
}) => {
  const resendAccount = `Resend E2E ${randomUUID().slice(0, 8).toUpperCase()}`;
  let createdCredentialId: string | null = null;
  try {
    await authenticateAdmin(page);
    await page.goto("/admin/integraciones");
    const connectResend = page.getByRole("button", { name: "Conectar Resend" });
    await expect(connectResend).toBeEnabled();
    await connectResend.click();
    const resendDrawer = page.getByTestId("integration-drawer-resend");
    const submitCredential = resendDrawer.getByRole("button", {
      name: "Cifrar y guardar credencial",
    });
    await expect(submitCredential).toBeEnabled();
    await resendDrawer.getByLabel("Nombre operativo de la integración").fill(resendAccount);
    await resendDrawer
      .getByLabel("Endpoint de envío")
      .fill("https://api.resend.com/emails?origen=anterior");
    await resendDrawer.getByRole("button", { name: "Cerrar panel lateral" }).click();
    await expect(resendDrawer).toBeHidden();

    await openGeminiConnector(page);
    const geminiDrawer = page.getByTestId("integration-drawer-gemini");
    await expect(geminiDrawer.getByLabel("Base oficial de modelos")).toHaveValue(
      "https://generativelanguage.googleapis.com/v1beta/models",
    );
    await expect(geminiDrawer.getByLabel("Llave API de Gemini")).toHaveValue("");
    await geminiDrawer.getByRole("button", { name: "Cerrar panel lateral" }).click();
    await expect(geminiDrawer).toBeHidden();

    await connectResend.click();
    await expect(resendDrawer.getByLabel("Endpoint de envío")).toHaveValue(
      "https://api.resend.com/emails",
    );
    await resendDrawer.getByLabel("Nombre operativo de la integración").fill(resendAccount);
    await resendDrawer.getByLabel("Llave API de Resend").fill("llave-invalida");
    await resendDrawer.getByLabel("Correo remitente verificado").fill("ventas@example.test");
    await resendDrawer.getByLabel("Nombre del remitente").fill("Tienda E2E");
    await resendDrawer
      .getByLabel("Secreto Svix")
      .fill("whsec_c2VjcmV0LWV2ZW50b3Mtd2l0aC0zMi1ieXRlcw");
    await resendDrawer
      .getByLabel(/Secreto HMAC de baja/)
      .fill(Buffer.from("unsubscribe-secret-e2e-with-32bytes").toString("base64"));
    await submitCredential.click();
    await expect(resendDrawer.locator("#resend-apiKey-new-error")).toContainText(
      "al menos 20 caracteres",
    );
    await expect(resendDrawer.getByLabel("Llave API de Resend")).toBeFocused();
    await resendDrawer.getByLabel("Llave API de Resend").fill("re_e2e_1234567890abcdef");
    await submitCredential.click();
    await expect(resendDrawer.getByText(/Credencial cifrada y registrada en LOCAL/)).toBeVisible();
    const credential = await db.integrationCredential.findFirstOrThrow({
      where: { provider: "resend", accountName: resendAccount },
    });
    createdCredentialId = credential.id;
    credentialIds.add(credential.id);
    expect(credential.ciphertext).not.toEqual(Buffer.from("re_e2e_1234567890abcdef"));
    await page.reload();
    const resendCard = page.getByTestId("integration-status-resend");
    await expect(resendCard).toContainText("Conectado");
    await expect(resendCard.getByRole("button", { name: "Conectar Resend" })).toHaveCount(0);
    await expect(resendCard.getByRole("button", { name: "Rotar secretos" })).toBeVisible();
    await openGeminiConnector(page);
    await expect(
      page.getByTestId("integration-drawer-gemini").getByLabel("Base oficial de modelos"),
    ).toHaveValue("https://generativelanguage.googleapis.com/v1beta/models");
    await page.goto("/admin/comunicaciones");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Comunicaciones transaccionales",
    );
    await expect(
      page
        .getByText(/Las plantillas predeterminadas están vigentes|Versiones personalizadas/)
        .first(),
    ).toBeVisible();
    await page.goto("/admin/facturacion");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Facturación electrónica DIAN",
    );
    const fiscalAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(fiscalAxe.violations).toEqual([]);

    const unsubscribeSecret = Buffer.from("unsubscribe-secret-e2e-with-32bytes").toString("base64");
    const svixSecret = "whsec_c2VjcmV0LWV2ZW50b3Mtd2l0aC0zMi1ieXRlcw";
    const resendPlaintext = new TextEncoder().encode(
      JSON.stringify({
        apiKey: "re_e2e_1234567890abcdef",
        fromEmail: "ventas@example.test",
        fromName: "Tienda E2E",
        replyTo: null,
        svixSecret,
        unsubscribeSecret,
        apiUrl: "https://api.resend.com/emails",
      }),
    );
    const email = new EmailService(db, {
      vault: {
        async list() {
          return { items: [{ id: credential.id, provider: "resend", revokedAt: null }] };
        },
        async reveal() {
          return resendPlaintext;
        },
      },
      publicSiteUrl: "https://mundonettech.co",
    });
    const recipient = `unsubscribe-${randomUUID()}@example.test`;
    const queued = await email.queue({
      credentialId: credential.id,
      templateKey: "order.paid",
      topic: "orders",
      recipientEmail: recipient,
      idempotencyKey: `e2e-unsubscribe-${randomUUID()}`,
      variables: {
        orderNumber: "MNT-2026-9999",
        storeName: "MundoNetTech",
        receiptUrl: "https://mundonettech.co/recibo/token",
      },
    });
    const eventRecord = await db.emailEvent.findUniqueOrThrow({ where: { id: queued.id } });
    const unsubscribeUrl = String(
      (eventRecord.variablesSnapshot as Record<string, unknown>).unsubscribeUrl,
    );
    await page.context().clearCookies();
    await page.goto(new URL(unsubscribeUrl).pathname);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Confirmar baja de comunicaciones",
    );
    await page.getByRole("button", { name: "Confirmar baja" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Baja confirmada");
    const suppression = await db.emailSuppression.findFirstOrThrow({
      where: { sourceEventId: queued.id, topic: "orders" },
    });
    expect(suppression.reason).toBe("UNSUBSCRIBE");
    const unsubscribeAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(unsubscribeAxe.violations).toEqual([]);

    const badDocResponse = await page.request.get(
      `/api/recibos/token-invalido/documentos/invoice/${randomUUID()}`,
    );
    expect(badDocResponse.status()).toBe(404);
  } finally {
    if (createdCredentialId) {
      await db.integrationCredential.updateMany({
        where: { id: createdCredentialId, environment: "LOCAL", revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
});

test("DIAN wizard encrypts the trust anchor and accepts only cryptographically valid XML", async ({
  page,
}) => {
  const accountName = `DIAN E2E ${randomUUID().slice(0, 8).toUpperCase()}`;
  let createdDianCredentialId: string | null = null;
  const values = {
    bearerToken: "e2e-secure-provider-token",
    providerUrl: "https://fiscal.example.test",
    issuerNit: "9010000001",
    issuerDv: "2",
    issuerLegalName: "Emisor E2E",
    issuerEmail: "fiscal@example.test",
    issuerAddress: "Carrera 7 # 71-21",
    issuerDepartmentCode: "11",
    issuerDepartmentName: "Bogotá, D.C.",
    issuerMunicipalityCode: "11001",
    issuerMunicipalityName: "Bogotá, D.C.",
    issuerPostalCode: "110231",
    issuerPhoneE164: "+573001234567",
    softwareId: "software-e2e-1234",
    softwarePin: "software-secret-pin",
    signatureTrustAnchorPem: dianSigner.certificate,
    invoicePrefix: "FE",
    invoiceResolutionNumber: "18760000001",
    invoiceResolutionStart: 1,
    invoiceResolutionEnd: 1000,
    invoiceResolutionDate: "2026-01-01",
    invoiceResolutionValidFrom: "2026-01-01",
    invoiceResolutionValidTo: "2027-12-31",
    creditNotePrefix: "NC",
  };
  try {
    await authenticateAdmin(page);
    await page.goto("/admin/integraciones");
    const connectDian = page.getByRole("button", { name: "Conectar DIAN" });
    await expect(connectDian).toBeEnabled();
    await connectDian.click();
    const region = page.getByTestId("integration-drawer-dian");
    await expect(region.getByRole("button", { name: "Cifrar y guardar credencial" })).toBeEnabled();
    await region.getByLabel("Nombre operativo de la integración").fill(accountName);
    const dane = region.getByLabel("Municipio y departamento DANE del emisor");
    await dane.fill("bogota");
    await dane.press("ArrowDown");
    await dane.press("Enter");
    await expect(region.locator('input[name="issuerMunicipalityCode"]')).toHaveValue(
      values.issuerMunicipalityCode,
    );
    await expect(region.locator('input[name="issuerDepartmentCode"]')).toHaveValue(
      values.issuerDepartmentCode,
    );
    const fields: readonly (readonly [string, string])[] = [
      ["Bearer del proveedor DIAN", values.bearerToken],
      ["URL base del proveedor autorizado", values.providerUrl],
      ["NIT del emisor", values.issuerNit],
      ["Dígito de verificación", values.issuerDv],
      ["Razón social", values.issuerLegalName],
      ["Correo tributario", values.issuerEmail],
      ["Teléfono del emisor", values.issuerPhoneE164],
      ["Dirección registrada", values.issuerAddress],
      ["Código postal", values.issuerPostalCode],
      ["ID de software DIAN", values.softwareId],
      ["PIN de software", values.softwarePin],
      ["Certificado X.509 del firmante (PEM; obligatorio en PRD)", values.signatureTrustAnchorPem],
      ["Prefijo autorizado de factura", values.invoicePrefix],
      ["Número de resolución", values.invoiceResolutionNumber],
      ["Inicio del rango autorizado", String(values.invoiceResolutionStart)],
      ["Fin del rango autorizado", String(values.invoiceResolutionEnd)],
      ["Fecha de resolución", values.invoiceResolutionDate],
      ["Vigencia desde", values.invoiceResolutionValidFrom],
      ["Vigencia hasta", values.invoiceResolutionValidTo],
      ["Prefijo de nota crédito", values.creditNotePrefix],
    ];
    for (const [label, value] of fields) {
      if (label === "Teléfono del emisor") {
        await region.locator("#dian-issuerPhoneE164-new").fill(value);
        continue;
      }
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      await region.getByLabel(new RegExp(`^${escaped}(?:\\s*\\*)?$`)).fill(value);
    }
    await region.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
    await expect(page.getByText(/Credencial cifrada y registrada en LOCAL/)).toBeVisible();
    const credential = await db.integrationCredential.findFirstOrThrow({
      where: { provider: "dian", accountName },
    });
    createdDianCredentialId = credential.id;
    credentialIds.add(credential.id);
    expect(credential.ciphertext).not.toEqual(Buffer.from(dianSigner.certificate));
    expect(JSON.stringify(credential)).not.toContain(dianSigner.certificate);
    await expect(page.locator("body")).not.toContainText(dianSigner.certificate);

    const fiscal = signFiscalDocument({
      number: "FE1",
      scheme: "CUFE",
      privateKey: dianSigner.privateKey,
      certificate: dianSigner.certificate,
    });
    let signedXml = fiscal.xml;
    const provider = new DianInvoiceProvider(
      parseDianCredentials(new TextEncoder().encode(JSON.stringify(values)), "LOCAL"),
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: "ACCEPTED",
              providerDocumentId: "e2e-dian-document",
              documentHash: fiscal.hash,
              signedXml,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      },
    );
    const transmission = {
      documentId: randomUUID(),
      idempotencyKey: `fiscal:${randomUUID()}`,
      documentType: "INVOICE" as const,
      documentNumber: fiscal.number,
      documentHash: fiscal.hash,
      unsignedXml: "<Invoice/>",
    };
    await expect(provider.transmit(transmission)).resolves.toEqual({
      providerDocumentId: "e2e-dian-document",
      signedXml: fiscal.xml,
    });
    signedXml = signedXml.replace("</ds:SignatureValue>", "A</ds:SignatureValue>");
    await expect(provider.transmit(transmission)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  } finally {
    if (createdDianCredentialId) {
      await db.integrationCredential.updateMany({
        where: { id: createdDianCredentialId, environment: "LOCAL", revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
});

test("Flex checkout and local fulfillment work end to end", async ({ page }) => {
  const zoneCode = `E2E-${randomUUID().slice(0, 8).toUpperCase()}`;
  createdZoneCodes.add(zoneCode);
  const flexIdentity = createUniqueColombianIdentity();
  await authenticateAdmin(page);
  await page.goto("/admin/logistica");
  await page.getByText("Crear una zona de entrega propia").click();
  await page.locator("#zone-code-new").fill(zoneCode);
  await page.locator("#zone-name-new").fill("Zona Flex E2E");
  const municipalities = page.locator("#zone-municipalities-new");
  await municipalities.fill("bogota");
  await municipalities.press("ArrowDown");
  await municipalities.press("Enter");
  await page
    .locator("#zone-polygon-new")
    .fill("4.600000,-74.200000;4.600000,-74.000000;4.800000,-74.000000;4.800000,-74.200000");
  await page.locator("#zone-fee-new").fill("5000");
  await page.locator("#zone-free-new").fill("1000");
  await page.getByRole("button", { name: "Crear zona", exact: true }).click();
  await expect(page.getByText(/Zona de entrega propia creada y disponible/)).toBeVisible();

  await page.context().clearCookies();
  const email = `flex-${randomUUID()}@example.test`;
  await page.goto("/producto/sony-wh-1000xm5");
  await page.getByLabel("Cantidad").fill("1");
  await page.getByRole("button", { name: "Añadir al carrito" }).click();
  await expect(page.getByText(/Producto añadido/)).toBeVisible();
  await page.goto("/checkout");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Nombres").fill("Laura");
  await page.getByLabel("Apellidos").fill("Rodríguez");
  await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
  await page.getByLabel("Teléfono").fill(flexIdentity.phone);
  await page.getByLabel("Documento de identidad").fill(flexIdentity.documentNumber);
  const municipality = page.getByLabel("Ciudad o municipio");
  await municipality.fill("bogota");
  await page.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
  await page.locator("#checkout-via-type").selectOption("Carrera");
  await page.locator("#checkout-via-number").fill("7");
  await page.locator("#checkout-cruce-number").fill("71-21");
  await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");
  await page.getByRole("button", { name: "Continuar al paso 2" }).click();
  await page.getByLabel("Envío propio en Bogotá").check();
  await page.getByLabel("Latitud").fill("4.711000");
  await page.getByLabel("Longitud").fill("-74.072100");
  await page.getByRole("button", { name: "Cotizar envío", exact: true }).click();
  await expect(page.getByText("Cotizaciones de entrega propia actualizadas.")).toBeVisible();
  await expect(
    page
      .locator("[aria-label='Zonas de envío propio disponibles']")
      .getByText(new RegExp(zoneCode)),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continuar al paso 3" }).click();
  const codRadio = page.locator('input[name="paymentMethod"][value="COD"]');
  if ((await codRadio.count()) > 0) {
    await codRadio.check();
  }
  await page.getByLabel(/Acepto los términos/).check();
  await page.getByLabel(/Autorizo el tratamiento/).check();
  await passCheckoutTurnstile(page);
  await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
  await expect(page).toHaveURL(/\/recibo\//);
  const order = await db.order.findFirstOrThrow({
    where: { emailSnapshot: email },
    include: { shipments: true },
  });
  expect(order.fulfillmentMethod).toBe("LOCAL_DELIVERY");
  expect(order.shipments[0]?.localDeliveryZoneId).not.toBeNull();
  await approveCodRiskForFulfillment(order.id);

  await authenticateAdmin(page);
  await page.goto("/admin/logistica");
  await page.getByRole("tab", { name: "Despachos y guías", exact: true }).click();
  const shipmentCard = page.locator("li").filter({ hasText: order.orderNumber });
  await shipmentCard.getByRole("button", { name: "Iniciar alistamiento" }).click();
  await expect(
    shipmentCard.getByRole("button", { name: "Sellar bultos y cuadrar contenido" }),
  ).toBeVisible();
  await shipmentCard.getByLabel("Peso (g)").fill("1250");
  await shipmentCard.getByLabel("Largo (mm)").fill("300");
  await shipmentCard.getByLabel("Ancho (mm)").fill("200");
  await shipmentCard.getByLabel("Alto (mm)").fill("100");
  await shipmentCard.getByRole("button", { name: "Sellar bultos y cuadrar contenido" }).click();
  await expect(
    shipmentCard.getByRole("button", { name: "Despachar entrega propia" }),
  ).toBeVisible();
  await shipmentCard.getByLabel("Nombre verificado del conductor").fill("Conductor E2E");
  await shipmentCard.getByLabel("Teléfono del conductor").fill("+573001234567");
  await shipmentCard.getByRole("button", { name: "Despachar entrega propia" }).click();
  await expect(shipmentCard.getByRole("button", { name: "Confirmar entrega" })).toBeVisible();
  await shipmentCard.getByRole("button", { name: "Confirmar entrega" }).click();
  await expect
    .poll(async () => {
      const fulfillment = await db.orderFulfillment.findFirstOrThrow({
        where: { shipmentId: order.shipments[0]!.id },
      });
      return fulfillment.status;
    })
    .toBe("DELIVERED");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
});

test("Aveonline multi-package UI reconciles timeout without blind reissue", async ({ page }) => {
  test.setTimeout(180_000);
  const aveonlineRunTag = randomUUID().slice(0, 8).toUpperCase();
  const aveonlineAccountName = `Aveonline E2E ${aveonlineRunTag}`;
  const reconciledTracking = `E2E-RECONCILED-${aveonlineRunTag}`;
  const secondTracking = `E2E-SECOND-${aveonlineRunTag}`;
  const aveonlineIdentity = createUniqueColombianIdentity();
  let createdAveonlineCredentialId: string | null = null;
  const createOperations: { reference: string; cashCents: bigint; cashOnDelivery: boolean }[] = [];
  const lookupReferences: string[] = [];
  const token = `e2e-aveonline-${"x".repeat(48)}`;
  let firstRequestKey = "";
  let firstCashPesos = "0";
  let mainLocation: {
    id: string;
    addressLine1: string | null;
    departmentCode: string | null;
    municipalityCode: string | null;
    phoneE164: string | null;
  } | null = null;
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const operation = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        tipo?: string;
        dsreferencia?: string;
        valorrecaudo?: string | number;
        productos?: Array<{ valorDeclarado?: number }>;
        contraentrega?: number;
        idasumecosto?: number;
        bloquegenerarguia?: string;
      };
      if (operation.tipo === "auth") {
        send(200, {
          status: "ok",
          token,
          cuentas: [{ usuarios: [{ id: "6077", razon: "Empresa E2E" }] }],
        });
        return;
      }
      if (operation.tipo === "listarAgentesPorEmpresaAuth") {
        send(200, {
          status: "ok",
          agentes: [
            {
              id: "2600",
              nombre: "Bodega Principal E2E",
              nombrecontacto: "Operador E2E",
              direccion: "Calle 93 # 13-24",
              telefono: "3001234567",
              idciudad: "BOGOTA(CUNDINAMARCA)",
              email: "logistica@example.test",
              identificacion: "9010000001",
              principal: "SI",
            },
          ],
        });
        return;
      }
      if (operation.tipo === "cotizarDoble") {
        const collectionPesos = Number(operation.valorrecaudo ?? 0);
        const declaredValuePesos = operation.productos?.[0]?.valorDeclarado;
        if (
          !Number.isSafeInteger(collectionPesos) ||
          collectionPesos < 0 ||
          typeof declaredValuePesos !== "number" ||
          !Number.isSafeInteger(declaredValuePesos)
        ) {
          send(400, { status: "error", message: "Invalid quote fixture operation" });
          return;
        }
        const cod = collectionPesos > 0;
        const transportPesos = 12_500;
        const collectionFeePesos = cod ? 500 : 0;
        send(200, {
          status: "ok",
          cotizaciones: [
            {
              numbererror: "-0-",
              codTransportadora: "29",
              nombreTransportadora: "ENVIA",
              diasentrega: 2,
              contraentrega: cod,
              valoracion: declaredValuePesos,
              valorTotal: transportPesos,
              valorOtrosRecaudos: collectionFeePesos,
              total: transportPesos + collectionFeePesos,
              ...(cod ? { valorrecaudo: String(collectionPesos) } : {}),
            },
          ],
        });
        return;
      }
      if (operation.tipo === "generarGuia2") {
        if (
          typeof operation.dsreferencia !== "string" ||
          typeof operation.valorrecaudo !== "string" ||
          !/^[0-9]+$/.test(operation.valorrecaudo) ||
          operation.bloquegenerarguia !== "1"
        ) {
          send(400, { status: "error", message: "Invalid fixture operation" });
          return;
        }
        createOperations.push({
          reference: operation.dsreferencia,
          cashCents: BigInt(operation.valorrecaudo) * 100n,
          cashOnDelivery:
            BigInt(operation.valorrecaudo) > 0n &&
            operation.contraentrega === 0 &&
            operation.idasumecosto === 0,
        });
        if (createOperations.length === 1) {
          firstRequestKey = operation.dsreferencia;
          firstCashPesos = operation.valorrecaudo;
          request.socket.destroy();
          return;
        }
        send(200, {
          status: "ok",
          resultado: {
            guia: {
              codigo: "0",
              numguia: secondTracking,
              idtransportador: "29",
              transportadora: "ENVIA",
              valorrecaudo: operation.valorrecaudo,
              dsreferencia: operation.dsreferencia,
            },
          },
        });
        return;
      }
      if (operation.tipo === "consultarGuia") {
        if (typeof operation.dsreferencia !== "string") {
          send(400, { status: "error", message: "Missing request key" });
          return;
        }
        lookupReferences.push(operation.dsreferencia);
        if (operation.dsreferencia !== firstRequestKey) {
          send(404, { status: "error", message: "Not found" });
          return;
        }
        send(200, {
          status: "ok",
          resultado: {
            guia: {
              codigo: "0",
              numguia: reconciledTracking,
              idtransportador: "29",
              transportadora: "ENVIA",
              valorrecaudo: firstCashPesos,
              dsreferencia: firstRequestKey,
              rutaguia: `https://app.aveonline.co/guia/${reconciledTracking}`,
            },
          },
        });
        return;
      }
      send(400, { status: "error", message: "Unsupported fixture operation" });
    } catch {
      send(500, { status: "error", message: "Fixture failure" });
    }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${address.port}`;

    await authenticateAdmin(page);
    await page.goto("/admin/integraciones");
    const aveonlineCard = page.getByTestId("integration-status-aveonline");
    await expect(aveonlineCard).toContainText("Sin configurar");
    const connectAveonline = aveonlineCard.getByRole("button", { name: "Conectar Aveonline" });
    await expect(connectAveonline).toBeEnabled();
    await connectAveonline.click();
    const credentialRegion = page.getByTestId("integration-drawer-aveonline");
    await credentialRegion
      .getByLabel("Nombre operativo de la integración")
      .fill(aveonlineAccountName);
    await credentialRegion.getByLabel("Usuario Aveonline").fill("fixture-user");
    await credentialRegion.getByLabel("Contraseña Aveonline").fill("fixture-password");
    await credentialRegion.getByLabel("ID de empresa").fill("6077");
    await credentialRegion.getByLabel("Código de empresa").fill("company-code");
    await credentialRegion.getByLabel("NIT o documento del remitente").fill("9010000001");
    await credentialRegion.getByLabel("Razón social del remitente").fill("Operador logístico E2E");
    await credentialRegion
      .getByLabel("Correo operativo del remitente")
      .fill("logistica@example.test");
    await credentialRegion.getByLabel("ID de agente").fill("2600");
    await credentialRegion.getByLabel("ID de transportador").fill("29");
    await credentialRegion.getByLabel("URL de autenticación").fill(`${origin}/auth`);
    await credentialRegion.getByLabel("URL de generación de guías").fill(`${origin}/labels`);
    await credentialRegion
      .getByLabel(/URL de conciliación/)
      .fill(`${origin}/lookup?dsreferencia={requestKey}`);
    await credentialRegion.getByRole("button", { name: "Cifrar y guardar credencial" }).click();
    await expect(page.getByText(/Credencial cifrada y registrada en LOCAL/)).toBeVisible();

    const aveonlineCredential = await db.integrationCredential.findFirstOrThrow({
      where: { provider: "aveonline", accountName: aveonlineAccountName },
      select: { id: true },
    });
    createdAveonlineCredentialId = aveonlineCredential.id;
    credentialIds.add(aveonlineCredential.id);

    mainLocation = await db.stockLocation.findFirstOrThrow({
      where: { code: "MAIN", type: "LOCAL_MAIN", deletedAt: null },
      select: {
        id: true,
        addressLine1: true,
        departmentCode: true,
        municipalityCode: true,
        phoneE164: true,
      },
    });
    await db.stockLocation.update({
      where: { id: mainLocation.id },
      data: {
        addressLine1: null,
        departmentCode: null,
        municipalityCode: null,
        phoneE164: null,
      },
    });
    await page.goto("/admin/logistica?tab=aveonline");
    const mainOrigin = page.getByTestId("logistics-origin-MAIN");
    await expect(mainOrigin).toHaveCount(1);
    const syncMainButton = mainOrigin.getByRole("button", {
      name: "Sincronizar desde Aveonline para MAIN",
      exact: true,
    });
    await expect(syncMainButton).toBeEnabled();
    await syncMainButton.click();
    await expect(
      mainOrigin.getByText(/Bodega MAIN sincronizada con el agente #2600.*11001/),
    ).toBeVisible();
    const syncedMain = await db.stockLocation.findUniqueOrThrow({
      where: { id: mainLocation.id },
    });
    expect(syncedMain.departmentCode).toBe("11");
    expect(syncedMain.municipalityCode).toBe("11001");
    expect(syncedMain.addressLine1).toBe("Calle 93 # 13-24");
    expect(syncedMain.phoneE164).toBe("+573001234567");
    const syncAudit = await db.adminActionLog.findFirst({
      where: { action: "STOCK_LOCATION_ORIGIN_SYNCED_AVEONLINE", targetId: syncedMain.id },
      orderBy: { createdAt: "desc" },
    });
    expect(syncAudit).not.toBeNull();
    expect(JSON.stringify(syncAudit?.metadata ?? {})).not.toContain("+573001234567");
    expect(JSON.stringify(syncAudit?.metadata ?? {})).not.toContain("logistica@example.test");

    await page.context().clearCookies();
    const email = `aveonline-${randomUUID()}@example.test`;
    await page.goto("/producto/sony-wh-1000xm5");
    await page.getByLabel("Cantidad").fill("2");
    await page.getByRole("button", { name: "Añadir al carrito" }).click();
    await expect(page.getByText(/Producto añadido/)).toBeVisible();
    await page.goto("/checkout");
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Nombres").fill("Laura");
    await page.getByLabel("Apellidos").fill("Rodríguez");
    await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
    await page.getByLabel("Teléfono").fill(aveonlineIdentity.phone);
    await page.getByLabel("Documento de identidad").fill(aveonlineIdentity.documentNumber);
    const municipality = page.getByLabel("Ciudad o municipio");
    await municipality.fill("bogota");
    await page.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
    await page.locator("#checkout-via-type").selectOption("Carrera");
    await page.locator("#checkout-via-number").fill("7");
    await page.locator("#checkout-cruce-number").fill("71-21");
    await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");
    await page.getByRole("button", { name: "Continuar al paso 2" }).click();
    await page.getByLabel(/Envío a domicilio/).check();
    await expect(page.locator('input[name="selectedShippingQuoteId"]:checked')).toHaveCount(1, {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Continuar al paso 3" }).click();
    await page.getByLabel(/Pago contraentrega/).check();
    await page.getByLabel(/Acepto los términos/).check();
    await page.getByLabel(/Autorizo el tratamiento/).check();
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
    await expect(page).toHaveURL(/\/recibo\//);
    const order = await db.order.findFirstOrThrow({
      where: { emailSnapshot: email },
      include: { shipments: true },
    });
    expect(order.fulfillmentMethod).toBe("HOME_DELIVERY");
    await approveCodRiskForFulfillment(order.id);

    await authenticateAdmin(page);
    await page.goto("/admin/logistica");
    await page.getByRole("tab", { name: "Despachos y guías", exact: true }).click();
    const shipmentCard = page.locator("li").filter({ hasText: order.orderNumber });
    await shipmentCard.getByRole("button", { name: "Iniciar alistamiento" }).click();
    await shipmentCard.getByRole("button", { name: "Añadir bulto" }).click();
    const firstDraft = shipmentCard.getByRole("group", { name: "Bulto 1", exact: true });
    const secondDraft = shipmentCard.getByRole("group", { name: "Bulto 2", exact: true });
    for (const [index, draft] of [firstDraft, secondDraft].entries()) {
      await draft.getByLabel("Peso (g)").fill(String(800 + index * 100));
      await draft.getByLabel("Largo (mm)").fill("300");
      await draft.getByLabel("Ancho (mm)").fill("200");
      await draft.getByLabel("Alto (mm)").fill("100");
      await draft.getByLabel(/máximo 2/).fill("1");
    }
    await shipmentCard.getByRole("button", { name: "Sellar bultos y cuadrar contenido" }).click();
    await expect(shipmentCard.getByRole("button", { name: "Solicitar guía" })).toHaveCount(2);

    const firstPackage = shipmentCard.locator("li").filter({ hasText: /^Bulto 1 ·/ });
    const secondPackage = shipmentCard.locator("li").filter({ hasText: /^Bulto 2 ·/ });
    await firstPackage.getByRole("button", { name: "Solicitar guía" }).click();
    await expect(firstPackage).toContainText("Por conciliar");
    await expect(firstPackage).toContainText("NETWORK_UNCERTAIN");
    await expect(
      firstPackage.getByRole("button", { name: "Conciliar con proveedor" }),
    ).toBeVisible();
    await expect(secondPackage).toContainText("Sellado");
    expect(createOperations).toHaveLength(1);
    expect(lookupReferences).toHaveLength(0);

    const reconciliationResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/admin/logistica",
    );
    await firstPackage.getByRole("button", { name: "Conciliar con proveedor" }).click();
    const actionResponse = await reconciliationResponse;
    expect(actionResponse.status()).toBe(200);
    const actionPayload = Buffer.from(
      (await actionResponse.body()).toString("utf8"),
      "latin1",
    ).toString("utf8");
    expect(actionPayload).toContain('"status":"success"');
    expect(actionPayload).toContain("Guía conciliada sin duplicar cobro.");
    await expect(page.getByText("Guía conciliada sin duplicar cobro.")).toBeVisible();
    await expect(firstPackage).toContainText("Con guía");
    await expect(firstPackage).toContainText(reconciledTracking);
    expect(createOperations).toHaveLength(1);
    expect(lookupReferences).toEqual([firstRequestKey]);

    await secondPackage.getByRole("button", { name: "Solicitar guía" }).click();
    await expect(secondPackage).toContainText("Con guía");
    await expect(secondPackage).toContainText(secondTracking);
    expect(createOperations).toHaveLength(2);
    expect(lookupReferences).toHaveLength(1);
    expect(new Set(createOperations.map((operation) => operation.reference)).size).toBe(2);
    expect(createOperations.every((operation) => operation.cashOnDelivery)).toBe(true);
    expect(createOperations.reduce((sum, operation) => sum + operation.cashCents, 0n)).toBe(
      order.totalCents,
    );

    const packages = await db.shipmentPackage.findMany({
      where: { shipmentId: order.shipments[0]!.id },
      orderBy: { packageNumber: "asc" },
    });
    expect(packages.map((record) => record.status)).toEqual(["LABELLED", "LABELLED"]);
    expect(packages.map((record) => record.requestKey)).toEqual(
      createOperations.map((operation) => operation.reference),
    );
    expect(packages.every((record) => record.requestStartedAt === null)).toBe(true);
    expect(packages.every((record) => record.lastError === null)).toBe(true);
    expect(new Set(packages.map((record) => record.trackingCode)).size).toBe(2);
    await expect
      .poll(
        async () =>
          (
            await db.orderFulfillment.findFirstOrThrow({
              where: { shipmentId: order.shipments[0]!.id },
            })
          ).status,
      )
      .toBe("LABELLED");
    expect(
      await db.shipmentEvent.count({
        where: { shipmentId: order.shipments[0]!.id, type: "LABEL_GENERATED" },
      }),
    ).toBe(2);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    if (createdAveonlineCredentialId) {
      await db.integrationCredential.updateMany({
        where: { id: createdAveonlineCredentialId, environment: "LOCAL", revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (mainLocation) {
      const snapshot = mainLocation;
      await db.stockLocation.update({
        where: { id: snapshot.id },
        data: {
          addressLine1: snapshot.addressLine1,
          departmentCode: snapshot.departmentCode,
          municipalityCode: snapshot.municipalityCode,
          phoneE164: snapshot.phoneE164,
        },
      });
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});
