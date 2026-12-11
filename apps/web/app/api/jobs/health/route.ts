import { verifyCronBearer } from "@mundonettech/core";
import {
  OperationalHealthService,
  OperationsService,
  SecurityAlertService,
} from "@mundonettech/db";

import { getDatabase } from "@/lib/db";
import { getIntegrationEnvironment } from "@/lib/integrations";
import { getSecurityAlertChannel } from "@/lib/security-alerts";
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

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const auth = verifyCronBearer(authorization, process.env.HEALTH_CRON_SECRET);
  if (auth === "UNCONFIGURED") {
    console.error("Health scheduler secret is not configured.");
    if (!authorization) {
      await recordSchedulerAuthFailure(getDatabase(), "health");
      return Response.json({ error: "Unauthorized." }, { status: 401, headers });
    }
    return Response.json(
      { error: "Health scheduler is not configured." },
      { status: 503, headers },
    );
  }
  if (auth === "UNAUTHORIZED") {
    await recordSchedulerAuthFailure(getDatabase(), "health");
    return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  try {
    const db = getDatabase();
    const environment = getIntegrationEnvironment();
    const result = await new OperationalHealthService(db).capture(environment);
    await new OperationsService(db).synchronizeNotifications();
    if (getSecurityAlertChannel()) {
      await new SecurityAlertService(db).evaluate(environment);
    }
    return Response.json(
      {
        capturedAt: result.snapshot.capturedAt,
        status: result.snapshot.status,
        activeAlerts: result.activeAlerts,
      },
      { headers },
    );
  } catch (error) {
    console.error(
      "Health scheduler execution failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    await recordSchedulerServerError(getDatabase(), "health");
    return Response.json({ error: "Health scheduler execution failed." }, { status: 500, headers });
  }
}
