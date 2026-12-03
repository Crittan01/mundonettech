import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { StoreSettingsService } from "../packages/cms/dist/index.js";
import {
  AdminActorAuthorizationError,
  AdminHelpForbiddenError,
  AdminHelpNotFoundError,
  AdminHelpService,
  OperationsService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let helpService;
let opsService;
let settingsService;
let superAdmin;
let cmsEditor;
let auditFor = (adminUserId) => ({
  actorAdminUserId: adminUserId,
  ipHash: randomBytes(32),
  userAgentHash: randomBytes(32),
  requestId: randomUUID(),
});

before(async () => {
  harness = await acquireIsolatedTestDatabase({
    containerName: "p6-admin-help-test_mundonettech",
    port: 54428,
  });
  db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 6 });
  helpService = new AdminHelpService(db);
  opsService = new OperationsService(db);
  settingsService = new StoreSettingsService(db);

  superAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p6-super-${randomUUID()}@example.test`,
      displayName: "Super P6",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  cmsEditor = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p6-cms-${randomUUID()}@example.test`,
      displayName: "Editor P6",
      role: "CMS_EDITOR",
      status: "ACTIVE",
    },
  });
});

after(async () => {
  if (db) await db.$disconnect();
  if (harness) await harness.stop();
});

describe("P6 AdminHelpService, RBAC unread counters and StoreSettings policies", () => {
  it("filters release notes by role, isolates reads per operator, and logs AdminActionLog", async () => {
    const superNotes = await helpService.listReleaseNotesForAdmin(superAdmin.id);
    const cmsNotes = await helpService.listReleaseNotesForAdmin(cmsEditor.id);

    assert.ok(superNotes.notes.length >= 6);
    assert.ok(cmsNotes.notes.length >= 2);
    assert.ok(superNotes.notes.length > cmsNotes.notes.length);
    assert.equal(
      cmsNotes.notes.some((note) => note.href === "/admin/configuracion"),
      false,
      "CMS_EDITOR must not receive release notes linking to /admin/configuracion",
    );
    assert.equal(superNotes.unreadCount, superNotes.notes.length);
    assert.equal(cmsNotes.unreadCount, cmsNotes.notes.length);

    const financeOnlyNote = superNotes.notes.find(
      (note) => !note.targetRoles.includes("CMS_EDITOR"),
    );
    assert.ok(financeOnlyNote, "Expected at least one release note outside CMS_EDITOR role");

    // Negative: CMS_EDITOR cannot mark a release note outside its role
    await assert.rejects(
      () => helpService.markReleaseNoteRead(financeOnlyNote.id, auditFor(cmsEditor.id)),
      AdminHelpForbiddenError,
    );

    // Negative: non-existent release note
    await assert.rejects(
      () => helpService.markReleaseNoteRead(randomUUID(), auditFor(superAdmin.id)),
      AdminHelpNotFoundError,
    );

    // Concurrent markReleaseNoteRead race must be idempotent (0 P2002) and log once
    const cmsTarget = cmsNotes.notes[0];
    assert.ok(cmsTarget);
    const [readAtA, readAtB] = await Promise.all([
      helpService.markReleaseNoteRead(cmsTarget.id, auditFor(cmsEditor.id)),
      helpService.markReleaseNoteRead(cmsTarget.id, auditFor(cmsEditor.id)),
    ]);
    assert.ok(readAtA instanceof Date);
    assert.equal(readAtA.toISOString(), readAtB.toISOString());

    // Idempotent replay returns same readAt without error
    const replayReadAt = await helpService.markReleaseNoteRead(
      cmsTarget.id,
      auditFor(cmsEditor.id),
    );
    assert.equal(replayReadAt.toISOString(), readAtA.toISOString());

    assert.equal(
      await helpService.countUnreadReleaseNotesForRole(cmsEditor.id, "CMS_EDITOR"),
      cmsNotes.unreadCount - 1,
    );
    assert.equal(
      await helpService.countUnreadReleaseNotesForRole(superAdmin.id, "SUPERADMIN"),
      superNotes.unreadCount,
    );

    // Concurrent markAllReleaseNotesRead must not emit spurious count:0 audit logs
    const [markedA, markedB] = await Promise.all([
      helpService.markAllReleaseNotesRead(auditFor(cmsEditor.id)),
      helpService.markAllReleaseNotesRead(auditFor(cmsEditor.id)),
    ]);
    assert.equal(markedA + markedB, cmsNotes.unreadCount - 1);
    assert.equal(await helpService.countUnreadReleaseNotesForRole(cmsEditor.id, "CMS_EDITOR"), 0);

    const logs = await db.adminActionLog.findMany({
      where: {
        actorAdminUserId: cmsEditor.id,
        action: { in: ["RELEASE_NOTE_MARKED_READ", "RELEASE_NOTES_MARKED_ALL_READ"] },
      },
    });
    assert.equal(logs.length, 2);
  });

  it("rejects suspended admins, spoofed roles, invalid hashes and enforces SQL triggers/CHECKs", async () => {
    const suspended = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p6-susp-${randomUUID()}@example.test`,
        displayName: "Suspendido P6",
        role: "STORE_MANAGER",
        status: "SUSPENDED",
      },
    });
    await assert.rejects(
      () => helpService.listReleaseNotesForAdmin(suspended.id),
      AdminActorAuthorizationError,
    );
    await assert.rejects(
      () => helpService.countUnreadReleaseNotesForRole(suspended.id, "STORE_MANAGER"),
      AdminActorAuthorizationError,
    );
    await assert.rejects(
      () => helpService.countUnreadReleaseNotesForRole(cmsEditor.id, "SUPERADMIN"),
      AdminHelpForbiddenError,
    );
    await assert.rejects(
      () => opsService.countUnreadNotificationsForRole(suspended.id, "STORE_MANAGER"),
      AdminActorAuthorizationError,
    );
    await assert.rejects(
      () => opsService.countUnreadNotificationsForRole(cmsEditor.id, "SUPERADMIN"),
      AdminActorAuthorizationError,
    );
    await assert.rejects(
      () =>
        helpService.markAllReleaseNotesRead({
          actorAdminUserId: superAdmin.id,
          ipHash: new Uint8Array(16),
          userAgentHash: null,
        }),
      TypeError,
    );

    // SQL DDL hardening: ARRAY[NULL] rejected by CHECK, and history/append-only triggers block DELETE/UPDATE
    await assert.rejects(
      () =>
        db.$executeRawUnsafe(
          `INSERT INTO "AdminReleaseNote" ("slug", "version", "title", "summary", "area", "href", "targetRoles")
           VALUES ('bad-null-roles', '1.0.0', 'T', 'S', 'sistema', '/admin/ayuda', ARRAY[NULL]::"AdminRole"[])`,
        ),
      /23514|AdminReleaseNote_targetRoles_nonempty/,
    );
    const anyNote = await db.adminReleaseNote.findFirstOrThrow();
    await assert.rejects(
      () => db.$executeRawUnsafe(`DELETE FROM "AdminReleaseNote" WHERE "id" = '${anyNote.id}'`),
      /55000|cannot be deleted/,
    );
    await assert.rejects(
      () =>
        db.$executeRawUnsafe(
          `UPDATE "AdminReleaseNote" SET "slug" = 'mutated-slug' WHERE "id" = '${anyNote.id}'`,
        ),
      /55000|immutable/,
    );
    const anyRead = await db.adminReleaseNoteRead.findFirstOrThrow();
    await assert.rejects(
      () => db.$executeRawUnsafe(`DELETE FROM "AdminReleaseNoteRead" WHERE "id" = '${anyRead.id}'`),
      /55000|append-only/,
    );

    await db.notification.createMany({
      data: [
        {
          deduplicationKey: `p6-fin-${randomUUID()}`,
          category: "fiscal.uvt",
          severity: "WARNING",
          title: "Alerta UVT",
          message: "Consumo anual cercano al umbral.",
          href: "/admin/finanzas",
        },
        {
          deduplicationKey: `p6-rev-${randomUUID()}`,
          category: "reviews.moderation",
          severity: "INFO",
          title: "Reseña pendiente",
          message: "Hay una reseña por moderar.",
          href: "/admin/resenas",
        },
      ],
    });

    const superUnread = await opsService.countUnreadNotificationsForRole(
      superAdmin.id,
      "SUPERADMIN",
    );
    const cmsUnread = await opsService.countUnreadNotificationsForRole(cmsEditor.id, "CMS_EDITOR");
    assert.ok(superUnread >= 2);
    assert.equal(cmsUnread, 1);
  });

  it("persists StoreSettings policies and semver privacyPolicyVersion with real AdminActionLog", async () => {
    const audit = auditFor(superAdmin.id);
    // Rejects non-semver privacyPolicyVersion so /legal/* and /sitemap.xml can never 500
    await assert.rejects(
      () =>
        settingsService.save(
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
            deliveryPromiseDays: 12,
            reservationMinutes: 120,
            clickAndCollectEnabled: false,
            localDeliveryEnabled: false,
            privacyPolicyVersion: "v2.0",
          },
          audit,
        ),
      /semantic versioning/i,
    );

    const saved = await settingsService.save(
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
        deliveryPromiseDays: 12,
        reservationMinutes: 120,
        clickAndCollectEnabled: false,
        localDeliveryEnabled: false,
        codEnabled: true,
        whatsappE164: "+573001112233",
        privacyPolicyVersion: "1.9.0",
        storefrontConfig: {
          policies: {
            deliveryPromiseText: "Despachos en 12 días calendario a todo el país.",
            warrantySummary: "Garantía oficial en Colombia con serial verificado.",
          },
        },
      },
      audit,
    );
    assert.equal(saved.deliveryPromiseDays, 12);
    assert.equal(saved.privacyPolicyVersion, "1.9.0");
    const fetched = await settingsService.get();
    assert.equal(fetched?.privacyPolicyVersion, "1.9.0");
    assert.deepEqual(fetched?.storefrontConfig?.policies, {
      deliveryPromiseText: "Despachos en 12 días calendario a todo el país.",
      warrantySummary: "Garantía oficial en Colombia con serial verificado.",
    });

    const settingsLog = await db.adminActionLog.findFirst({
      where: {
        actorAdminUserId: superAdmin.id,
        action: "STORE_SETTINGS_UPDATED",
        requestId: audit.requestId,
      },
    });
    assert.ok(settingsLog, "Expected STORE_SETTINGS_UPDATED AdminActionLog record");
  });

  it("persists Bloque B AdminHelpProgress & AdminHelpFeedback with RBAC, audit & SUPERADMIN role simulation", async () => {
    // 1. SUPERADMIN role simulation honors previewRole, while CMS_EDITOR previewRole is strictly ignored
    const superSimulatedFulfillment = await helpService.listReleaseNotesForAdmin(superAdmin.id, {
      previewRole: "FULFILLMENT",
    });
    assert.ok(superSimulatedFulfillment.notes.length >= 1);
    assert.ok(
      superSimulatedFulfillment.notes.every(
        (note) => note.targetRoles.includes("FULFILLMENT") && note.readAt === null,
      ),
    );

    const cmsAttemptedEscalation = await helpService.listReleaseNotesForAdmin(cmsEditor.id, {
      previewRole: "SUPERADMIN",
    });
    assert.ok(
      cmsAttemptedEscalation.notes.every((note) => note.targetRoles.includes("CMS_EDITOR")),
      "Non-SUPERADMIN previewRole must never escalate release note visibility",
    );

    // 2. Progress lifecycle: progress -> complete -> reset for authorized guide
    const p1 = await helpService.saveHelpProgress(
      { guideId: "mod-paginas", currentStep: 1, intent: "progress" },
      auditFor(cmsEditor.id),
    );
    assert.equal(p1.guideId, "mod-paginas");
    assert.equal(p1.currentStep, 1);
    assert.equal(p1.completedAt, null);

    const p2 = await helpService.saveHelpProgress(
      { guideId: "mod-paginas", currentStep: 99, intent: "complete" },
      auditFor(cmsEditor.id),
    );
    assert.equal(typeof p2.completedAt, "string");
    assert.ok(p2.currentStep >= 1);

    const listAfterComplete = await helpService.listHelpProgress(cmsEditor.id);
    assert.equal(
      listAfterComplete.some((item) => item.guideId === "mod-paginas" && item.completedAt !== null),
      true,
    );

    const p3 = await helpService.saveHelpProgress(
      { guideId: "mod-paginas", currentStep: 0, intent: "reset" },
      auditFor(cmsEditor.id),
    );
    assert.equal(p3.currentStep, 0);
    assert.equal(p3.completedAt, null);

    // Concurrent complete + progress race must never lose completedAt or fail CHECK constraints
    await Promise.all([
      helpService.saveHelpProgress(
        { guideId: "mod-paginas", currentStep: 99, intent: "complete" },
        auditFor(cmsEditor.id),
      ),
      helpService.saveHelpProgress(
        { guideId: "mod-paginas", currentStep: 1, intent: "progress" },
        auditFor(cmsEditor.id),
      ),
    ]);
    const listAfterRace = await helpService.listHelpProgress(cmsEditor.id);
    const raceRow = listAfterRace.find((item) => item.guideId === "mod-paginas");
    assert.ok(raceRow?.completedAt, "Concurrent progress update must preserve completedAt");

    // getHelpFeedback enforces role authorization directly
    assert.equal(await helpService.getHelpFeedback(cmsEditor.id, "mod-usuarios"), null);

    // 3. Negative RBAC & validation on progress
    await assert.rejects(
      () =>
        helpService.saveHelpProgress(
          { guideId: "mod-usuarios", currentStep: 1, intent: "progress" },
          auditFor(cmsEditor.id),
        ),
      AdminHelpForbiddenError,
    );
    await assert.rejects(
      () =>
        helpService.saveHelpProgress(
          { guideId: "guia-inexistente-xyz", currentStep: 1, intent: "progress" },
          auditFor(superAdmin.id),
        ),
      AdminHelpNotFoundError,
    );

    // 4. Feedback upsert, comment normalization, negative RBAC, and zero PII comment in AdminActionLog
    const fbAudit = auditFor(cmsEditor.id);
    const fb1 = await helpService.submitHelpFeedback(
      {
        guideId: "mod-paginas",
        isHelpful: false,
        comment: "  Faltó aclarar el flujo de programación.  ",
      },
      fbAudit,
    );
    assert.equal(fb1.isHelpful, false);
    assert.equal(fb1.comment, "Faltó aclarar el flujo de programación.");

    const fetchedFb = await helpService.getHelpFeedback(cmsEditor.id, "mod-paginas");
    assert.equal(fetchedFb?.isHelpful, false);
    assert.equal(fetchedFb?.comment, "Faltó aclarar el flujo de programación.");

    const fb2 = await helpService.submitHelpFeedback(
      { guideId: "mod-paginas", isHelpful: true, comment: "" },
      auditFor(cmsEditor.id),
    );
    assert.equal(fb2.isHelpful, true);
    assert.equal(fb2.comment, null);

    const fbLog = await db.adminActionLog.findFirst({
      where: {
        actorAdminUserId: cmsEditor.id,
        action: "HELP_FEEDBACK_SUBMITTED",
        requestId: fbAudit.requestId,
      },
    });
    assert.ok(fbLog, "Expected HELP_FEEDBACK_SUBMITTED AdminActionLog record");
    assert.equal(
      JSON.stringify(fbLog.metadata ?? {}).includes("programación"),
      false,
      "Feedback free-text comment must never be copied into AdminActionLog metadata",
    );

    await assert.rejects(
      () =>
        helpService.submitHelpFeedback(
          { guideId: "mod-usuarios", isHelpful: true },
          auditFor(cmsEditor.id),
        ),
      AdminHelpForbiddenError,
    );
    await assert.rejects(
      () =>
        helpService.submitHelpFeedback(
          { guideId: "mod-paginas", isHelpful: true, comment: "bad\u0007control" },
          auditFor(cmsEditor.id),
        ),
      /printable/i,
    );
    await assert.rejects(
      () =>
        helpService.submitHelpFeedback(
          { guideId: "mod-paginas", isHelpful: true, comment: "x".repeat(1001) },
          auditFor(cmsEditor.id),
        ),
      /1000/,
    );
  });
});
