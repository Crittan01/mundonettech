import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "../..");
const webRoot = join(repoRoot, "apps/web");

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("Next.js 16 Instant Navigation & Cache Components contract", () => {
  it("keeps cacheComponents, partialPrefetching, and ADR-036 htmlLimitedBots enabled", () => {
    const nextConfig = readFileSync(join(webRoot, "next.config.ts"), "utf8");
    expect(nextConfig).toContain("cacheComponents: true");
    expect(nextConfig).toContain("partialPrefetching: true");
    expect(nextConfig).toContain("htmlLimitedBots: /.*/");
  });

  it("enforces stale >= 300s on every explicit cacheLife object so App Shells remain instant", () => {
    const roots = [join(webRoot, "app"), join(webRoot, "components"), join(webRoot, "lib")];
    const files = roots.flatMap(collectTsFiles);
    const violations: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("cacheLife")) continue;
      for (const match of source.matchAll(/\bstale\s*:\s*(\d+)\b/g)) {
        const seconds = Number(match[1]);
        if (Number.isFinite(seconds) && seconds < 300) {
          violations.push(`${file.replace(`${repoRoot}/`, "")} (stale: ${seconds})`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("wraps params behind Suspense and declares instant = false on every dynamic storefront page with blocking head metadata", () => {
    const dynamicMetadataPages = [
      "app/(storefront)/producto/[slug]/page.tsx",
      "app/(storefront)/categoria/[slug]/page.tsx",
      "app/(storefront)/marca/[slug]/page.tsx",
      "app/(storefront)/ayuda/[slug]/page.tsx",
      "app/(storefront)/legal/[slug]/page.tsx",
      "app/(storefront)/pagina/[slug]/page.tsx",
    ];

    for (const relativePath of dynamicMetadataPages) {
      const source = readFileSync(join(webRoot, relativePath), "utf8");
      expect(
        source,
        `${relativePath} must export instant = false for ADR-036 blocking head metadata`,
      ).toMatch(/export\s+const\s+instant\s*=\s*false\b/);
      expect(
        source,
        `${relativePath} default page export must be synchronous (params inside Suspense)`,
      ).toMatch(/export\s+default\s+function\s+\w+\(/);
      expect(
        source,
        `${relativePath} must not export an async default page reading params outside Suspense`,
      ).not.toMatch(/export\s+default\s+async\s+function\s+\w+\(/);
      expect(source, `${relativePath} must render <Suspense>`).toContain("<Suspense");
    }
  });
});
