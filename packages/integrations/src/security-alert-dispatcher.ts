import { createHmac } from "node:crypto";

import { parseSecurityAlertMessage } from "@mundonettech/db";

import { fetchWithLimit, IntegrationTransportError } from "./integration-http.js";
import { publicHttpsUrl } from "./integration-utils.js";

export class SecurityAlertDispatchError extends Error {
  constructor(readonly code: "NOT_CONFIGURED" | "REJECTED" | "NETWORK_UNCERTAIN") {
    super("The security alert channel did not accept the delivery.");
    this.name = "SecurityAlertDispatchError";
  }
}

export interface SecurityAlertDispatcherOptions {
  readonly url: string;
  readonly secret: Uint8Array;
  readonly allowLoopback?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export function validateSecurityAlertChannelUrl(
  url: string,
  options: { readonly allowLoopback?: boolean } = {},
): string {
  const validated = publicHttpsUrl(url, "securityAlertUrl", {
    allowLoopback: options.allowLoopback === true,
  });
  if (new URL(validated).search) {
    throw new TypeError("securityAlertUrl must not contain query parameters.");
  }
  return validated;
}

export class SecurityAlertDispatcher {
  private readonly url: string;
  private readonly secret: Uint8Array;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly allowLoopback: boolean;

  constructor(options: SecurityAlertDispatcherOptions) {
    this.url = validateSecurityAlertChannelUrl(options.url, {
      allowLoopback: options.allowLoopback === true,
    });
    if (options.secret.length !== 32) {
      throw new TypeError("securityAlertSecret must contain exactly 32 bytes.");
    }
    this.secret = Uint8Array.from(options.secret);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.allowLoopback = options.allowLoopback === true;
  }

  async send(input: unknown): Promise<void> {
    const alert = parseSecurityAlertMessage(input);
    const body = JSON.stringify({
      schemaVersion: "security-alert.v1",
      ...alert,
      runbook: "RUNBOOK_SECURITY_INCIDENT",
      text: `[${alert.severity}] ${alert.rule}: ${alert.count}`,
    });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac("sha256", this.secret)
      .update(`${timestamp}.${body}`, "utf8")
      .digest("hex");
    try {
      const response = await fetchWithLimit({
        url: this.url,
        init: {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": alert.alertId,
            "x-security-alert-id": alert.alertId,
            "x-security-alert-timestamp": timestamp,
            "x-security-alert-signature": `sha256=${signature}`,
          },
          body,
        },
        fetchImpl: this.fetchImpl,
        timeoutMs: this.timeoutMs,
        maximumBytes: 1_024,
        allowLoopback: this.allowLoopback,
      });
      if (response.status < 200 || response.status >= 300) {
        throw new SecurityAlertDispatchError("REJECTED");
      }
    } catch (error) {
      if (error instanceof SecurityAlertDispatchError) throw error;
      if (error instanceof IntegrationTransportError) {
        throw new SecurityAlertDispatchError("NETWORK_UNCERTAIN");
      }
      throw error;
    }
  }
}
