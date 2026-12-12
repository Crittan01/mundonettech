import { promises as dns } from "node:dns";
import { isIP, type LookupFunction } from "node:net";

import { Agent } from "undici";

import { isLoopbackIpAddress, isNonPublicIpAddress } from "./integration-utils.js";

export class IntegrationTransportError extends Error {
  constructor(
    message: string,
    readonly code:
      "RESPONSE_TOO_LARGE" | "NETWORK_UNCERTAIN" | "UNSAFE_ADDRESS" = "NETWORK_UNCERTAIN",
  ) {
    super(message);
    this.name = "IntegrationTransportError";
  }
}

export interface LimitedHttpResponse {
  readonly status: number;
  readonly body: string;
  readonly headers: Headers;
}

export interface IntegrationLookupAddress {
  readonly address: string;
  readonly family: number;
}

export type IntegrationLookupImplementation = (
  hostname: string,
) => Promise<readonly IntegrationLookupAddress[]>;

function unsafeAddress(): IntegrationTransportError {
  return new IntegrationTransportError(
    "Provider DNS resolution did not produce only public addresses.",
    "UNSAFE_ADDRESS",
  );
}

function isExplicitLoopbackHostname(hostname: string): boolean {
  const bare = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (bare === "localhost") return true;
  return isLoopbackIpAddress(bare);
}

function assertSafeAddress(
  address: string,
  allowLoopback: boolean,
  explicitLoopbackHost: boolean,
): 4 | 6 {
  const family = isIP(address);
  if (family !== 4 && family !== 6) throw unsafeAddress();
  if (allowLoopback && explicitLoopbackHost && isLoopbackIpAddress(address)) return family;
  if (isNonPublicIpAddress(address)) throw unsafeAddress();
  return family;
}

function normalizedAddresses(
  addresses: readonly IntegrationLookupAddress[],
  allowLoopback: boolean,
  explicitLoopbackHost: boolean,
): IntegrationLookupAddress[] {
  if (addresses.length < 1 || addresses.length > 32) throw unsafeAddress();
  return addresses.map((entry) => {
    const family = assertSafeAddress(entry.address, allowLoopback, explicitLoopbackHost);
    return { address: entry.address, family };
  });
}

export function createPinnedLookup(
  options: {
    readonly allowLoopback?: boolean;
    readonly lookupImpl?: IntegrationLookupImplementation;
  } = {},
): LookupFunction {
  const allowLoopback = options.allowLoopback === true;
  const lookupImpl =
    options.lookupImpl ??
    (async (hostname: string) => await dns.lookup(hostname, { all: true, verbatim: true }));
  return (hostname, lookupOptions, callback) => {
    const explicitLoopbackHost = isExplicitLoopbackHostname(hostname);
    void lookupImpl(hostname)
      .then((addresses) => normalizedAddresses(addresses, allowLoopback, explicitLoopbackHost))
      .then((addresses) => {
        if (lookupOptions.all) {
          callback(null, addresses);
          return;
        }
        const first = addresses[0]!;
        callback(null, first.address, first.family);
      })
      .catch((error: unknown) => {
        callback(error instanceof Error ? error : unsafeAddress(), "");
      });
  };
}

export async function fetchWithLimit(options: {
  readonly url: string;
  readonly init: RequestInit;
  readonly fetchImpl: typeof fetch;
  readonly timeoutMs: number;
  readonly maximumBytes?: number;
  readonly allowLoopback?: boolean;
  readonly lookupImpl?: IntegrationLookupImplementation;
}): Promise<LimitedHttpResponse> {
  const maximumBytes = options.maximumBytes ?? 1_000_000;
  if (!Number.isInteger(maximumBytes) || maximumBytes < 1 || maximumBytes > 50_000_000) {
    throw new TypeError("maximumBytes must be an integer between 1 and 50000000.");
  }
  if (
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 100 ||
    options.timeoutMs > 60_000
  ) {
    throw new TypeError("timeoutMs must be between 100 and 60000.");
  }
  const url = new URL(options.url);
  const literalHostname = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literalHostname) !== 0) {
    assertSafeAddress(
      literalHostname,
      options.allowLoopback === true,
      isExplicitLoopbackHostname(literalHostname),
    );
  }
  const dispatcher = new Agent({
    connect: {
      lookup: createPinnedLookup({
        allowLoopback: options.allowLoopback === true,
        ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
      }),
    },
  });
  const controller = new AbortController();
  const callerSignal = options.init.signal;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await options.fetchImpl(options.url, {
      ...options.init,
      redirect: "error",
      signal: controller.signal,
      dispatcher,
    } as RequestInit & { dispatcher: Agent });
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > maximumBytes) {
      await response.body?.cancel();
      throw new IntegrationTransportError(
        "Provider response exceeds the configured resource limit.",
        "RESPONSE_TOO_LARGE",
      );
    }
    if (!response.body) return { status: response.status, body: "", headers: response.headers };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximumBytes) {
          await reader.cancel();
          throw new IntegrationTransportError(
            "Provider response exceeds the configured resource limit.",
            "RESPONSE_TOO_LARGE",
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return {
      status: response.status,
      body: new TextDecoder("utf-8", { fatal: true }).decode(merged),
      headers: response.headers,
    };
  } catch (error) {
    let cause: unknown = error;
    for (let depth = 0; depth < 6; depth += 1) {
      if (cause instanceof IntegrationTransportError) throw cause;
      if (typeof cause !== "object" || cause === null || !("cause" in cause)) break;
      cause = cause.cause;
    }
    throw new IntegrationTransportError(
      "Provider communication did not produce a deterministic response.",
    );
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", abortFromCaller);
    await dispatcher.close().catch(() => undefined);
  }
}

export function parseHttpJson(body: string): Record<string, unknown> {
  if (!body) throw new IntegrationTransportError("Provider returned an empty response.");
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      throw new Error("object required");
    return parsed as Record<string, unknown>;
  } catch {
    throw new IntegrationTransportError("Provider returned invalid JSON.");
  }
}
