import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("MNT-SEC-012 supply-chain controls", () => {
  it("runs a pinned full-history secret scan in PR and on a schedule", () => {
    const workflow = read(".github/workflows/ci.yml");
    expect(workflow).toMatch(/schedule:\s*\n\s*-\s*cron:/);
    expect(workflow).toMatch(/gitleaks\/gitleaks-action@[0-9a-f]{40}/);
    expect(workflow).toMatch(/fetch-depth:\s*0/);
    expect(workflow).toMatch(/GITLEAKS_VERSION:\s*["']?8\.30\.1/);
  });

  it("does not exclude complete test files from secret scanning", () => {
    const config = read(".gitleaks.toml");
    expect(config).not.toMatch(/\\\.test\\\.ts\$/);
    expect(config).not.toMatch(/\\\.spec\\\.ts\$/);
  });

  it("upgrades every vulnerable minimatch 11.0.9 occurrence", () => {
    const workspace = read("pnpm-workspace.yaml");
    const lockfile = read("pnpm-lock.yaml");
    expect(workspace).toMatch(/["']?minimatch["']?:\s*["']?>=11\.0\.10/);
    expect(lockfile).not.toContain("minimatch@11.0.9");
  });

  it("pins PostgreSQL and k6 container images by immutable digest", () => {
    const sources = [
      ".github/workflows/ci.yml",
      "scripts/test-k6.mjs",
      "scripts/run-integration-tests.mjs",
      "scripts/lib/postgres-test-harness.mjs",
      "scripts/lib/recovery-process.mjs",
    ];
    for (const source of sources) {
      const content = read(source);
      for (const match of content.matchAll(
        /(?:(?:docker\.io\/library\/postgres|postgres):17\.12-alpine|(?:docker\.io\/)?grafana\/k6:1\.3\.0)(?:@sha256:[0-9a-f]{64})?/g,
      )) {
        expect(match[0], `${source} contains an unpinned image reference`).toMatch(
          /@sha256:[0-9a-f]{64}$/,
        );
      }
    }
  });
});
