import { getRequestSecurityContext } from "@/lib/security/request-context";
import { getCachedDaneMunicipalityOptions } from "@/lib/storefront";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const rateState = globalThis as typeof globalThis & {
  __daneDirectoryWindow?: {
    readonly startedAt: number;
    globalCount: number;
    readonly perClient: Map<string, number>;
  };
};

function acceptRate(clientKey: string): boolean {
  const now = Date.now();
  if (
    !rateState.__daneDirectoryWindow ||
    now - rateState.__daneDirectoryWindow.startedAt >= 60_000
  ) {
    rateState.__daneDirectoryWindow = {
      startedAt: now,
      globalCount: 1,
      perClient: new Map([[clientKey, 1]]),
    };
    return true;
  }
  const window = rateState.__daneDirectoryWindow;
  if (window.globalCount >= 6_000) return false;
  const current = window.perClient.get(clientKey) ?? 0;
  if (current >= 60) return false;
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

export async function GET() {
  let clientKey: string;
  try {
    const context = await getRequestSecurityContext();
    clientKey = Buffer.from(context.ipHash).toString("hex");
  } catch {
    return Response.json({ error: "Directory is unavailable." }, { status: 503, headers });
  }

  if (!acceptRate(clientKey)) {
    return Response.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { ...headers, "Retry-After": "60" } },
    );
  }

  try {
    const municipalities = await getCachedDaneMunicipalityOptions();
    return Response.json({ municipalities }, { status: 200, headers });
  } catch {
    return Response.json({ error: "Directory could not be loaded." }, { status: 500, headers });
  }
}
