import { isAdminRole, type AdminHelpArea, type AdminRoleValue } from "@mundonettech/core";

import type { PrismaClient } from "./generated/client.js";
import { assertUuid, inInventoryTransaction } from "./inventory-shared.js";
import {
  assertAdminActorInTransaction,
  recordAdminAction,
  type AdminActionAudit,
} from "./primitives.js";

export interface AdminReleaseNoteView {
  readonly id: string;
  readonly slug: string;
  readonly version: string;
  readonly title: string;
  readonly summary: string;
  readonly area: AdminHelpArea;
  readonly href: string;
  readonly targetRoles: readonly AdminRoleValue[];
  readonly publishedAt: string;
  readonly readAt: string | null;
}

export interface AdminReleaseNotesList {
  readonly notes: readonly AdminReleaseNoteView[];
  readonly unreadCount: number;
}

export class AdminHelpForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminHelpForbiddenError";
  }
}

export class AdminHelpNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminHelpNotFoundError";
  }
}

function validateAuditHashes(audit: AdminActionAudit): void {
  assertUuid(audit.actorAdminUserId, "actorAdminUserId");
  if (audit.requestId !== undefined) assertUuid(audit.requestId, "requestId");
  if (
    !(audit.ipHash instanceof Uint8Array) ||
    audit.ipHash.length !== 32 ||
    (audit.userAgentHash !== null &&
      (!(audit.userAgentHash instanceof Uint8Array) || audit.userAgentHash.length !== 32))
  ) {
    throw new TypeError("Admin help audit hashes must contain exactly 32 bytes.");
  }
}

const maxReleaseNotesPageSize = 100;

export class AdminHelpService {
  constructor(private readonly db: PrismaClient) {}

  async countUnreadReleaseNotesForRole(
    adminUserId: string,
    expectedRole?: AdminRoleValue,
  ): Promise<number> {
    assertUuid(adminUserId, "adminUserId");
    if (expectedRole !== undefined && !isAdminRole(expectedRole)) {
      throw new AdminHelpForbiddenError("Invalid admin role.");
    }
    return this.db.$transaction(async (tx) => {
      const actor = await assertAdminActorInTransaction(tx, adminUserId, "dashboard:read");
      if (expectedRole !== undefined && actor.role !== expectedRole) {
        throw new AdminHelpForbiddenError("Role mismatch for active admin actor.");
      }
      return tx.adminReleaseNote.count({
        where: {
          targetRoles: { has: actor.role },
          reads: { none: { adminUserId: actor.id } },
        },
      });
    });
  }

  async listReleaseNotesForAdmin(adminUserId: string): Promise<AdminReleaseNotesList> {
    assertUuid(adminUserId, "adminUserId");
    return this.db.$transaction(async (tx) => {
      const actor = await assertAdminActorInTransaction(tx, adminUserId, "dashboard:read");
      const [notes, unreadCount] = await Promise.all([
        tx.adminReleaseNote.findMany({
          where: { targetRoles: { has: actor.role } },
          include: { reads: { where: { adminUserId: actor.id }, select: { readAt: true } } },
          orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
          take: maxReleaseNotesPageSize,
        }),
        tx.adminReleaseNote.count({
          where: {
            targetRoles: { has: actor.role },
            reads: { none: { adminUserId: actor.id } },
          },
        }),
      ]);
      const views: AdminReleaseNoteView[] = notes.map((note) => ({
        id: note.id,
        slug: note.slug,
        version: note.version,
        title: note.title,
        summary: note.summary,
        area: note.area as AdminHelpArea,
        href: note.href,
        targetRoles: note.targetRoles as AdminRoleValue[],
        publishedAt: note.publishedAt.toISOString(),
        readAt: note.reads[0]?.readAt.toISOString() ?? null,
      }));
      return { notes: views, unreadCount };
    });
  }

  async markReleaseNoteRead(releaseNoteId: string, audit: AdminActionAudit): Promise<Date> {
    assertUuid(releaseNoteId, "releaseNoteId");
    validateAuditHashes(audit);
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertAdminActorInTransaction(
        tx,
        audit.actorAdminUserId,
        "dashboard:read",
      );
      const note = await tx.adminReleaseNote.findUnique({
        where: { id: releaseNoteId },
        select: { id: true, slug: true, version: true, targetRoles: true },
      });
      if (!note) {
        throw new AdminHelpNotFoundError("Release note not found.");
      }
      if (!note.targetRoles.includes(actor.role)) {
        throw new AdminHelpForbiddenError("Release note is not targeted to the active admin role.");
      }
      const inserted = await tx.$queryRaw<Array<{ readAt: Date }>>`
        INSERT INTO "AdminReleaseNoteRead" ("releaseNoteId", "adminUserId")
        VALUES (${releaseNoteId}::uuid, ${actor.id}::uuid)
        ON CONFLICT ("releaseNoteId", "adminUserId") DO NOTHING
        RETURNING "readAt"
      `;
      if (inserted[0]) {
        await recordAdminAction(
          tx,
          audit,
          "RELEASE_NOTE_MARKED_READ",
          "AdminReleaseNote",
          releaseNoteId,
          { slug: note.slug, version: note.version },
        );
        return inserted[0].readAt;
      }
      const existing = await tx.adminReleaseNoteRead.findUnique({
        where: {
          releaseNoteId_adminUserId: {
            releaseNoteId,
            adminUserId: actor.id,
          },
        },
        select: { readAt: true },
      });
      if (!existing) {
        throw new AdminHelpNotFoundError("Release note read receipt could not be verified.");
      }
      return existing.readAt;
    });
  }

  async markAllReleaseNotesRead(audit: AdminActionAudit): Promise<number> {
    validateAuditHashes(audit);
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertAdminActorInTransaction(
        tx,
        audit.actorAdminUserId,
        "dashboard:read",
      );
      const unread = await tx.adminReleaseNote.findMany({
        where: {
          targetRoles: { has: actor.role },
          reads: { none: { adminUserId: actor.id } },
        },
        select: { id: true },
      });
      if (unread.length === 0) return 0;
      const inserted = await tx.adminReleaseNoteRead.createMany({
        data: unread.map((note) => ({
          releaseNoteId: note.id,
          adminUserId: actor.id,
        })),
        skipDuplicates: true,
      });
      if (inserted.count === 0) return 0;
      await recordAdminAction(
        tx,
        audit,
        "RELEASE_NOTES_MARKED_ALL_READ",
        "AdminReleaseNote",
        `role:${actor.role}`,
        { count: inserted.count },
      );
      return inserted.count;
    });
  }
}
