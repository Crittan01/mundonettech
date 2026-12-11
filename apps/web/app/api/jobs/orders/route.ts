import { randomUUID } from "node:crypto";

import { hasAdminPermission, verifyCronBearer } from "@mundonettech/core";
import {
  OperationsService,
  OrderLifecycleService,
  purgeExpiredIdempotencyKeys,
  purgeExpiredOperationRateLimits,
} from "@mundonettech/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { b2bService } from "@/lib/b2b";
import { crmPrivacyPolicyVersion, crmRetentionService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { financeService } from "@/lib/finance";
import { lifecycleService } from "@/lib/lifecycle";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import {
  recordSchedulerAuthFailure,
  recordSchedulerServerError,
} from "@/lib/security/scheduler-events";

const noStoreHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...noStoreHeaders, Allow: "POST" } },
  );
}

export async function GET() {
  return methodNotAllowed();
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...noStoreHeaders, Allow: "POST" } });
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const auth = verifyCronBearer(authorization, process.env.ORDER_CRON_SECRET);
  if (auth === "UNCONFIGURED") {
    console.error("Order scheduler secret is not configured.");
    if (!authorization) {
      await recordSchedulerAuthFailure(getDatabase(), "orders");
      return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStoreHeaders });
    }
    return Response.json(
      { error: "Order scheduler is not configured." },
      { status: 503, headers: noStoreHeaders },
    );
  }
  if (auth === "UNAUTHORIZED") {
    await recordSchedulerAuthFailure(getDatabase(), "orders");
    return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStoreHeaders });
  }
  const actorId = process.env.CRM_JOB_ACTOR_ID?.trim() ?? "";
  if (!z.uuid().safeParse(actorId).success) {
    return Response.json(
      { error: "Order scheduler is not configured." },
      { status: 503, headers: noStoreHeaders },
    );
  }
  try {
    const db = getDatabase();
    const actor = await db.adminUser.findFirst({
      where: { id: actorId, status: "ACTIVE", deletedAt: null },
      select: { id: true, role: true },
    });
    if (!actor || !hasAdminPermission(actor.role, "crm:suppress")) {
      return Response.json(
        { error: "Scheduler actor is not authorized." },
        { status: 403, headers: noStoreHeaders },
      );
    }
    const security = await getRequestSecurityContext();
    const service = new OrderLifecycleService(db);
    const failedSteps: string[] = [];
    const runStep = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (error) {
        console.error(
          "Order scheduler step failed.",
          name,
          error instanceof Error ? error.name : "UnknownError",
        );
        failedSteps.push(name);
        return null;
      }
    };
    const abandoned = await runStep("abandonedCarts", () => service.captureAbandonedCarts());
    const reservations = await runStep("expiredReservations", async () => {
      try {
        const result = await service.releaseExpiredOrderReservations();
        if (result.releasedOrders > 0) revalidateTag("catalog:inventory", { expire: 0 });
        return result;
      } catch (error) {
        revalidateTag("catalog:inventory", { expire: 0 });
        throw error;
      }
    });
    const partialPaymentReviews = await runStep("partialPaymentReviews", () =>
      service.flagExpiredPartialPaymentReviews(),
    );
    const fiscalWatch = await runStep("fiscalWatch", () => financeService().refreshFiscalWatch());
    const expiredProposals = await runStep("expiredProposals", () =>
      b2bService(db).expireDueProposals(),
    );
    const lifecycle = await runStep("lifecycle", () => lifecycleService(db).runScheduledWork(100));
    const crmRetention = await runStep("crmRetention", async () => {
      try {
        const result = await crmRetentionService(db).runDue(
          { privacyPolicyVersion: crmPrivacyPolicyVersion! },
          {
            actorAdminUserId: actor.id,
            requestId: randomUUID(),
            ipHash: security.ipHash,
            userAgentHash: security.userAgentHash,
          },
        );
        if (result.suppressed.length > 0) {
          revalidateTag("reviews", { expire: 0 });
          revalidateTag("storefront:reviews", { expire: 0 });
          revalidateTag("storefront:home", { expire: 0 });
          for (const slug of result.affectedReviewProductSlugs ?? []) {
            revalidateTag(`reviews:${slug}`, { expire: 0 });
            revalidatePath(`/producto/${slug}`);
          }
        }
        return result;
      } catch (error) {
        revalidateTag("reviews", { expire: 0 });
        revalidateTag("storefront:reviews", { expire: 0 });
        revalidateTag("storefront:home", { expire: 0 });
        throw error;
      }
    });
    const purgedIdempotencyKeys = await runStep("purgedIdempotencyKeys", () =>
      purgeExpiredIdempotencyKeys(db, { limit: 500 }),
    );
    const purgedRateLimits = await runStep("purgedRateLimits", () =>
      purgeExpiredOperationRateLimits(db, 500),
    );
    await runStep("notifications", () => new OperationsService(db).synchronizeNotifications());
    if (failedSteps.length > 0) {
      await recordSchedulerServerError(db, "orders");
      return Response.json(
        { error: "Order scheduler execution failed." },
        { status: 500, headers: noStoreHeaders },
      );
    }
    const payload = {
      abandonedCarts: abandoned,
      expiredReservations: reservations,
      partialPaymentReviews,
      expiredProposals,
      lifecycle,
      purgedIdempotencyKeys,
      purgedRateLimits,
      crmRetention: crmRetention
        ? {
            scanned: crmRetention.scanned,
            suppressed: crmRetention.suppressed.length,
            deferred: crmRetention.deferred.length,
          }
        : null,
      fiscalWatch: fiscalWatch
        ? {
            fiscalYear: fiscalWatch.fiscalYear,
            snapshotDate: fiscalWatch.snapshotDate,
            status: fiscalWatch.status,
          }
        : null,
    };
    return Response.json(payload, {
      headers: noStoreHeaders,
    });
  } catch (error) {
    console.error(
      "Order scheduler execution failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    await recordSchedulerServerError(getDatabase(), "orders");
    return Response.json(
      { error: "Order scheduler execution failed." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
