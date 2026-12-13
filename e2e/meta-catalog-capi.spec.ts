import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient, IntegrationEnvironment } from "../packages/db/dist/index.js";
import {
  IntegrationCredentialVault,
  MetaCapiService,
  createCredentialKeyRing,
} from "../packages/integrations/dist/index.js";
import { seedCatalogFixture } from "../scripts/lib/catalog-test-fixture.mjs";
import { seedCheckoutFixture } from "../scripts/lib/checkout-test-fixture.mjs";
import { seedInventoryFixture } from "../scripts/lib/inventory-test-fixture.mjs";
import {
  startMetaCapiFixture,
  type MetaCapiFixtureCall,
} from "../scripts/lib/meta-capi-fixture.mjs";
import { retireTemporaryStockLocation } from "./canonical-state";
import { seedPricingFixture } from "../scripts/lib/pricing-test-fixture.mjs";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const workerSecret =
  process.env.DOMAIN_WORKER_CRON_SECRET ?? "e2e-domain-worker-scheduler-secret-32-chars";
const pixelId = "123456789012345";
const accessToken = "e2e-meta-access-token-not-production-123456789";
let db: ReturnType<typeof createDatabaseClient>;
let sql: import("pg").Client;
let admin: { id: string; authUserId: string; email: string };
let analyst: { id: string; authUserId: string; email: string };
let fixture: Awaited<ReturnType<typeof startMetaCapiFixture>>;
let vault: IntegrationCredentialVault;
let service: MetaCapiService;
let behavior: ((call: MetaCapiFixtureCall) => { destroy?: boolean } | undefined) | undefined;

async function authenticateAdmin(
  page: Page,
  mfaAgeSeconds = 30,
  targetAdmin: { authUserId: string; email: string } = admin,
) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for authenticated E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: targetAdmin.authUserId,
    email: targetAdmin.email,
    factorId: randomUUID(),
    aal: "aal2",
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: targetAdmin.authUserId,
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

const restoredGlobalWholesaleTierIds = new Set<string>();
const createdCredentialIds = new Set<string>();
const allSpecCreatedCredentialIds = new Set<string>();
const createdLocationIds = new Set<string>();

async function revokeCredentialsByIds(ids: readonly string[]) {
  if (!db || ids.length === 0) return;
  await db.integrationCredential.updateMany({
    where: { id: { in: [...ids] }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function cleanupSpecResources() {
  if (!db) return;
  if (restoredGlobalWholesaleTierIds.size > 0) {
    const tierIds = [...restoredGlobalWholesaleTierIds];
    restoredGlobalWholesaleTierIds.clear();
    await db.wholesaleTier
      .updateMany({
        where: { id: { in: tierIds } },
        data: { deletedAt: null },
      })
      .catch(() => undefined);
  }
  if (createdCredentialIds.size > 0) {
    const credentialIds = [...createdCredentialIds];
    createdCredentialIds.clear();
    await revokeCredentialsByIds(credentialIds).catch(() => undefined);
  }
  if (createdLocationIds.size > 0) {
    const locationIds = [...createdLocationIds];
    createdLocationIds.clear();
    for (const locationId of locationIds) {
      await retireTemporaryStockLocation(db, locationId).catch(() => undefined);
    }
  }
}

async function seedScenario() {
  await sql.query("BEGIN");
  let scenario: Awaited<ReturnType<typeof seedCatalogFixture>>;
  let checkout: Awaited<ReturnType<typeof seedCheckoutFixture>>;
  let wompiCredentialId = "";
  try {
    const activeGlobalTiers = await sql.query<{ id: string }>(
      `SELECT "id" FROM "WholesaleTier" WHERE "scope" = 'GLOBAL' AND "deletedAt" IS NULL`,
    );
    for (const row of activeGlobalTiers.rows) restoredGlobalWholesaleTierIds.add(row.id);
    await sql.query(
      `UPDATE "WholesaleTier" SET "deletedAt" = CURRENT_TIMESTAMP WHERE "scope" = 'GLOBAL' AND "deletedAt" IS NULL`,
    );
    scenario = await seedCatalogFixture(sql);
    await sql.query(`UPDATE "Customer" SET "phoneE164" = '+573001234567' WHERE "id" = $1`, [
      scenario.customerId,
    ]);
    const inventory = await seedInventoryFixture(sql, scenario);
    createdLocationIds.add(inventory.locationId);
    const pricing = await seedPricingFixture(sql, scenario);
    checkout = await seedCheckoutFixture(sql, {
      catalog: scenario,
      inventory,
      pricing,
      adminId: admin.id,
    });
    wompiCredentialId = randomUUID();
    createdCredentialIds.add(wompiCredentialId);
    allSpecCreatedCredentialIds.add(wompiCredentialId);
    const wompiAttemptId = randomUUID();
    await sql.query(
      `INSERT INTO "IntegrationCredential" (
        "id", "provider", "environment", "accountName", "keyVersion", "nonce", "ciphertext", "authTag", "createdByAdminUserId"
      ) VALUES ($1, 'wompi', 'LOCAL', $2, 1, $3, $4, $5, $6)`,
      [
        wompiCredentialId,
        `meta-e2e-wompi-${randomUUID().slice(0, 8)}`,
        randomBytes(12),
        randomBytes(32),
        randomBytes(16),
        admin.id,
      ],
    );
    await sql.query(
      `INSERT INTO "PaymentAttempt" (
        "id", "orderId", "provider", "environment", "status", "idempotencyKey", "requestHash",
        "reference", "amountCents", "credentialId", "providerStatus", "completedAt"
      ) VALUES ($1, $2, 'WOMPI', 'LOCAL', 'SUCCEEDED', $3, $4, $5, 195000, $6, 'APPROVED', CURRENT_TIMESTAMP)`,
      [
        wompiAttemptId,
        checkout.orderId,
        `meta-e2e-wompi-${randomUUID()}`,
        randomBytes(32),
        randomUUID(),
        wompiCredentialId,
      ],
    );
    await sql.query(
      `INSERT INTO "PaymentTransaction" (
        "attemptId", "provider", "kind", "status", "amountCents", "externalId", "requestHash", "completedAt"
      ) VALUES ($1, 'WOMPI', 'CAPTURE', 'SUCCEEDED', 195000, $2, $3, CURRENT_TIMESTAMP)`,
      [wompiAttemptId, `trx-${randomUUID()}`, randomBytes(32)],
    );
    await sql.query("COMMIT");
  } catch (error) {
    await sql.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
  const catalog = scenario!;
  await db.productMedia.deleteMany({
    where: { productId: catalog.productId, variantId: catalog.variantId },
  });
  await db.productMedia.create({
    data: {
      productId: catalog.productId,
      variantId: catalog.variantId,
      mediaType: "IMAGE",
      status: "READY",
      storageKey: `e2e/meta/${randomUUID()}/picture.webp`,
      mimeType: "image/webp",
      altText: "Producto Meta E2E",
      width: 1200,
      height: 1200,
    },
  });
  await db.consent.create({
    data: {
      customerId: catalog.customerId,
      purpose: "ADVERTISING",
      status: "GRANTED",
      source: "e2e-checkout",
      policyVersion: "1.1.0",
      proofHash: randomBytes(32),
      occurredAt: new Date(Date.now() - 60_000),
    },
  });
  const order = await db.order.findUniqueOrThrow({ where: { id: checkout!.orderId } });
  return {
    catalog,
    checkout: checkout!,
    orderNumber: order.orderNumber,
    paidAt: new Date(),
    wompiCredentialId,
  };
}

async function enqueueScenario(scenario: Awaited<ReturnType<typeof seedScenario>>) {
  const result = await service.enqueuePurchase({
    orderId: scenario.checkout.orderId,
    paidAt: scenario.paidAt,
  });
  expect(result.status).toBe("ENQUEUED");
  if (result.status !== "ENQUEUED") throw new Error("Meta event was not enqueued.");
  return { ...scenario, metaEventId: result.metaEventId };
}

async function makeScenario() {
  return enqueueScenario(await seedScenario());
}

async function createSpecMetaCredential(labelPrefix = "Meta E2E") {
  const plaintext = Uint8Array.from(
    new TextEncoder().encode(JSON.stringify({ pixelId, accessToken, testEventCode: "TESTE2E1" })),
  );
  try {
    const createdMeta = await vault.create({
      provider: "meta",
      accountName: `${labelPrefix} ${randomUUID().slice(0, 8)}`,
      plaintext,
      actorAdminUserId: admin.id,
    });
    createdCredentialIds.add(createdMeta.id);
    allSpecCreatedCredentialIds.add(createdMeta.id);
    return createdMeta;
  } finally {
    plaintext.fill(0);
  }
}

async function runWorker(page: Page, metaEventId: string, expected: string) {
  const delayedRows = await db.domainOutbox.findMany({
    where: {
      processedAt: null,
      failedAt: null,
      aggregateId: { not: metaEventId },
    },
    select: { id: true, availableAt: true },
  });
  if (delayedRows.length > 0) {
    await db.domainOutbox.updateMany({
      where: { id: { in: delayedRows.map((row) => row.id) } },
      data: { availableAt: new Date(Date.now() + 3_600_000) },
    });
  }
  try {
    const response = await page.request.post("/api/jobs/domain-events", {
      headers: { authorization: `Bearer ${workerSecret}` },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    await expect
      .poll(
        async () =>
          (await db.metaCapiEvent.findUniqueOrThrow({ where: { id: metaEventId } })).status,
      )
      .toBe(expected);
  } finally {
    for (const row of delayedRows) {
      await db.domainOutbox
        .updateMany({
          where: { id: row.id, processedAt: null, failedAt: null },
          data: { availableAt: row.availableAt },
        })
        .catch(() => undefined);
    }
  }
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  sql = new pg.Client({ connectionString: databaseUrl });
  await sql.connect();
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `meta-admin-${randomUUID()}@example.test`,
      displayName: "Administrador Meta E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  analyst = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `meta-analyst-${randomUUID()}@example.test`,
      displayName: "Analista Financiero Meta E2E",
      role: "FINANCE_ANALYST",
      status: "ACTIVE",
    },
  });
  fixture = await startMetaCapiFixture({ port: 54427, onEvent: (call) => behavior?.(call) });
  const keys = process.env.INTEGRATION_CREDENTIAL_KEYS_LOCAL;
  if (!keys) throw new Error("INTEGRATION_CREDENTIAL_KEYS_LOCAL is required for Meta E2E.");
  const ring = createCredentialKeyRing({
    environment: IntegrationEnvironment.LOCAL,
    activeVersion: 1,
    serializedKeys: keys,
  });
  vault = new IntegrationCredentialVault(db, ring);
  service = new MetaCapiService(db, {
    environment: IntegrationEnvironment.LOCAL,
    publicSiteUrl: "http://127.0.0.1:4110",
    vault,
    apiUrl: fixture.origin,
    allowLoopback: true,
  });
});

test.beforeEach(() => {
  fixture.calls.length = 0;
  behavior = undefined;
});

test.afterAll(async () => {
  if (db) {
    await cleanupSpecResources();
    await db.$disconnect();
  }
  if (sql) await sql.end();
  if (fixture) await fixture.stop();
});

test.describe("Meta Catalog and CAPI workflows", () => {
  test.afterAll(async () => {
    await cleanupSpecResources();
  });

  test("Meta credential, catalog feed and Purchase dispatch work through the standalone worker", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const accountName = `Meta E2E ${randomUUID().slice(0, 8)}`;
    let uiCredentialId: string | null = null;
    try {
      const seeded = await seedScenario();
      await authenticateAdmin(page);
      await page.goto("/admin/integraciones");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integraciones y bóveda");
      const connectMeta = page.getByRole("button", { name: "Conectar Meta CAPI" });
      await expect(connectMeta).toBeEnabled();
      await connectMeta.click();
      const wizard = page.getByTestId("integration-drawer-meta");
      await expect(
        wizard.getByRole("button", { name: "Cifrar y guardar credencial", exact: true }),
      ).toBeEnabled();
      await wizard.getByLabel("Nombre operativo de la integración").fill(accountName);
      await wizard.getByLabel("ID numérico del píxel").fill(pixelId);
      await wizard.getByLabel("Token de acceso del sistema de Meta").fill(accessToken);
      await wizard.getByLabel(/Código de eventos de prueba/).fill("TESTE2E1");
      await wizard
        .getByRole("button", { name: "Cifrar y guardar credencial", exact: true })
        .click();
      await expect
        .poll(async () => {
          const credential = await db.integrationCredential.findFirst({
            where: { provider: "meta", environment: "LOCAL", revokedAt: null, accountName },
            select: { id: true },
          });
          return credential !== null;
        })
        .toBe(true);
      const credential = await db.integrationCredential.findFirstOrThrow({
        where: { provider: "meta", environment: "LOCAL", revokedAt: null, accountName },
      });
      uiCredentialId = credential.id;
      createdCredentialIds.add(credential.id);
      allSpecCreatedCredentialIds.add(credential.id);
      expect(credential.keyVersion).toBe(1);
      await expect(page.getByText("Credencial cifrada y registrada en LOCAL.")).toBeVisible();
      const createAudit = await db.adminActionLog.findFirstOrThrow({
        where: { targetId: credential.id, action: "INTEGRATION_CREDENTIAL_CREATED" },
      });
      expect(createAudit.metadata).not.toHaveProperty("accountName");
      expect(JSON.stringify(createAudit.metadata)).not.toContain(accountName);
      expect(JSON.stringify(createAudit.metadata)).not.toContain("Meta E2E");
      expect(JSON.stringify(createAudit.metadata)).not.toContain(accessToken);
      await page.reload();
      await page.getByRole("tab", { name: "Credenciales registradas", exact: true }).click();
      const credentialItem = page.getByRole("listitem").filter({ hasText: credential.id });
      await expect(credentialItem).toContainText(`Credencial ${credential.id}`);
      await expect(credentialItem).toContainText("Meta Conversions API · LOCAL");
      await expect(credentialItem).toContainText("Activa");
      expect(await page.content()).not.toContain(accountName);
      expect(await page.content()).not.toContain("Meta E2E");
      expect(await page.content()).not.toContain(accessToken);

      const scenario = await enqueueScenario(seeded);
      await page.getByRole("tab", { name: "Meta y eventos", exact: true }).click();
      await page.getByRole("button", { name: "Actualizar feed", exact: true }).click();
      await expect(
        page.getByText("Feed Meta actualizado con el catálogo e inventario vigentes."),
      ).toBeVisible();
      const refreshAudit = await db.adminActionLog.findFirstOrThrow({
        where: {
          action: "META_CATALOG_FEED_REFRESHED",
          targetType: "MetaCatalogFeed",
          targetId: "LOCAL",
          actorAdminUserId: admin.id,
        },
      });
      expect(refreshAudit.actorAdminUserId).toBe(admin.id);
      const feed = await page.request.get("/api/feeds/meta-catalog");
      expect(feed.status()).toBe(200);
      expect(feed.headers()["content-type"]).toContain("text/csv");
      expect(feed.headers()["x-robots-tag"]).toContain("noindex, nofollow, noarchive");
      expect(feed.headers()["x-content-type-options"]).toBe("nosniff");
      expect(feed.headers()["cache-control"]).toContain("no-store");
      const csv = await feed.text();
      expect(csv).toContain("id,title,description,availability,condition,price,link,image_link");
      expect(csv).toContain(scenario.catalog.variantId);
      expect(csv).toContain("1000.00 COP");
      expect(csv).toContain("e2e/meta/");
      expect(csv).not.toContain("@example.test");

      await runWorker(page, scenario.metaEventId, "SENT");
      const sent = await db.metaCapiEvent.findUniqueOrThrow({
        where: { id: scenario.metaEventId },
      });
      expect(sent.eventId).toBe(`purchase:${scenario.checkout.orderId}`);
      expect(sent.externalIdHash).toBeNull();
      expect(sent.emailHash).toBeNull();
      expect(sent.phoneHash).toBeNull();
      const call = fixture.calls.at(-1);
      expect(call?.authorization).toBe(`Bearer ${accessToken}`);
      expect(call?.body.test_event_code).toBe("TESTE2E1");
      expect(call?.body.data[0]?.event_id).toBe(`purchase:${scenario.checkout.orderId}`);
      expect(call?.body.data[0]?.custom_data.value).toBe(1950);
      expect(call?.rawBody).not.toContain("@example.test");
      expect(call?.rawBody).not.toContain("3001234567");

      await page.goto(`/admin/integraciones?tab=meta&metaRefresh=${randomUUID()}#meta-capi`);
      const sentItem = page.getByRole("listitem").filter({
        has: page.getByRole("heading", { name: `Compra · ${scenario.orderNumber}` }),
      });
      await expect(sentItem.getByText("Recibido por Meta", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Abrir feed CSV" })).toHaveAttribute(
        "href",
        "/api/feeds/meta-catalog",
      );
      const accessibility = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(accessibility.violations).toEqual([]);
    } finally {
      if (!uiCredentialId) {
        const orphan = await db.integrationCredential
          .findFirst({
            where: { provider: "meta", environment: "LOCAL", revokedAt: null, accountName },
            select: { id: true },
          })
          .catch(() => null);
        if (orphan) {
          uiCredentialId = orphan.id;
          allSpecCreatedCredentialIds.add(orphan.id);
        }
      }
      if (uiCredentialId) {
        await revokeCredentialsByIds([uiCredentialId]).catch(() => undefined);
      }
    }
  });

  test("an uncertain Meta result requires audited MFA reconciliation before an identical retry", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    let firstCall = true;
    behavior = () => {
      if (!firstCall) return undefined;
      firstCall = false;
      return { destroy: true };
    };
    await createSpecMetaCredential("Meta Retry E2E");
    const scenario = await makeScenario();
    await runWorker(page, scenario.metaEventId, "UNCERTAIN");
    expect(fixture.calls).toHaveLength(1);

    await authenticateAdmin(page, 30, analyst);
    await page.goto("/admin/integraciones?tab=meta#meta-capi");
    await expect(
      page.getByRole("heading", { name: `Compra · ${scenario.orderNumber}` }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Actualizar feed" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Conciliar con MFA" })).toHaveCount(0);

    await authenticateAdmin(page);
    await page.goto(`/admin/integraciones?tab=meta&metaRefresh=${randomUUID()}#meta-capi`);
    await expect(
      page.getByRole("heading", { name: `Compra · ${scenario.orderNumber}` }),
    ).toBeVisible();
    await expect(page.getByText("Resultado incierto", { exact: true })).toBeVisible();
    const eventItem = page.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: `Compra · ${scenario.orderNumber}` }),
    });
    await expect(eventItem.getByRole("button", { name: "Conciliar con MFA" })).toBeEnabled();
    await eventItem.getByLabel("Resolución").selectOption("RETRY");
    await eventItem.getByLabel("Referencia de conciliación").fill("EM-E2E-REVIEW-1");
    await eventItem.getByRole("button", { name: "Conciliar con MFA" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Confirmar reintento", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await db.metaCapiEvent.findUniqueOrThrow({ where: { id: scenario.metaEventId } }))
            .version,
      )
      .toBe(1);
    await runWorker(page, scenario.metaEventId, "SENT");
    await page.goto(`/admin/integraciones?tab=meta&metaRefresh=${randomUUID()}#meta-capi`);
    await expect(eventItem.getByText("Recibido por Meta", { exact: true })).toBeVisible();
    expect(fixture.calls).toHaveLength(2);
    expect(fixture.calls[0]?.body.data[0]?.event_id).toBe(fixture.calls[1]?.body.data[0]?.event_id);
    const audit = await db.adminActionLog.findFirstOrThrow({
      where: { targetId: scenario.metaEventId, action: "META_CAPI_RETRY_RECONCILED" },
    });
    expect(audit.actorAdminUserId).toBe(admin.id);
    expect(audit.metadata).toMatchObject({ reference: "EM-E2E-REVIEW-1", resolution: "RETRY" });
  });
});

test("canary: preserves a valid foreign Meta credential after spec cleanup while revoking only spec-owned UUIDs", async () => {
  test.setTimeout(150_000);
  // 1. Every credential created by the preceding workflow tests must already be closed by its UUID
  if (allSpecCreatedCredentialIds.size > 0) {
    const previousSpecCredentials = await db.integrationCredential.findMany({
      where: { id: { in: [...allSpecCreatedCredentialIds] } },
      select: { id: true, revokedAt: true },
    });
    expect(previousSpecCredentials).toHaveLength(allSpecCreatedCredentialIds.size);
    for (const row of previousSpecCredentials) {
      expect(row.revokedAt).not.toBeNull();
    }
  }

  // 2. Self-contained proof that spec-owned Meta credentials are closed by UUID during cleanup
  //    (unique partial index IntegrationCredential_meta_active_unique enforces 1 active Meta credential per environment)
  const specMeta = await createSpecMetaCredential("Meta Spec Canary Check");
  await cleanupSpecResources();
  const closedSpecMeta = await db.integrationCredential.findUniqueOrThrow({
    where: { id: specMeta.id },
    select: { revokedAt: true },
  });
  expect(closedSpecMeta.revokedAt).not.toBeNull();

  // 3. Create valid foreign Meta canary credentials (LOCAL and STG) after beforeAll, NOT tracked in createdCredentialIds
  const keys = process.env.INTEGRATION_CREDENTIAL_KEYS_LOCAL;
  if (!keys) throw new Error("INTEGRATION_CREDENTIAL_KEYS_LOCAL is required for Meta E2E.");
  const stgRing = createCredentialKeyRing({
    environment: IntegrationEnvironment.STG,
    activeVersion: 1,
    serializedKeys: keys,
  });
  const stgVault = new IntegrationCredentialVault(db, stgRing);

  const canaryLocalPayload = {
    pixelId: "987654321098765",
    accessToken: "e2e-meta-canary-local-token-not-production-987654321",
    testEventCode: "TESTCAN1",
  };
  const canaryStgPayload = {
    pixelId: "112233445566778",
    accessToken: "e2e-meta-canary-stg-token-not-production-112233445",
    testEventCode: "TESTCAN2",
  };
  const localPlaintext = Uint8Array.from(
    new TextEncoder().encode(JSON.stringify(canaryLocalPayload)),
  );
  const stgPlaintext = Uint8Array.from(new TextEncoder().encode(JSON.stringify(canaryStgPayload)));

  let canaryLocalId: string | null = null;
  let canaryStgId: string | null = null;
  try {
    try {
      const canaryLocal = await vault.create({
        provider: "meta",
        accountName: `Meta Canary LOCAL ${randomUUID().slice(0, 8)}`,
        plaintext: localPlaintext,
        actorAdminUserId: admin.id,
      });
      canaryLocalId = canaryLocal.id;
    } finally {
      localPlaintext.fill(0);
    }
    try {
      const canaryStg = await stgVault.create({
        provider: "meta",
        accountName: `Meta Canary STG ${randomUUID().slice(0, 8)}`,
        plaintext: stgPlaintext,
        actorAdminUserId: admin.id,
      });
      canaryStgId = canaryStg.id;
    } finally {
      stgPlaintext.fill(0);
    }

    // Seed a spec-owned credential (tracked in createdCredentialIds) alongside the active foreign Meta canaries
    const seeded = await seedScenario();

    // Execute the exact cleanup used by afterAll: must revoke ONLY spec-owned UUIDs, never foreign Meta credentials
    await cleanupSpecResources();

    const closedSpecWompi = await db.integrationCredential.findUniqueOrThrow({
      where: { id: seeded.wompiCredentialId },
      select: { revokedAt: true },
    });
    expect(closedSpecWompi.revokedAt).not.toBeNull();

    // Both foreign Meta canary credentials must remain active and decryptable
    const preservedLocal = await db.integrationCredential.findUniqueOrThrow({
      where: { id: canaryLocalId },
      select: { id: true, provider: true, environment: true, revokedAt: true },
    });
    expect(preservedLocal).toMatchObject({
      id: canaryLocalId,
      provider: "meta",
      environment: "LOCAL",
      revokedAt: null,
    });
    const revealedLocal = await vault.reveal(canaryLocalId);
    try {
      expect(JSON.parse(new TextDecoder().decode(revealedLocal))).toEqual(canaryLocalPayload);
    } finally {
      revealedLocal.fill(0);
    }

    const preservedStg = await db.integrationCredential.findUniqueOrThrow({
      where: { id: canaryStgId },
      select: { id: true, provider: true, environment: true, revokedAt: true },
    });
    expect(preservedStg).toMatchObject({
      id: canaryStgId,
      provider: "meta",
      environment: "STG",
      revokedAt: null,
    });
    const revealedStg = await stgVault.reveal(canaryStgId);
    try {
      expect(JSON.parse(new TextDecoder().decode(revealedStg))).toEqual(canaryStgPayload);
    } finally {
      revealedStg.fill(0);
    }
  } finally {
    // Explicitly revoke both canary credentials ONLY by their own UUIDs so zero residue remains
    const canaryIds = [canaryLocalId, canaryStgId].filter((id): id is string => id !== null);
    if (canaryIds.length > 0) {
      await revokeCredentialsByIds(canaryIds);
      const closedCanaries = await db.integrationCredential.findMany({
        where: { id: { in: canaryIds } },
        select: { id: true, revokedAt: true },
      });
      expect(closedCanaries).toHaveLength(canaryIds.length);
      for (const row of closedCanaries) {
        expect(row.revokedAt).not.toBeNull();
      }
    }
  }
});
