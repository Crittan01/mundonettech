import { describe, expect, it, vi } from "vitest";

import {
  FunnelEventConflictError,
  OperationRateLimitError,
} from "../../../packages/db/dist/index.js";
import { hasCanonicalSameOrigin } from "../../../apps/web/lib/security/origin.js";
import { expectSecurityHeaders, loadRoute, requestWithJson, responseBody } from "./route-loader.js";

const endpoint = "https://shop.example.test/api/metrics/funnel";
const eventId = "55555555-5555-4555-8555-555555555555";
const validBody = JSON.stringify({ eventId, event: "page_view" });

function createFunnelRoute() {
  const recordPublicEvent = vi.fn(async () => ({ replayed: false }));
  const consumeOperationRateLimit = vi.fn(async () => ({
    allowed: true,
    retryAfterSeconds: 0,
    remaining: 59,
  }));
  class FunnelService {
    recordPublicEvent = recordPublicEvent;
  }
  const getDatabase = vi.fn(() => ({}));
  const getRequestSecurityContext = vi.fn(async () => ({
    ipHash: new Uint8Array(32).fill(7),
    userAgentHash: null,
  }));
  const route = loadRoute("metrics/funnel", {
    "@mundonettech/db": {
      consumeOperationRateLimit,
      FunnelEventConflictError,
      FunnelService,
      OperationRateLimitError,
    },
    "@/lib/db": { getDatabase },
    "@/lib/security/origin": { hasCanonicalSameOrigin },
    "@/lib/security/request-context": { getRequestSecurityContext },
  });
  return {
    route,
    recordPublicEvent,
    consumeOperationRateLimit,
    getDatabase,
    getRequestSecurityContext,
  };
}

function metricRequest(
  body: string | Uint8Array = validBody,
  headerOverrides: Record<string, string> = {},
): Request {
  const headers: Record<string, string> = {
    origin: "https://shop.example.test",
    host: "shop.example.test",
    "content-length": String(Buffer.byteLength(body)),
    ...headerOverrides,
  };
  return requestWithJson(endpoint, body, headers);
}

describe("A2 public funnel metrics", () => {
  it("rejects GET and every missing, cross-site, malformed or non-canonical Origin/Host before quotas", async () => {
    const current = createFunnelRoute();
    const get = await current.route.GET();
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expectSecurityHeaders(get);
    const invalidHeaders = [
      { origin: "", host: "shop.example.test" },
      { origin: "https://shop.example.test", host: "" },
      { origin: "https://evil.example", host: "shop.example.test" },
      { origin: "https://shop.example.test", host: "evil.example" },
      { origin: "http://shop.example.test", host: "shop.example.test" },
      { origin: "https://shop.example.test/path", host: "shop.example.test" },
      { origin: "https://shop.example.test/", host: "shop.example.test" },
      { origin: "https://shop.example.test", host: "shop.example.test/path" },
      { origin: "https://shop.example.test", host: "user@shop.example.test" },
      { origin: "null", host: "shop.example.test" },
    ];
    for (const overrides of invalidHeaders) {
      const response = await current.route.POST(metricRequest(validBody, overrides));
      expect(response.status).toBe(403);
      expect(await responseBody(response)).toEqual({ error: "Invalid origin." });
    }
    expect(current.getRequestSecurityContext).not.toHaveBeenCalled();
    expect(current.consumeOperationRateLimit).not.toHaveBeenCalled();
    expect(current.recordPublicEvent).not.toHaveBeenCalled();
  });

  it("accepts canonical HTTPS and loopback HTTP origins with normalized JSON media types", async () => {
    const https = createFunnelRoute();
    const response = await https.route.POST(
      metricRequest(validBody, { "content-type": "Application/JSON; charset=utf-8" }),
    );
    expect(response.status).toBe(202);
    const loopback = createFunnelRoute();
    const loopbackResponse = await loopback.route.POST(
      requestWithJson("http://127.0.0.1:4010/api/metrics/funnel", validBody, {
        origin: "http://127.0.0.1:4010",
        host: "127.0.0.1:4010",
        "content-length": String(Buffer.byteLength(validBody)),
      }),
    );
    expect(loopbackResponse.status).toBe(202);
  });

  it("rejects wrong media types and invalid declared sizes before IP hashing or rate limiting", async () => {
    const wrongType = createFunnelRoute();
    const response = await wrongType.route.POST(
      metricRequest(validBody, { "content-type": "text/plain" }),
    );
    expect(response.status).toBe(415);
    expect(wrongType.getRequestSecurityContext).not.toHaveBeenCalled();

    for (const contentLength of ["", "0", "1", "1025", "1e3", "-1", "9007199254740992"]) {
      const current = createFunnelRoute();
      const invalid = await current.route.POST(
        metricRequest(validBody, { "content-length": contentLength }),
      );
      expect(invalid.status).toBe(413);
      expect(current.getRequestSecurityContext).not.toHaveBeenCalled();
      expect(current.consumeOperationRateLimit).not.toHaveBeenCalled();
      expect(current.recordPublicEvent).not.toHaveBeenCalled();
    }
  });

  it("enforces the real streamed size even when Content-Length lies or is omitted", async () => {
    const current = createFunnelRoute();
    const response = await current.route.POST(
      metricRequest("x".repeat(1_025), { "content-length": "2" }),
    );
    expect(response.status).toBe(413);
    expect(current.getRequestSecurityContext).toHaveBeenCalledOnce();
    expect(current.recordPublicEvent).not.toHaveBeenCalled();

    const chunked = createFunnelRoute();
    const noLengthRequest = requestWithJson(endpoint, validBody, {
      origin: "https://shop.example.test",
      host: "shop.example.test",
    });
    expect((await chunked.route.POST(noLengthRequest)).status).toBe(202);
    expect(chunked.recordPublicEvent).toHaveBeenCalledOnce();

    const oversizedChunked = createFunnelRoute();
    const oversizedNoLength = requestWithJson(endpoint, "x".repeat(1_025), {
      origin: "https://shop.example.test",
      host: "shop.example.test",
    });
    expect((await oversizedChunked.route.POST(oversizedNoLength)).status).toBe(413);
    expect(oversizedChunked.recordPublicEvent).not.toHaveBeenCalled();
  });

  it("fails closed when verified IP or distributed persistence is unavailable", async () => {
    const current = createFunnelRoute();
    current.getRequestSecurityContext.mockRejectedValue(new Error("untrusted forwarding headers"));
    const response = await current.route.POST(metricRequest());
    expect(response.status).toBe(503);
    expect(await responseBody(response)).toEqual({ error: "Metrics are unavailable." });
    expect(current.recordPublicEvent).not.toHaveBeenCalled();

    current.getRequestSecurityContext.mockResolvedValue({
      ipHash: new Uint8Array(32).fill(7),
      userAgentHash: null,
    });
    current.consumeOperationRateLimit.mockRejectedValue(new Error("database unavailable"));
    expect((await current.route.POST(metricRequest())).status).toBe(503);
    expect(current.recordPublicEvent).not.toHaveBeenCalled();

    current.getDatabase.mockImplementationOnce(() => {
      throw new Error("DATABASE_URL missing");
    });
    const dbInitResponse = await current.route.POST(metricRequest());
    expect(dbInitResponse.status).toBe(503);
    expect(await responseBody(dbInitResponse)).toEqual({ error: "Metrics are unavailable." });
    expect(current.recordPublicEvent).not.toHaveBeenCalled();
  });

  it("strictly rejects malformed input, counters, unknown fields and invalid event identifiers", async () => {
    const invalidBodies: (string | Uint8Array)[] = [
      new Uint8Array([0x7b, 0xff, 0x7d]),
      "{not-json",
      "[]",
      "null",
      "{}",
      '{"pageViews":1000,"productViews":1000}',
      '{"pageViews":1}',
      `{"eventId":"${eventId}","event":"page_view","extra":1}`,
      '{"eventId":"not-a-uuid","event":"page_view"}',
      '{"eventId":"55555555-5555-4555-8555-55555555555A","event":"page_view"}',
      '{"eventId":"00000000-0000-0000-0000-000000000000","event":"page_view"}',
      `{"eventId":"${eventId}","event":"orders_paid"}`,
      `{"eventId":"${eventId}","event":"checkoutStarts","count":2000}`,
    ];
    for (const body of invalidBodies) {
      const current = createFunnelRoute();
      const response = await current.route.POST(metricRequest(body));
      expect(response.status).toBe(400);
      expect(await responseBody(response)).toEqual({ error: "Invalid event." });
      expect(current.recordPublicEvent).not.toHaveBeenCalled();
    }
  });

  it.each(["page_view", "product_view", "cart_addition", "checkout_start"] as const)(
    "records exactly one %s without request context or client counters",
    async (event) => {
      const current = createFunnelRoute();
      const body = JSON.stringify({ eventId, event });
      const response = await current.route.POST(metricRequest(body));
      expect(response.status).toBe(202);
      expectSecurityHeaders(response);
      expect(current.recordPublicEvent).toHaveBeenCalledWith({ eventId, event });
      expect(await responseBody(response)).toEqual({ accepted: true, replayed: false });
      const text = await response.text();
      expect(text).not.toContain("127.0.0.1");
      expect(text).not.toContain("userAgent");
      expect(text).not.toContain("requestId");
    },
  );

  it("returns an idempotent 202 replay and a neutral 409 for the same UUID with another event", async () => {
    const current = createFunnelRoute();
    current.recordPublicEvent.mockResolvedValueOnce({ replayed: true });
    const replay = await current.route.POST(metricRequest());
    expect(replay.status).toBe(202);
    expect(await responseBody(replay)).toEqual({ accepted: true, replayed: true });

    current.recordPublicEvent.mockRejectedValueOnce(new FunnelEventConflictError());
    const conflict = await current.route.POST(metricRequest());
    expect(conflict.status).toBe(409);
    expect(await responseBody(conflict)).toEqual({
      error: "Event conflicts with a previously recorded event.",
    });
    expect(await conflict.text()).not.toContain(eventId);
  });

  it("shares the 60-request budget across module instances and stops the 61st body", async () => {
    const first = createFunnelRoute();
    const second = createFunnelRoute();
    let consumed = 0;
    const shared = vi.fn(async () => {
      consumed += 1;
      if (consumed > 60) throw new OperationRateLimitError(37, 0);
      return { allowed: true, retryAfterSeconds: 0, remaining: 60 - consumed };
    });
    first.consumeOperationRateLimit.mockImplementation(shared);
    second.consumeOperationRateLimit.mockImplementation(shared);
    for (let index = 0; index < 60; index += 1) {
      const current = index % 2 === 0 ? first : second;
      expect((await current.route.POST(metricRequest())).status).toBe(202);
    }
    const limited = await second.route.POST(metricRequest("{not-json"));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("37");
    expect(first.recordPublicEvent).toHaveBeenCalledTimes(30);
    expect(second.recordPublicEvent).toHaveBeenCalledTimes(30);
  });

  it("returns a generic persistence error without leaking database or event details", async () => {
    const current = createFunnelRoute();
    current.recordPublicEvent.mockRejectedValue(new TypeError("raw SQL customer@example.test"));
    const response = await current.route.POST(metricRequest());
    expect(response.status).toBe(500);
    expect(await responseBody(response)).toEqual({ error: "Metrics could not be recorded." });
    expect(await response.text()).not.toContain("customer@example.test");
  });
});
