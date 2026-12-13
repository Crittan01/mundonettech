import { beforeEach, describe, expect, it, vi } from "vitest";

import { CookieConsentError, OperationRateLimitError } from "../../packages/db/dist/index.js";
import { expectNoStoreNoIndex } from "./test-helpers";

const mocks = vi.hoisted(() => ({
  consumeOperationRateLimit: vi.fn(),
  getDatabase: vi.fn(() => ({})),
  getRequestSecurityContext: vi.fn(),
  hasCanonicalSameOrigin: vi.fn(),
  optionalCustomerId: vi.fn(),
  recordPreferences: vi.fn(),
}));

vi.mock("@mundonettech/db", async () => {
  const actual = await vi.importActual<typeof import("../../packages/db/dist/index.js")>(
    "../../packages/db/dist/index.js",
  );
  return {
    ...actual,
    consumeOperationRateLimit: mocks.consumeOperationRateLimit,
    CookieConsentService: class {
      recordPreferences = mocks.recordPreferences;
    },
  };
});
vi.mock("@/lib/cart", () => ({ optionalCustomerId: mocks.optionalCustomerId }));
vi.mock("@/lib/db", () => ({ getDatabase: () => mocks.getDatabase() }));
vi.mock("@/lib/env", () => ({
  getSecurityEventPepper: () => Buffer.alloc(32, 7),
}));
vi.mock("@/lib/security/origin", () => ({
  hasCanonicalSameOrigin: mocks.hasCanonicalSameOrigin,
}));
vi.mock("@/lib/security/request-context", () => ({
  getRequestSecurityContext: mocks.getRequestSecurityContext,
}));

import * as cookieConsentRoute from "../../apps/web/app/api/consent/cookies/route";

let ipCounter = 1;

function validPayload(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    policyVersion: "1.1.0",
    anonymousId: "12345678123441238123123456789abc",
    functional: true,
    analytics: false,
    marketing: false,
    source: "cookie-legal-page",
    ...overrides,
  });
}

function postConsent(body: BodyInit | null, extraHeaders: Record<string, string> = {}) {
  return cookieConsentRoute.POST(
    new Request("http://127.0.0.1:4010/api/consent/cookies", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...extraHeaders,
      },
      body,
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  ipCounter += 1;
  mocks.hasCanonicalSameOrigin.mockReturnValue(true);
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32).fill(ipCounter % 250),
    userAgentHash: new Uint8Array(32).fill(9),
  });
  mocks.consumeOperationRateLimit.mockResolvedValue(undefined);
  mocks.optionalCustomerId.mockResolvedValue(null);
  mocks.recordPreferences.mockResolvedValue({
    policyVersion: "1.1.0",
    recordedCount: 3,
  });
});

describe("cookie consent route (POST /api/consent/cookies)", () => {
  it("enforces POST-only allowlist with no-store/noindex headers", async () => {
    const handlers = [
      ["GET", cookieConsentRoute.GET],
      ["HEAD", cookieConsentRoute.HEAD],
      ["PUT", cookieConsentRoute.PUT],
      ["PATCH", cookieConsentRoute.PATCH],
      ["DELETE", cookieConsentRoute.DELETE],
      ["OPTIONS", cookieConsentRoute.OPTIONS],
    ] as const;
    for (const [method, handler] of handlers) {
      const response = await handler();
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow"), method).toBe("POST");
      expectNoStoreNoIndex(response);
      if (method === "HEAD") {
        expect(await response.text(), method).toBe("");
      }
    }
  });

  it("rejects cross-origin requests with 403 and non-JSON content-type with 415", async () => {
    mocks.hasCanonicalSameOrigin.mockReturnValueOnce(false);
    const forbidden = await postConsent(validPayload());
    expect(forbidden.status).toBe(403);
    expectNoStoreNoIndex(forbidden);

    const unsupported = await cookieConsentRoute.POST(
      new Request("https://mundonettech.co/api/consent/cookies", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: validPayload(),
      }),
    );
    expect(unsupported.status).toBe(415);
    expectNoStoreNoIndex(unsupported);
  });

  it("returns 400 for non-numeric Content-Length or empty/short bodies and 413 for oversized payloads", async () => {
    const nonNumeric = await postConsent(validPayload(), { "Content-Length": "abc" });
    expect(nonNumeric.status).toBe(400);

    const empty = await postConsent("");
    expect(empty.status).toBe(400);

    const tooShort = await postConsent("x", { "Content-Length": "1" });
    expect(tooShort.status).toBe(400);

    const oversized = await postConsent(validPayload(), { "Content-Length": "99999" });
    expect(oversized.status).toBe(413);
    expect(mocks.recordPreferences).not.toHaveBeenCalled();
  });

  it("returns 409 with current policyVersion when policy version rotated", async () => {
    mocks.recordPreferences.mockRejectedValueOnce(
      new CookieConsentError("POLICY_VERSION_MISMATCH", "Outdated policy", "2.0.0"),
    );
    const response = await postConsent(validPayload());
    expect(response.status).toBe(409);
    expectNoStoreNoIndex(response);
    await expect(response.json()).resolves.toMatchObject({ policyVersion: "2.0.0" });
  });

  it("returns 429 with Retry-After before reading streamed body and 503 on limiter outage", async () => {
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(45, 0));
    const streamed = new Request("http://127.0.0.1:4010/api/consent/cookies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode(validPayload()));
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    const getReader = vi.spyOn(streamed.body!, "getReader");
    const response = await cookieConsentRoute.POST(streamed);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("45");
    expect(getReader).not.toHaveBeenCalled();

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new Error("pg down"));
    const unavailable = await postConsent(validPayload());
    expect(unavailable.status).toBe(503);
    expect(mocks.recordPreferences).not.toHaveBeenCalled();

    mocks.getDatabase.mockImplementationOnce(() => {
      throw new Error("DATABASE_URL unavailable");
    });
    const dbInitUnavailable = await postConsent(validPayload());
    expect(dbInitUnavailable.status).toBe(503);
    expectNoStoreNoIndex(dbInitUnavailable);
    expect(mocks.recordPreferences).not.toHaveBeenCalled();
  });

  it("persists preferences with 202 and sets Secure cookie on multi-hop uppercase X-Forwarded-Proto", async () => {
    const response = await postConsent(validPayload(), {
      "X-Forwarded-Proto": "HTTPS, http",
    });
    expect(response.status).toBe(202);
    expectNoStoreNoIndex(response);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("; Secure");
    expect(mocks.recordPreferences).toHaveBeenCalledWith(
      expect.objectContaining({ source: "cookie-legal-page", functional: true }),
    );
  });
});
