import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../packages/db/dist/index.js";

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
  page: Page,
  options: { readonly tokenPrefix?: string; readonly emitToken?: boolean } = {},
): Promise<void> {
  const emitToken = options.emitToken !== false;
  const tokenPrefix = options.tokenPrefix ?? "e2e_";
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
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

export function registerCheckoutTurnstileHooks(): void {
  test.beforeEach(async ({ page }) => {
    await clearCheckoutRateLimits();
    await installCheckoutTurnstileRoute(page);
  });
}

export async function passCheckoutTurnstile(page: Page): Promise<void> {
  await expect(page.locator('input[name="turnstileToken"]')).not.toHaveValue("");
}
