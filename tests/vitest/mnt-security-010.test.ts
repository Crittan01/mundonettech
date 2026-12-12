import { createServer } from "node:http";

import { describe, expect, it, vi } from "vitest";

import { IntegrationEnvironment } from "../../packages/db/dist/index.js";
import {
  createPinnedLookup,
  fetchWithLimit,
} from "../../packages/integrations/dist/integration-http.js";
import {
  parseAveonlineCredentials,
  parseEmailCredentials,
} from "../../packages/integrations/dist/index.js";

interface ResolvedAddress {
  readonly address: string;
  readonly family: number;
}

type Lookup = (
  hostname: string,
  options: { readonly all: true },
  callback: (error: Error | null, addresses?: readonly ResolvedAddress[]) => void,
) => void;

type LookupFactory = (options: {
  readonly allowLoopback?: boolean;
  readonly lookupImpl: (hostname: string) => Promise<readonly ResolvedAddress[]>;
}) => Lookup;

async function lookupFactory(): Promise<LookupFactory> {
  return createPinnedLookup as LookupFactory;
}

function resolve(
  lookup: Lookup,
  hostname = "rebind.example.test",
): Promise<readonly ResolvedAddress[]> {
  return new Promise((accept, reject) => {
    lookup(hostname, { all: true }, (error, addresses) =>
      error ? reject(error) : accept(addresses ?? []),
    );
  });
}

function encoded(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function resend(apiUrl: string): Uint8Array {
  return encoded({
    apiKey: "re_test_1234567890abcdef",
    fromEmail: "ventas@example.test",
    fromName: "Ventas",
    replyTo: null,
    svixSecret: `whsec_${Buffer.alloc(32, 4).toString("base64")}`,
    unsubscribeSecret: Buffer.alloc(32, 8).toString("base64"),
    apiUrl,
  });
}

function aveonline(apiUrl: string): Uint8Array {
  return encoded({
    username: "integration-user",
    password: "integration-password",
    companyId: "6077",
    companyCode: "company-code",
    companyDocument: "9010000001",
    originLegalName: "Integración logística",
    originEmail: "logistica@example.test",
    agentId: "2600",
    carrierId: "29",
    authUrl: apiUrl,
    labelsUrl: apiUrl,
    lookupUrl: `${apiUrl}?request={requestKey}`,
  });
}

describe("MNT-SEC-010 DNS/rebinding exploit", () => {
  it("rejects a hostname that resolves to loopback before the connection", async () => {
    const createPinnedLookup = await lookupFactory();
    const lookupImpl = vi.fn(async () => [{ address: "127.0.0.1", family: 4 }]);
    const lookup = createPinnedLookup({ lookupImpl });

    await expect(resolve(lookup)).rejects.toMatchObject({ code: "UNSAFE_ADDRESS" });
    expect(lookupImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    "10.0.0.8",
    "169.254.169.254",
    "192.88.99.1",
    "192.168.1.4",
    "::1",
    "fd00::1",
    "fe80::1",
    "fec0::1",
    "::ffff:127.0.0.1",
    "::ffff:0:127.0.0.1",
    "::ffff:0:169.254.169.254",
    "64:ff9b::7f00:1",
    "2001:db8::1",
    "5f00::1",
  ])("rejects private, special, mapped and NAT64 address %s", async (address) => {
    const createPinnedLookup = await lookupFactory();
    const lookup = createPinnedLookup({
      lookupImpl: async () => [{ address, family: address.includes(":") ? 6 : 4 }],
    });
    await expect(resolve(lookup)).rejects.toMatchObject({ code: "UNSAFE_ADDRESS" });
  });

  it("blocks the real fetch transport before opening a socket to a private address", async () => {
    await expect(
      fetchWithLimit({
        url: "http://rebind.example.test:54426/metadata",
        init: {},
        fetchImpl: fetch,
        timeoutMs: 1_000,
        lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
      }),
    ).rejects.toMatchObject({
      name: "IntegrationTransportError",
      code: "UNSAFE_ADDRESS",
    });
  });

  it("rejects every result when any resolved address is private", async () => {
    const createPinnedLookup = await lookupFactory();
    const lookup = createPinnedLookup({
      lookupImpl: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ],
    });
    await expect(resolve(lookup)).rejects.toMatchObject({ code: "UNSAFE_ADDRESS" });
  });

  it("revalidates a second resolution that changes from public to private", async () => {
    const createPinnedLookup = await lookupFactory();
    let resolution = 0;
    const lookup = createPinnedLookup({
      lookupImpl: async () => {
        resolution += 1;
        return resolution === 1
          ? [{ address: "93.184.216.34", family: 4 }]
          : [{ address: "127.0.0.1", family: 4 }];
      },
    });

    await expect(resolve(lookup)).resolves.toEqual([{ address: "93.184.216.34", family: 4 }]);
    await expect(resolve(lookup)).rejects.toMatchObject({ code: "UNSAFE_ADDRESS" });
    expect(resolution).toBe(2);
  });

  it("passes a pinning dispatcher to the real fetch and always forbids redirects", async () => {
    let requestInit: (RequestInit & { dispatcher?: { close(): Promise<void> } }) | undefined;
    await fetchWithLimit({
      url: "https://provider.example.test/resource",
      init: {},
      fetchImpl: async (_input, init) => {
        requestInit = init;
        return new Response("ok", { status: 200 });
      },
      timeoutMs: 1_000,
      ...{
        lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
      },
    });

    expect(requestInit?.redirect).toBe("error");
    expect(requestInit?.dispatcher, "fetch has no DNS-pinning dispatcher").toBeDefined();
  });

  it("allows loopback only for explicit loopback hosts when enabled for LOCAL fixtures", async () => {
    const createPinnedLookup = await lookupFactory();
    const addresses = [
      { address: "::1", family: 6 },
      { address: "127.0.0.1", family: 4 },
    ];
    const allowed = createPinnedLookup({
      allowLoopback: true,
      lookupImpl: async () => addresses,
    });
    await expect(resolve(allowed, "localhost")).resolves.toEqual(addresses);
    await expect(resolve(allowed, "rebind.example.test")).rejects.toMatchObject({
      code: "UNSAFE_ADDRESS",
    });

    const denied = createPinnedLookup({ lookupImpl: async () => addresses });
    await expect(resolve(denied, "localhost")).rejects.toMatchObject({ code: "UNSAFE_ADDRESS" });
  });

  it("rejects a real redirect response without accessing its metadata destination", async () => {
    const requests: string[] = [];
    const server = createServer((request, response) => {
      const path = request.url ?? "/";
      requests.push(path);
      if (path === "/redirect") {
        response.writeHead(302, { location: "http://127.0.0.1:54426/metadata" });
      } else {
        response.writeHead(404);
      }
      response.end();
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(54427, "127.0.0.1", resolve);
    });
    try {
      await expect(
        fetchWithLimit({
          url: "http://localhost:54427/redirect",
          init: {},
          fetchImpl: fetch,
          timeoutMs: 1_000,
          allowLoopback: true,
        }),
      ).rejects.toMatchObject({ code: "NETWORK_UNCERTAIN" });
      expect(requests).toEqual(["/redirect"]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("fails closed under concurrent hostile resolutions without invoking the provider", async () => {
    const createPinnedLookup = await lookupFactory();
    const lookup = createPinnedLookup({
      lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    const attempts = Array.from({ length: 12 }, () => resolve(lookup));
    const results = await Promise.allSettled(attempts);
    expect(results.every((result) => result.status === "rejected")).toBe(true);
  });
});

describe("MNT-SEC-010 official endpoint allowlists", () => {
  it.each([IntegrationEnvironment.STG, IntegrationEnvironment.PRD])(
    "rejects a custom Resend host, non-standard port, or query string in %s",
    (environment) => {
      for (const apiUrl of [
        "https://attacker.example.test/emails",
        "https://api.resend.com:8443/emails",
        "https://api.resend.com/emails?redirect=1",
      ]) {
        expect(() => parseEmailCredentials(resend(apiUrl), environment)).toThrow(
          expect.objectContaining({ code: "INVALID_CREDENTIAL" }),
        );
      }
    },
  );

  it.each([IntegrationEnvironment.STG, IntegrationEnvironment.PRD])(
    "rejects a custom Aveonline host, non-standard port, or auth/label query string in %s",
    (environment) => {
      for (const apiUrl of [
        "https://attacker.example.test/api",
        "https://app.aveonline.co:8443/api",
        "https://app.aveonline.co/api?debug=1",
      ]) {
        expect(() => parseAveonlineCredentials(aveonline(apiUrl), environment)).toThrow(
          expect.objectContaining({ code: "INVALID_CREDENTIAL" }),
        );
      }
    },
  );
});
