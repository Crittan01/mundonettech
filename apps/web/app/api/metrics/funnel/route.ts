import {
  consumeOperationRateLimit,
  FunnelEventConflictError,
  FunnelService,
  OperationRateLimitError,
} from "@mundonettech/db";
import { z } from "zod";

import { getDatabase } from "@/lib/db";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const maximumBodyBytes = 1_024;
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const eventSchema = z
  .object({
    eventId: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    event: z.enum(["page_view", "product_view", "cart_addition", "checkout_start"]),
  })
  .strict();

function hasValidOrigin(request: Request): boolean {
  return hasCanonicalSameOrigin(request);
}

function declaredBodyLength(request: Request): number | null {
  const value = request.headers.get("content-length");
  if (value === null) return null;
  if (!/^[0-9]+$/.test(value)) throw new RangeError("Invalid body size.");
  const declared = Number(value);
  if (!Number.isSafeInteger(declared) || declared < 2 || declared > maximumBodyBytes) {
    throw new RangeError("Invalid body size.");
  }
  return declared;
}

async function readBody(request: Request): Promise<string> {
  declaredBodyLength(request);
  if (!request.body) throw new RangeError("Invalid body size.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBodyBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RangeError("Invalid body size.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total < 2) throw new RangeError("Invalid body size.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, total));
  } catch {
    throw new SyntaxError("Invalid UTF-8 body.");
  }
}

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
  if (!hasValidOrigin(request)) {
    return Response.json({ error: "Invalid origin." }, { status: 403, headers });
  }
  if (
    request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return Response.json({ error: "JSON is required." }, { status: 415, headers });
  }
  try {
    declaredBodyLength(request);
  } catch {
    return Response.json({ error: "Invalid event size." }, { status: 413, headers });
  }

  let db: ReturnType<typeof getDatabase>;
  try {
    db = getDatabase();
    const { ipHash } = await getRequestSecurityContext();
    await consumeOperationRateLimit(db, {
      operation: "metrics.funnel.ip",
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
    return Response.json({ error: "Metrics are unavailable." }, { status: 503, headers });
  }

  try {
    const text = await readBody(request);
    const event = eventSchema.parse(JSON.parse(text));
    const result = await new FunnelService(db).recordPublicEvent(event);
    return Response.json({ accepted: true, replayed: result.replayed }, { status: 202, headers });
  } catch (error) {
    if (error instanceof RangeError) {
      return Response.json({ error: "Invalid event size." }, { status: 413, headers });
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid event." }, { status: 400, headers });
    }
    if (error instanceof FunnelEventConflictError) {
      return Response.json(
        { error: "Event conflicts with a previously recorded event." },
        { status: 409, headers },
      );
    }
    return Response.json({ error: "Metrics could not be recorded." }, { status: 500, headers });
  }
}
