import "server-only";

import { createHmac } from "node:crypto";

import type { PrismaClient } from "@mundonettech/db";

import { getSecurityEventPepper } from "@/lib/env";
import {
  getRequestSecurityContext,
  recordSecurityEvent,
  type RequestSecurityContext,
} from "@/lib/security/request-context";

type SchedulerJob = "orders" | "cms-publish" | "domain-events" | "health" | "channels";

async function resolveSchedulerContext(): Promise<RequestSecurityContext> {
  try {
    return await getRequestSecurityContext();
  } catch {
    return {
      ipHash: createHmac("sha256", getSecurityEventPepper())
        .update("unverified-scheduler-client", "utf8")
        .digest(),
      userAgentHash: null,
    };
  }
}

async function record(
  db: PrismaClient,
  job: SchedulerJob,
  eventType: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    const context = await resolveSchedulerContext();
    await recordSecurityEvent(db, { context, eventType, metadata });
  } catch {
    console.error("Scheduler security event could not be persisted.", { job, eventType });
  }
}

export async function recordSchedulerAuthFailure(
  db: PrismaClient,
  job: SchedulerJob,
): Promise<void> {
  await record(db, job, "SCHEDULER_AUTH_FAILED", {
    operation: `jobs.${job}`,
    reason: "INVALID_BEARER",
    responseStatus: 401,
  });
}

export async function recordSchedulerServerError(
  db: PrismaClient,
  job: SchedulerJob,
): Promise<void> {
  await record(db, job, "APPLICATION_ERROR", {
    operation: `jobs.${job}`,
    reason: "INTERNAL_ERROR",
    responseStatus: 500,
  });
}
