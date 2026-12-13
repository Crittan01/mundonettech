import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  parsePositiveSafeInteger,
  startMercadoLibreFixture,
} from "../../scripts/lib/mercado-libre-fixture.mjs";

describe("MNT-QA-001 E2E fixture safety, isolation, and restoration", () => {
  it("validates Mercado Libre sellerId and resource IDs as positive safe integers and supports /__fixture/reset", async () => {
    // Rejects zero, negative, leading zeros, non-digits, and values exceeding Number.MAX_SAFE_INTEGER
    expect(parsePositiveSafeInteger("0")).toBeNull();
    expect(parsePositiveSafeInteger(0)).toBeNull();
    expect(parsePositiveSafeInteger(-10)).toBeNull();
    expect(parsePositiveSafeInteger("08035443")).toBeNull();
    expect(parsePositiveSafeInteger("99999999999999999999")).toBeNull();
    expect(parsePositiveSafeInteger("9007199254740992")).toBeNull();
    expect(parsePositiveSafeInteger(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(parsePositiveSafeInteger("8035443")).toBe(8035443);
  });

  it("rejects unsafe sellerId and resource IDs over HTTP and resets mutable state cleanly", async () => {
    const fixture = await startMercadoLibreFixture({ host: "127.0.0.1", port: 54426 });
    try {
      const zeroSeller = await fetch(`${fixture.origin}/__fixture/resources`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sellerId: "0", orders: [], packs: [], shipments: [] }),
      });
      expect(zeroSeller.status).toBe(400);

      const overflowSeller = await fetch(`${fixture.origin}/__fixture/resources`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sellerId: "99999999999999999999",
          orders: [],
          packs: [],
          shipments: [],
        }),
      });
      expect(overflowSeller.status).toBe(400);

      const overflowResource = await fetch(`${fixture.origin}/__fixture/resources`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sellerId: 8035444,
          orders: [{ id: "99999999999999999999" }],
          packs: [],
          shipments: [],
        }),
      });
      expect(overflowResource.status).toBe(400);

      // Failed validation must NOT mutate sellerId
      const tokenBefore = await fetch(`${fixture.origin}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=authorization_code",
      });
      expect((await tokenBefore.json()).user_id).toBe(8035443);

      // Unsafe URL parameter rejected with 400
      const unsafeUser = await fetch(`${fixture.origin}/users/99999999999999999999`);
      expect(unsafeUser.status).toBe(400);
      const unsafeSearch = await fetch(
        `${fixture.origin}/users/99999999999999999999/items/search?seller_sku=SKU`,
      );
      expect(unsafeSearch.status).toBe(400);

      // Valid safe integer updates sellerId and resources, then /__fixture/reset restores defaults
      const updated = await fetch(`${fixture.origin}/__fixture/resources`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sellerId: 8123456,
          orders: [{ id: 123456789 }],
          packs: [],
          shipments: [],
        }),
      });
      expect(updated.status).toBe(200);
      expect((await updated.json()).sellerId).toBe(8123456);
      expect(fixture.orders.has("123456789")).toBe(true);

      const reset = await fetch(`${fixture.origin}/__fixture/reset`, { method: "POST" });
      expect(reset.status).toBe(200);
      expect(await reset.json()).toEqual({ reset: true, sellerId: 8035443 });
      expect(fixture.orders.size).toBe(0);

      const tokenAfterReset = await fetch(`${fixture.origin}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=authorization_code",
      });
      expect((await tokenAfterReset.json()).user_id).toBe(8035443);
    } finally {
      await fixture.stop();
    }
  });

  it("enforces E2E anti-contamination invariants in checkout-turnstile, catalog-media, and channel-accounts", () => {
    const turnstileHelper = readFileSync("e2e/checkout-turnstile.ts", "utf8");
    expect(turnstileHelper).not.toContain("stockLevel.update");
    expect(turnstileHelper).toContain("restoreCanonicalStockWithKardex");
    expect(turnstileHelper).toContain("releaseTurnstileBrowserPatch");

    const catalogForms = readFileSync("apps/web/components/admin/catalog-media-forms.tsx", "utf8");
    expect(catalogForms).toContain("autoLoadModel={false}");

    const catalogMediaSpec = readFileSync("e2e/catalog-media.spec.ts", "utf8");
    expect(catalogMediaSpec).toContain("restoredCanonicalMediaIds");
    expect(catalogMediaSpec).toContain("createdCmsMediaSuffixes");
    expect(catalogMediaSpec).toContain('page.goto("about:blank")');
    expect(catalogMediaSpec).toContain('page.off("request"');

    const channelAccountsSpec = readFileSync("e2e/channel-accounts.spec.ts", "utf8");
    expect(channelAccountsSpec).not.toContain("SETTLEMENT-E2E-001");
    expect(channelAccountsSpec).toContain("/__fixture/reset");
    expect(channelAccountsSpec).toContain("scopedLedgerItem");

    const metaSpec = readFileSync("e2e/meta-catalog-capi.spec.ts", "utf8");
    // Must never globally revoke Meta credentials by provider/environment in beforeAll or afterAll
    const updateManyMatches = [
      ...metaSpec.matchAll(/integrationCredential[\s\S]{0,120}?updateMany\(\{[\s\S]{0,220}?\}\)/g),
    ].map((match) => match[0]);
    expect(updateManyMatches.length).toBeGreaterThan(0);
    for (const block of updateManyMatches) {
      expect(block).toContain("id: { in:");
      expect(block).not.toContain('provider: "meta"');
    }
    expect(metaSpec).toContain("createdCredentialIds.add(credential.id)");
    expect(metaSpec).toContain("canary: preserves a valid foreign Meta credential");
  });
});
