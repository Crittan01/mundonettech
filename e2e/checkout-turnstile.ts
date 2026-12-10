import { expect, test, type Page } from "@playwright/test";
import { createDatabaseClient } from "../packages/db/dist/index.js";

test.beforeEach(async ({ page }) => {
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
            options.callback('e2e_' + options.action);
            return id;
          },
          reset(id) {
            const options = widgets.get(id);
            if (options) options.callback('e2e_' + options.action);
          },
          remove(id) {
            widgets.delete(id);
          },
        };
      })();`,
    });
  });
});

export async function passCheckoutTurnstile(page: Page): Promise<void> {
  await expect(page.locator('input[name="turnstileToken"]')).not.toHaveValue("");
}
