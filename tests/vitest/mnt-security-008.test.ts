import { createHash, createHmac } from "node:crypto";

import {
  hasAdminPermission,
  matchesSecretTimingSafe,
  parseHmacSecret,
  sanitizeAuditValue,
  verifyCronBearer,
} from "../../packages/core/dist/index.js";
import { IntegrationEnvironment, OperationRateLimitError } from "../../packages/db/dist/index.js";
import {
  ChannelOrderError,
  ChannelOrderService,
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

  it("returns 400 with zero signature-rejection events on Mercado Libre invalid JSON or unsupported topic before HMAC", async () => {
    const security = securityMocks();
    const channelService = new ChannelOrderService(
      {
        channelAccount: { findFirst: vi.fn(async () => null) },
      } as never,
      {
        ring: {
          environment: IntegrationEnvironment.LOCAL,
          keys: { "1": Buffer.alloc(32, 3) },
          activeKeyVersion: 1,
        } as never,
      },
    );
    const route = loadRoute("webhooks/mercado-libre", {
      ...security.mocks,
      "@mundonettech/integrations": { ChannelOrderError, MercadoLibreCatalogError },
      "@/lib/integrations": {
        channelOrderService: () => channelService,
      },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const response = await route.POST(
      requestWithJson(`${endpoint}/mercado-libre`, "{not-valid-json", {
        "x-request-id": "req-invalid-json-1234",
        "x-signature": `ts=${ts},v1=${"a".repeat(64)}`,
      }),
    );

    expect(response.status).toBe(400);
    expect(security.recordSecurityEvent).not.toHaveBeenCalled();
  });

  it("preserves INVALID_INPUT and emits zero attack events when the first of two Resend secrets authenticates HMAC on broken JSON", async () => {
    const secretOne = `whsec_${Buffer.from("resend-secret-one-with-32-bytes!").toString("base64")}`;
    const secretTwo = `whsec_${Buffer.from("resend-secret-two-with-32-bytes!").toString("base64")}`;
    const cred1Id = "11111111-1111-4111-8111-111111111111";
    const cred2Id = "22222222-2222-4222-8222-222222222222";
    const encodeCred = (svixSecret: string) =>
      new TextEncoder().encode(
        JSON.stringify({
          apiKey: "re_test_1234567890abcdef",
          fromEmail: "noreply@example.test",
          fromName: "Test Store",
          replyTo: null,
          svixSecret,
          unsubscribeSecret: Buffer.alloc(32, 4).toString("base64"),
          apiUrl: "http://127.0.0.1:4199",
        }),
      );
    const reveal = vi.fn(async (id: string) =>
      id === cred1Id ? encodeCred(secretOne) : encodeCred(secretTwo),
    );
    const email = new EmailService({} as never, {
      environment: IntegrationEnvironment.LOCAL,
      publicSiteUrl: "http://127.0.0.1:4010",
      vault: {
        list: vi.fn(async () => ({
          items: [
            { id: cred1Id, provider: "resend", revokedAt: null },
            { id: cred2Id, provider: "resend", revokedAt: null },
          ],
        })),
        reveal,
      } as never,
    });
    const svixId = "msg_valid_hmac_broken_json";
    const ts = String(Math.floor(Date.now() / 1000));
    const brokenBody = "{broken-json";
    const sig = createHmac("sha256", Buffer.from(secretOne.slice(6), "base64"))
      .update(`${svixId}.${ts}.${brokenBody}`, "utf8")
      .digest("base64");

    await expect(
      email.processWebhook({
        body: brokenBody,
        id: svixId,
        timestamp: ts,
        signature: `v1,${sig}`,
      }),
    ).rejects.toMatchObject({
      name: "EmailValidationError",
      code: "INVALID_INPUT",
    });
    expect(reveal).toHaveBeenCalledTimes(1);

    const security = securityMocks();
    const route = loadRoute("webhooks/resend", {
      ...security.mocks,
      "@mundonettech/integrations": {
        EmailConflictError,
        EmailProviderError,
        EmailValidationError,
      },
      "@/lib/integrations": {
        emailService: () => email,
      },
    });
    const response = await route.POST(
      requestWithJson(`${endpoint}/resend`, brokenBody, {
        "svix-id": svixId,
        "svix-timestamp": ts,
        "svix-signature": `v1,${sig}`,
      }),
    );
    expect(response.status).toBe(401);
    expect(security.recordSecurityEvent).not.toHaveBeenCalled();
  });

  it("isolates getDatabase() failures inside scheduler telemetry on 401 and 500 across all five schedulers", async () => {
    const throwingDb = () => {
      throw new Error("DATABASE_URL missing or pool failed");
    };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const schedulerEvents = loadTypeScriptModule<{
      recordSchedulerAuthFailure(db: unknown, job: string): Promise<void>;
      recordSchedulerServerError(db: unknown, job: string): Promise<void>;
    }>("apps/web/lib/security/scheduler-events.ts", {
      "server-only": {},
      "@/lib/env": { getSecurityEventPepper: () => new Uint8Array(32).fill(5) },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => context),
        recordSecurityEvent: vi.fn(async () => undefined),
      },
    });
    const secret = "scheduler-secret-with-32-characters-ok";
    const actorId = "8a089e6d-5691-4d34-9d52-2f12e36b12aa";
    vi.stubEnv("ORDER_CRON_SECRET", secret);
    vi.stubEnv("CMS_CRON_SECRET", secret);
    vi.stubEnv("DOMAIN_WORKER_CRON_SECRET", secret);
    vi.stubEnv("HEALTH_CRON_SECRET", secret);
    vi.stubEnv("CHANNEL_CRON_SECRET", secret);
    vi.stubEnv("CRM_JOB_ACTOR_ID", actorId);
    vi.stubEnv("CMS_JOB_ACTOR_ID", actorId);
    vi.stubEnv("CHANNEL_JOB_ACTOR_ID", actorId);
    try {
      const common = {
        "@mundonettech/core": { hasAdminPermission, matchesSecretTimingSafe, verifyCronBearer },
        "@mundonettech/cms": { CmsService: class {} },
        "@mundonettech/db": {
          OperationsService: class {
            synchronizeNotifications = vi.fn(async () => undefined);
          },
          OperationalHealthService: class {},
          OrderLifecycleService: class {},
          SecurityAlertService: class {},
          purgeExpiredIdempotencyKeys: vi.fn(),
          purgeExpiredOperationRateLimits: vi.fn(),
        },
        "next/cache": { revalidatePath: vi.fn(), revalidateTag: vi.fn() },
        "@/lib/b2b": { b2bService: vi.fn() },
        "@/lib/crm": { crmPrivacyPolicyVersion: "2026-11", crmRetentionService: vi.fn() },
        "@/lib/db": { getDatabase: throwingDb },
        "@/lib/domain-worker": {
          domainEventWorker: vi.fn(() => {
            throw new Error("worker db init failed");
          }),
        },
        "@/lib/finance": { financeService: vi.fn() },
        "@/lib/integrations": {
          channelAccountService: vi.fn(),
          channelCatalogService: vi.fn(),
          channelOrderService: vi.fn(),
          getIntegrationEnvironment: vi.fn(() => "LOCAL"),
        },
        "@/lib/lifecycle": { lifecycleService: vi.fn() },
        "@/lib/security-alerts": { getSecurityAlertChannel: vi.fn(() => null) },
        "@/lib/security/request-context": { getRequestSecurityContext: vi.fn(async () => context) },
        "@/lib/security/scheduler-events": schedulerEvents,
      };
      for (const job of ["orders", "cms-publish", "domain-events", "health", "channels"] as const) {
        const route = loadRoute(`jobs/${job}`, common);
        const unauthorized = await route.POST(
          new Request(`https://jobs.example.test/api/jobs/${job}`, {
            method: "POST",
            headers: { authorization: "Bearer wrong-secret" },
          }),
        );
        expect(unauthorized.status, `${job} unauthorized status`).toBe(401);

        const failed = await route.POST(
          new Request(`https://jobs.example.test/api/jobs/${job}`, {
            method: "POST",
            headers: { authorization: `Bearer ${secret}` },
          }),
        );
        expect(failed.status, `${job} server error status`).toBe(500);
      }

      const domainWithFailedItems = loadRoute("jobs/domain-events", {
        ...common,
        "@/lib/domain-worker": {
          domainEventWorker: vi.fn(() => ({
            runBatch: vi.fn(async () => ({ claimed: 1, completed: 0, retries: 0, failed: 1 })),
          })),
        },
      });
      const domainResponse = await domainWithFailedItems.POST(
        new Request("https://jobs.example.test/api/jobs/domain-events", {
          method: "POST",
          headers: { authorization: `Bearer ${secret}` },
        }),
      );
      expect(domainResponse.status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
      consoleError.mockRestore();
    }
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

  it("MNT-SEC-008 A/B: separates corrupted Resend credentials from INVALID_SIGNATURE regardless of credential order", async () => {
    const encoder = new TextEncoder();
    const healthySecretA = `whsec_${Buffer.alloc(32, 0x11).toString("base64")}`;
    const healthySecretB = `whsec_${Buffer.alloc(32, 0x22).toString("base64")}`;
    const validCredJson = (svixSecret: string) =>
      encoder.encode(
        JSON.stringify({
          apiKey: "re_test_1234567890abcdef",
          fromEmail: "hola@mundonettech.co",
          fromName: "MundoNetTech",
          replyTo: null,
          svixSecret,
          unsubscribeSecret: Buffer.alloc(32, 0x33).toString("base64"),
          apiUrl: "http://127.0.0.1:54426",
        }),
      );
    const corruptedJson = encoder.encode("{not-valid-json");
    const malformedSvixCred = encoder.encode(
      JSON.stringify({
        apiKey: "re_test_1234567890abcdef",
        fromEmail: "hola@mundonettech.co",
        fromName: "MundoNetTech",
        replyTo: null,
        svixSecret: "whsec_not!valid@base64#chars!!",
        unsubscribeSecret: Buffer.alloc(32, 0x33).toString("base64"),
        apiUrl: "http://127.0.0.1:54426",
      }),
    );

    const nowSec = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "em_1234567890", created_at: new Date().toISOString() },
    });
    const signWith = (secret: string, id: string) => {
      const key = Buffer.from(secret.slice(6), "base64");
      const digest = createHmac("sha256", key)
        .update(`${id}.${nowSec}.${body}`, "utf8")
        .digest("base64");
      return `v1,${digest}`;
    };
    const makeService = (
      entries: Array<{ id: string; plaintext?: Uint8Array; throwError?: Error }>,
      dbMock: unknown = {
        emailWebhookEvent: {
          findUnique: vi.fn(async () => ({
            payloadHash: createHash("sha256").update(body).digest(),
            emailEvent: { id: "evt-1", status: "DELIVERED" },
          })),
        },
      },
    ) =>
      new EmailService(dbMock as never, {
        environment: IntegrationEnvironment.LOCAL,
        publicSiteUrl: "http://127.0.0.1:4010",
        vault: {
          list: vi.fn(async () => ({
            items: entries.map((entry) => ({
              id: entry.id,
              provider: "resend",
              revokedAt: null,
            })),
          })),
          reveal: vi.fn(async (id: string) => {
            const match = entries.find((entry) => entry.id === id);
            if (!match) throw new Error("missing");
            if (match.throwError) throw match.throwError;
            return new Uint8Array(match.plaintext!);
          }),
        } as never,
      });

    const webhookId = "msg_001";
    const forgedWebhook = {
      body,
      id: webhookId,
      timestamp: nowSec,
      signature: signWith(healthySecretB, webhookId),
    };

    // Order 1: [healthy non-matching, corrupted JSON] MUST throw EmailProviderError:INVALID_CREDENTIAL (never masked as INVALID_SIGNATURE)
    await expect(
      makeService([
        { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
        { id: "cred-corrupted", plaintext: corruptedJson },
      ]).processWebhook(forgedWebhook),
    ).rejects.toMatchObject({
      name: "EmailProviderError",
      code: "INVALID_CREDENTIAL",
    });

    // Order 2: [corrupted JSON, healthy non-matching] MUST also throw EmailProviderError:INVALID_CREDENTIAL
    await expect(
      makeService([
        { id: "cred-corrupted", plaintext: corruptedJson },
        { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
      ]).processWebhook(forgedWebhook),
    ).rejects.toMatchObject({
      name: "EmailProviderError",
      code: "INVALID_CREDENTIAL",
    });

    // Single corrupted credential matches the multi-credential classification
    await expect(
      makeService([{ id: "cred-corrupted", plaintext: corruptedJson }]).processWebhook(
        forgedWebhook,
      ),
    ).rejects.toMatchObject({
      name: "EmailProviderError",
      code: "INVALID_CREDENTIAL",
    });

    // Vault decryption error after healthy non-matching credential MUST surface the vault error, not INVALID_SIGNATURE
    await expect(
      makeService([
        { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
        { id: "cred-decrypt-fail", throwError: new Error("Vault KMS decryption failed") },
      ]).processWebhook(forgedWebhook),
    ).rejects.toThrow("Vault KMS decryption failed");

    // Malformed non-base64 svixSecret after healthy non-matching credential MUST throw INVALID_CREDENTIAL
    await expect(
      makeService([
        { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
        { id: "cred-bad-svix", plaintext: malformedSvixCred },
      ]).processWebhook(forgedWebhook),
    ).rejects.toMatchObject({
      name: "EmailProviderError",
      code: "INVALID_CREDENTIAL",
    });

    // Corrupted credential MUST NOT block a subsequent healthy credential that validly signs the webhook
    const delivered = await makeService([
      { id: "cred-corrupted", plaintext: corruptedJson },
      { id: "cred-healthy-b", plaintext: validCredJson(healthySecretB) },
    ]).processWebhook(forgedWebhook);
    expect(delivered).toEqual({ eventId: "evt-1", status: "DELIVERED", replayed: true });

    // When ALL active credentials are healthy and NONE match, real cryptographic rejection still emits INVALID_SIGNATURE
    await expect(
      makeService([
        { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
        {
          id: "cred-healthy-c",
          plaintext: validCredJson(`whsec_${Buffer.alloc(32, 0x44).toString("base64")}`),
        },
      ]).processWebhook(forgedWebhook),
    ).rejects.toMatchObject({
      name: "EmailValidationError",
      code: "INVALID_SIGNATURE",
    });

    // Route /api/webhooks/resend: [healthy non-matching, corrupted] returns 500 + APPLICATION_ERROR, NOT 401/SIGNATURE_REJECTED
    const securityCorrupted = securityMocks();
    const recordServerErrorCorrupted = securityCorrupted.mocks["@/lib/security/webhook-events"]
      .recordWebhookServerError as ReturnType<typeof vi.fn>;
    const resendRouteCorrupted = loadRoute("webhooks/resend", {
      ...securityCorrupted.mocks,
      "@mundonettech/integrations": {
        EmailConflictError,
        EmailProviderError,
        EmailValidationError,
      },
      "@/lib/integrations": {
        emailService: () =>
          makeService([
            { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
            { id: "cred-corrupted", plaintext: corruptedJson },
          ]),
      },
    });
    const corruptedResponse = await resendRouteCorrupted.POST(
      new Request(`${endpoint}/resend`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "svix-id": forgedWebhook.id,
          "svix-timestamp": forgedWebhook.timestamp,
          "svix-signature": forgedWebhook.signature,
        },
        body,
      }),
    );
    expect(corruptedResponse.status).toBe(500);
    expect(recordServerErrorCorrupted).toHaveBeenCalledWith(
      expect.any(Function),
      context,
      "resend",
    );
    expect(securityCorrupted.recordSecurityEvent).not.toHaveBeenCalled();

    // Route /api/webhooks/resend: all healthy non-matching returns 401 + WEBHOOK_RESEND_SIGNATURE_REJECTED
    const securityForged = securityMocks();
    const recordServerErrorForged = securityForged.mocks["@/lib/security/webhook-events"]
      .recordWebhookServerError as ReturnType<typeof vi.fn>;
    const resendRouteForged = loadRoute("webhooks/resend", {
      ...securityForged.mocks,
      "@mundonettech/integrations": {
        EmailConflictError,
        EmailProviderError,
        EmailValidationError,
      },
      "@/lib/integrations": {
        emailService: () =>
          makeService([
            { id: "cred-healthy-a", plaintext: validCredJson(healthySecretA) },
            {
              id: "cred-healthy-c",
              plaintext: validCredJson(`whsec_${Buffer.alloc(32, 0x44).toString("base64")}`),
            },
          ]),
      },
    });
    const forgedResponse = await resendRouteForged.POST(
      new Request(`${endpoint}/resend`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "svix-id": forgedWebhook.id,
          "svix-timestamp": forgedWebhook.timestamp,
          "svix-signature": forgedWebhook.signature,
        },
        body,
      }),
    );
    expect(forgedResponse.status).toBe(401);
    expect(recordServerErrorForged).not.toHaveBeenCalled();
    expect(securityForged.recordSecurityEvent).toHaveBeenCalledWith(expect.any(Function), {
      context,
      eventType: "WEBHOOK_RESEND_SIGNATURE_REJECTED",
      metadata: { provider: "resend", reason: "INVALID_SIGNATURE" },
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
