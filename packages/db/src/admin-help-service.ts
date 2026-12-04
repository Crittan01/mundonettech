import {
  getHelpGuideMaxStepForRole,
  getHelpGuideVersion,
  isAdminRole,
  isValidHelpGuideId,
  type AdminHelpArea,
  type AdminRoleValue,
} from "@mundonettech/core";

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

export interface AdminHelpProgressView {
  readonly guideId: string;
  readonly version: number;
  readonly currentStep: number;
  readonly completedAt: string | null;
  readonly dismissedAt: string | null;
  readonly updatedAt: string;
}

export interface AdminHelpFeedbackView {
  readonly guideId: string;
  readonly isHelpful: boolean;
  readonly comment: string | null;
  readonly updatedAt: string;
}

export type HelpProgressIntent = "progress" | "complete" | "dismiss" | "reset";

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

export class AdminHelpValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminHelpValidationError";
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

const guideIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const controlCharsPattern = /[\u0000-\u001F\u007F]/;
const maxReleaseNotesPageSize = 100;

function normalizeComment(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = raw.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length === 0) return null;
  if (cleaned.length > 1000 || controlCharsPattern.test(cleaned)) {
    throw new AdminHelpValidationError(
      "Feedback comment must be between 1 and 1000 printable characters.",
    );
  }
  return cleaned;
}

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

  async listReleaseNotesForAdmin(
    adminUserId: string,
    options: { readonly previewRole?: AdminRoleValue } = {},
  ): Promise<AdminReleaseNotesList> {
    assertUuid(adminUserId, "adminUserId");
    if (options.previewRole !== undefined && !isAdminRole(options.previewRole)) {
      throw new AdminHelpForbiddenError("Invalid admin preview role.");
    }
    return this.db.$transaction(async (tx) => {
      const actor = await assertAdminActorInTransaction(tx, adminUserId, "dashboard:read");
      const targetRole =
        options.previewRole && actor.role === "SUPERADMIN" ? options.previewRole : actor.role;
      const isSimulating = actor.role === "SUPERADMIN" && targetRole !== actor.role;
      const notes = await tx.adminReleaseNote.findMany({
        where: { targetRoles: { has: targetRole } },
        include: { reads: { where: { adminUserId: actor.id }, select: { readAt: true } } },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        take: maxReleaseNotesPageSize,
      });
      const unreadCount = isSimulating
        ? notes.length
        : await tx.adminReleaseNote.count({
            where: {
              targetRoles: { has: targetRole },
              reads: { none: { adminUserId: actor.id } },
            },
          });
      const views: AdminReleaseNoteView[] = notes.map((note) => {
        const readAt =
          !isSimulating && "reads" in note && Array.isArray(note.reads) && note.reads[0]
            ? note.reads[0].readAt.toISOString()
            : null;
        return {
          id: note.id,
          slug: note.slug,
          version: note.version,
          title: note.title,
          summary: note.summary,
          area: note.area as AdminHelpArea,
          href: note.href,
          targetRoles: note.targetRoles as AdminRoleValue[],
          publishedAt: note.publishedAt.toISOString(),
          readAt,
        };
      });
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

  async listHelpProgress(adminUserId: string): Promise<readonly AdminHelpProgressView[]> {
    assertUuid(adminUserId, "adminUserId");
    return this.db.$transaction(async (tx) => {
      const actor = await assertAdminActorInTransaction(tx, adminUserId, "dashboard:read");
      const rows = await tx.adminHelpProgress.findMany({
        where: { adminUserId: actor.id },
        orderBy: [{ updatedAt: "desc" }],
        take: 200,
      });
      return rows.map((row) => ({
        guideId: row.guideId,
        version: row.version,
        currentStep: row.currentStep,
        completedAt: row.completedAt?.toISOString() ?? null,
        dismissedAt: row.dismissedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      }));
    });
  }

  async saveHelpProgress(
    input: {
      readonly guideId: string;
      readonly currentStep: number;
      readonly intent: HelpProgressIntent;
    },
    audit: AdminActionAudit,
  ): Promise<AdminHelpProgressView> {
    validateAuditHashes(audit);
    const guideId = input.guideId.trim();
    if (!guideIdPattern.test(guideId) || guideId.length > 100 || !isValidHelpGuideId(guideId)) {
      throw new AdminHelpNotFoundError("Help guide not found.");
    }
    if (!Number.isInteger(input.currentStep) || input.currentStep < 0) {
      throw new AdminHelpValidationError("currentStep must be a non-negative integer.");
    }
    if (!["progress", "complete", "dismiss", "reset"].includes(input.intent)) {
      throw new AdminHelpValidationError("Invalid help progress intent.");
    }
    const version = getHelpGuideVersion(guideId);
    if (version === null) {
      throw new AdminHelpNotFoundError("Help guide version not found.");
    }

    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertAdminActorInTransaction(
        tx,
        audit.actorAdminUserId,
        "dashboard:read",
      );
      const maxStep = getHelpGuideMaxStepForRole(guideId, actor.role);
      if (maxStep === null) {
        throw new AdminHelpForbiddenError(
          "Help guide is not authorized for the active admin role.",
        );
      }
      const boundedStep =
        input.intent === "reset"
          ? 0
          : input.intent === "complete"
            ? maxStep
            : Math.min(input.currentStep, maxStep);
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          guideId: string;
          version: number;
          currentStep: number;
          completedAt: Date | null;
          dismissedAt: Date | null;
          updatedAt: Date;
        }>
      >`
        INSERT INTO "AdminHelpProgress" (
          "adminUserId",
          "guideId",
          "version",
          "currentStep",
          "completedAt",
          "dismissedAt",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          ${actor.id}::uuid,
          ${guideId},
          ${version},
          ${boundedStep},
          CASE WHEN ${input.intent} = 'complete' THEN statement_timestamp() ELSE NULL END,
          CASE WHEN ${input.intent} = 'dismiss' THEN statement_timestamp() ELSE NULL END,
          statement_timestamp(),
          statement_timestamp()
        )
        ON CONFLICT ("adminUserId", "guideId") DO UPDATE SET
          "version" = EXCLUDED."version",
          "currentStep" = EXCLUDED."currentStep",
          "completedAt" = CASE
            WHEN ${input.intent} = 'complete'
              THEN GREATEST("AdminHelpProgress"."createdAt", statement_timestamp())
            WHEN ${input.intent} = 'reset'
              THEN NULL
            ELSE "AdminHelpProgress"."completedAt"
          END,
          "dismissedAt" = CASE
            WHEN ${input.intent} = 'dismiss'
              THEN GREATEST("AdminHelpProgress"."createdAt", statement_timestamp())
            WHEN ${input.intent} = 'reset'
              THEN NULL
            ELSE "AdminHelpProgress"."dismissedAt"
          END,
          "updatedAt" = GREATEST("AdminHelpProgress"."createdAt", statement_timestamp())
        RETURNING "id", "guideId", "version", "currentStep", "completedAt", "dismissedAt", "updatedAt"
      `;
      const saved = rows[0]!;

      const actionName =
        input.intent === "complete"
          ? "HELP_GUIDE_COMPLETED"
          : input.intent === "dismiss"
            ? "HELP_ONBOARDING_DISMISSED"
            : "HELP_PROGRESS_UPDATED";
      await recordAdminAction(tx, audit, actionName, "AdminHelpProgress", saved.id, {
        guideId,
        version,
        currentStep: boundedStep,
        intent: input.intent,
      });

      return {
        guideId: saved.guideId,
        version: saved.version,
        currentStep: saved.currentStep,
        completedAt: saved.completedAt?.toISOString() ?? null,
        dismissedAt: saved.dismissedAt?.toISOString() ?? null,
        updatedAt: saved.updatedAt.toISOString(),
      };
    });
  }

  async getHelpFeedback(
    adminUserId: string,
    guideId: string,
  ): Promise<AdminHelpFeedbackView | null> {
    assertUuid(adminUserId, "adminUserId");
    const trimmed = guideId.trim();
    if (!guideIdPattern.test(trimmed) || trimmed.length > 100 || !isValidHelpGuideId(trimmed)) {
      return null;
    }
    return this.db.$transaction(async (tx) => {
      const actor = await assertAdminActorInTransaction(tx, adminUserId, "dashboard:read");
      if (getHelpGuideMaxStepForRole(trimmed, actor.role) === null) {
        return null;
      }
      const row = await tx.adminHelpFeedback.findUnique({
        where: { adminUserId_guideId: { adminUserId: actor.id, guideId: trimmed } },
      });
      if (!row) return null;
      return {
        guideId: row.guideId,
        isHelpful: row.isHelpful,
        comment: row.comment,
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async submitHelpFeedback(
    input: {
      readonly guideId: string;
      readonly isHelpful: boolean;
      readonly comment?: string | null;
    },
    audit: AdminActionAudit,
  ): Promise<AdminHelpFeedbackView> {
    validateAuditHashes(audit);
    const guideId = input.guideId.trim();
    if (!guideIdPattern.test(guideId) || guideId.length > 100 || !isValidHelpGuideId(guideId)) {
      throw new AdminHelpNotFoundError("Help guide not found.");
    }
    if (typeof input.isHelpful !== "boolean") {
      throw new AdminHelpValidationError("isHelpful must be a boolean.");
    }
    const comment = normalizeComment(input.comment);

    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertAdminActorInTransaction(
        tx,
        audit.actorAdminUserId,
        "dashboard:read",
      );
      const maxStep = getHelpGuideMaxStepForRole(guideId, actor.role);
      if (maxStep === null) {
        throw new AdminHelpForbiddenError(
          "Help guide is not authorized for the active admin role.",
        );
      }
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          guideId: string;
          isHelpful: boolean;
          comment: string | null;
          updatedAt: Date;
        }>
      >`
        INSERT INTO "AdminHelpFeedback" (
          "adminUserId",
          "guideId",
          "isHelpful",
          "comment",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          ${actor.id}::uuid,
          ${guideId},
          ${input.isHelpful},
          ${comment},
          clock_timestamp(),
          clock_timestamp()
        )
        ON CONFLICT ("adminUserId", "guideId") DO UPDATE SET
          "isHelpful" = EXCLUDED."isHelpful",
          "comment" = EXCLUDED."comment",
          "updatedAt" = GREATEST("AdminHelpFeedback"."createdAt", clock_timestamp())
        RETURNING "id", "guideId", "isHelpful", "comment", "updatedAt"
      `;
      const saved = rows[0]!;

      await recordAdminAction(tx, audit, "HELP_FEEDBACK_SUBMITTED", "AdminHelpFeedback", saved.id, {
        guideId,
        isHelpful: saved.isHelpful,
        hasComment: saved.comment !== null,
      });

      return {
        guideId: saved.guideId,
        isHelpful: saved.isHelpful,
        comment: saved.comment,
        updatedAt: saved.updatedAt.toISOString(),
      };
    });
  }
}
