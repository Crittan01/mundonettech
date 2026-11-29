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

const loopbackHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function hasLoopbackOrUnsetSiteUrl(): boolean {
  const configured = process.env.SITE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return true;
  try {
    const parsed = new URL(configured);
    return loopbackHosts.has(parsed.hostname);
  } catch {
    return false;
  }
}

function isLocalTurnstileEnvironment(): boolean {
  if (process.env.VERCEL === "1") return false;
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (vercelEnv && vercelEnv !== "development") return false;

  const environment = process.env.INTEGRATION_ENVIRONMENT?.trim().toUpperCase();
  if (environment) {
    if (environment !== "LOCAL") return false;
    return hasLoopbackOrUnsetSiteUrl();
  }
  if (process.env.NODE_ENV === "production") return false;
  return hasLoopbackOrUnsetSiteUrl();
}

function testVerificationEndpoint(): string | undefined {
  const value = process.env.TURNSTILE_VERIFY_ENDPOINT?.trim();
  if (!value) return undefined;
  if (!isLocalTurnstileEnvironment()) {
    throw new Error("TURNSTILE_VERIFY_ENDPOINT is only permitted in LOCAL environments.");
  }
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !loopbackHosts.has(url.hostname) ||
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
    const expectedHostname: string | readonly string[] =
      options.expectedHostname ??
      (isLocal
        ? !configuredHostname ||
          configuredHostname === "127.0.0.1" ||
          configuredHostname === "localhost"
          ? ["localhost", "127.0.0.1"]
          : configuredHostname
        : configuredHostname || storeConfig.domain);
    const endpoint = options.endpoint ?? testVerificationEndpoint();
    await verifyTurnstile(token, {
      ...options,
      expectedHostname,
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
