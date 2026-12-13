import "server-only";

import type { PrismaClient } from "@mundonettech/db";

import { recordSecurityEvent, type RequestSecurityContext } from "@/lib/security/request-context";

type WebhookProvider = "wompi" | "resend" | "mercado-libre";
type DatabaseSource = PrismaClient | (() => PrismaClient);

const signatureEvents = {
  wompi: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
  resend: "WEBHOOK_RESEND_SIGNATURE_REJECTED",
  "mercado-libre": "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
} as const;

const rateLimitEvents = {
  wompi: "WEBHOOK_WOMPI_RATE_LIMITED",
  resend: "WEBHOOK_RESEND_RATE_LIMITED",
  "mercado-libre": "WEBHOOK_MERCADO_LIBRE_RATE_LIMITED",
} as const;

async function record(
  db: DatabaseSource,
  context: RequestSecurityContext,
  provider: WebhookProvider,
  eventType: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    const client = typeof db === "function" ? db() : db;
    await recordSecurityEvent(client, { context, eventType, metadata });
  } catch {
    console.error("Webhook security event could not be persisted.", { provider, eventType });
  }
}

export async function recordWebhookSignatureRejection(
  db: DatabaseSource,
  context: RequestSecurityContext,
  provider: WebhookProvider,
): Promise<void> {
  await record(db, context, provider, signatureEvents[provider], {
    provider,
    reason: "INVALID_SIGNATURE",
  });
}

export async function recordWebhookRateLimit(
  db: DatabaseSource,
  context: RequestSecurityContext,
  provider: WebhookProvider,
  retryAfterSeconds: number,
): Promise<void> {
  await record(db, context, provider, rateLimitEvents[provider], {
    provider,
    reason: "RATE_LIMITED",
    retryAfterSeconds,
  });
}

export async function recordWebhookServerError(
  db: DatabaseSource,
  context: RequestSecurityContext,
  provider: WebhookProvider,
): Promise<void> {
  await record(db, context, provider, "APPLICATION_ERROR", {
    operation: `webhooks.${provider}`,
    reason: "INTERNAL_ERROR",
    responseStatus: 500,
  });
}
