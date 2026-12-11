import { sanitizeAuditValue } from "../../packages/core/dist/index.js";
import { OperationRateLimitError } from "../../packages/db/dist/index.js";
import {
  ChannelOrderError,
  EmailConflictError,
  EmailProviderError,
  EmailValidationError,
  MercadoLibreCatalogError,
  PaymentConflictError,
  PaymentNotFoundError,
  PaymentProviderError,
  PaymentValidationError,
} from "../../packages/integrations/dist/index.js";
import { describe, expect, it, vi } from "vitest";

import {
  loadRoute,
  loadTypeScriptModule,
  requestWithJson,
} from "./a2-routes-events/route-loader.js";

const endpoint = "https://shop.example.test/api/webhooks";
const context = {
  ipHash: new Uint8Array(32).fill(7),
  userAgentHash: new Uint8Array(32).fill(8),
};

function securityMocks() {
  const recordSecurityEvent = vi.fn(async (_db: unknown, _options: unknown) => {
    void _db;
    void _options;
  });
  return {
    recordSecurityEvent,
    mocks: {
      "@mundonettech/db": {
        consumeOperationRateLimit: vi.fn(async () => ({
          allowed: true,
          retryAfterSeconds: 0,
          remaining: 19,
        })),
        OperationRateLimitError,
      },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => context),
        recordSecurityEvent,
      },
      "@/lib/security/webhook-events": {
        recordWebhookRateLimit: vi.fn(async () => undefined),
        recordWebhookServerError: vi.fn(async () => undefined),
        recordWebhookSignatureRejection: vi.fn(
          async (
            db: unknown,
            receivedContext: typeof context,
            provider: "wompi" | "resend" | "mercado-libre",
          ) => {
            const eventType = {
              wompi: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
              resend: "WEBHOOK_RESEND_SIGNATURE_REJECTED",
              "mercado-libre": "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
            }[provider];
            await recordSecurityEvent(db, {
              context: receivedContext,
              eventType,
              metadata: { provider, reason: "INVALID_SIGNATURE" },
            });
          },
        ),
      },
    },
  };
}

type TestContext = typeof context;

interface WebhookEventModule {
  recordWebhookSignatureRejection(
    db: unknown,
    context: TestContext,
    provider: "wompi" | "resend" | "mercado-libre",
  ): Promise<void>;
  recordWebhookRateLimit(
    db: unknown,
    context: TestContext,
    provider: "wompi" | "resend" | "mercado-libre",
    retryAfterSeconds: number,
  ): Promise<void>;
  recordWebhookServerError(
    db: unknown,
    context: TestContext,
    provider: "wompi" | "resend" | "mercado-libre",
  ): Promise<void>;
}

describe("MNT-SEC-008 rejected webhook signature evidence", () => {
  it("persists a redacted Wompi checksum rejection before returning 400", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/wompi", {
      ...security.mocks,
      "@mundonettech/integrations": {
        PaymentConflictError,
        PaymentNotFoundError,
        PaymentProviderError,
        PaymentValidationError,
      },
      "@/lib/integrations": {
        getIntegrationEnvironment: () => "LOCAL",
        wompiWebhookService: () => ({
          process: vi.fn(async () => {
            throw new PaymentValidationError(
              "Wompi webhook signature verification failed.",
              "INVALID_SIGNATURE",
            );
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/wompi`, "{}"));

    expect(response.status).toBe(400);
    expect(security.recordSecurityEvent).toHaveBeenCalledWith(expect.anything(), {
      context,
      eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
      metadata: { provider: "wompi", reason: "INVALID_SIGNATURE" },
    });
  });

  it("persists a redacted Svix signature rejection before returning 401", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/resend", {
      ...security.mocks,
      "@mundonettech/integrations": {
        EmailConflictError,
        EmailProviderError,
        EmailValidationError,
      },
      "@/lib/integrations": {
        emailService: () => ({
          processWebhook: vi.fn(async () => {
            throw new EmailValidationError(
              "Svix signature verification failed.",
              "INVALID_SIGNATURE",
            );
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/resend`, "{}"));

    expect(response.status).toBe(401);
    expect(security.recordSecurityEvent).toHaveBeenCalledWith(expect.anything(), {
      context,
      eventType: "WEBHOOK_RESEND_SIGNATURE_REJECTED",
      metadata: { provider: "resend", reason: "INVALID_SIGNATURE" },
    });
  });

  it("persists a redacted Mercado Libre HMAC rejection before returning 401", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/mercado-libre", {
      ...security.mocks,
      "@mundonettech/integrations": { ChannelOrderError, MercadoLibreCatalogError },
      "@/lib/integrations": {
        channelOrderService: () => ({
          enqueueNotification: vi.fn(async () => {
            throw new MercadoLibreCatalogError(
              "INVALID_SIGNATURE",
              "The notification signature does not match.",
            );
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/mercado-libre`, "{}"));

    expect(security.recordSecurityEvent).toHaveBeenCalledWith(expect.anything(), {
      context,
      eventType: "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
      metadata: { provider: "mercado-libre", reason: "INVALID_SIGNATURE" },
    });
    expect(response.status).toBe(401);
  });

  it("does not mistake an authenticated domain conflict for a signature rejection", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/mercado-libre", {
      ...security.mocks,
      "@mundonettech/integrations": { ChannelOrderError, MercadoLibreCatalogError },
      "@/lib/integrations": {
        channelOrderService: () => ({
          enqueueNotification: vi.fn(async () => {
            throw new ChannelOrderError("CONFLICT", "authenticated replay conflict");
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/mercado-libre`, "{}"));

    expect(response.status).toBe(400);
    expect(security.recordSecurityEvent).not.toHaveBeenCalled();
  });

  it("does not classify an ordinary validation failure as a signature attack", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/wompi", {
      ...security.mocks,
      "@mundonettech/integrations": {
        PaymentConflictError,
        PaymentNotFoundError,
        PaymentProviderError,
        PaymentValidationError,
      },
      "@/lib/integrations": {
        getIntegrationEnvironment: () => "LOCAL",
        wompiWebhookService: () => ({
          process: vi.fn(async () => {
            throw new PaymentValidationError("Wompi webhook must be valid JSON.");
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/wompi`, "not-json"));
    expect(response.status).toBe(400);
    expect(security.recordSecurityEvent).not.toHaveBeenCalled();
  });

  it("persists only closed metadata for signatures, quotas and server errors", async () => {
    const recordSecurityEvent = vi.fn(async (_db: unknown, _options: unknown) => {
      void _db;
      void _options;
    });
    const events = loadTypeScriptModule<WebhookEventModule>(
      "apps/web/lib/security/webhook-events.ts",
      {
        "server-only": {},
        "@/lib/security/request-context": { recordSecurityEvent },
      },
    );
    await events.recordWebhookSignatureRejection({}, context, "wompi");
    await events.recordWebhookRateLimit({}, context, "resend", 27);
    await events.recordWebhookServerError({}, context, "mercado-libre");

    expect(recordSecurityEvent.mock.calls.map((call) => call[1])).toEqual([
      {
        context,
        eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
        metadata: { provider: "wompi", reason: "INVALID_SIGNATURE" },
      },
      {
        context,
        eventType: "WEBHOOK_RESEND_RATE_LIMITED",
        metadata: { provider: "resend", reason: "RATE_LIMITED", retryAfterSeconds: 27 },
      },
      {
        context,
        eventType: "APPLICATION_ERROR",
        metadata: {
          operation: "webhooks.mercado-libre",
          reason: "INTERNAL_ERROR",
          responseStatus: 500,
        },
      },
    ]);
    for (const call of recordSecurityEvent.mock.calls) {
      expect(JSON.stringify(call)).not.toContain("x-event-checksum");
      expect(JSON.stringify(call)).not.toContain("svix-signature");
      const options = call[1] as { metadata: Record<string, unknown> };
      expect(sanitizeAuditValue(options.metadata)).toEqual(options.metadata);
    }
    expect(
      sanitizeAuditValue({
        provider: "wompi",
        reason: "INVALID_SIGNATURE",
        email: "buyer@example.test",
      }),
    ).toEqual({
      provider: "wompi",
      reason: "INVALID_SIGNATURE",
      email: "[redactado]",
    });
  });

  it("keeps the public rejection response when event persistence fails without leaking the cause", async () => {
    const recordSecurityEvent = vi.fn(async () => {
      throw new Error("raw database credential");
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events = loadTypeScriptModule<WebhookEventModule>(
      "apps/web/lib/security/webhook-events.ts",
      {
        "server-only": {},
        "@/lib/security/request-context": { recordSecurityEvent },
      },
    );
    try {
      await events.recordWebhookSignatureRejection({}, context, "wompi");
      expect(consoleError).toHaveBeenCalledWith("Webhook security event could not be persisted.", {
        provider: "wompi",
        eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
      });
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("raw database credential");
    } finally {
      consoleError.mockRestore();
    }
  });
});
