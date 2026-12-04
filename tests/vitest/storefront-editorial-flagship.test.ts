import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

function readWorkspaceFile(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("Storefront Editorial Flagship (KVIST + SOLUM · ADR-073)", () => {
  it("defines semantic storefront studio surfaces in globals.css without raw colors and fixes reduced-motion visibility", () => {
    const css = readWorkspaceFile("apps/web/app/globals.css");

    expect(css).toContain(".mnt-store-glass-bar");
    expect(css).toContain(".mnt-store-hero");
    expect(css).toContain(".mnt-store-surface");
    expect(css).toContain(".mnt-store-stage");
    expect(css).toContain(".mnt-store-pill-bar");

    // Storefront studio classes must live inside @layer components so Tailwind v4 utilities (e.g., print:shadow-none, bg-studio-canvas) override cleanly
    expect(css).toMatch(/@layer components\s*\{[\s\S]*\.mnt-store-surface[\s\S]*translate 220ms/);
    expect(css).toMatch(/@media print\s*\{[\s\S]*\.mnt-store-surface\s*\{\s*box-shadow:\s*none;/);

    // Print isolation remains intact on chrome & payment panel
    expect(readWorkspaceFile("apps/web/components/layout/store-header.tsx")).toContain(
      "print:hidden",
    );
    expect(readWorkspaceFile("apps/web/components/layout/store-footer.tsx")).toContain(
      "print:hidden",
    );
    expect(readWorkspaceFile("apps/web/components/orders/receipt-payment-panel.tsx")).toContain(
      "print:hidden",
    );

    // Raw color literals remain strictly forbidden in globals.css
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css).not.toMatch(/\bhsla?\(/);

    // Reduced motion must never hide real content blocks (only shimmer pseudo-element)
    const reducedMotionMatch = css.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/g,
    );
    expect(reducedMotionMatch).toBeTruthy();
    const combinedReduced = (reducedMotionMatch ?? []).join("\n");
    expect(combinedReduced).toContain(".mnt-fade-up");
    expect(combinedReduced).toContain(".mnt-shimmer::after");
    // Ensure display: none !important is isolated solely to .mnt-shimmer::after
    const displayNoneBlocks = combinedReduced.match(/[^{}]+\{[^}]*display:\s*none[^}]*\}/g) ?? [];
    expect(displayNoneBlocks.length).toBe(1);
    expect(displayNoneBlocks[0]).toContain(".mnt-shimmer::after");
    expect(displayNoneBlocks[0]).not.toContain(".mnt-fade-up");
    expect(displayNoneBlocks[0]).not.toContain(".mnt-marquee-track");
  });

  it("isolates animated backdrops as aria-hidden siblings in storefront overlays for WCAG AA frame-0 contrast", () => {
    const files = [
      "apps/web/components/layout/store-quick-search-dialog.tsx",
      "apps/web/components/layout/store-mobile-drawer.tsx",
      "apps/web/components/catalog/catalog-mobile-sheet-dialog.tsx",
    ];
    for (const file of files) {
      const source = readWorkspaceFile(file);
      expect(source, `${file} should animate backdrop on sibling aria-hidden div`).toContain(
        "mnt-backdrop-in",
      );
      expect(source).toContain('aria-hidden="true"');
    }
  });

  it("preserves Next.js 16 'use cache' directives on storefront layout, home, header and footer", () => {
    for (const file of [
      "apps/web/app/(storefront)/layout.tsx",
      "apps/web/app/(storefront)/page.tsx",
      "apps/web/components/layout/store-header.tsx",
      "apps/web/components/layout/store-footer.tsx",
    ]) {
      const source = readWorkspaceFile(file);
      expect(source, `${file} must keep "use cache"`).toContain('"use cache"');
      expect(source, `${file} must keep cacheTag`).toContain("cacheTag(");
    }
  });

  it("removes redundant floating Disponible badge in ProductCard while keeping stock availability copy", () => {
    const source = readWorkspaceFile("apps/web/components/catalog/product-card.tsx");
    expect(source).toContain("mnt-store-stage");
    expect(source).toContain("{!inStock ? (");
    expect(source).toContain('{inStock ? "Disponible" : "Sin unidades disponibles"}');
  });

  it("keeps customer AuthShell messaging free of admin-only TOTP and console copy", () => {
    const source = readWorkspaceFile("apps/web/components/auth/auth-shell.tsx");
    const storeSection = source.slice(0, source.indexOf("const adminAuthHighlights"));
    expect(storeSection).not.toContain("TOTP");
    expect(source).not.toContain("direcciones y consola operativa");
  });

  it("renders floating glass header, Obsidian footer testid, and asymmetric KVIST+SOLUM Home Bento", () => {
    const header = readWorkspaceFile("apps/web/components/layout/store-header.tsx");
    const footer = readWorkspaceFile("apps/web/components/layout/store-footer.tsx");
    const home = readWorkspaceFile("apps/web/app/(storefront)/page.tsx");

    expect(header).toContain("mnt-store-glass-bar");
    expect(footer).toContain('data-testid="store-footer"');
    expect(home).toContain("mnt-store-hero");
    expect(home).toContain("lg:grid-cols-12");
    expect(home).toContain("Tecnología que conecta tu mundo.");

    // Prevent mid-transition gray contrast dip when StoreNavActiveSync / AccountNav flips aria-current="page" to dark Obsidian pill
    const navLink = readWorkspaceFile("apps/web/components/layout/store-nav-link.tsx");
    const accountNav = readWorkspaceFile("apps/web/components/account/account-nav.tsx");
    expect(navLink).not.toContain("transition-all");
    expect(navLink).not.toContain("transition-colors");
    expect(accountNav).not.toContain("transition-all");
    expect(accountNav).not.toContain("transition-colors");

    // Layout alignment & balance regression guards (B2B card, header search, promo non-collision, marquee loop)
    expect(home).not.toContain("lg:items-end lg:text-right");
    expect(home).not.toContain("mnt-marquee-track items-center gap-3");
    expect(header).toContain("mr-auto");
    expect(readWorkspaceFile("apps/web/components/layout/home-promo-banner-card.tsx")).toContain(
      "sm:left-6",
    );
    expect(readWorkspaceFile("apps/web/components/account/account-page-loading.tsx")).not.toContain(
      "max-w-3xl",
    );
  });
});
