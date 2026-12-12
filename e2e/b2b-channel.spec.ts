import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";

import { expect, test, type Page } from "@playwright/test";
import {
  clearCheckoutRateLimits,
  createUniqueColombianIdentity,
  installCheckoutTurnstileRoute,
} from "./checkout-turnstile";
import {
  captureCanonicalStockSnapshot,
  restoreCanonicalStockWithKardex,
  type CanonicalStockSnapshot,
} from "./canonical-state";

import {
  calculateColombianNitVerificationDigit,
  createTimeoutToken,
} from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
let db: ReturnType<typeof createDatabaseClient>;
let admin: { id: string; authUserId: string; email: string };
const geminiCredentialIds = new Set<string>();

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

async function expectAccessible(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations).toEqual([]);
}

let turnstileFixture: Server;

test.beforeAll(async () => {
  turnstileFixture = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/siteverify") {
      response.writeHead(404).end();
      return;
    }
    request.resume();
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          success: true,
          action: "b2b_lead",
          hostname: "127.0.0.1",
          "error-codes": [],
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    turnstileFixture.once("error", reject);
    turnstileFixture.listen(54427, "127.0.0.1", () => resolve());
  });
  db = createDatabaseClient({ databaseUrl, maxConnections: 8 });
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `b2b-e2e-admin-${randomUUID().slice(0, 8)}@example.test`,
      displayName: "Administrador B2B E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
});

test.afterAll(async () => {
  if (db) {
    if (geminiCredentialIds.size > 0) {
      await db.integrationCredential.updateMany({
        where: {
          id: { in: [...geminiCredentialIds] },
          provider: "gemini",
          environment: "LOCAL",
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }
    await db.$disconnect();
  }
  if (turnstileFixture) {
    await new Promise<void>((resolve, reject) => {
      turnstileFixture.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("B2B capture, MFA administration, proposal signature and receipt work end to end", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await clearCheckoutRateLimits();
  await installCheckoutTurnstileRoute(page);
  const runSuffix = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  const email = `b2b-e2e-${runSuffix.toLowerCase()}@example.test`;
  const legalName = `Comercializadora E2E-${runSuffix}`;
  const nitBase = `901${String(parseInt(runSuffix.slice(0, 6), 16) % 1_000_000).padStart(6, "0")}`;
  const uniqueTaxId = `${nitBase}-${calculateColombianNitVerificationDigit(nitBase)}`;
  const listCode = `B2B-E2E-${runSuffix}`;
  const identity = createUniqueColombianIdentity();
  let createdGeminiCredentialId: string | null = null;
  let canonicalVariantSnapshot: CanonicalStockSnapshot | null = null;
  try {
    await page.goto("/empresas");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Tecnología para tu operación",
    );
    await page.getByLabel("Razón social").fill(legalName);
    await page.getByLabel("Nombre comercial (opcional)").fill(`B2B ${runSuffix}`);
    await page.getByLabel("NIT con dígito de verificación").fill(uniqueTaxId);
    await page.getByLabel("Nombres").fill("Laura");
    await page.getByLabel("Apellidos").fill("Rodríguez");
    await page.getByLabel("Correo de trabajo").fill(email);
    await page.getByLabel("Teléfono").fill(`+57 ${identity.phone}`);
    await page
      .getByLabel("¿Qué necesita tu empresa?")
      .fill("Compra de una unidad tecnológica con propuesta, entrega e impuestos verificados.");
    await page.getByLabel(/Autorizo el tratamiento de datos/).check();
    await expect(page.locator('input[name="turnstileToken"]')).toHaveValue(/^e2e_/, {
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Solicitar propuesta comercial" }).click();
    await expect(page.getByRole("heading", { name: "Solicitud registrada" })).toBeVisible({
      timeout: 30_000,
    });
    await expectAccessible(page);
    const opportunity = await db.opportunity.findFirstOrThrow({
      where: { contact: { email } },
      include: { organization: true, contact: true },
    });
    expect(opportunity.organization.legalName).toBe(legalName);
    const geminiCredential = await db.integrationCredential.create({
      data: {
        provider: "gemini",
        environment: "LOCAL",
        accountName: `gemini-e2e-${runSuffix}`,
        keyVersion: 1,
        nonce: randomBytes(12),
        ciphertext: randomBytes(64),
        authTag: randomBytes(16),
        createdByAdminUserId: admin.id,
      },
    });
    createdGeminiCredentialId = geminiCredential.id;
    geminiCredentialIds.add(geminiCredential.id);

    await authenticateAdmin(page, 900);
    await page.goto(`/admin/b2b/${opportunity.id}`);
    await page.getByRole("tab", { name: /^Copiloto 0-PII/ }).click();
    await expect(
      page.getByText("Confirma tu autenticador para habilitar el Copiloto 0-PII", { exact: false }),
    ).toBeVisible();
    await expect(page.getByLabel("Credencial Gemini")).toHaveCount(0);

    await authenticateAdmin(page);
    await page.goto(`/admin/b2b/${opportunity.id}`);
    await page.getByRole("tab", { name: /^Copiloto 0-PII/ }).click();
    await expect(page.getByLabel("Credencial Gemini")).toBeVisible();

    await authenticateAdmin(page, 900);
    await page.goto("/admin/b2b");
    await page.getByRole("tab", { name: /^Listas de precios/ }).click();
    const staleCreateBtn = page.getByRole("button", {
      name: "Crear lista de precios",
      exact: true,
    });
    await expect(staleCreateBtn).toBeEnabled();
    await staleCreateBtn.click();
    const staleCreateDrawer = page.getByTestId("b2b-price-list-create-drawer");
    await staleCreateDrawer.locator("#price-code-new").fill(`STALE-${runSuffix}`);
    await staleCreateDrawer.locator("#price-name-new").fill("Intento MFA vencido");
    await staleCreateDrawer.getByRole("button", { name: "Crear lista en borrador" }).click();
    await expect(
      staleCreateDrawer.getByText("Confirma tu autenticador antes de ejecutar esta operación B2B."),
    ).toBeVisible();

    await authenticateAdmin(page);
    await page.goto("/admin/b2b");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Canal B2B");
    await expectAccessible(page);
    await page.getByRole("tab", { name: /^Listas de precios/ }).click();
    const createListBtn = page.getByRole("button", { name: "Crear lista de precios", exact: true });
    await expect(createListBtn).toBeEnabled();
    await createListBtn.click();
    const createDrawer = page.getByTestId("b2b-price-list-create-drawer");
    await createDrawer.locator("#price-code-new").fill(listCode);
    await createDrawer.locator("#price-name-new").fill("Lista E2E");
    await createDrawer.getByRole("button", { name: "Crear lista en borrador" }).click();
    await expect(createDrawer.getByText(`Lista ${listCode} creada como borrador.`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(createDrawer).toBeHidden();
    await page
      .getByRole("link", { name: new RegExp(listCode) })
      .first()
      .click();

    const sellableVariants = await db.productVariant.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        product: {
          status: "ACTIVE",
          deletedAt: null,
          brand: { deletedAt: null },
          category: { deletedAt: null },
          variants: { none: { isDefault: false } },
        },
      },
      select: {
        sku: true,
        priceCents: true,
        product: { select: { slug: true } },
        stockLevels: {
          where: { location: { deletedAt: null, type: { not: "QUARANTINE" } } },
          select: { onHand: true, committed: true, safetyStock: true },
        },
      },
      orderBy: { sku: "asc" },
      take: 100,
    });
    const variant = sellableVariants.find(
      (candidate) =>
        candidate.stockLevels.reduce(
          (available, level) =>
            available + Math.max(0, level.onHand - level.committed - level.safetyStock),
          0,
        ) > 0,
    );
    expect(variant).toBeDefined();
    if (!variant)
      throw new Error("No sellable variant with effective stock is available for B2B E2E.");
    canonicalVariantSnapshot = await captureCanonicalStockSnapshot(db, variant.sku, "MAIN");
    const discountedUnitPriceCents = ((variant.priceCents * 90n) / 10_000n) * 100n;
    const unitPriceCents = discountedUnitPriceCents > 0n ? discountedUnitPriceCents : 100n;
    await page.locator('input[id^="item-sku-"]').fill(variant.sku);
    await page.locator('input[id^="item-price-"]').fill((unitPriceCents / 100n).toString());
    await page.getByRole("button", { name: "Guardar precio" }).click();
    await expect(
      page.getByText("Precio de variante guardado y versión de la lista incrementada."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Activar lista" }).click();
    await expect(page.getByText("Activa · control de versión 2")).toBeVisible();

    await page.getByRole("tab", { name: /^Asignación a organizaciones/ }).click();
    const assignment = page.locator("form").filter({ hasText: legalName }).last();
    await assignment
      .getByLabel("Lista asignada")
      .selectOption({ label: `${listCode} · Lista E2E` });
    await assignment.getByRole("button", { name: "Asignar" }).click();
    await expect(page.getByText("Lista asignada a la organización.")).toBeVisible();
    const invalidAdminOpportunity = await page.goto("/admin/b2b/not-a-uuid");
    expect(invalidAdminOpportunity?.headers()["x-robots-tag"] ?? (await page.content())).toContain(
      "noindex",
    );
    await page.goto("/admin/b2b");
    await page.getByRole("link", { name: legalName }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(legalName);
    await page.getByRole("tab", { name: "Nueva propuesta", exact: true }).click();
    await page.locator('input[id^="proposal-sku-"]').fill(variant.sku);
    await page.locator('input[id^="proposal-quantity-"]').fill("1");
    await page
      .getByLabel("Condiciones comerciales (opcional)")
      .fill("Pago pendiente y entrega validada durante la conversión E2E.");
    await page.getByRole("button", { name: "Crear nueva versión en borrador" }).click();
    await expect(
      page.getByText("Borrador 1 creado con impuestos y totales sellados."),
    ).toBeVisible();
    await page.getByRole("tab", { name: /^Versiones de propuesta/ }).click();
    const proposalCard = page.locator("article").filter({ hasText: "Versión 1" }).first();
    await proposalCard.getByRole("button", { name: "Emitir y generar enlace" }).click();
    const proposalUrl = await page.getByLabel("Enlace privado emitido").inputValue();
    expect(proposalUrl).toContain("/propuesta/");
    const proposalId = await db.opportunityProposal.findFirstOrThrow({
      where: { opportunityId: opportunity.id },
    });
    expect(proposalId.status).toBe("SENT");
    expect(proposalId.publicTokenHash).toHaveLength(32);

    const stockLevels = await db.stockLevel.findMany({
      where: {
        variant: { sku: variant.sku },
        location: { deletedAt: null, type: { not: "QUARANTINE" } },
      },
      select: { onHand: true, committed: true, safetyStock: true },
    });
    const availableBefore = stockLevels.reduce(
      (total, level) => total + Math.max(0, level.onHand - level.committed - level.safetyStock),
      0,
    );
    const availabilityCopy = (available: number) =>
      available > 0 ? `${available} ${available === 1 ? "disponible" : "disponibles"}` : "Agotada";
    const cachedPdp = await page.request.get(`/producto/${variant.product.slug}`);
    expect(cachedPdp.status()).toBe(200);
    expect(await cachedPdp.text()).toContain(availabilityCopy(availableBefore));

    const proposalResponse = await page.goto(proposalUrl);
    expect(proposalResponse?.headers()["cache-control"]).toContain("no-store");
    expect(proposalResponse?.headers()["x-robots-tag"]).toContain("noindex");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(legalName);
    const proposalHtml = await page.content();
    expect(proposalHtml).not.toContain(email);
    expect(proposalHtml).not.toContain(uniqueTaxId);
    await expectAccessible(page);
    await page.getByLabel("Quien acepta y firma").fill("Laura Rodríguez");
    await page.getByLabel("Documento del firmante").fill("1020304050");
    await page.getByLabel("Departamento").selectOption("11");
    const municipality = page.getByLabel("Municipio");
    await municipality.fill("bogota");
    await page
      .getByRole("listbox", { name: "Municipios DANE" })
      .getByRole("option", { name: /Bogotá, D\.C\./i })
      .click();
    await page.getByLabel("Dirección").fill("Carrera 7 # 71-21");
    await page.getByLabel("Quien recibe el pedido").fill("Laura Rodríguez");
    await page.getByLabel(/Acepto los términos/).check();
    await page.getByLabel(/Autorizo el tratamiento de datos necesario/).check();
    await page.getByLabel(/Declaro que estoy autorizado/).check();
    await page.getByRole("button", { name: "Firmar propuesta y crear pedido" }).click();
    await page.waitForURL(/\/recibo\//, { timeout: 30_000 });
    await expect(page.getByText(/Pedido registrado|pago pendiente/i).first()).toBeVisible();

    const converted = await db.opportunityProposal.findFirstOrThrow({
      where: { id: proposalId.id },
      include: { order: true, opportunity: true },
    });
    expect(converted.status).toBe("CONVERTED");
    expect(converted.orderId).not.toBeNull();
    expect(converted.order?.totalCents).toBe(converted.totalCents);
    expect(converted.opportunity.status).toBe("WON");
    expect(converted.signerDocumentNumber).toBe("1020304050");
    await page.goto(`/producto/${variant.product.slug}`);
    await expect(page.getByText(availabilityCopy(availableBefore - 1))).toBeVisible();
    await page.goto(proposalUrl);
    await expect(
      page.getByRole("heading", { name: "Propuesta convertida en pedido" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Abrir recibo del pedido" }).click();
    await page.waitForURL(/\/recibo\//);
  } finally {
    await restoreCanonicalStockWithKardex(db, canonicalVariantSnapshot).catch(() => undefined);
    if (createdGeminiCredentialId) {
      await db.integrationCredential.updateMany({
        where: {
          id: createdGeminiCredentialId,
          provider: "gemini",
          environment: "LOCAL",
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }
  }
});
