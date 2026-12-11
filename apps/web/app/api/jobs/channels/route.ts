import { randomUUID } from "node:crypto";

import { hasAdminPermission, verifyCronBearer } from "@mundonettech/core";
import { OperationsService } from "@mundonettech/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";

import { getDatabase } from "@/lib/db";
import {
  channelAccountService,
  channelCatalogService,
  channelOrderService,
} from "@/lib/integrations";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import {
  recordSchedulerAuthFailure,
  recordSchedulerServerError,
} from "@/lib/security/scheduler-events";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "POST" } },
  );
}

export async function GET() {
  return methodNotAllowed();
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

const closedStageErrorCodes = new Set([
  "FORBIDDEN",
  "ENVIRONMENT_MISMATCH",
  "CONFLICT",
  "NOT_FOUND",
  "INVALID_INPUT",
  "REAUTH_REQUIRED",
  "REFRESH_IN_PROGRESS",
  "RATE_LIMITED",
  "PROVIDER_UNCERTAIN",
  "INVALID_RESPONSE",
  "RECONCILE_REQUIRED",
  "CLAIM_EXPIRED",
  "CHANNEL_SYNC_UNCERTAIN",
]);

function isForbiddenDomainError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "FORBIDDEN" &&
    (!("reason" in error) || error.reason !== "ENVIRONMENT_MISMATCH")
  );
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const auth = verifyCronBearer(authorization, process.env.CHANNEL_CRON_SECRET);
  if (auth === "UNCONFIGURED") {
    console.error("Channel scheduler secret is not configured.");
    if (!authorization) {
      await recordSchedulerAuthFailure(getDatabase(), "channels");
      return Response.json({ error: "Unauthorized." }, { status: 401, headers });
    }
    return Response.json(
      { error: "Channel scheduler is not configured." },
      { status: 503, headers },
    );
  }
  if (auth === "UNAUTHORIZED") {
    await recordSchedulerAuthFailure(getDatabase(), "channels");
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  const actorId = process.env.CHANNEL_JOB_ACTOR_ID?.trim() ?? "";
  if (!z.uuid().safeParse(actorId).success) {
    return Response.json(
      { error: "Channel scheduler is not configured." },
      { status: 503, headers },
    );
  }
  try {
    const db = getDatabase();
    const actor = await db.adminUser.findFirst({
      where: { id: actorId, status: "ACTIVE", deletedAt: null },
      select: { id: true, role: true },
    });
    if (!actor || !hasAdminPermission(actor.role, "integrations:write")) {
      return Response.json(
        { error: "Scheduler actor is not authorized." },
        { status: 403, headers },
      );
    }
    const security = await getRequestSecurityContext();
    const audit = {
      actorAdminUserId: actor.id,
      requestId: randomUUID(),
      ipHash: security.ipHash,
      userAgentHash: security.userAgentHash,
    };
    const errors: Array<{ stage: string; code: string }> = [];
    const stageErrorCode = (error: unknown): string => {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string" &&
        closedStageErrorCodes.has(error.code)
      ) {
        return error.code;
      }
      return "STAGE_FAILED";
    };

    let refresh: Awaited<
      ReturnType<ReturnType<typeof channelAccountService>["refreshDueAccounts"]>
    > | null = null;
    try {
      refresh = await channelAccountService(db).refreshDueAccounts(audit);
      if (refresh.failures.length > 0) {
        errors.push({ stage: "refreshDueAccounts", code: "REFRESH_INCOMPLETE" });
      }
    } catch (error) {
      if (isForbiddenDomainError(error)) {
        return Response.json(
          { error: "Scheduler actor is not authorized." },
          { status: 403, headers },
        );
      }
      const code = stageErrorCode(error);
      console.error(
        "Channel scheduler stage failed.",
        "refreshDueAccounts",
        code,
        error instanceof Error ? error.name : "UnknownError",
      );
      errors.push({ stage: "refreshDueAccounts", code });
    }

    let ingestion: Awaited<
      ReturnType<ReturnType<typeof channelOrderService>["processResourceEvents"]>
    > | null = null;
    try {
      ingestion = await channelOrderService(db).processResourceEvents(
        { ...audit, requestId: randomUUID() },
        { limit: 10 },
      );
      if (ingestion.claimed > 0) revalidateTag("catalog:inventory", { expire: 0 });
    } catch (error) {
      revalidateTag("catalog:inventory", { expire: 0 });
      if (isForbiddenDomainError(error)) {
        return Response.json(
          { error: "Scheduler actor is not authorized." },
          { status: 403, headers },
        );
      }
      const code = stageErrorCode(error);
      console.error(
        "Channel scheduler stage failed.",
        "processResourceEvents",
        code,
        error instanceof Error ? error.name : "UnknownError",
      );
      errors.push({ stage: "processResourceEvents", code });
    }

    let sync: Awaited<
      ReturnType<ReturnType<typeof channelCatalogService>["processSyncJobs"]>
    > | null = null;
    let pendingIngestion = 0;
    if (ingestion !== null && ingestion.failures.length === 0) {
      try {
        pendingIngestion = await db.domainOutbox.count({
          where: {
            eventType: "channel.resource.sync.requested.v1",
            processedAt: null,
            failedAt: null,
          },
        });
        if (pendingIngestion === 0) {
          sync = await channelCatalogService(db).processSyncJobs(
            { ...audit, requestId: randomUUID() },
            { limit: 10 },
          );
          if (sync.failures.length > 0) {
            errors.push({ stage: "processSyncJobs", code: "SYNC_INCOMPLETE" });
          }
        }
      } catch (error) {
        if (isForbiddenDomainError(error)) {
          return Response.json(
            { error: "Scheduler actor is not authorized." },
            { status: 403, headers },
          );
        }
        const code = stageErrorCode(error);
        console.error(
          "Channel scheduler stage failed.",
          "processSyncJobs",
          code,
          error instanceof Error ? error.name : "UnknownError",
        );
        errors.push({ stage: "processSyncJobs", code });
      }
    } else if (ingestion !== null) {
      errors.push({ stage: "processResourceEvents", code: "INGESTION_INCOMPLETE" });
    }

    let notificationsSynchronized = false;
    try {
      await new OperationsService(db).synchronizeNotifications();
      notificationsSynchronized = true;
    } catch (error) {
      const code = stageErrorCode(error);
      console.error(
        "Channel scheduler stage failed.",
        "synchronizeNotifications",
        code,
        error instanceof Error ? error.name : "UnknownError",
      );
      errors.push({ stage: "synchronizeNotifications", code });
    }

    if (errors.length > 0) {
      await recordSchedulerServerError(db, "channels");
      return Response.json(
        {
          ...(refresh ?? {}),
          ...(ingestion ? { ingestion } : {}),
          ...(sync ? { sync } : {}),
          ...(pendingIngestion > 0 ? { pendingIngestion } : {}),
          notificationsSynchronized,
          errors,
        },
        { status: 500, headers },
      );
    }
    return Response.json(
      {
        ...refresh!,
        ingestion: ingestion!,
        sync,
        ...(pendingIngestion > 0 ? { pendingIngestion } : {}),
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "Channel scheduler execution failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    await recordSchedulerServerError(getDatabase(), "channels");
    return Response.json(
      { error: "Channel scheduler execution failed." },
      { status: 500, headers },
    );
  }
}
