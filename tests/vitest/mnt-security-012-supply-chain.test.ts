import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  findGitHygieneViolations,
  findInlineSecretSuppressionViolations,
} from "../../scripts/check-git-hygiene.mjs";

function read(filePath: string): string {
  return readFileSync(filePath, "utf8");
}

describe("MNT-SEC-012 supply-chain controls", () => {
  it("runs a pinned full-history secret scan in PR and on a schedule with required pull-request read permission", () => {
    const workflow = read(".github/workflows/ci.yml");
    expect(workflow).toMatch(/schedule:\s*\n\s*-\s*cron:/);
    expect(workflow).toMatch(/gitleaks\/gitleaks-action@[0-9a-f]{40}/);
    expect(workflow).toMatch(/fetch-depth:\s*0/);
    expect(workflow).toMatch(/GITLEAKS_VERSION:\s*["']?8\.30\.1/);
    const secretScanJob = workflow.slice(
      workflow.indexOf("secret-scan:"),
      workflow.indexOf("checks-and-domain:"),
    );
    expect(secretScanJob).toMatch(
      /permissions:\s*\n\s*contents:\s*read\s*\n\s*pull-requests:\s*read/,
    );
    // MNT-SEC-012: full-history scan with --ignore-gitleaks-allow MUST run unconditionally on all CI events (PR, push, schedule).
    expect(secretScanJob).toMatch(/test ! -e \.gitleaksignore/);
    expect(secretScanJob).toMatch(
      /gitleaks git --config \.gitleaks\.toml --ignore-gitleaks-allow --redact --verbose \./,
    );
    expect(secretScanJob).not.toMatch(/if:\s*github\.event_name\s*==\s*'pull_request'/);
    expect(existsSync(".gitleaksignore")).toBe(false);
  });

  it("MNT-SEC-012: blocks .gitleaksignore files and inline allowlist suppression comments in git hygiene guards", () => {
    const fileViolations = findGitHygieneViolations([
      ".gitignore",
      ".gitleaks.toml",
      ".gitleaksignore",
    ]);
    expect(fileViolations.some((entry) => entry.includes(".gitleaksignore"))).toBe(true);

    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "mnt-sec-012-hygiene-"));
    try {
      const directive = ["gitleaks", "allow"].join(":");
      writeFileSync(
        path.join(tmpDir, "leaked.ts"),
        `export const token = "synthetic"; // ${directive}\n`,
        "utf8",
      );
      writeFileSync(path.join(tmpDir, "clean.ts"), `export const safe = "ok";\n`, "utf8");
      const inlineViolations = findInlineSecretSuppressionViolations(
        ["leaked.ts", "clean.ts"],
        tmpDir,
      );
      expect(inlineViolations).toEqual([
        "leaked.ts: inline gitleaks allowlist bypass directive is forbidden.",
      ]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("forbids unclosed Object.fromEntries(formData) parsing across every Server Action", () => {
    const actionsDir = "apps/web/lib/actions";
    for (const file of readdirSync(actionsDir).filter((entry) => entry.endsWith(".ts"))) {
      const content = read(path.join(actionsDir, file));
      expect(content, `${file} uses Object.fromEntries(formData)`).not.toMatch(
        /Object\.fromEntries\(\s*formData\b/,
      );
    }
  });

  it("does not exclude complete files or use line-level regexTarget allowlists that hide adjacent secrets", () => {
    const config = read(".gitleaks.toml");
    expect(config).not.toMatch(/\\\.test\\\.ts\$/);
    expect(config).not.toMatch(/\\\.spec\\\.ts\$/);
    expect(config).not.toMatch(/regexTarget\s*=\s*["']line["']/);

    const blocks = config.split(/\[\[allowlists\]\]/).slice(1);
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const block of blocks) {
      expect(block, "every allowlist must restrict targetRules").toMatch(/targetRules\s*=\s*\[/);
      expect(block, "every allowlist must target only the extracted secret").toMatch(
        /regexTarget\s*=\s*["']secret["']/,
      );
      expect(block, "every allowlist must declare anchored regexes").toMatch(/regexes\s*=\s*\[/);
      if (/paths\s*=\s*\[/.test(block)) {
        expect(block, "path-scoped allowlists must require condition = AND").toMatch(
          /condition\s*=\s*["']AND["']/,
        );
      }
      const regexBlock = block.match(/regexes\s*=\s*\[([\s\S]*?)\n\]/)?.[1] ?? "";
      const patterns = [...regexBlock.matchAll(/'''([^']+)'''/g)].map((match) => match[1]!);
      expect(patterns.length).toBeGreaterThan(0);
      for (const pattern of patterns) {
        expect(pattern.startsWith("^"), `allowlist regex must start with ^: ${pattern}`).toBe(true);
        expect(pattern.endsWith("$"), `allowlist regex must end with $: ${pattern}`).toBe(true);
      }
      // Rule `jwt` must never share a block with generic-api-key fixtures.
      const rules = [
        ...(block.match(/targetRules\s*=\s*\[([^\]]+)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g),
      ].map((match) => match[1]!);
      if (rules.includes("jwt")) {
        expect(rules).toEqual(["jwt"]);
        expect(patterns).toEqual([
          String.raw`^eyJhbGciOiJIUzI1NiJ9\.eyJzdWIiOiIxMjM0NTY3ODkwIn0\.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c$`,
        ]);
      }
    }

    // Verify none of the four synthetic JWT exploit vectors match any allowlist entry.
    const jwtHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    );
    const makeJwt = (sub: string, sig: string) =>
      `${jwtHeader}.${Buffer.from(JSON.stringify({ sub, role: "service_role" })).toString("base64url")}.${sig}`;
    const vectors = [
      {
        file: "control.txt",
        secret: makeJwt("control", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v"),
      },
      {
        file: ".env.example",
        secret: makeJwt("env", "B1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U2w"),
      },
      {
        file: "turnstile-line.ts",
        secret: makeJwt("turnstile", "C1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U3x"),
      },
      {
        file: "tests/fixture-leak.test.ts",
        secret: makeJwt("tests", "D1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U4y"),
      },
    ];
    for (const vector of vectors) {
      for (const block of blocks) {
        const rules = [
          ...(block.match(/targetRules\s*=\s*\[([^\]]+)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g),
        ].map((match) => match[1]!);
        if (rules.length > 0 && !rules.includes("jwt")) continue;
        const regexBlock = block.match(/regexes\s*=\s*\[([\s\S]*?)\n\]/)?.[1] ?? "";
        const patterns = [...regexBlock.matchAll(/'''([^']+)'''/g)].map(
          (match) => new RegExp(match[1]!),
        );
        expect(
          patterns.some((regex) => regex.test(vector.secret)),
          `synthetic JWT in ${vector.file} must never be allowlisted`,
        ).toBe(false);
      }
    }
  });

  it("upgrades every vulnerable minimatch 11.0.9 occurrence", () => {
    const workspace = read("pnpm-workspace.yaml");
    const lockfile = read("pnpm-lock.yaml");
    expect(workspace).toMatch(/["']?minimatch["']?:\s*["']?>=11\.0\.10/);
    expect(lockfile).not.toContain("minimatch@11.0.9");
  });

  it("pins PostgreSQL and k6 container images by verified multi-arch OCI index digest", () => {
    const pgIndexDigest = "sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32";
    const k6IndexDigest = "sha256:3ddc8b1a33a2c3d8edc6e99b6a762ae36cba08788463458f5e6a7703e14eb77d";
    const sources = [
      ".github/workflows/ci.yml",
      "scripts/test-k6.mjs",
      "scripts/run-integration-tests.mjs",
      "scripts/lib/postgres-test-harness.mjs",
      "scripts/lib/recovery-process.mjs",
      "docs/OPERATIONS.md",
    ];
    for (const source of sources) {
      const content = read(source);
      for (const match of content.matchAll(
        /(?:(?:docker\.io\/library\/postgres|postgres):17\.12-alpine|(?:docker\.io\/)?grafana\/k6:1\.3\.0)(?:@sha256:[0-9a-f]{64})?/g,
      )) {
        const expected = match[0].includes("postgres") ? pgIndexDigest : k6IndexDigest;
        expect(match[0], `${source} must pin multi-arch OCI index digest`).toMatch(
          new RegExp(`@${expected}$`),
        );
      }
    }
  });
});
