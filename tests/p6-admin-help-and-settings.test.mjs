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
    assert.ok(cmsNotes.notes.length >= 3);
    assert.ok(superNotes.notes.length > cmsNotes.notes.length);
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

    // Positive: CMS_EDITOR marks one targeted note as read; SUPERADMIN unread count stays unaffected
    const cmsTarget = cmsNotes.notes[0];
    assert.ok(cmsTarget);
    const readAt = await helpService.markReleaseNoteRead(cmsTarget.id, auditFor(cmsEditor.id));
    assert.ok(readAt instanceof Date);

    // Idempotent replay returns same readAt without error
    const replayReadAt = await helpService.markReleaseNoteRead(
      cmsTarget.id,
      auditFor(cmsEditor.id),
    );
    assert.equal(replayReadAt.toISOString(), readAt.toISOString());

    assert.equal(
      await helpService.countUnreadReleaseNotesForRole(cmsEditor.id, "CMS_EDITOR"),
      cmsNotes.unreadCount - 1,
    );
    assert.equal(
      await helpService.countUnreadReleaseNotesForRole(superAdmin.id, "SUPERADMIN"),
      superNotes.unreadCount,
    );

    // Mark all remaining for CMS_EDITOR
    const markedCount = await helpService.markAllReleaseNotesRead(auditFor(cmsEditor.id));
    assert.equal(markedCount, cmsNotes.unreadCount - 1);
    assert.equal(await helpService.countUnreadReleaseNotesForRole(cmsEditor.id, "CMS_EDITOR"), 0);

    const logs = await db.adminActionLog.findMany({
      where: {
        actorAdminUserId: cmsEditor.id,
        action: { in: ["RELEASE_NOTE_MARKED_READ", "RELEASE_NOTES_MARKED_ALL_READ"] },
      },
    });
    assert.equal(logs.length, 2);
  });

  it("rejects suspended admins and isolates notification counts strictly by RBAC", async () => {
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

  it("persists StoreSettings policies and privacyPolicyVersion with audit log", async () => {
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
      auditFor(superAdmin.id),
    );
    assert.equal(saved.deliveryPromiseDays, 12);
    assert.equal(saved.privacyPolicyVersion, "1.9.0");
    const fetched = await settingsService.get();
    assert.equal(fetched?.privacyPolicyVersion, "1.9.0");
    assert.deepEqual(fetched?.storefrontConfig?.policies, {
      deliveryPromiseText: "Despachos en 12 días calendario a todo el país.",
      warrantySummary: "Garantía oficial en Colombia con serial verificado.",
    });
  });
});
