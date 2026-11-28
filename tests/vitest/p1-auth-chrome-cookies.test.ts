import { describe, expect, it, vi } from "vitest";

import {
  parseStorefrontConfig,
  resolveStorefrontConfig,
  storefrontConfigSchema,
} from "../../packages/cms/dist/index.js";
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

  it("blocks foreign storefront platform domains, demo templates and lorem ipsum", () => {
    const samples = [
      "const origin = 'https://tienda.myshopify.com';",
      "const starter = 'vercel-commerce';",
      "const copy = 'Lorem ipsum dolor sit amet';",
      "const foreign = 'https://tiendapremium.co';",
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
        "const test = 'lorem ipsum myshopify.com';",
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

  it("accepts valid announcement overrides and rejects javascript: or protocol-relative links", () => {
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

    expect(
      storefrontConfigSchema.safeParse({
        announcementBar: {
          enabled: true,
          id: "xss",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "javascript:alert(1)",
        },
      }).success,
    ).toBe(false);

    expect(
      storefrontConfigSchema.safeParse({
        announcementBar: {
          enabled: true,
          id: "proto-rel",
          message: "Test",
          ctaLabel: "Click",
          ctaHref: "//evil.example/phish",
        },
      }).success,
    ).toBe(false);
  });
});

describe("P1 Ley 1581 cookie consent serialization and version re-consent", () => {
  const record: CookieConsentRecord = {
    policyVersion: "1.1.0",
    necessary: true,
    functional: true,
    analytics: true,
    marketing: false,
    updatedAt: "2026-11-28T15:00:00.000Z",
    anonymousId: "0123456789abcdef0123456789abcdef",
  };

  it("round-trips valid consent records and invalidates when privacyPolicyVersion bumps", () => {
    const encoded = serializeCookieConsent(record);
    expect(parseCookieConsent(encoded)).toEqual(record);

    const cookieHeader = `other=1; ${COOKIE_CONSENT_NAME}=${encoded}`;
    expect(readCookieConsentFromString(cookieHeader, "1.1.0")).toEqual(record);
    expect(readCookieConsentFromString(cookieHeader, "1.2.0")).toBeNull();
  });

  it("rejects tampered cookies with non-hex anonymousId or missing necessary flag", () => {
    const invalidId = encodeURIComponent(
      JSON.stringify({
        v: "1.1.0",
        n: true,
        f: false,
        a: true,
        m: false,
        t: "2026-11-28T15:00:00.000Z",
        id: "not-a-valid-hex-id",
      }),
    );
    expect(parseCookieConsent(invalidId)).toBeNull();

    const missingNecessary = encodeURIComponent(
      JSON.stringify({
        v: "1.1.0",
        n: false,
        f: false,
        a: true,
        m: false,
        t: "2026-11-28T15:00:00.000Z",
        id: "0123456789abcdef0123456789abcdef",
      }),
    );
    expect(parseCookieConsent(missingNecessary)).toBeNull();
  });
});

describe("P1 Turnstile LOCAL parity vs STG/PRD fail-closed", () => {
  it("allows LOCAL parity in standalone production builds without forcing production hostname, while enforcing fail-closed in STG/PRD", async () => {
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
      vi.stubEnv("TURNSTILE_EXPECTED_HOSTNAME", "");
      vi.stubEnv("TURNSTILE_VERIFY_ENDPOINT", "");

      await verifyTurnstileToken("dummy-token", { expectedAction: "admin_login" });
      expect(verifyTurnstileMock).toHaveBeenLastCalledWith(
        "dummy-token",
        expect.objectContaining({
          expectedAction: "admin_login",
          allowTestingKeyWithoutAction: true,
        }),
      );
      const localCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(localCallOptions?.expectedHostname).toBeUndefined();

      vi.stubEnv("INTEGRATION_ENVIRONMENT", "PRD");
      await verifyTurnstileToken("prod-token", { expectedAction: "admin_login" });
      const prodCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(prodCallOptions?.expectedHostname).toBe("mundonettech.co");
      expect(prodCallOptions?.allowTestingKeyWithoutAction).toBeUndefined();

      vi.stubEnv("INTEGRATION_ENVIRONMENT", "STG");
      await verifyTurnstileToken("stg-token", { expectedAction: "admin_login" });
      const stgCallOptions = verifyTurnstileMock.mock.calls.at(-1)?.[1];
      expect(stgCallOptions?.expectedHostname).toBe("mundonettech.co");
      expect(stgCallOptions?.allowTestingKeyWithoutAction).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
