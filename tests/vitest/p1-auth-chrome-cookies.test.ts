import { describe, expect, it, vi } from "vitest";

import {
  parseStorefrontConfig,
  resolveStorefrontConfig,
  storefrontConfigSchema,
} from "../../packages/cms/dist/index.js";
import {
  isReservedRedirectSource,
  normalizeRedirectPath,
  verifyTurnstile,
} from "../../packages/core/dist/index.js";
import {
  COOKIE_CONSENT_NAME,
  parseCookieConsent,
  readCookieConsentFromString,
  serializeCookieConsent,
  type CookieConsentRecord,
} from "../../apps/web/lib/cookie-consent";
import { findBrandContaminationViolations } from "../../scripts/check-boundaries.mjs";
import { loadWebModule } from "./a2-action-loader";

describe("P1 brand isolation guard", () => {
  it("allows canonical store identity and clean technical files", () => {
    const cleanText = `
      export const title = "Tecnología en Colombia con cobertura DANE";
      export const url = "https://mundonettech.co";
    `;
    expect(findBrandContaminationViolations("apps/web/app/page.tsx", cleanText)).toEqual([]);
  });

  it("blocks foreign storefront platform domains, demo templates and placeholder text", () => {
    const samples = [
      `const origin = 'https://tienda.${"my" + "shopify"}.com';`,
      `const starter = '${"vercel" + "-commerce"}';`,
      `const copy = '${"Lorem" + " ipsum"} ${"dolor" + " sit amet"}';`,
      `const foreign = 'https://${"tienda" + "premium"}.co';`,
    ];
    for (const sample of samples) {
      const violations = findBrandContaminationViolations("apps/web/components/demo.tsx", sample);
      expect(violations.length, sample).toBeGreaterThan(0);
    }
  });

  it("skips self-inspection of scripts/check-boundaries.mjs", () => {
    expect(
      findBrandContaminationViolations(
        "scripts/check-boundaries.mjs",
        `const test = '${"lorem" + " ipsum"} ${"my" + "shopify"}.com';`,
      ),
    ).toEqual([]);
  });
});

describe("P1 storefrontConfig Zod schema & Golden Fallback", () => {
  const fallback = {
    announcementBar: {
      enabled: true,
      id: "default-bar",
      message: "Envíos verificados a toda Colombia.",
      ctaLabel: "Explorar",
      ctaHref: "/productos",
    },
  };

  it("falls back to canonical defaults when stored config is empty or malformed", () => {
    expect(resolveStorefrontConfig({}, fallback).announcementBar).toEqual({
      enabled: true,
      id: "default-bar",
      message: "Envíos verificados a toda Colombia.",
      ctaLabel: "Explorar",
      ctaHref: "/productos",
    });
    expect(
      resolveStorefrontConfig({ announcementBar: { enabled: "yes" } }, fallback).announcementBar.id,
    ).toBe("default-bar");
  });

  it("accepts disabled bar with empty message without falling back to enabled default", () => {
    const disabled = resolveStorefrontConfig(
      { announcementBar: { enabled: false, id: "bar-off", message: "" } },
      fallback,
    );
    expect(disabled.announcementBar.enabled).toBe(false);
    expect(disabled.announcementBar.id).toBe("bar-off");
  });

  it("accepts valid overrides and rejects XSS, HTML, control chars, unknown keys, backslashes, credentials and half CTA pairs", () => {
    const parsed = parseStorefrontConfig({
      announcementBar: {
        enabled: true,
        id: "promo-q4",
        message: "Despacho hoy en Bogotá.",
        ctaLabel: "Ver ofertas",
        ctaHref: "/productos?sort=newest",
      },
    });
    expect(parsed.announcementBar?.id).toBe("promo-q4");

    const invalidPayloads: unknown[] = [
      {
        announcementBar: {
          enabled: true,
          id: "xss",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "javascript:alert(1)",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "proto-rel",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "//evil.example/phish",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "backslash",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "/\\evil.example",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "creds",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "https://user:pass@mundonettech.co/productos",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "html-msg",
          message: "<script>alert(1)</script>",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "ctrl-msg",
          message: "Envío\u0000hoy",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "half-cta-label",
          message: "Envío nacional",
          ctaLabel: "Sin enlace",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "half-cta-href",
          message: "Envío nacional",
          ctaHref: "/productos",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "empty-enabled",
          message: "   ",
        },
      },
      {
        announcementBar: {
          enabled: true,
          id: "strict-extra",
          message: "Envío nacional",
          extraField: true,
        },
      },
    ];

    for (const payload of invalidPayloads) {
      expect(storefrontConfigSchema.safeParse(payload).success, JSON.stringify(payload)).toBe(
        false,
      );
    }
  });
});

describe("P1 Ley 1581 cookie consent serialization, /rastrear reservation and version re-consent", () => {
  const record: CookieConsentRecord = {
    policyVersion: "1.1.0",
    necessary: true,
    functional: true,
    analytics: true,
    marketing: false,
    updatedAt: "2026-11-28T15:00:00.000Z",
    anonymousId: "0123456789abcdef0123456789abcdef",
  };

  it("reserves /rastrear against direct and encoded redirect hijacking", () => {
    for (const candidate of ["/rastrear", "/rastrear/", "/rastrear.rsc"]) {
      expect(isReservedRedirectSource(normalizeRedirectPath(candidate)), candidate).toBe(true);
    }
    expect(isReservedRedirectSource("/%72astrear")).toBe(true);
  });

  it("round-trips valid consent records and invalidates when privacyPolicyVersion bumps", () => {
    const encoded = serializeCookieConsent(record);
    expect(parseCookieConsent(encoded)).toEqual(record);

    const cookieHeader = `other=1; ${COOKIE_CONSENT_NAME}=${encoded}`;
    expect(readCookieConsentFromString(cookieHeader, "1.1.0")).toEqual(record);
    expect(readCookieConsentFromString(cookieHeader, "1.2.0")).toBeNull();
  });

  it("rejects tampered cookies with invalid anonymousId, policyVersion, timestamp or necessary flag", () => {
    const invalidCases = [
      {
        ...record,
        id: "not-a-valid-hex-id",
        v: "1.1.0",
        n: true,
        f: false,
        a: true,
        m: false,
        t: record.updatedAt,
      },
      {
        v: "1.1.0",
        n: false,
        f: false,
        a: true,
        m: false,
        t: record.updatedAt,
        id: record.anonymousId,
      },
      {
        v: "bad version\n",
        n: true,
        f: false,
        a: true,
        m: false,
        t: record.updatedAt,
        id: record.anonymousId,
      },
      { v: "1.1.0", n: true, f: false, a: true, m: false, t: "not-a-date", id: record.anonymousId },
    ];
    for (const payload of invalidCases) {
      expect(parseCookieConsent(encodeURIComponent(JSON.stringify(payload)))).toBeNull();
    }
  });
});

describe("P1 Turnstile LOCAL parity vs STG/PRD fail-closed", () => {
  it("supports localhost/127.0.0.1 and testing key example.com in LOCAL while strictly fail-closed on VERCEL/STG/PRD/typos", async () => {
    const verifyTurnstileMock = vi.fn<
      (token: string, options: Record<string, unknown>) => Promise<void>
    >(async () => undefined);
    const { verifyTurnstileToken } = loadWebModule<{
      verifyTurnstileToken: (token: string, options: { expectedAction: string }) => Promise<void>;
    }>("lib/security/turnstile.ts", {
      "server-only": {},
      "@mundonettech/core": { verifyTurnstile: verifyTurnstileMock },
      "@mundonettech/config/store": { storeConfig: { domain: "mundonettech.co" } },
      "@/lib/env": {
        getTurnstileKeys: () => ({
          siteKey: "1x00000000000000000000AA",
          secretKey: "1x0000000000000000000000000000000AA",
        }),
      },
    });

    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("INTEGRATION_ENVIRONMENT", "LOCAL");
      vi.stubEnv("TURNSTILE_EXPECTED_HOSTNAME", "127.0.0.1");
      vi.stubEnv("TURNSTILE_VERIFY_ENDPOINT", "");
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("VERCEL_ENV", "");
      vi.stubEnv("SITE_URL", "http://127.0.0.1:4010");

      await verifyTurnstileToken("dummy-token", { expectedAction: "admin_login" });
      const localCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(localCallOptions?.expectedHostname).toEqual(["localhost", "127.0.0.1"]);
      expect(localCallOptions?.allowTestingKeyWithoutAction).toBe(true);

      // VERCEL=1 forces fail-closed even if INTEGRATION_ENVIRONMENT=LOCAL
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("TURNSTILE_EXPECTED_HOSTNAME", "");
      await verifyTurnstileToken("vercel-token", { expectedAction: "admin_login" });
      const vercelCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(vercelCallOptions?.expectedHostname).toBe("mundonettech.co");
      expect(vercelCallOptions?.allowTestingKeyWithoutAction).toBeUndefined();

      vi.stubEnv("VERCEL", "");
      // Typo in INTEGRATION_ENVIRONMENT in non-production must fail closed
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("INTEGRATION_ENVIRONMENT", "PROD");
      await verifyTurnstileToken("typo-token", { expectedAction: "admin_login" });
      const typoCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(typoCallOptions?.expectedHostname).toBe("mundonettech.co");
      expect(typoCallOptions?.allowTestingKeyWithoutAction).toBeUndefined();

      // TURNSTILE_VERIFY_ENDPOINT rejected in STG even when NODE_ENV !== production
      vi.stubEnv("INTEGRATION_ENVIRONMENT", "STG");
      vi.stubEnv("TURNSTILE_VERIFY_ENDPOINT", "http://127.0.0.1:4999/siteverify");
      await expect(
        verifyTurnstileToken("stg-endpoint-token", { expectedAction: "admin_login" }),
      ).rejects.toThrow("validación de seguridad");

      vi.stubEnv("TURNSTILE_VERIFY_ENDPOINT", "");
      vi.stubEnv("INTEGRATION_ENVIRONMENT", "PRD");
      await verifyTurnstileToken("prod-token", { expectedAction: "admin_login" });
      const prodCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(prodCallOptions?.expectedHostname).toBe("mundonettech.co");
      expect(prodCallOptions?.allowTestingKeyWithoutAction).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("verifyTurnstile accepts localhost, 127.0.0.1, and testing-key example.com, rejecting foreign hostnames", async () => {
    const makeFetch = (payload: Record<string, unknown>): typeof fetch =>
      (async () => new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch;

    await expect(
      verifyTurnstile("valid-token-1", {
        secretKey: "1x0000000000000000000000000000000AA",
        expectedAction: "admin_login",
        expectedHostname: ["localhost", "127.0.0.1"],
        allowTestingKeyWithoutAction: true,
        fetchImpl: makeFetch({
          success: true,
          hostname: "example.com",
          metadata: { result_with_testing_key: true },
        }),
      }),
    ).resolves.toBeUndefined();

    await expect(
      verifyTurnstile("valid-token-2", {
        secretKey: "1x0000000000000000000000000000000AA",
        expectedAction: "admin_login",
        expectedHostname: ["localhost", "127.0.0.1"],
        allowTestingKeyWithoutAction: true,
        fetchImpl: makeFetch({
          success: true,
          action: "admin_login",
          hostname: "evil.example",
        }),
      }),
    ).rejects.toThrow("Invalid security challenge.");
  });
});
