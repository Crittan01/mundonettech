import { consumeOperationRateLimit, OperationRateLimitError } from "@mundonettech/db";

import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { getMetaCatalogFeed } from "@/lib/seo-data";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "GET" } },
  );
}

export async function GET() {
  try {
    const { ipHash } = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "feeds.meta-catalog.ip",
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
    return new Response("Feed unavailable.", { status: 503, headers });
  }
  try {
    const feed = await getMetaCatalogFeed();
    return new Response(feed.csv, {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'inline; filename="meta-catalog.csv"',
        "X-Meta-Catalog-Items": String(feed.accepted),
        "X-Meta-Catalog-Exclusions": String(
          feed.excluded ?? feed.issues.filter((issue) => issue.code !== "INVALID_GTIN").length,
        ),
      },
    });
  } catch {
    return new Response("Feed unavailable.", { status: 500, headers });
  }
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
