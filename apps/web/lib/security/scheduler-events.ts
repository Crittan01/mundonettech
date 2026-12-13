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
type DatabaseSource = PrismaClient | (() => PrismaClient);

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
  db: DatabaseSource,
  job: SchedulerJob,
  eventType: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    const client = typeof db === "function" ? db() : db;
    const context = await resolveSchedulerContext();
    await recordSecurityEvent(client, { context, eventType, metadata });
  } catch {
    console.error("Scheduler security event could not be persisted.", { job, eventType });
  }
}

export async function recordSchedulerAuthFailure(
  db: DatabaseSource,
  job: SchedulerJob,
): Promise<void> {
  await record(db, job, "SCHEDULER_AUTH_FAILED", {
    operation: `jobs.${job}`,
    reason: "INVALID_BEARER",
    responseStatus: 401,
  });
}

export async function recordSchedulerServerError(
  db: DatabaseSource,
  job: SchedulerJob,
): Promise<void> {
  await record(db, job, "APPLICATION_ERROR", {
    operation: `jobs.${job}`,
    reason: "INTERNAL_ERROR",
    responseStatus: 500,
  });
}
