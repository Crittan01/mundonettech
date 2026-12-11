import { consumeOperationRateLimit, OperationRateLimitError } from "@mundonettech/db";

import { readCartItemCountReadOnly } from "@/lib/cart";
import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { cartQtyHintCookie } from "@/lib/security/session-policy";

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

export async function GET(request: Request) {
  try {
    const { ipHash } = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "cart.summary.ip",
      subject: { type: "IP" },
      ipHash,
      limit: 120,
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
    return Response.json({ error: "Cart summary is unavailable." }, { status: 503, headers });
  }

  try {
    const { itemCount, hasStaleHint } = await readCartItemCountReadOnly();
    const responseHeaders = new Headers(headers);
    if (hasStaleHint) {
      const isSecure =
        request.url.startsWith("https://") ||
        request.headers.get("x-forwarded-proto") === "https" ||
        process.env.NODE_ENV === "production";
      const cookieHeader =
        itemCount > 0
          ? `${cartQtyHintCookie}=${itemCount}; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax${isSecure ? "; Secure" : ""}`
          : `${cartQtyHintCookie}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isSecure ? "; Secure" : ""}`;
      responseHeaders.append("Set-Cookie", cookieHeader);
    }
    return Response.json({ itemCount }, { status: 200, headers: responseHeaders });
  } catch {
    return Response.json({ error: "Cart summary is unavailable." }, { status: 503, headers });
  }
}
