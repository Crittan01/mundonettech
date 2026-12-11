import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { FunnelEventConflictError, OperationRateLimitError } from "../../packages/db/dist/index.js";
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
  createWompiCheckoutUrl,
} from "../../packages/integrations/dist/index.js";
import {
  expectSecurityHeaders,
  loadRoute,
  requestWithJson,
  responseBody,
} from "./a2-routes-events/route-loader.js";

const endpoint = "https://shop.example.test";
const ipHash = new Uint8Array(32).fill(7);

function securityMocks() {
  const consumeOperationRateLimit = vi.fn(async () => ({
    allowed: true,
    retryAfterSeconds: 0,
    remaining: 10,
  }));
  const getRequestSecurityContext = vi.fn(async () => ({ ipHash, userAgentHash: null }));
  const getDatabase = vi.fn(() => ({}));
  return {
    consumeOperationRateLimit,
    getRequestSecurityContext,
    getDatabase,
    mocks: {
      "@mundonettech/db": {
        consumeOperationRateLimit,
        FunnelEventConflictError,
        OperationRateLimitError,
      },
      "@/lib/db": { getDatabase },
      "@/lib/security/request-context": { getRequestSecurityContext },
      "@/lib/security/webhook-events": {
        recordWebhookRateLimit: vi.fn(async () => undefined),
        recordWebhookServerError: vi.fn(async () => undefined),
        recordWebhookSignatureRejection: vi.fn(async () => undefined),
      },
    },
  };
}

function jsonRequest(path: string, body: string): Request {
  return requestWithJson(`${endpoint}${path}`, body, {
    origin: endpoint,
    host: "shop.example.test",
    "content-length": String(Buffer.byteLength(body)),
  });
}

describe("MNT-SEC-003 reproduction", () => {
  it("does not execute Wompi JavaScript in the receipt or put customer PII in its hosted URL", () => {
    const panelSource = readFileSync(
      "apps/web/components/orders/receipt-payment-panel.tsx",
      "utf8",
    );
    const widgetSource = readFileSync(
      "apps/web/components/orders/wompi-widget-launcher.tsx",
      "utf8",
    );
    expect(panelSource).not.toContain("WompiWidgetLauncher");
    expect(widgetSource).not.toContain("checkout.wompi.co/widget.js");
    expect(widgetSource).not.toContain("document.createElement");

    const checkoutUrl = createWompiCheckoutUrl(
      {
        publicKey: "pub_test_12345678901234567890",
        privateKey: "prv_test_12345678901234567890",
        integritySecret: "test_integrity_12345678901234567890",
        eventsSecret: "test_events_12345678901234567890",
        mode: "test",
      },
      {
        attemptId: "11111111-1111-4111-8111-111111111111",
        reference: "WOMPI-SEC-003",
        amountCents: 123456n,
        returnUrl: "https://shop.example.test/recibo/receipt-token",
        expiresAt: new Date("2026-12-10T13:00:00.000Z"),
        now: new Date("2026-12-10T12:00:00.000Z"),
        customer: {
          email: "buyer@example.test",
          fullName: "Buyer Name",
          phoneE164: "+573001234567",
          legalIdType: "CC",
          legalId: "1020304050",
        },
      },
      new Date("2026-12-10T12:00:00.000Z"),
    );
    const url = new URL(checkoutUrl);
    for (const key of [...url.searchParams.keys()]) {
      expect(key.startsWith("customer-data:")).toBe(false);
    }
    expect(checkoutUrl).not.toContain("buyer@example.test");
    expect(checkoutUrl).not.toContain("Buyer");
    expect(checkoutUrl).not.toContain("1020304050");
  });
});

describe("MNT-SEC-003 hosted URL reproduction", () => {
  it("does not disclose legal identity, email, name or phone in query parameters", () => {
    const checkoutUrl = createWompiCheckoutUrl(
      {
        publicKey: "pub_test_12345678901234567890",
        privateKey: "prv_test_12345678901234567890",
        integritySecret: "test_integrity_12345678901234567890",
        eventsSecret: "test_events_12345678901234567890",
        mode: "test",
      },
      {
        attemptId: "11111111-1111-4111-8111-111111111111",
        reference: "WOMPI-SEC-003",
        amountCents: 123456n,
        returnUrl: "https://shop.example.test/recibo/receipt-token",
        expiresAt: new Date("2026-12-10T13:00:00.000Z"),
        now: new Date("2026-12-10T12:00:00.000Z"),
        customer: {
          email: "buyer@example.test",
          fullName: "Buyer Name",
          phoneE164: "+573001234567",
          legalIdType: "CC",
          legalId: "1020304050",
        },
      },
      new Date("2026-12-10T12:00:00.000Z"),
    );
    const url = new URL(checkoutUrl);
    expect([...url.searchParams.keys()].filter((key) => key.startsWith("customer-data:"))).toEqual(
      [],
    );
    expect(checkoutUrl).not.toContain("buyer@example.test");
    expect(checkoutUrl).not.toContain("Buyer");
    expect(checkoutUrl).not.toContain("1020304050");
    expect(checkoutUrl).not.toContain("3001234567");
  });
});

describe("MNT-SEC-004 reproduction", () => {
  it("uses the distributed limiter before quick search reads the catalog", async () => {
    const security = securityMocks();
    const searchQuickCatalog = vi.fn(async () => ({ items: [], total: 0 }));
    const route = loadRoute("catalog/quick-search", {
      ...security.mocks,
      "@/lib/catalog": { searchQuickCatalog },
      "@/lib/env": { getPublicMediaOrigin: () => null },
      "@/components/catalog/media-url": {
        resolveCatalogCardImages: vi.fn(),
        resolveCatalogThumbnailUrl: vi.fn(),
      },
    });
    const response = await route.GET(new Request(`${endpoint}/api/catalog/quick-search?q=mouse`));
    expect(response.status).toBe(200);
    expect(security.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        operation: "catalog.quick-search.ip",
        subject: { type: "IP" },
        ipHash,
      }),
    );
  });

  it("uses the distributed limiter before cart summary reads the cart", async () => {
    const security = securityMocks();
    const readCartItemCountReadOnly = vi.fn(async () => ({ itemCount: 0, hasStaleHint: false }));
    const route = loadRoute("cart/summary", {
      ...security.mocks,
      "@/lib/cart": { readCartItemCountReadOnly },
      "@/lib/security/session-policy": { cartQtyHintCookie: "cart_qty_hint" },
    });
    const response = await route.GET(new Request(`${endpoint}/api/cart/summary`));
    expect(response.status).toBe(200);
    expect(security.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "cart.summary.ip", subject: { type: "IP" } }),
    );
  });

  it("uses the distributed limiter before reading the DANE directory", async () => {
    const security = securityMocks();
    const getCachedDaneMunicipalityOptions = vi.fn(async () => []);
    const route = loadRoute("catalog/dane-municipalities", {
      ...security.mocks,
      "@/lib/storefront": { getCachedDaneMunicipalityOptions },
    });
    const response = await route.GET(new Request(`${endpoint}/api/catalog/dane-municipalities`));
    expect(response.status).toBe(200);
    expect(security.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "catalog.dane.ip", subject: { type: "IP" } }),
    );
  });

  it.each(["google-merchant", "meta-catalog"])(
    "applies a distributed early quota to the %s feed",
    async (feed) => {
      const security = securityMocks();
      const getGoogleMerchantFeed = vi.fn(async () => "<rss />");
      const getMetaCatalogFeed = vi.fn(async () => ({ csv: "id\n", accepted: 0, issues: [] }));
      const route = loadRoute(`feeds/${feed}`, {
        ...security.mocks,
        "@/lib/seo-data": { getGoogleMerchantFeed, getMetaCatalogFeed },
      });
      const response = await route.GET(new Request(`${endpoint}/api/feeds/${feed}`));
      expect(response.status).toBe(200);
      expect(security.consumeOperationRateLimit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ operation: `feeds.${feed}.ip`, subject: { type: "IP" } }),
      );
    },
  );
  it("uses the distributed limiter on GET /api/wishlist and removes per-process global windows", async () => {
    const wishlistSource = readFileSync("apps/web/app/api/wishlist/route.ts", "utf8");
    const cookieSource = readFileSync("apps/web/app/api/consent/cookies/route.ts", "utf8");
    expect(wishlistSource).not.toContain("__wishlistGetWindow");
    expect(wishlistSource).not.toContain("globalThis");
    expect(cookieSource).not.toContain("__cookieConsentWindow");
    expect(cookieSource).not.toContain("globalThis");

    const security = securityMocks();
    const cookies = vi.fn(async () => ({ get: () => undefined }));
    const route = loadRoute("wishlist", {
      ...security.mocks,
      "next/headers": { cookies },
      "@/lib/engagement": {
        catalogEngagementService: vi.fn(),
        getOptionalAuthenticatedCustomer: vi.fn(),
      },
      "@/lib/http-body": {
        parseJsonContentType: () => true,
        privateApiResponseHeaders: {
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
        readBoundedTextBody: vi.fn(),
      },
      "@/lib/security/origin": { hasCanonicalSameOrigin: () => true },
      "@/lib/security/session-policy": { customerActivityCookie: "customer_activity" },
    });
    const ok = await route.GET();
    expect(ok.status).toBe(200);
    expect(security.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        operation: "wishlist.list.ip",
        subject: { type: "IP" },
        ipHash,
      }),
    );

    security.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(19, 0));
    const limited = await route.GET();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("19");
  });
});

describe("MNT-SEC-004 webhook exhaustion reproduction", () => {
  it.each(["wompi", "resend", "mercado-libre"] as const)(
    "stops the 21st unauthenticated %s request before credential resolution",
    async (provider) => {
      const security = securityMocks();
      let consumed = 0;
      security.consumeOperationRateLimit.mockImplementation(async () => {
        consumed += 1;
        if (consumed > 20) throw new OperationRateLimitError(23, 0);
        return { allowed: true, retryAfterSeconds: 0, remaining: 20 - consumed };
      });
      const process = vi.fn(async () => ({ status: "PROCESSED", replayed: false }));
      const processWebhook = vi.fn(async () => ({ status: "DELIVERED", replayed: false }));
      const enqueueNotification = vi.fn(async () => ({
        eventId: "e56a72a1-e4b9-4f1c-a74f-b35f31f24a26",
        status: "ENQUEUED",
      }));
      const wompiWebhookService = vi.fn(() => ({ process }));
      const emailService = vi.fn(() => ({ processWebhook }));
      const channelOrderService = vi.fn(() => ({ enqueueNotification }));
      const route = loadRoute(`webhooks/${provider}`, {
        ...security.mocks,
        "@mundonettech/integrations": {
          ChannelOrderError,
          EmailConflictError,
          EmailProviderError,
          EmailValidationError,
          MercadoLibreCatalogError,
          PaymentConflictError,
          PaymentNotFoundError,
          PaymentProviderError,
          PaymentValidationError,
        },
        "@/lib/integrations": {
          getIntegrationEnvironment: () => "LOCAL",
          wompiWebhookService,
          emailService,
          channelOrderService,
        },
      });
      const expectedStatus = provider === "mercado-libre" ? 202 : 200;
      for (let index = 0; index < 20; index += 1) {
        const response = await route.POST(
          requestWithJson(`${endpoint}/api/webhooks/${provider}`, "{}"),
        );
        expect(response.status).toBe(expectedStatus);
      }
      const limited = await route.POST(
        requestWithJson(`${endpoint}/api/webhooks/${provider}`, "{}"),
      );
      expect(limited.status).toBe(429);
      expect(limited.headers.get("retry-after")).toBe("23");
      const handler =
        provider === "wompi"
          ? process
          : provider === "resend"
            ? processWebhook
            : enqueueNotification;
      expect(handler).toHaveBeenCalledTimes(20);
    },
  );
});

describe("MNT-SEC-005 reproduction", () => {
  function createRoute() {
    const security = securityMocks();
    const recordPublicEvent = vi.fn(async () => ({ replayed: false }));
    class FunnelService {
      recordPublicEvent = recordPublicEvent;
    }
    const route = loadRoute("metrics/funnel", {
      ...security.mocks,
      "@mundonettech/db": {
        ...security.mocks["@mundonettech/db"],
        FunnelService,
      },
      "@/lib/security/origin": {
        hasCanonicalSameOrigin: () => true,
      },
    });
    return { route, security, recordPublicEvent };
  }

  it("rejects a client-supplied aggregate of two thousand conversions", async () => {
    const current = createRoute();
    const response = await current.route.POST(
      jsonRequest(
        "/api/metrics/funnel",
        JSON.stringify({
          pageViews: 1000,
          productViews: 1000,
          cartAdditions: 0,
          checkoutStarts: 0,
        }),
      ),
    );
    expect(response.status).toBe(400);
    expect(current.recordPublicEvent).not.toHaveBeenCalled();
  });

  it("accepts one minimal event and records an equivalent replay only once", async () => {
    const current = createRoute();
    current.recordPublicEvent
      .mockResolvedValueOnce({ replayed: false })
      .mockResolvedValueOnce({ replayed: true });
    const body = JSON.stringify({
      eventId: "55555555-5555-4555-8555-555555555555",
      event: "page_view",
    });
    const first = await current.route.POST(jsonRequest("/api/metrics/funnel", body));
    const replay = await current.route.POST(jsonRequest("/api/metrics/funnel", body));
    expect(first.status).toBe(202);
    expect(replay.status).toBe(202);
    expect(current.recordPublicEvent).toHaveBeenCalledTimes(2);
    expect(await responseBody(replay)).toEqual({ accepted: true, replayed: true });
    expectSecurityHeaders(replay);
  });

  it("returns 429 with Retry-After from the distributed limiter before reading an event", async () => {
    const current = createRoute();
    current.security.consumeOperationRateLimit.mockRejectedValue(
      new OperationRateLimitError(17, 0),
    );
    const body = JSON.stringify({
      eventId: "55555555-5555-4555-8555-555555555555",
      event: "page_view",
    });
    const response = await current.route.POST(jsonRequest("/api/metrics/funnel", body));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(current.recordPublicEvent).not.toHaveBeenCalled();
  });
});
