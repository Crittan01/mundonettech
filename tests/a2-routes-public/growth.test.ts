import { beforeEach, describe, expect, it, vi } from "vitest";

import { NewsletterError, OperationRateLimitError } from "../../packages/db/dist/index.js";
import {
  EmailNotFoundError,
  EmailValidationError,
} from "../../packages/integrations/dist/index.js";
import { expectMethodAllowlist, expectNoStoreNoIndex } from "./test-helpers";

const mocks = vi.hoisted(() => ({
  consumeOperationRateLimit: vi.fn(),
  findReferral: vi.fn(),
  getPublicSiteUrl: vi.fn(() => "https://mundonettech.co"),
  getRequestSecurityContext: vi.fn(),
  optionalCustomerId: vi.fn(),
  storeReferralCode: vi.fn(),
  unsubscribe: vi.fn(),
  unsubscribeTopic: vi.fn(),
  inspectNewsletterToken: vi.fn(),
  unsubscribeNewsletterToken: vi.fn(),
  subscribeNewsletter: vi.fn(),
}));

vi.mock("@mundonettech/db", async () => {
  const actual = await vi.importActual<typeof import("../../packages/db/dist/index.js")>(
    "../../packages/db/dist/index.js",
  );
  return {
    ...actual,
    consumeOperationRateLimit: mocks.consumeOperationRateLimit,
  };
});
vi.mock("@/lib/cart", () => ({
  optionalCustomerId: mocks.optionalCustomerId,
}));
vi.mock("@/lib/db", () => ({
  getDatabase: () => ({ referralCode: { findFirst: mocks.findReferral } }),
}));
vi.mock("@/lib/integrations", () => ({
  emailService: () => ({
    unsubscribe: mocks.unsubscribe,
    unsubscribeTopic: mocks.unsubscribeTopic,
  }),
  getPublicSiteUrl: mocks.getPublicSiteUrl,
}));
vi.mock("@/lib/newsletter", () => ({
  newsletterService: () => ({
    inspectUnsubscribeToken: mocks.inspectNewsletterToken,
    unsubscribeByToken: mocks.unsubscribeNewsletterToken,
    subscribe: mocks.subscribeNewsletter,
  }),
}));
vi.mock("@/lib/security/referral", () => ({ storeReferralCode: mocks.storeReferralCode }));
vi.mock("@/lib/security/request-context", () => ({
  getRequestSecurityContext: mocks.getRequestSecurityContext,
}));

import * as newsletterSubscribeRoute from "../../apps/web/app/api/newsletter/subscribe/route";
import * as unsubscribeRoute from "../../apps/web/app/email/baja/[token]/route";
import * as referralRoute from "../../apps/web/app/referido/[code]/route";

const validCode = "23456789ABCD";
const validToken =
  "12345678-1234-4123-8123-123456789abc.signature_1234567890123456789012345678901234";

function referralRequest(code: string): Promise<Response> {
  return referralRoute.GET(new Request(`https://mundonettech.co/referido/${code}`), {
    params: Promise.resolve({ code }),
  });
}

function unsubscribeGet(token: string): Promise<Response> {
  return unsubscribeRoute.GET(new Request("https://mundonettech.co/email/baja/token"), {
    params: Promise.resolve({ token }),
  });
}

function unsubscribePost(
  body: BodyInit | null,
  contentType = "application/x-www-form-urlencoded",
  token = validToken,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  return unsubscribeRoute.POST(
    new Request("https://mundonettech.co/email/baja/token", {
      method: "POST",
      headers: { "Content-Type": contentType, ...extraHeaders },
      body,
    }),
    { params: Promise.resolve({ token }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.consumeOperationRateLimit.mockResolvedValue({
    allowed: true,
    retryAfterSeconds: 0,
    remaining: 59,
  });
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32),
    userAgentHash: null,
  });
  mocks.findReferral.mockResolvedValue({ id: "referral-id" });
  mocks.storeReferralCode.mockResolvedValue(validCode);
  mocks.unsubscribe.mockResolvedValue({ eventId: "event-id", topic: "lifecycle", replayed: false });
  mocks.unsubscribeTopic.mockResolvedValue("lifecycle");
});

describe("referral route", () => {
  it("validates an active code, stores only the normalized value and redirects canonically", async () => {
    const response = await referralRequest(validCode.toLowerCase());
    expect(response.status).toBe(307);
    expectNoStoreNoIndex(response);
    expect(mocks.findReferral).toHaveBeenCalledWith({
      where: {
        code: validCode,
        disabledAt: null,
        customer: { status: "ACTIVE", deletedAt: null },
      },
      select: { id: true },
    });
    expect(mocks.storeReferralCode).toHaveBeenCalledWith(validCode);
    expect(response.headers.get("location")).toBe(
      `https://mundonettech.co/mi-cuenta/beneficios?codigo=${validCode}`,
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("does not set a cookie for an inactive or unknown code", async () => {
    mocks.findReferral.mockResolvedValue(null);
    const response = await referralRequest(validCode);
    expect(response.status).toBe(404);
    expectNoStoreNoIndex(response);
    expect(mocks.storeReferralCode).not.toHaveBeenCalled();
  });

  it("rejects malformed codes before database access", async () => {
    const response = await referralRequest("OOOOOOOOOOOO");
    expect(response.status).toBe(404);
    expect(mocks.findReferral).not.toHaveBeenCalled();
    expect(mocks.storeReferralCode).not.toHaveBeenCalled();
  });

  it("fails without exposing storage or configuration details", async () => {
    mocks.findReferral.mockRejectedValue(new Error("database password=secret"));
    const response = await referralRequest(validCode);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
  });

  it("returns 429 with Retry-After when the IP rate limit is exceeded", async () => {
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(120, 0));
    const response = await referralRequest(validCode);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("120");
    expectNoStoreNoIndex(response);
    expect(mocks.findReferral).not.toHaveBeenCalled();
  });

  it("rejects every non-GET method without side effects", async () => {
    await expectMethodAllowlist(referralRoute);
    expect(mocks.findReferral).not.toHaveBeenCalled();
    expect(mocks.storeReferralCode).not.toHaveBeenCalled();
  });
});

describe("email unsubscribe route", () => {
  it("uses GET as a read-only confirmation and escapes token and topic in HTML", async () => {
    const maliciousToken = 'token"><script>alert(1)</script>';
    mocks.unsubscribeTopic.mockResolvedValue('lifecycle<img src=x onerror="alert(1)">');
    const response = await unsubscribeGet(maliciousToken);
    expect(response.status).toBe(200);
    expectNoStoreNoIndex(response);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
    const html = await response.text();
    expect(html).toContain("lifecycle&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain(encodeURIComponent(maliciousToken));
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("Mundo <Net>");
  });

  it.each([new EmailValidationError("invalid"), new EmailNotFoundError()])(
    "maps invalid capability tokens to a non-enumerating 404",
    async (error) => {
      mocks.unsubscribeTopic.mockRejectedValue(error);
      const response = await unsubscribeGet("invalid");
      expect(response.status).toBe(404);
      expectNoStoreNoIndex(response);
    },
  );

  it("accepts the RFC 8058 form without cookies or authorization", async () => {
    const response = await unsubscribePost("List-Unsubscribe=One-Click");
    expect(response.status).toBe(200);
    expectNoStoreNoIndex(response);
    expect(mocks.unsubscribe).toHaveBeenCalledWith(validToken);
    expect(await response.text()).toContain("Baja confirmada");
  });

  it("accepts a case-insensitive media type with parameters", async () => {
    const response = await unsubscribePost(
      "List-Unsubscribe=One-Click",
      "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
    );
    expect(response.status).toBe(200);
  });

  it.each([
    "application/json",
    "text/plain; application/x-www-form-urlencoded",
    "application/x-www-form-urlencoded-evil",
    "multipart/form-datax; boundary=test",
  ])("rejects spoofed or unsupported Content-Type %s", async (contentType) => {
    const response = await unsubscribePost("List-Unsubscribe=One-Click", contentType);
    expect(response.status).toBe(415);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("rejects a declared oversized body before reading it", async () => {
    const response = await unsubscribePost("List-Unsubscribe=One-Click", undefined, validToken, {
      "Content-Length": "4097",
    });
    expect(response.status).toBe(413);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("enforces the byte limit on a streamed body without Content-Length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4097));
        controller.close();
      },
    });
    const request = new Request("https://mundonettech.co/email/baja/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const response = await unsubscribeRoute.POST(request, {
      params: Promise.resolve({ token: validToken }),
    });
    expect(response.status).toBe(413);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it.each([
    "",
    "List-Unsubscribe=No",
    "List-Unsubscribe=One-Click&List-Unsubscribe=One-Click",
    "List-Unsubscribe=One-Click&unexpected=value",
  ])("rejects an invalid or ambiguous form", async (body) => {
    const response = await unsubscribePost(body);
    expect(response.status).toBe(400);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("maps malformed multipart parsing to 400 instead of 500", async () => {
    const response = await unsubscribePost(
      "not-a-multipart-body",
      "multipart/form-data; boundary=x",
    );
    expect(response.status).toBe(400);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it.each([new EmailValidationError("invalid"), new EmailNotFoundError()])(
    "does not reveal whether an invalid POST token existed",
    async (error) => {
      mocks.unsubscribe.mockRejectedValue(error);
      const response = await unsubscribePost("List-Unsubscribe=One-Click");
      expect(response.status).toBe(404);
      expectNoStoreNoIndex(response);
    },
  );

  it("keeps replayed suppression idempotent", async () => {
    mocks.unsubscribe.mockResolvedValue({
      eventId: "event-id",
      topic: "lifecycle",
      replayed: true,
    });
    const first = await unsubscribePost("List-Unsubscribe=One-Click");
    const replay = await unsubscribePost("List-Unsubscribe=One-Click");
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await replay.text()).toContain("Baja confirmada");
  });

  it("rejects methods outside GET and POST without reading a body or mutating state", async () => {
    await expectMethodAllowlist(unsubscribeRoute, "GET, POST");
    const headResponse = await unsubscribeRoute.HEAD();
    expect(headResponse.status).toBe(405);
    expect(await headResponse.text()).toBe("");
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
    expect(mocks.unsubscribeTopic).not.toHaveBeenCalled();
  });

  it("handles nl.* newsletter tokens on GET and RFC 8058 POST without calling emailService", async () => {
    const nlToken =
      "nl.12345678-1234-4123-8123-123456789abc.ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijk012345";
    mocks.inspectNewsletterToken.mockResolvedValueOnce({
      contactId: "12345678-1234-4123-8123-123456789abc",
      topic: "newsletter",
    });
    const getResp = await unsubscribeGet(nlToken);
    expect(getResp.status).toBe(200);
    expectNoStoreNoIndex(getResp);
    expect(getResp.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await getResp.text()).toContain("boletín informativo");
    expect(mocks.unsubscribeTopic).not.toHaveBeenCalled();

    mocks.unsubscribeNewsletterToken.mockResolvedValueOnce({
      contactId: "12345678-1234-4123-8123-123456789abc",
      topic: "newsletter",
      replayed: false,
    });
    const postResp = await unsubscribePost(
      "List-Unsubscribe=One-Click",
      "application/x-www-form-urlencoded",
      nlToken,
    );
    expect(postResp.status).toBe(200);
    expectNoStoreNoIndex(postResp);
    expect(postResp.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await postResp.text()).toContain("Baja confirmada");
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
    expect(mocks.unsubscribeNewsletterToken).toHaveBeenCalledWith(
      nlToken,
      expect.objectContaining({ ipHash: expect.any(Uint8Array) }),
    );
  });

  it("maps nl.* NewsletterError VALIDATION/NOT_FOUND to 404 and unexpected failures to 500", async () => {
    const nlToken =
      "nl.12345678-1234-4123-8123-123456789abc.ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijk012345";
    for (const err of [
      new NewsletterError("VALIDATION", "bad"),
      new NewsletterError("NOT_FOUND", "missing"),
    ]) {
      mocks.inspectNewsletterToken.mockRejectedValueOnce(err);
      const getResp = await unsubscribeGet(nlToken);
      expect(getResp.status).toBe(404);
      expectNoStoreNoIndex(getResp);

      mocks.unsubscribeNewsletterToken.mockRejectedValueOnce(err);
      const postResp = await unsubscribePost(
        "List-Unsubscribe=One-Click",
        "application/x-www-form-urlencoded",
        nlToken,
      );
      expect(postResp.status).toBe(404);
      expectNoStoreNoIndex(postResp);
    }

    mocks.unsubscribeNewsletterToken.mockRejectedValueOnce(new Error("db down"));
    const failResp = await unsubscribePost(
      "List-Unsubscribe=One-Click",
      "application/x-www-form-urlencoded",
      nlToken,
    );
    expect(failResp.status).toBe(500);
    expectNoStoreNoIndex(failResp);
  });
});

describe("newsletter subscribe route (POST /api/newsletter/subscribe)", () => {
  function newsletterPost(
    body: BodyInit,
    headers: Record<string, string> = {
      Host: "mundonettech.co",
      Origin: "https://mundonettech.co",
      "Content-Type": "application/json",
    },
  ): Promise<Response> {
    return newsletterSubscribeRoute.POST(
      new Request("https://mundonettech.co/api/newsletter/subscribe", {
        method: "POST",
        headers,
        body,
      }),
    );
  }

  beforeEach(() => {
    mocks.optionalCustomerId.mockResolvedValue(null);
    mocks.subscribeNewsletter.mockResolvedValue({
      contactId: "12345678-1234-4123-8123-123456789abc",
      status: "SUBSCRIBED",
      policyVersion: "1.1.0",
      unsubscribeToken: "nl.secret.token",
    });
  });

  it("returns uniform non-enumerating 200 SUBSCRIBED for SUBSCRIBED, ALREADY_SUBSCRIBED, and SUPPRESSED without leaking tokens", async () => {
    for (const status of ["SUBSCRIBED", "ALREADY_SUBSCRIBED", "SUPPRESSED"] as const) {
      mocks.subscribeNewsletter.mockResolvedValueOnce({
        contactId: "12345678-1234-4123-8123-123456789abc",
        status,
        policyVersion: "1.1.0",
        unsubscribeToken: "nl.must-never-leak.token",
      });
      const response = await newsletterPost(
        JSON.stringify({ email: "cliente@example.test", consentAccepted: true, source: "footer" }),
      );
      expect(response.status).toBe(200);
      expectNoStoreNoIndex(response);
      const payload = await response.json();
      expect(payload).toEqual({ ok: true, status: "SUBSCRIBED" });
      expect(JSON.stringify(payload)).not.toContain("must-never-leak");
    }
  });

  it("MNT-SEC-004: consumes rate limit on honeypot submissions and returns 429 when exhausted without subscribing", async () => {
    const response = await newsletterPost(
      JSON.stringify({
        email: "bot@example.test",
        consentAccepted: true,
        website: "https://spam.example",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "SUBSCRIBED" });
    expect(mocks.consumeOperationRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "newsletter.subscribe" }),
    );
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(52, 0));
    const throttled = await newsletterPost(
      JSON.stringify({
        email: "bot@example.test",
        consentAccepted: true,
        website: "https://spam.example",
      }),
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBe("52");
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();
  });

  it("enforces rate limit with 429 and Retry-After header", async () => {
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(45, 0));
    const response = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("45");
    expectNoStoreNoIndex(response);
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new Error("limiter down"));
    const unavailable = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true }),
    );
    expect(unavailable.status).toBe(503);
    expectNoStoreNoIndex(unavailable);
    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();
  });

  it("rejects missing Origin, cross-origin, wrong Content-Type, oversized payloads, invalid JSON, extra fields, and context outages", async () => {
    const noOrigin = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true }),
      { "Content-Type": "application/json" },
    );
    expect(noOrigin.status).toBe(403);

    const crossOrigin = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true }),
      { Origin: "https://evil.example", "Content-Type": "application/json" },
    );
    expect(crossOrigin.status).toBe(403);

    const wrongType = await newsletterPost("{}", {
      Host: "mundonettech.co",
      Origin: "https://mundonettech.co",
      "Content-Type": "text/plain",
    });
    expect(wrongType.status).toBe(415);

    const oversized = await newsletterPost(
      JSON.stringify({
        email: "cliente@example.test",
        consentAccepted: true,
        pad: "a".repeat(4100),
      }),
    );
    expect(oversized.status).toBe(413);

    const badJson = await newsletterPost("{invalid");
    expect(badJson.status).toBe(400);

    const extraField = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true, extra: 1 }),
    );
    expect(extraField.status).toBe(400);

    mocks.getRequestSecurityContext.mockRejectedValueOnce(new Error("proxy error"));
    const unavailable = await newsletterPost(
      JSON.stringify({ email: "cliente@example.test", consentAccepted: true }),
    );
    expect(unavailable.status).toBe(503);

    expect(mocks.subscribeNewsletter).not.toHaveBeenCalled();
  });

  it("rejects GET/HEAD/PUT/PATCH/DELETE/OPTIONS with 405 Allow: POST and empty HEAD body", async () => {
    const handlers = [
      ["GET", newsletterSubscribeRoute.GET],
      ["HEAD", newsletterSubscribeRoute.HEAD],
      ["PUT", newsletterSubscribeRoute.PUT],
      ["PATCH", newsletterSubscribeRoute.PATCH],
      ["DELETE", newsletterSubscribeRoute.DELETE],
      ["OPTIONS", newsletterSubscribeRoute.OPTIONS],
    ] as const;
    for (const [method, handler] of handlers) {
      const response = await handler();
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expectNoStoreNoIndex(response);
      if (method === "HEAD") {
        expect(await response.text()).toBe("");
      }
    }
  });

  it("enforces IP rate limiting with 429 and Retry-After on GET and POST /email/baja/[token]", async () => {
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(120, 0));
    const getRes = await unsubscribeGet(validToken);
    expect(getRes.status).toBe(429);
    expect(getRes.headers.get("retry-after")).toBe("120");
    expectNoStoreNoIndex(getRes);

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(90, 0));
    const postRes = await unsubscribePost("List-Unsubscribe=One-Click");
    expect(postRes.status).toBe(429);
    expect(postRes.headers.get("retry-after")).toBe("90");
    expectNoStoreNoIndex(postRes);
  });
});
