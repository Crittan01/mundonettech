import { randomBytes } from "node:crypto";

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  captureCanonicalStockSnapshot,
  restoreCanonicalStockWithKardex,
  type CanonicalStockSnapshot,
} from "./canonical-state";

interface PatchedBrowserState {
  readonly originalNewContext: Browser["newContext"];
  refCount: number;
}

const patchedBrowsers = new WeakMap<Browser, PatchedBrowserState>();

export function createUniqueColombianIdentity(): {
  readonly phone: string;
  readonly documentNumber: string;
} {
  const bytes = randomBytes(8);
  const phoneSuffix = String(bytes.readUInt32BE(0) % 10_000_000).padStart(7, "0");
  const documentSuffix = String(bytes.readUInt32BE(4) % 100_000_000).padStart(8, "0");
  return {
    phone: `315${phoneSuffix}`,
    documentNumber: `10${documentSuffix}`,
  };
}

export function createUniqueValidImei(): string {
  const suffix = String(randomBytes(6).readUIntBE(0, 6) % 1_000_000_000_000).padStart(12, "0");
  const base14 = `35${suffix}`;
  let sum = 0;
  for (let index = 0; index < base14.length; index += 1) {
    let digit = Number(base14[index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${base14}${checkDigit}`;
}

export async function clearCheckoutRateLimits(): Promise<void> {
  const db = createDatabaseClient({
    databaseUrl:
      process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres",
    maxConnections: 1,
  });
  try {
    await db.operationRateLimit.deleteMany({});
  } finally {
    await db.$disconnect();
  }
}

export async function installCheckoutTurnstileRoute(
  target: Page | BrowserContext,
  options: { readonly tokenPrefix?: string; readonly emitToken?: boolean } = {},
): Promise<void> {
  const emitToken = options.emitToken !== false;
  const tokenPrefix = options.tokenPrefix ?? "e2e_";
  await target.route("https://challenges.cloudflare.com/**", async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: `(() => {
        const widgets = new Map();
        let sequence = 0;
        window.turnstile = {
          render(_element, options) {
            const id = 'e2e-turnstile-' + (++sequence);
            widgets.set(id, options);
            if (${JSON.stringify(emitToken)}) {
              options.callback(${JSON.stringify(tokenPrefix)} + options.action);
            }
            return id;
          },
          reset(id) {
            const options = widgets.get(id);
            if (options && ${JSON.stringify(emitToken)}) {
              options.callback(${JSON.stringify(tokenPrefix)} + options.action);
            }
          },
          remove(id) {
            widgets.delete(id);
          },
        };
      })();`,
    });
  });
}

function retainTurnstileBrowserPatch(browser: Browser): void {
  const existing = patchedBrowsers.get(browser);
  if (existing) {
    existing.refCount += 1;
    return;
  }
  const originalNewContext = browser.newContext.bind(browser);
  const rawOriginal = browser.newContext;
  patchedBrowsers.set(browser, { originalNewContext: rawOriginal, refCount: 1 });
  browser.newContext = (async (...args: Parameters<Browser["newContext"]>) => {
    const created = await originalNewContext(...args);
    await installCheckoutTurnstileRoute(created);
    return created;
  }) as Browser["newContext"];
}

function releaseTurnstileBrowserPatch(browser: Browser): void {
  const existing = patchedBrowsers.get(browser);
  if (!existing) return;
  existing.refCount -= 1;
  if (existing.refCount <= 0) {
    browser.newContext = existing.originalNewContext;
    patchedBrowsers.delete(browser);
  }
}

export function registerCheckoutTurnstileHooks(): void {
  let canonicalSonySnapshot: CanonicalStockSnapshot | null = null;
  let patchedBrowser: Browser | null = null;

  test.beforeAll(async () => {
    const db = createDatabaseClient({
      databaseUrl:
        process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres",
      maxConnections: 1,
    });
    try {
      canonicalSonySnapshot = await captureCanonicalStockSnapshot(
        db,
        "SONY-WH1000XM5-BLACK",
        "MAIN",
      );
    } finally {
      await db.$disconnect();
    }
  });

  test.beforeEach(async ({ browser, context }) => {
    await clearCheckoutRateLimits();
    await installCheckoutTurnstileRoute(context);
    if (!patchedBrowser) {
      patchedBrowser = browser;
      retainTurnstileBrowserPatch(browser);
    }
  });

  test.afterAll(async () => {
    if (patchedBrowser) {
      releaseTurnstileBrowserPatch(patchedBrowser);
      patchedBrowser = null;
    }
    if (canonicalSonySnapshot) {
      const db = createDatabaseClient({
        databaseUrl:
          process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres",
        maxConnections: 1,
      });
      try {
        await restoreCanonicalStockWithKardex(db, canonicalSonySnapshot);
      } finally {
        await db.$disconnect();
      }
      canonicalSonySnapshot = null;
    }
  });
}

export async function passCheckoutTurnstile(page: Page): Promise<void> {
  await expect(page.locator('input[name="turnstileToken"]')).toHaveValue(/^e2e_/);
}
