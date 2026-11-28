import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import { StoreSettingsService } from "../packages/cms/dist/index.js";
import { CookieConsentService, createDatabaseClient } from "../packages/db/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let rawPg;
let adminActor;
let customer;

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "p1-cookie-consent-test_mundonettech",
      port: 54428,
    });
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 8 });
    rawPg = new pg.Client({ connectionString: harness.databaseUrl });
    await rawPg.connect();

    adminActor = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p1-settings-admin-${randomUUID()}@example.test`,
        displayName: "Admin P1 Integration",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    });

    customer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `p1-cookie-customer-${randomUUID()}@example.test`,
        status: "ACTIVE",
        givenName: "Sofía",
        familyName: "Medina",
      },
    });
  },
  { timeout: 120_000 },
);

after(async () => {
  if (rawPg) await rawPg.end();
  if (db) await db.$disconnect();
  if (harness) await harness.stop();
});

describe("P1 CookieConsentService & PostgreSQL 17 Ley 1581 audit integrity", () => {
  it("persists anonymous 0-PII consent grants, revocations and policyVersion upgrades append-only", async () => {
    const service = new CookieConsentService(db);
    const anonymousSubjectHash = Uint8Array.from(randomBytes(32));
    const ipHash = Uint8Array.from(randomBytes(32));
    const userAgentHash = Uint8Array.from(randomBytes(32));

    const first = await service.recordPreferences({
      subject: { kind: "ANONYMOUS", anonymousSubjectHash },
      policyVersion: "1.1.0",
      source: "cookie-banner",
      functional: true,
      analytics: true,
      marketing: false,
      ipHash,
      userAgentHash,
    });
    assert.equal(first.recordedCount, 2);

    const idempotent = await service.recordPreferences({
      subject: { kind: "ANONYMOUS", anonymousSubjectHash },
      policyVersion: "1.1.0",
      source: "cookie-banner",
      functional: true,
      analytics: true,
      marketing: false,
      ipHash,
      userAgentHash,
    });
    assert.equal(idempotent.recordedCount, 0);

    const revoked = await service.recordPreferences({
      subject: { kind: "ANONYMOUS", anonymousSubjectHash },
      policyVersion: "1.1.0",
      source: "cookie-modal",
      functional: true,
      analytics: false,
      marketing: false,
      ipHash,
      userAgentHash,
    });
    assert.equal(revoked.recordedCount, 1);

    const upgraded = await service.recordPreferences({
      subject: { kind: "ANONYMOUS", anonymousSubjectHash },
      policyVersion: "1.2.0",
      source: "cookie-banner",
      functional: true,
      analytics: true,
      marketing: true,
      ipHash,
      userAgentHash,
    });
    // Revokes stale 1.1.0 FUNCTIONAL + grants 1.2.0 FUNCTIONAL, ANALYTICS, ADVERTISING
    assert.equal(upgraded.recordedCount, 4);

    const rows = await db.consent.findMany({
      where: { customerId: null, anonymousSubjectHash },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
    assert.equal(rows.length, 7);
    assert.ok(rows.every((row) => row.customerId === null));
  });

  it("persists authenticated customer cookie preferences and revokes cleanly", async () => {
    const service = new CookieConsentService(db);
    const ipHash = Uint8Array.from(randomBytes(32));
    const userAgentHash = Uint8Array.from(randomBytes(32));

    const granted = await service.recordPreferences({
      subject: { kind: "CUSTOMER", customerId: customer.id },
      policyVersion: "1.1.0",
      source: "cookie-modal",
      functional: true,
      analytics: true,
      marketing: true,
      ipHash,
      userAgentHash,
    });
    assert.equal(granted.recordedCount, 3);

    const revoked = await service.recordPreferences({
      subject: { kind: "CUSTOMER", customerId: customer.id },
      policyVersion: "1.1.0",
      source: "cookie-modal",
      functional: false,
      analytics: false,
      marketing: false,
      ipHash,
      userAgentHash,
    });
    assert.equal(revoked.recordedCount, 3);
  });

  it("enforces Consent_subject_exclusive CHECK constraint in PostgreSQL 17", async () => {
    const proof = randomBytes(32);
    await assert.rejects(
      rawPg.query(
        `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash")
         VALUES (NULL, NULL, 'ANALYTICS', 'GRANTED', 'test', '1.1.0', $1)`,
        [proof],
      ),
      /Anonymous consent requires a 32-byte subject hash|Consent_subject_exclusive/,
    );
    await assert.rejects(
      rawPg.query(
        `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash")
         VALUES ($1, $2, 'ANALYTICS', 'GRANTED', 'test', '1.1.0', $3)`,
        [customer.id, randomBytes(32), proof],
      ),
      /Consent_subject_exclusive/,
    );
  });

  it("persists StoreSettings privacyPolicyVersion and storefrontConfig with SQL CHECK validation", async () => {
    const service = new StoreSettingsService(db);
    const saved = await service.save(
      {
        taxRegime: "NO_RESPONSABLE_IVA",
        annualRevenueAlertUvt: 3500,
        currency: "COP",
        timeZone: "America/Bogota",
        orderNumberPrefix: "MNT",
        orderNumberPadding: 4,
        uvtValueCents: "5237400",
        uvtYear: 2026,
        standardShippingCents: "0",
        deliveryPromiseDays: 30,
        reservationMinutes: 120,
        clickAndCollectEnabled: false,
        localDeliveryEnabled: false,
        privacyPolicyVersion: "2.0.0",
        storefrontConfig: {
          announcementBar: {
            enabled: true,
            id: "envio-nacional",
            message: "Despacho a todo el país con seguimiento DANE.",
            ctaLabel: "Ver productos",
            ctaHref: "/productos",
          },
        },
      },
      {
        actorAdminUserId: adminActor.id,
        requestId: randomUUID(),
        ipHash: Uint8Array.from(randomBytes(32)),
        userAgentHash: Uint8Array.from(randomBytes(32)),
      },
    );
    assert.equal(saved.privacyPolicyVersion, "2.0.0");
    assert.deepEqual(saved.storefrontConfig, {
      announcementBar: {
        enabled: true,
        id: "envio-nacional",
        message: "Despacho a todo el país con seguimiento DANE.",
        ctaLabel: "Ver productos",
        ctaHref: "/productos",
      },
    });

    await assert.rejects(
      rawPg.query(
        `UPDATE "StoreSettings" SET "storefrontConfig" = '[]'::jsonb WHERE "key" = 'default'`,
      ),
      /StoreSettings_storefrontConfig_object/,
    );
  });
});
