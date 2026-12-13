import { beforeEach, describe, expect, it, vi } from "vitest";

import { CatalogEngagementError, OperationRateLimitError } from "../../packages/db/dist/index.js";
import { expectMethodAllowlist, expectNoStoreNoIndex } from "./test-helpers";

const mocks = vi.hoisted(() => ({
  consumeOperationRateLimit: vi.fn(),
  cookies: vi.fn(),
  getOptionalAuthenticatedCustomer: vi.fn(),
  getRequestSecurityContext: vi.fn(),
  listWishlistVariantIds: vi.fn(),
  subscribeBackInStock: vi.fn(),
  toggleWishlistItem: vi.fn(),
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
vi.mock("next/headers", () => ({
  cookies: mocks.cookies,
}));
vi.mock("@/lib/db", () => ({
  getDatabase: () => ({}),
}));
vi.mock("@/lib/engagement", () => ({
  catalogEngagementService: () => ({
    listWishlistVariantIds: mocks.listWishlistVariantIds,
    toggleWishlistItem: mocks.toggleWishlistItem,
    subscribeBackInStock: mocks.subscribeBackInStock,
  }),
  getOptionalAuthenticatedCustomer: mocks.getOptionalAuthenticatedCustomer,
}));
vi.mock("@/lib/security/request-context", () => ({
  getRequestSecurityContext: mocks.getRequestSecurityContext,
}));

import * as backInStockRoute from "../../apps/web/app/api/catalog/back-in-stock/route";
import * as wishlistRoute from "../../apps/web/app/api/wishlist/route";
import { customerActivityCookie } from "../../apps/web/lib/security/session-policy";

const VALID_VARIANT_ID = "12345678-1234-4123-8123-123456789abc";
const VALID_CUSTOMER_ID = "87654321-4321-4321-8321-cba987654321";

function cookieJar(values: Record<string, string>) {
  return {
    get: (name: string) => (name in values ? { value: values[name] } : undefined),
  };
}

function makePostRequest(
  path: string,
  body: BodyInit,
  headers: Record<string, string> = {
    Host: "mundonettech.co",
    Origin: "https://mundonettech.co",
    "Content-Type": "application/json",
  },
): Request {
  return new Request(`https://mundonettech.co${path}`, {
    method: "POST",
    headers,
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32).fill(7),
    userAgentHash: new Uint8Array(32).fill(9),
  });
  mocks.consumeOperationRateLimit.mockResolvedValue(undefined);
  mocks.cookies.mockResolvedValue(cookieJar({}));
  mocks.getOptionalAuthenticatedCustomer.mockResolvedValue(null);
  mocks.listWishlistVariantIds.mockResolvedValue([]);
  mocks.toggleWishlistItem.mockResolvedValue({
    saved: true,
    variantId: VALID_VARIANT_ID,
    totalCount: 1,
  });
  mocks.subscribeBackInStock.mockResolvedValue({
    id: "99999999-1111-4222-8333-444444444444",
    status: "SUBSCRIBED",
    variantId: VALID_VARIANT_ID,
  });
});

describe("wishlist route (GET/POST /api/wishlist)", () => {
  it("short-circuits anonymous GET without touching auth/DB when activity cookie is absent", async () => {
    const response = await wishlistRoute.GET();
    expect(response.status).toBe(200);
    expectNoStoreNoIndex(response);
    expect(await response.json()).toEqual({ authenticated: false, variantIds: [] });
    expect(mocks.getOptionalAuthenticatedCustomer).not.toHaveBeenCalled();
    expect(mocks.listWishlistVariantIds).not.toHaveBeenCalled();
  });

  it("returns authenticated variantIds on GET and fails closed (503) on proxy or DB outages", async () => {
    mocks.cookies.mockResolvedValueOnce(cookieJar({ [customerActivityCookie]: "token" }));
    mocks.getOptionalAuthenticatedCustomer.mockResolvedValueOnce({
      id: VALID_CUSTOMER_ID,
      email: "buyer@example.test",
    });
    mocks.listWishlistVariantIds.mockResolvedValueOnce([VALID_VARIANT_ID]);

    const okResponse = await wishlistRoute.GET();
    expect(okResponse.status).toBe(200);
    expectNoStoreNoIndex(okResponse);
    expect(await okResponse.json()).toEqual({
      authenticated: true,
      variantIds: [VALID_VARIANT_ID],
    });

    // Security context failure -> 503 (never silently fails open)
    mocks.getRequestSecurityContext.mockRejectedValueOnce(new Error("missing proxy"));
    const noCtx = await wishlistRoute.GET();
    expect(noCtx.status).toBe(503);
    expectNoStoreNoIndex(noCtx);

    // Distributed rate limit on GET -> 429 + dynamic Retry-After; limiter outage -> 503
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(17, 0));
    const limitedGet = await wishlistRoute.GET();
    expect(limitedGet.status).toBe(429);
    expect(limitedGet.headers.get("retry-after")).toBe("17");
    expectNoStoreNoIndex(limitedGet);

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new Error("db limiter down"));
    const limiterDownGet = await wishlistRoute.GET();
    expect(limiterDownGet.status).toBe(503);
    expectNoStoreNoIndex(limiterDownGet);

    // Unexpected DB error -> 503 so client store never poisons authenticated session
    mocks.cookies.mockResolvedValueOnce(cookieJar({ [customerActivityCookie]: "token" }));
    mocks.getOptionalAuthenticatedCustomer.mockResolvedValueOnce({
      id: VALID_CUSTOMER_ID,
      email: "buyer@example.test",
    });
    mocks.listWishlistVariantIds.mockRejectedValueOnce(new Error("db timeout"));
    const dbErr = await wishlistRoute.GET();
    expect(dbErr.status).toBe(503);
    expectNoStoreNoIndex(dbErr);

    // FORBIDDEN (inactive/anonymized customer) -> 200 unauthenticated
    mocks.cookies.mockResolvedValueOnce(cookieJar({ [customerActivityCookie]: "token" }));
    mocks.getOptionalAuthenticatedCustomer.mockResolvedValueOnce({
      id: VALID_CUSTOMER_ID,
      email: "buyer@example.test",
    });
    mocks.listWishlistVariantIds.mockRejectedValueOnce(
      new CatalogEngagementError("FORBIDDEN", "Customer inactive"),
    );
    const inactive = await wishlistRoute.GET();
    expect(inactive.status).toBe(200);
    expect(await inactive.json()).toEqual({ authenticated: false, variantIds: [] });
  });

  it("enforces Origin, Content-Type, body size, Zod .strict(), auth 401, rate-limit 429, and error mappings on POST", async () => {
    // Missing/cross origin -> 403
    const cross = await wishlistRoute.POST(
      makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID }), {
        Host: "mundonettech.co",
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      }),
    );
    expect(cross.status).toBe(403);
    expectNoStoreNoIndex(cross);

    // Wrong Content-Type -> 415
    const wrongType = await wishlistRoute.POST(
      makePostRequest("/api/wishlist", "{}", {
        Host: "mundonettech.co",
        Origin: "https://mundonettech.co",
        "Content-Type": "text/plain",
      }),
    );
    expect(wrongType.status).toBe(415);

    // Oversized body -> 413
    const oversized = await wishlistRoute.POST(
      makePostRequest("/api/wishlist", JSON.stringify({ pad: "x".repeat(5000) })),
    );
    expect(oversized.status).toBe(413);

    // Malformed JSON / extra field / bad UUID -> 400
    const badJson = await wishlistRoute.POST(makePostRequest("/api/wishlist", "{bad"));
    expect(badJson.status).toBe(400);

    const extraField = await wishlistRoute.POST(
      makePostRequest(
        "/api/wishlist",
        JSON.stringify({ variantId: VALID_VARIANT_ID, extra: true }),
      ),
    );
    expect(extraField.status).toBe(400);

    // Unauthenticated -> 401
    const unauth = await wishlistRoute.POST(
      makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID })),
    );
    expect(unauth.status).toBe(401);
    expectNoStoreNoIndex(unauth);
    expect(mocks.toggleWishlistItem).not.toHaveBeenCalled();

    // Authenticated rate-limit -> 429 + Retry-After before reading streamed body
    mocks.getOptionalAuthenticatedCustomer.mockResolvedValue({
      id: VALID_CUSTOMER_ID,
      email: "buyer@example.test",
    });
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(30, 0));
    const streamed = new Request("https://mundonettech.co/api/wishlist", {
      method: "POST",
      headers: {
        Host: "mundonettech.co",
        Origin: "https://mundonettech.co",
        "Content-Type": "application/json",
      },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify({ variantId: VALID_VARIANT_ID })),
          );
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    const getReader = vi.spyOn(streamed.body!, "getReader");
    const limited = await wishlistRoute.POST(streamed);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("30");
    expect(getReader).not.toHaveBeenCalled();

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new Error("limiter unavailable"));
    expect(
      (
        await wishlistRoute.POST(
          makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID })),
        )
      ).status,
    ).toBe(503);

    // Service error mappings (404 / 409 / 403 / 503)
    mocks.toggleWishlistItem.mockRejectedValueOnce(
      new CatalogEngagementError("NOT_FOUND", "missing"),
    );
    expect(
      (
        await wishlistRoute.POST(
          makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID })),
        )
      ).status,
    ).toBe(404);

    mocks.toggleWishlistItem.mockRejectedValueOnce(new CatalogEngagementError("CONFLICT", "limit"));
    expect(
      (
        await wishlistRoute.POST(
          makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID })),
        )
      ).status,
    ).toBe(409);

    mocks.getRequestSecurityContext.mockRejectedValueOnce(new Error("no proxy"));
    expect(
      (
        await wishlistRoute.POST(
          makePostRequest("/api/wishlist", JSON.stringify({ variantId: VALID_VARIANT_ID })),
        )
      ).status,
    ).toBe(503);

    // Success -> 200
    const success = await wishlistRoute.POST(
      makePostRequest(
        "/api/wishlist",
        JSON.stringify({ variantId: VALID_VARIANT_ID, mode: "add" }),
      ),
    );
    expect(success.status).toBe(200);
    expectNoStoreNoIndex(success);
    expect(await success.json()).toEqual({
      ok: true,
      saved: true,
      variantId: VALID_VARIANT_ID,
      totalCount: 1,
    });
  });

  it("rejects disallowed methods with 405 Allow: GET, POST and empty HEAD body", async () => {
    await expectMethodAllowlist(wishlistRoute, "GET, POST");
    const headResponse = await wishlistRoute.HEAD();
    expect(await headResponse.text()).toBe("");
  });
});

describe("back-in-stock route (POST /api/catalog/back-in-stock)", () => {
  it("returns uniform non-enumerating 200 SUBSCRIBED for SUBSCRIBED and ALREADY_SUBSCRIBED", async () => {
    for (const status of ["SUBSCRIBED", "ALREADY_SUBSCRIBED"] as const) {
      mocks.subscribeBackInStock.mockResolvedValueOnce({
        id: "99999999-1111-4222-8333-444444444444",
        status,
        variantId: VALID_VARIANT_ID,
      });
      const response = await backInStockRoute.POST(
        makePostRequest(
          "/api/catalog/back-in-stock",
          JSON.stringify({
            variantId: VALID_VARIANT_ID,
            email: "cliente@example.test",
            consentAccepted: true,
          }),
        ),
      );
      expect(response.status).toBe(200);
      expectNoStoreNoIndex(response);
      expect(await response.json()).toEqual({ ok: true, status: "SUBSCRIBED" });
    }
  });

  it("MNT-SEC-004: consumes rate limit on honeypot submissions and returns 429 when exhausted without touching subscription DB", async () => {
    const response = await backInStockRoute.POST(
      makePostRequest(
        "/api/catalog/back-in-stock",
        JSON.stringify({
          variantId: VALID_VARIANT_ID,
          email: "bot@example.test",
          consentAccepted: true,
          website: "https://spam.invalid",
        }),
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "SUBSCRIBED" });
    expect(mocks.consumeOperationRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "catalog.back-in-stock" }),
    );
    expect(mocks.subscribeBackInStock).not.toHaveBeenCalled();

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(48, 0));
    const throttled = await backInStockRoute.POST(
      makePostRequest(
        "/api/catalog/back-in-stock",
        JSON.stringify({
          variantId: VALID_VARIANT_ID,
          email: "bot@example.test",
          consentAccepted: true,
          website: "https://spam.invalid",
        }),
      ),
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBe("48");
    expect(mocks.subscribeBackInStock).not.toHaveBeenCalled();
  });

  it("enforces Origin, Content-Type, body size, Zod .strict(), consent, rate-limit 429, and service errors", async () => {
    expect(
      (
        await backInStockRoute.POST(
          makePostRequest(
            "/api/catalog/back-in-stock",
            JSON.stringify({
              variantId: VALID_VARIANT_ID,
              email: "a@example.test",
              consentAccepted: true,
            }),
            { Host: "mundonettech.co", "Content-Type": "application/json" },
          ),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await backInStockRoute.POST(
          makePostRequest("/api/catalog/back-in-stock", "{}", {
            Host: "mundonettech.co",
            Origin: "https://mundonettech.co",
            "Content-Type": "text/plain",
          }),
        )
      ).status,
    ).toBe(415);

    expect(
      (
        await backInStockRoute.POST(
          makePostRequest("/api/catalog/back-in-stock", JSON.stringify({ pad: "x".repeat(5000) })),
        )
      ).status,
    ).toBe(413);

    expect(
      (
        await backInStockRoute.POST(
          makePostRequest(
            "/api/catalog/back-in-stock",
            JSON.stringify({
              variantId: VALID_VARIANT_ID,
              email: "a@example.test",
              consentAccepted: false,
            }),
          ),
        )
      ).status,
    ).toBe(400);

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new OperationRateLimitError(60, 0));
    const limited = await backInStockRoute.POST(
      makePostRequest(
        "/api/catalog/back-in-stock",
        JSON.stringify({
          variantId: VALID_VARIANT_ID,
          email: "a@example.test",
          consentAccepted: true,
        }),
      ),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");

    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new Error("limiter down"));
    expect(
      (
        await backInStockRoute.POST(
          makePostRequest(
            "/api/catalog/back-in-stock",
            JSON.stringify({
              variantId: VALID_VARIANT_ID,
              email: "a@example.test",
              consentAccepted: true,
            }),
          ),
        )
      ).status,
    ).toBe(503);

    mocks.subscribeBackInStock.mockRejectedValueOnce(
      new CatalogEngagementError("CONFLICT", "in stock"),
    );
    expect(
      (
        await backInStockRoute.POST(
          makePostRequest(
            "/api/catalog/back-in-stock",
            JSON.stringify({
              variantId: VALID_VARIANT_ID,
              email: "a@example.test",
              consentAccepted: true,
            }),
          ),
        )
      ).status,
    ).toBe(409);

    mocks.subscribeBackInStock.mockRejectedValueOnce(
      new CatalogEngagementError("NOT_FOUND", "not found"),
    );
    expect(
      (
        await backInStockRoute.POST(
          makePostRequest(
            "/api/catalog/back-in-stock",
            JSON.stringify({
              variantId: VALID_VARIANT_ID,
              email: "a@example.test",
              consentAccepted: true,
            }),
          ),
        )
      ).status,
    ).toBe(404);
  });

  it("rejects disallowed methods with 405 Allow: POST and empty HEAD body", async () => {
    const handlers = {
      GET: backInStockRoute.GET,
      HEAD: backInStockRoute.HEAD,
      PUT: backInStockRoute.PUT,
      PATCH: backInStockRoute.PATCH,
      DELETE: backInStockRoute.DELETE,
      OPTIONS: backInStockRoute.OPTIONS,
    } as const;
    for (const [method, handler] of Object.entries(handlers)) {
      const response = await handler();
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow"), method).toBe("POST");
      expectNoStoreNoIndex(response);
      if (method === "HEAD") {
        expect(await response.text()).toBe("");
      } else {
        expect(await response.json()).toEqual({ error: "Method not allowed." });
      }
    }
  });
});
