import "server-only";

import { storeConfig } from "@mundonettech/config/store";
import { verifyTurnstile } from "@mundonettech/core";

import { getTurnstileKeys } from "@/lib/env";

interface TurnstileVerificationOptions {
  expectedAction: string;
  expectedHostname?: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
}

function isLocalTurnstileEnvironment(): boolean {
  const environment = process.env.INTEGRATION_ENVIRONMENT?.trim().toUpperCase();
  if (environment === "STG" || environment === "PRD") return false;
  if (environment === "LOCAL") return true;
  return process.env.NODE_ENV !== "production";
}

function testVerificationEndpoint(): string | undefined {
  const value = process.env.TURNSTILE_VERIFY_ENDPOINT?.trim();
  if (!value) return undefined;
  const environment = process.env.INTEGRATION_ENVIRONMENT?.trim().toUpperCase();
  if (process.env.NODE_ENV === "production" && environment !== "LOCAL") {
    throw new Error("TURNSTILE_VERIFY_ENDPOINT is only permitted in LOCAL environments.");
  }
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("TURNSTILE_VERIFY_ENDPOINT is restricted to a loopback URL.");
  }
  return url.toString();
}

export async function verifyTurnstileToken(
  token: string,
  options: TurnstileVerificationOptions,
): Promise<void> {
  try {
    const isLocal = isLocalTurnstileEnvironment();
    const configuredHostname = process.env.TURNSTILE_EXPECTED_HOSTNAME?.trim();
    const expectedHostname =
      options.expectedHostname ??
      (configuredHostname || (isLocal ? undefined : storeConfig.domain));
    const endpoint = options.endpoint ?? testVerificationEndpoint();
    await verifyTurnstile(token, {
      ...options,
      ...(expectedHostname ? { expectedHostname } : {}),
      ...(endpoint ? { endpoint } : {}),
      ...(isLocal ? { allowTestingKeyWithoutAction: true } : {}),
      secretKey: getTurnstileKeys().secretKey,
    });
  } catch {
    throw new Error(
      "La validación de seguridad no es válida o no está disponible. Inténtalo de nuevo.",
    );
  }
}
