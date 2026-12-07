import { readCartItemCountReadOnly } from "@/lib/cart";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { cartQtyHintCookie } from "@/lib/security/session-policy";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const rateState = globalThis as typeof globalThis & {
  __cartSummaryWindow?: {
    readonly startedAt: number;
    globalCount: number;
    readonly perClient: Map<string, number>;
  };
};

function acceptRate(clientKey: string): boolean {
  const now = Date.now();
  if (!rateState.__cartSummaryWindow || now - rateState.__cartSummaryWindow.startedAt >= 60_000) {
    rateState.__cartSummaryWindow = {
      startedAt: now,
      globalCount: 1,
      perClient: new Map([[clientKey, 1]]),
    };
    return true;
  }
  const window = rateState.__cartSummaryWindow;
  if (window.globalCount >= 6_000) return false;
  const current = window.perClient.get(clientKey) ?? 0;
  if (current >= 120) return false;
  if (!window.perClient.has(clientKey) && window.perClient.size >= 5_000) return false;
  window.globalCount += 1;
  window.perClient.set(clientKey, current + 1);
  return true;
}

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
  let clientKey: string;
  try {
    const context = await getRequestSecurityContext();
    clientKey = Buffer.from(context.ipHash).toString("hex");
  } catch {
    return Response.json({ error: "Cart summary is unavailable." }, { status: 503, headers });
  }

  if (!acceptRate(clientKey)) {
    return Response.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { ...headers, "Retry-After": "60" } },
    );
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
