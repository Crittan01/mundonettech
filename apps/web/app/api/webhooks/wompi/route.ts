import { consumeOperationRateLimit, OperationRateLimitError } from "@mundonettech/db";
import {
  PaymentConflictError,
  PaymentNotFoundError,
  PaymentProviderError,
  PaymentValidationError,
} from "@mundonettech/integrations";
import { z } from "zod";

import { getDatabase } from "@/lib/db";
import { getIntegrationEnvironment, wompiWebhookService } from "@/lib/integrations";
import {
  getRequestSecurityContext,
  type RequestSecurityContext,
} from "@/lib/security/request-context";
import {
  recordWebhookRateLimit,
  recordWebhookServerError,
  recordWebhookSignatureRejection,
} from "@/lib/security/webhook-events";

const maximumBodyBytes = 1_000_000;
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function declaredBodyLength(request: Request): number | null {
  const value = request.headers.get("content-length");
  if (value === null) return null;
  if (!/^[0-9]+$/.test(value)) throw new RangeError("Invalid body size.");
  const declared = Number(value);
  if (!Number.isSafeInteger(declared) || declared > maximumBodyBytes) {
    throw new RangeError("Invalid body size.");
  }
  return declared;
}

async function readBoundedBody(request: Request): Promise<string> {
  declaredBodyLength(request);
  if (!request.body) return "";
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
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, total));
  } catch {
    throw new SyntaxError("Invalid UTF-8 body.");
  }
}

export async function POST(request: Request): Promise<Response> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return Response.json({ error: "JSON is required." }, { status: 415, headers });
  }
  let context: RequestSecurityContext | null = null;
  try {
    context = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "webhooks.wompi.ip",
      subject: { type: "IP" },
      ipHash: context.ipHash,
      limit: 20,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      if (context) {
        await recordWebhookRateLimit(getDatabase(), context, "wompi", error.retryAfterSeconds);
      }
      return Response.json(
        { error: "Rate limit exceeded." },
        {
          status: 429,
          headers: { ...headers, "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    return Response.json({ error: "Webhook is unavailable." }, { status: 503, headers });
  }
  try {
    const url = new URL(request.url);
    const credentialIds = url.searchParams.getAll("credentialId");
    if (credentialIds.length > 1) {
      return Response.json({ error: "Invalid webhook payload." }, { status: 400, headers });
    }
    const rawCredentialId = credentialIds[0];
    const credentialId = rawCredentialId ? z.uuid().parse(rawCredentialId) : undefined;
    const body = await readBoundedBody(request);
    const result = await wompiWebhookService().process({
      body,
      environment: getIntegrationEnvironment(),
      ...(credentialId ? { credentialId } : {}),
      headerChecksum: request.headers.get("x-event-checksum"),
    });
    return Response.json(result, { status: 200, headers });
  } catch (error) {
    if (context && error instanceof PaymentValidationError && error.code === "INVALID_SIGNATURE") {
      await recordWebhookSignatureRejection(getDatabase(), context, "wompi");
    }
    if (error instanceof RangeError) {
      return Response.json({ error: "Payload too large." }, { status: 413, headers });
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return Response.json({ error: "Invalid webhook payload." }, { status: 400, headers });
    }
    if (error instanceof PaymentProviderError && error.code === "NETWORK_UNCERTAIN") {
      return Response.json(
        { error: "Upstream payment provider temporarily unavailable." },
        { status: 503, headers },
      );
    }
    if (
      error instanceof PaymentValidationError ||
      error instanceof PaymentProviderError ||
      error instanceof PaymentNotFoundError ||
      error instanceof PaymentConflictError
    ) {
      return Response.json(
        { error: "Webhook authentication or validation failed." },
        { status: 400, headers },
      );
    }
    if (context) await recordWebhookServerError(getDatabase(), context, "wompi");
    return Response.json({ error: "Webhook processing failed." }, { status: 500, headers });
  }
}

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "POST" } },
  );
}

export function GET(): Response {
  return methodNotAllowed();
}

export function HEAD(): Response {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
