import { createHash } from "node:crypto";

import { parseHmacSecret, sanitizeAuditValue } from "../../packages/core/dist/index.js";
import { IntegrationEnvironment, OperationRateLimitError } from "../../packages/db/dist/index.js";
import {
  ChannelOrderError,
  EmailConflictError,
  EmailProviderError,
  EmailService,
  EmailValidationError,
  MercadoLibreCatalogError,
  PaymentConflictError,
  PaymentNotFoundError,
  PaymentProviderError,
  PaymentValidationError,
  SecurityAlertDispatcher,
  validateSecurityAlertChannelUrl,
  verifyWompiWebhook,
  WompiWebhookService,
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

  it("persists a redacted Mercado Libre event on 401 INVALID_INPUT as well as INVALID_SIGNATURE", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/mercado-libre", {
      ...security.mocks,
      "@mundonettech/integrations": { ChannelOrderError, MercadoLibreCatalogError },
      "@/lib/integrations": {
        channelOrderService: () => ({
          enqueueNotification: vi.fn(async () => {
            throw new MercadoLibreCatalogError(
              "INVALID_INPUT",
              "Unsupported Mercado Libre notification topic.",
            );
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/mercado-libre`, "{}"));

    expect(response.status).toBe(401);
    expect(security.recordSecurityEvent).toHaveBeenCalledWith(expect.anything(), {
      context,
      eventType: "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
      metadata: { provider: "mercado-libre", reason: "INVALID_SIGNATURE" },
    });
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

  it("persists a redacted event when Mercado Libre rejects an unauthenticated seller with 401", async () => {
    const security = securityMocks();
    const route = loadRoute("webhooks/mercado-libre", {
      ...security.mocks,
      "@mundonettech/integrations": { ChannelOrderError, MercadoLibreCatalogError },
      "@/lib/integrations": {
        channelOrderService: () => ({
          enqueueNotification: vi.fn(async () => {
            throw new ChannelOrderError("NOT_FOUND", "The notification seller is not connected.");
          }),
        }),
      },
    });
    const response = await route.POST(requestWithJson(`${endpoint}/mercado-libre`, "{}"));

    expect(response.status).toBe(401);
    expect(security.recordSecurityEvent).toHaveBeenCalledWith(expect.anything(), {
      context,
      eventType: "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
      metadata: { provider: "mercado-libre", reason: "INVALID_SIGNATURE" },
    });
  });

  it("classifies unknown Wompi webhook credentialId and missing active Resend credentials as INVALID_SIGNATURE", async () => {
    const wompi = new WompiWebhookService(
      {
        integrationCredential: { findMany: vi.fn(async () => []) },
        paymentAttempt: { findUnique: vi.fn(async () => null) },
      } as never,
      { vault: { reveal: vi.fn() } as never },
    );
    await expect(
      wompi.process({
        body: "{}",
        environment: IntegrationEnvironment.LOCAL,
        credentialId: "8a089e6d-5691-4d34-9d52-2f12e36b12aa",
        headerChecksum: "a".repeat(64),
      }),
    ).rejects.toMatchObject({
      name: "PaymentValidationError",
      code: "INVALID_SIGNATURE",
    });

    const email = new EmailService({} as never, {
      environment: IntegrationEnvironment.LOCAL,
      publicSiteUrl: "http://127.0.0.1:4010",
      vault: {
        list: vi.fn(async () => ({ items: [] })),
        reveal: vi.fn(),
      } as never,
    });
    await expect(
      email.processWebhook({
        body: "{}",
        id: "msg_123456",
        timestamp: String(Math.floor(Date.now() / 1000)),
        signature: "v1,forged",
      }),
    ).rejects.toMatchObject({
      name: "EmailValidationError",
      code: "INVALID_SIGNATURE",
    });
  });

  it("classifies Wompi environment mismatches and unsigned required properties as INVALID_SIGNATURE", () => {
    const ts = Math.floor(Date.now() / 1000);
    const eventsSecret = "wompi_events_secret_unit";
    const envMismatchBody = JSON.stringify({
      event: "transaction.updated",
      environment: "test",
      timestamp: ts,
      data: {
        transaction: {
          id: "trx-env-1",
          status: "APPROVED",
          amount_in_cents: 10000,
          reference: "ref-12345678",
          currency: "COP",
        },
      },
      signature: {
        properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"],
        checksum: createHash("sha256")
          .update(`trx-env-1APPROVED10000${ts}${eventsSecret}`, "utf8")
          .digest("hex"),
      },
    });
    expect(() =>
      verifyWompiWebhook({
        body: envMismatchBody,
        credentials: {
          mode: "prod",
          publicKey: "pub_prod_x",
          privateKey: "prv_prod_x",
          eventsSecret,
          integritySecret: "int_secret",
        },
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_SIGNATURE" }));

    const missingFieldsBody = JSON.stringify({
      event: "transaction.updated",
      environment: "test",
      timestamp: ts,
      data: {
        transaction: {
          id: "trx-env-2",
          status: "APPROVED",
          amount_in_cents: 10000,
          reference: "ref-12345678",
          currency: "COP",
        },
      },
      signature: {
        properties: ["transaction.id"],
        checksum: createHash("sha256")
          .update(`trx-env-2${ts}${eventsSecret}`, "utf8")
          .digest("hex"),
      },
    });
    expect(() =>
      verifyWompiWebhook({
        body: missingFieldsBody,
        credentials: {
          mode: "test",
          publicKey: "pub_test_x",
          privateKey: "prv_test_x",
          eventsSecret,
          integritySecret: "int_secret",
        },
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_SIGNATURE" }));
  });

  it("validates SECURITY_ALERT_WEBHOOK_URL eagerly in getSecurityAlertChannel and isolates domainEventWorker", async () => {
    const secret = Buffer.alloc(32, 9).toString("base64");
    vi.stubEnv("SECURITY_ALERT_WEBHOOK_URL", "http://127.0.0.1:54427/alerts?token=bad");
    vi.stubEnv("SECURITY_ALERT_WEBHOOK_SECRET", secret);
    try {
      const alertsModule = loadTypeScriptModule<{
        getSecurityAlertChannel(): { url: string; secret: Uint8Array } | null;
      }>("apps/web/lib/security-alerts.ts", {
        "server-only": {},
        "@mundonettech/core": { parseHmacSecret },
        "@mundonettech/db": { IntegrationEnvironment },
        "@mundonettech/integrations": { SecurityAlertDispatcher, validateSecurityAlertChannelUrl },
        "@/lib/integrations": { getIntegrationEnvironment: () => IntegrationEnvironment.LOCAL },
      });
      expect(() => alertsModule.getSecurityAlertChannel()).toThrow(TypeError);

      const DomainEventWorker = vi.fn();
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const workerModule = loadTypeScriptModule<{ domainEventWorker(): unknown }>(
          "apps/web/lib/domain-worker.ts",
          {
            "server-only": {},
            "@mundonettech/config/store": { storeConfig: { name: "Test" } },
            "@mundonettech/db": { IntegrationEnvironment },
            "@mundonettech/integrations": { DomainEventWorker },
            "@/lib/checkout": { receiptTokenForSubmission: () => "token" },
            "@/lib/db": { getDatabase: () => ({}) },
            "@/lib/integrations": {
              emailService: () => ({}),
              getIntegrationCredentialVault: () => ({ forSystemProvider: () => ({}) }),
              getIntegrationEnvironment: () => IntegrationEnvironment.LOCAL,
              getPublicSiteUrl: () => "http://127.0.0.1:4010",
              invoiceService: () => ({}),
              metaCapiService: () => ({}),
              shippingService: () => ({}),
            },
            "@/lib/security-alerts": {
              securityAlertDispatcher: () => {
                throw new TypeError("securityAlertUrl must not contain query parameters.");
              },
            },
            "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
          },
        );
        workerModule.domainEventWorker();
        expect(DomainEventWorker).toHaveBeenCalledOnce();
        const options = DomainEventWorker.mock.calls[0]?.[1] as Record<string, unknown>;
        expect(options.securityAlerts).toBeUndefined();
        expect(consoleError).toHaveBeenCalledWith(
          "Security alert channel configuration is invalid.",
          expect.any(String),
        );
        expect(JSON.stringify(consoleError.mock.calls)).not.toContain("token=bad");
      } finally {
        consoleError.mockRestore();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("persists scheduler 401 and 500 events with fallback HMAC context when proxy headers are absent", async () => {
    const recordSecurityEvent = vi.fn(async (_db: unknown, _options: unknown) => {
      void _db;
      void _options;
    });
    const schedulerEvents = loadTypeScriptModule<{
      recordSchedulerAuthFailure(db: unknown, job: "health"): Promise<void>;
      recordSchedulerServerError(db: unknown, job: "orders"): Promise<void>;
    }>("apps/web/lib/security/scheduler-events.ts", {
      "server-only": {},
      "@/lib/env": { getSecurityEventPepper: () => new Uint8Array(32).fill(5) },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => {
          throw new Error("missing proxy header");
        }),
        recordSecurityEvent,
      },
    });
    await schedulerEvents.recordSchedulerAuthFailure({}, "health");
    await schedulerEvents.recordSchedulerServerError({}, "orders");
    expect(recordSecurityEvent).toHaveBeenCalledTimes(2);
    expect(recordSecurityEvent.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        eventType: "SCHEDULER_AUTH_FAILED",
        metadata: { operation: "jobs.health", reason: "INVALID_BEARER", responseStatus: 401 },
      }),
    );
    expect(recordSecurityEvent.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        eventType: "APPLICATION_ERROR",
        metadata: { operation: "jobs.orders", reason: "INTERNAL_ERROR", responseStatus: 500 },
      }),
    );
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
