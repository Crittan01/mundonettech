import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import { StoreSettingsService } from "../packages/cms/dist/index.js";
import {
  AccountService,
  CookieConsentError,
  CookieConsentService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let rawPg;
let adminActor;
let cmsEditor;
let customer;

const baseSettingsInput = {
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
};

function makeAudit(actorId) {
  return {
    actorAdminUserId: actorId,
    requestId: randomUUID(),
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: Uint8Array.from(randomBytes(32)),
  };
}

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "p1-cookie-consent-test_mundonettech",
      port: 54428,
    });
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 12 });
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

    cmsEditor = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p1-settings-editor-${randomUUID()}@example.test`,
        displayName: "Editor P1",
        role: "CMS_EDITOR",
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
  it("persists anonymous 0-PII consent grants, revocations, rejects forged versions and upgrades after Admin bump", async () => {
    const consentService = new CookieConsentService(db);
    const settingsService = new StoreSettingsService(db);
    const anonymousSubjectHash = Uint8Array.from(randomBytes(32));
    const ipHash = Uint8Array.from(randomBytes(32));
    const userAgentHash = Uint8Array.from(randomBytes(32));

    const first = await consentService.recordPreferences({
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

    // Forged or mismatched policyVersion must be rejected against StoreSettings
    await assert.rejects(
      consentService.recordPreferences({
        subject: { kind: "ANONYMOUS", anonymousSubjectHash },
        policyVersion: "9.9.9",
        source: "cookie-banner",
        functional: true,
        analytics: true,
        marketing: true,
        ipHash,
        userAgentHash,
      }),
      (error) =>
        error instanceof CookieConsentError &&
        error.code === "POLICY_VERSION_MISMATCH" &&
        error.currentPolicyVersion === "1.1.0",
    );

    const idempotent = await consentService.recordPreferences({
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

    const revoked = await consentService.recordPreferences({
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

    // Admin bumps privacyPolicyVersion to 1.2.0
    await settingsService.save(
      { ...baseSettingsInput, privacyPolicyVersion: "1.2.0" },
      makeAudit(adminActor.id),
    );

    const upgraded = await consentService.recordPreferences({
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

    // Restore 1.1.0 for subsequent tests
    await settingsService.save(
      { ...baseSettingsInput, privacyPolicyVersion: "1.1.0" },
      makeAudit(adminActor.id),
    );
  });

  it("handles concurrent preference updates without deadlocks or duplicate active grants", async () => {
    const consentService = new CookieConsentService(db);
    const anonymousSubjectHash = Uint8Array.from(randomBytes(32));
    const ipHash = Uint8Array.from(randomBytes(32));
    const userAgentHash = Uint8Array.from(randomBytes(32));

    await Promise.all(
      Array.from({ length: 6 }, () =>
        consentService.recordPreferences({
          subject: { kind: "ANONYMOUS", anonymousSubjectHash },
          policyVersion: "1.1.0",
          source: "cookie-banner",
          functional: true,
          analytics: true,
          marketing: true,
          ipHash,
          userAgentHash,
        }),
      ),
    );

    const active = await db.consent.findMany({
      where: {
        customerId: null,
        anonymousSubjectHash,
        status: "GRANTED",
        revokedBy: null,
      },
    });
    assert.equal(active.length, 3);
    assert.deepEqual(active.map((row) => row.purpose).sort(), [
      "ADVERTISING",
      "ANALYTICS",
      "FUNCTIONAL",
    ]);
  });

  it("persists authenticated customer preferences, revokes FUNCTIONAL on Ley 1581 anonymization and validates inputs", async () => {
    const consentService = new CookieConsentService(db);
    const accountService = new AccountService(db, { privacyPolicyVersion: "1.1.0" });
    const ipHash = Uint8Array.from(randomBytes(32));
    const userAgentHash = Uint8Array.from(randomBytes(32));

    const ephemeralCustomer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `p1-anon-customer-${randomUUID()}@example.test`,
        status: "ACTIVE",
        givenName: "Camila",
        familyName: "Rojas",
      },
    });

    const granted = await consentService.recordPreferences({
      subject: { kind: "CUSTOMER", customerId: ephemeralCustomer.id },
      policyVersion: "1.1.0",
      source: "cookie-modal",
      functional: true,
      analytics: true,
      marketing: true,
      ipHash,
      userAgentHash,
    });
    assert.equal(granted.recordedCount, 3);

    await accountService.anonymize(ephemeralCustomer.id, "ELIMINAR MI CUENTA", {
      ipHash,
      userAgentHash,
    });

    const stillActive = await db.consent.findMany({
      where: {
        customerId: ephemeralCustomer.id,
        status: "GRANTED",
        revokedBy: null,
      },
    });
    assert.equal(stillActive.length, 0);

    // Anonymized customer cannot record new consents
    await assert.rejects(
      consentService.recordPreferences({
        subject: { kind: "CUSTOMER", customerId: ephemeralCustomer.id },
        policyVersion: "1.1.0",
        source: "cookie-modal",
        functional: true,
        analytics: false,
        marketing: false,
        ipHash,
        userAgentHash,
      }),
      (error) => error instanceof CookieConsentError && error.code === "NOT_FOUND",
    );

    // Validation negative cases
    await assert.rejects(
      consentService.recordPreferences({
        subject: { kind: "CUSTOMER", customerId: "not-a-uuid" },
        policyVersion: "1.1.0",
        source: "cookie-modal",
        functional: true,
        analytics: false,
        marketing: false,
        ipHash,
        userAgentHash,
      }),
      (error) => error instanceof CookieConsentError && error.code === "VALIDATION",
    );

    await assert.rejects(
      consentService.recordPreferences({
        subject: { kind: "ANONYMOUS", anonymousSubjectHash: Uint8Array.from(randomBytes(31)) },
        policyVersion: "1.1.0",
        source: "cookie-banner",
        functional: true,
        analytics: false,
        marketing: false,
        ipHash,
        userAgentHash,
      }),
      (error) => error instanceof CookieConsentError && error.code === "VALIDATION",
    );
  });

  it("enforces Consent_subject_exclusive, cross-subject revocation blocks and append-only immutability in PG17", async () => {
    const proof = randomBytes(32);
    const anonA = randomBytes(32);
    const anonB = randomBytes(32);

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
        [customer.id, anonA, proof],
      ),
      /Consent_subject_exclusive/,
    );
    await assert.rejects(
      rawPg.query(
        `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash")
         VALUES (NULL, $1, 'ANALYTICS', 'GRANTED', 'test', '1.1.0', $2)`,
        [randomBytes(31), proof],
      ),
      /Anonymous consent requires a 32-byte subject hash|Consent_subject_exclusive/,
    );

    const inserted = await rawPg.query(
      `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash")
       VALUES (NULL, $1, 'ANALYTICS', 'GRANTED', 'test', '1.1.0', $2) RETURNING id`,
      [anonA, proof],
    );
    const grantId = inserted.rows[0].id;

    // Cross-subject anonymous revocation blocked
    await assert.rejects(
      rawPg.query(
        `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash", "revokesId")
         VALUES (NULL, $1, 'ANALYTICS', 'REVOKED', 'test', '1.1.0', $2, $3)`,
        [anonB, proof, grantId],
      ),
      /same anonymous subject/i,
    );

    // Customer attempting to revoke anonymous grant blocked
    await assert.rejects(
      rawPg.query(
        `INSERT INTO "Consent" ("customerId", "anonymousSubjectHash", "purpose", "status", "source", "policyVersion", "proofHash", "revokesId")
         VALUES ($1, NULL, 'ANALYTICS', 'REVOKED', 'test', '1.1.0', $2, $3)`,
        [customer.id, proof, grantId],
      ),
      /same customer|anonymous/i,
    );

    // Append-only blocks UPDATE and DELETE on anonymous consent rows
    await assert.rejects(
      rawPg.query(`UPDATE "Consent" SET "policyVersion" = '9.9.9' WHERE id = $1`, [grantId]),
      /append-only|immutable|Consent/i,
    );
    await assert.rejects(
      rawPg.query(`DELETE FROM "Consent" WHERE id = $1`, [grantId]),
      /append-only|immutable|Consent/i,
    );
  });

  it("persists StoreSettings privacyPolicyVersion and storefrontConfig with RBAC, AdminActionLog and SQL CHECK validation", async () => {
    const service = new StoreSettingsService(db);

    // RBAC denial for CMS_EDITOR
    await assert.rejects(
      service.save(
        { ...baseSettingsInput, privacyPolicyVersion: "2.0.0" },
        makeAudit(cmsEditor.id),
      ),
      /settings:write|permission|authorized|role/i,
    );

    const saved = await service.save(
      {
        ...baseSettingsInput,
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
      makeAudit(adminActor.id),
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

    const auditLog = await db.adminActionLog.findFirst({
      where: { actorAdminUserId: adminActor.id, action: "STORE_SETTINGS_UPDATED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(auditLog, "Expected AdminActionLog entry for STORE_SETTINGS_UPDATED");

    await assert.rejects(
      rawPg.query(
        `UPDATE "StoreSettings" SET "storefrontConfig" = '[]'::jsonb WHERE "key" = 'default'`,
      ),
      /StoreSettings_storefrontConfig_object/,
    );
    await assert.rejects(
      rawPg.query(
        `UPDATE "StoreSettings" SET "privacyPolicyVersion" = '   ' WHERE "key" = 'default'`,
      ),
      /StoreSettings_privacyPolicyVersion_not_blank/,
    );
  });
});
