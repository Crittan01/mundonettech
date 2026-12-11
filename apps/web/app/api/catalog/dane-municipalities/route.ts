import { consumeOperationRateLimit, OperationRateLimitError } from "@mundonettech/db";

import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { getCachedDaneMunicipalityOptions } from "@/lib/storefront";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "GET" } },
  );
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function GET() {
  try {
    const { ipHash } = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "catalog.dane.ip",
      subject: { type: "IP" },
      ipHash,
      limit: 60,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return Response.json(
        { error: "Rate limit exceeded." },
        {
          status: 429,
          headers: { ...headers, "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    return Response.json({ error: "Directory is unavailable." }, { status: 503, headers });
  }

  try {
    const municipalities = await getCachedDaneMunicipalityOptions();
    return Response.json({ municipalities }, { status: 200, headers });
  } catch {
    return Response.json({ error: "Directory could not be loaded." }, { status: 500, headers });
  }
}
