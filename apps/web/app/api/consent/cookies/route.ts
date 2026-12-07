import { createHmac } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import {
  consumeOperationRateLimit,
  CookieConsentError,
  CookieConsentService,
  OperationRateLimitError,
} from "@mundonettech/db";
import { z } from "zod";

import { optionalCustomerId } from "@/lib/cart";
import { COOKIE_CONSENT_NAME, serializeCookieConsent } from "@/lib/cookie-consent";
import { getDatabase } from "@/lib/db";
import { getSecurityEventPepper } from "@/lib/env";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const maximumBodyBytes = 4_096;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const payloadSchema = z
  .object({
    policyVersion: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[A-Za-z0-9._-]+$/),
    anonymousId: z.string().regex(/^[a-f0-9]{32}$/),
    functional: z.boolean(),
    analytics: z.boolean(),
    marketing: z.boolean(),
    source: z
      .enum(["cookie-banner", "cookie-modal", "cookie-legal-page"])
      .optional()
      .default("cookie-banner"),
  })
  .strict();

const rateState = globalThis as typeof globalThis & {
  __cookieConsentWindow?: {
    readonly startedAt: number;
    globalCount: number;
    readonly perClient: Map<string, number>;
  };
};

function acceptRate(clientKey: string): boolean {
  const now = Date.now();
  if (
    !rateState.__cookieConsentWindow ||
    now - rateState.__cookieConsentWindow.startedAt >= 60_000
  ) {
    rateState.__cookieConsentWindow = {
      startedAt: now,
      globalCount: 1,
      perClient: new Map([[clientKey, 1]]),
    };
    return true;
  }
  const window = rateState.__cookieConsentWindow;
  if (window.globalCount >= 3_000) return false;
  const current = window.perClient.get(clientKey) ?? 0;
  if (current >= 30) return false;
  if (!window.perClient.has(clientKey) && window.perClient.size >= 5_000) return false;
  window.globalCount += 1;
  window.perClient.set(clientKey, current + 1);
  return true;
}

function hasValidOrigin(request: Request): boolean {
  return hasCanonicalSameOrigin(request);
}

function declaredBodyLength(request: Request): number | null {
  const value = request.headers.get("content-length");
  if (value === null) return null;
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) throw new SyntaxError("Invalid content-length header.");
  const declared = Number(trimmed);
  if (!Number.isSafeInteger(declared) || declared > maximumBodyBytes) {
    throw new RangeError("Payload too large.");
  }
  if (declared < 2) {
    throw new SyntaxError("Invalid JSON body size.");
  }
  return declared;
}

async function readBody(request: Request): Promise<string> {
  declaredBodyLength(request);
  if (!request.body) throw new SyntaxError("Empty request body.");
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
        throw new RangeError("Payload too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total < 2) throw new SyntaxError("Invalid JSON body size.");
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
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "Invalid request payload." }, { status: 400, headers });
    }
    return Response.json({ error: "Invalid payload size." }, { status: 413, headers });
  }

  let context: Awaited<ReturnType<typeof getRequestSecurityContext>>;
  try {
    context = await getRequestSecurityContext();
  } catch {
    return Response.json({ error: "Consent audit is unavailable." }, { status: 503, headers });
  }

  const clientKey = Buffer.from(context.ipHash).toString("hex");
  if (!acceptRate(clientKey)) {
    return Response.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { ...headers, "Retry-After": "60" } },
    );
  }

  try {
    const text = await readBody(request);
    const parsed = payloadSchema.parse(JSON.parse(text));
    const db = getDatabase();
    await consumeOperationRateLimit(db, {
      operation: "cookie.consent.record",
      subject: { type: "IP" },
      ipHash: context.ipHash,
      limit: 30,
      windowSeconds: 60,
    });
    const customerId = await optionalCustomerId();
    const service = new CookieConsentService(db);
    const result = await service.recordPreferences({
      subject: customerId
        ? { kind: "CUSTOMER", customerId }
        : {
            kind: "ANONYMOUS",
            anonymousSubjectHash: createHmac("sha256", getSecurityEventPepper())
              .update(`cookie-visitor:${parsed.anonymousId}`, "utf8")
              .digest(),
          },
      policyVersion: parsed.policyVersion,
      fallbackPolicyVersion: storeConfig.storefront.privacyPolicyVersion,
      source: parsed.source,
      functional: parsed.functional,
      analytics: parsed.analytics,
      marketing: parsed.marketing,
      ipHash: context.ipHash,
      userAgentHash: context.userAgentHash,
    });
    const serializedCookie = serializeCookieConsent({
      policyVersion: result.policyVersion,
      necessary: true,
      functional: parsed.functional,
      analytics: parsed.analytics,
      marketing: parsed.marketing,
      updatedAt: new Date().toISOString(),
      anonymousId: parsed.anonymousId,
    });
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",", 1)[0]
      ?.trim()
      .toLowerCase();
    const isSecure = request.url.startsWith("https://") || forwardedProto === "https";
    const responseHeaders = new Headers(headers);
    responseHeaders.append(
      "Set-Cookie",
      `${COOKIE_CONSENT_NAME}=${serializedCookie}; Path=/; Max-Age=31536000; SameSite=Lax${isSecure ? "; Secure" : ""}`,
    );
    return Response.json(
      { recorded: true, recordedCount: result.recordedCount, policyVersion: result.policyVersion },
      { status: 202, headers: responseHeaders },
    );
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return Response.json(
        { error: "Rate limit exceeded." },
        { status: 429, headers: { ...headers, "Retry-After": String(error.retryAfterSeconds) } },
      );
    }
    if (error instanceof RangeError) {
      return Response.json({ error: "Invalid payload size." }, { status: 413, headers });
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid consent preferences." }, { status: 400, headers });
    }
    if (error instanceof CookieConsentError) {
      if (error.code === "POLICY_VERSION_MISMATCH") {
        return Response.json(
          {
            error: "Policy version mismatch.",
            policyVersion:
              error.currentPolicyVersion ?? storeConfig.storefront.privacyPolicyVersion,
          },
          { status: 409, headers },
        );
      }
      if (error.code === "NOT_FOUND") {
        return Response.json(
          { error: "Active customer account not found." },
          { status: 404, headers },
        );
      }
      if (error.code === "VALIDATION") {
        return Response.json({ error: "Invalid consent preferences." }, { status: 400, headers });
      }
    }
    return Response.json({ error: "Consent could not be recorded." }, { status: 500, headers });
  }
}
