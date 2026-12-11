import { performance } from "node:perf_hooks";

import { verifyCronBearer } from "@mundonettech/core";
import { OperationsService } from "@mundonettech/db";

import { getDatabase } from "@/lib/db";
import { domainEventWorker } from "@/lib/domain-worker";
import {
  recordSchedulerAuthFailure,
  recordSchedulerServerError,
} from "@/lib/security/scheduler-events";

const batchLimit = 25;
const maxBatches = 4;
const maxExecutionMs = 45_000;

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

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const auth = verifyCronBearer(authorization, process.env.DOMAIN_WORKER_CRON_SECRET);
  if (auth === "UNCONFIGURED") {
    console.error("Domain worker secret is not configured.");
    if (!authorization) {
      await recordSchedulerAuthFailure(getDatabase(), "domain-events");
      return Response.json({ error: "Unauthorized." }, { status: 401, headers });
    }
    return Response.json({ error: "Domain worker is not configured." }, { status: 503, headers });
  }
  if (auth === "UNAUTHORIZED") {
    await recordSchedulerAuthFailure(getDatabase(), "domain-events");
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  const total = { claimed: 0, completed: 0, retries: 0, failed: 0 };
  try {
    const worker = domainEventWorker();
    const startedAt = performance.now();
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const result = await worker.runBatch(batchLimit);
      total.claimed += result.claimed;
      total.completed += result.completed;
      total.retries += result.retries;
      total.failed += result.failed;
      const settled = result.completed + result.retries + result.failed;
      if (result.claimed < batchLimit || settled < result.claimed) break;
      if (performance.now() - startedAt >= maxExecutionMs) break;
    }
    return Response.json(total, { headers });
  } catch (error) {
    console.error(
      "Domain worker execution failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    await recordSchedulerServerError(getDatabase(), "domain-events");
    return Response.json({ error: "Domain worker execution failed." }, { status: 500, headers });
  } finally {
    if (total.failed > 0) {
      await new OperationsService(getDatabase())
        .synchronizeNotifications()
        .catch((error: unknown) => {
          console.error(
            "Domain worker notification synchronization failed.",
            error instanceof Error ? error.name : "UnknownError",
          );
        });
    }
  }
}
