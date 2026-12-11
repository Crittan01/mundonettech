import { createHmac } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { verifyReleaseAlertChannel } from "../../scripts/lib/security-alert-release.mjs";
import { standaloneTestEnvironment } from "../../scripts/lib/standalone-runtime.mjs";

const secret = Buffer.alloc(32);
for (let index = 0; index < secret.length; index += 1) secret[index] = index * 7 + 3;

describe("MNT-SEC-008 release channel probe", () => {
  it("clears real alert credentials from generic standalone test environments", () => {
    vi.stubEnv("SECURITY_ALERT_WEBHOOK_URL", "https://alerts.example.test/on-call");
    vi.stubEnv("SECURITY_ALERT_WEBHOOK_SECRET", secret.toString("base64"));
    try {
      const environment = standaloneTestEnvironment({
        databaseUrl: "postgresql://postgres:postgres@127.0.0.1:54428/test_db",
        authOrigin: "http://127.0.0.1:54429",
        port: 4110,
      });
      expect(environment.SECURITY_ALERT_WEBHOOK_URL).toBe("");
      expect(environment.SECURITY_ALERT_WEBHOOK_SECRET).toBe("");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("delivers a signed, redacted CHANNEL_PROBE through the real dispatcher", async () => {
    const fetchImplementation = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const body = String(init?.body);
      const timestamp = new Headers(init?.headers).get("x-security-alert-timestamp");
      const supplied = new Headers(init?.headers).get("x-security-alert-signature");
      const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
      expect(supplied).toBe(`sha256=${expected}`);
      const payload = JSON.parse(body) as Record<string, unknown>;
      expect(payload.rule).toBe("CHANNEL_PROBE");
      expect(payload.environment).toBe("PRD");
      expect(payload.alertId).toMatch(/^[a-f0-9]{64}$/);
      expect(body).not.toContain(secret.toString("base64"));
      expect(body).not.toContain("email");
      expect(body).not.toContain("ipHash");
      return new Response(null, { status: 204 });
    });

    const checks = await verifyReleaseAlertChannel(
      {
        RELEASE_ENVIRONMENT: "PRD",
        SECURITY_ALERT_WEBHOOK_URL: "https://alerts.example.test/on-call",
        SECURITY_ALERT_WEBHOOK_SECRET: secret.toString("base64"),
      },
      fetchImplementation as typeof fetch,
    );
    expect(checks).toEqual([{ name: "release.alertChannelDelivery", passed: true }]);
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it("fails closed without leaking channel details when the endpoint rejects the probe", async () => {
    const fetchImplementation = vi.fn(
      async () =>
        new Response("private receiver error", {
          status: 500,
        }),
    );
    const checks = await verifyReleaseAlertChannel(
      {
        RELEASE_ENVIRONMENT: "STG",
        SECURITY_ALERT_WEBHOOK_URL: "https://alerts.example.test/on-call",
        SECURITY_ALERT_WEBHOOK_SECRET: secret.toString("base64"),
      },
      fetchImplementation as typeof fetch,
    );
    expect(checks).toEqual([{ name: "release.alertChannelDelivery", passed: false }]);
  });
});
