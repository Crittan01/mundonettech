import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };

async function authenticateAdminForHost(
  page: Page,
  host: "127.0.0.1" | "localhost",
  profile: { authUserId: string; email: string },
  aal: "aal1" | "aal2" = "aal2",
) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal,
    hasVerifiedFactor: true,
    mfaAgeSeconds: 20,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: profile.authUserId,
    secret: Buffer.from(secret, "base64"),
    idleSeconds: 1800,
    absoluteSeconds: 43_200,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: "__Host-admin_activity",
    value: activity,
    domain: host,
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    sourceScheme: "Secure",
  });
  await cdp.detach();
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: encodeSupabaseFixtureCookie(session),
      url: `http://${host}:4110/`,
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      url: `http://${host}:4110/`,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

async function expectAccessibleAndNoOverflow(page: Page, label: string) {
  const report = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(report.violations, `${label} axe violations`).toEqual([]);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${label} horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  const created = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p1-admin-${runSuffix}@example.test`,
      displayName: "Admin P1",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = {
    id: created.id,
    authUserId: created.authUserId,
    email: created.email,
  };
});

test.afterAll(async () => {
  if (!db) return;
  await db.$disconnect();
});

test("P1 auth routes enforce POST method, zero hydration errors, and admin access works on both 127.0.0.1 and localhost", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /hydration|instant-shell-url-data/i.test(msg.text())) {
      consoleErrors.push(msg.text());
    }
  });

  for (const route of [
    "/admin/login",
    "/admin/login?reason=timeout",
    "/admin/invitacion?email=test@example.test",
    "/ingresar?reason=security",
    "/registro?next=%2Fmi-cuenta",
    "/verificar-correo",
  ]) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), route).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
  }

  // Regression guard: Turnstile token must survive controlled input re-renders in React 19
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `window.turnstile = {
        render(_el, opts) {
          if (opts && typeof opts.callback === "function") opts.callback("XXXX.DUMMY.TOKEN.XXXX");
          return "widget-test-1";
        },
        reset() {},
        remove() {},
      };`,
    });
  });
  await page.goto("/admin/login", { waitUntil: "load" });
  const adminForm = page.locator("form").first();
  await expect(adminForm).toHaveAttribute("method", "post");
  const emailInput = page.getByLabel("Correo corporativo");
  await expect(emailInput).toBeVisible();
  const turnstileInput = adminForm.locator('input[name="turnstileToken"]');
  await expect(turnstileInput).toHaveValue("XXXX.DUMMY.TOKEN.XXXX");
  await emailInput.fill("admin-regression@example.test");
  await page.getByLabel("Contraseña").fill("SecretPass123!");
  await expect(turnstileInput).toHaveValue("XXXX.DUMMY.TOKEN.XXXX");
  await page.unroute("https://challenges.cloudflare.com/turnstile/v0/api.js*");

  await page.goto("/ingresar", { waitUntil: "domcontentloaded" });
  await expect(page.locator("form").first()).toHaveAttribute("method", "post");

  for (const host of ["127.0.0.1", "localhost"] as const) {
    await authenticateAdminForHost(page, host, adminProfile, "aal2");
    const response = await page.goto(`http://${host}:4110/admin`, {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status(), `Admin home on ${host}`).toBe(200);
    await expect(page.locator("#admin-content")).toBeVisible();
    await expect(page.getByTestId("cookie-consent-banner")).toHaveCount(0);
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("P1 global chrome: announcement bar, mega-menu, Cmd+K live search, mobile accordion, focused checkout and widths", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // Dismissible announcement bar
  const announcement = page.getByRole("region", { name: "Anuncio de la tienda" });
  await expect(announcement).toBeVisible();
  await announcement.getByRole("button", { name: "Cerrar anuncio" }).click();
  await expect(announcement).toHaveCount(0);

  // Mega-menu with live PG categories and brands + axe accessibility check while open
  await page.getByRole("button", { name: "Abrir menú de categorías y marcas" }).click();
  const megaMenu = page.getByRole("region", { name: "Categorías y marcas del catálogo" });
  await expect(megaMenu).toBeVisible();
  await expect(megaMenu.getByText("Categorías activas")).toBeVisible();
  await expect(megaMenu.getByText("Marcas oficiales")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Desktop 1440px Mega-menu open");
  await page.keyboard.press("Escape");
  await expect(megaMenu).toHaveCount(0);

  // Cmd+K quick search with live PG results, COP price, keyboard ArrowDown & axe check
  await page.keyboard.press("Control+k");
  const searchDialog = page.getByRole("dialog", { name: "Búsqueda rápida de productos" });
  await expect(searchDialog).toBeVisible();
  const searchBox = searchDialog.getByRole("combobox", { name: "Buscar en el catálogo" });
  await searchBox.fill("Sony");
  const firstOption = searchDialog.getByRole("option").first();
  await expect(firstOption).toBeVisible({ timeout: 10_000 });
  await expect(firstOption).toContainText("$");
  await searchBox.press("ArrowDown");
  await expectAccessibleAndNoOverflow(page, "Desktop 1440px Cmd+K open");
  await page.keyboard.press("Escape");
  await expect(searchDialog).toHaveCount(0);

  // Direct /rastrear route works
  await page.goto("/rastrear", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: "Rastrea tu pedido" })).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Desktop 1440px /rastrear");

  // Focused checkout shell has NO main nav and NO announcement bar
  await page.goto("/checkout", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("navigation", { name: "Navegación principal" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Anuncio de la tienda" })).toHaveCount(0);
  await expectAccessibleAndNoOverflow(page, "Desktop 1440px /checkout");

  // Mobile 375px drawer with category accordion and zero overflow
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expectAccessibleAndNoOverflow(page, "Mobile 375px /");
  await page.getByRole("button", { name: "Abrir menú de tienda" }).click();
  const accordionTrigger = page.getByRole("button", { name: /Explorar categorías/ });
  await expect(accordionTrigger).toBeVisible();
  await accordionTrigger.click();
  await expect(accordionTrigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
});

test("P1 Ley 1581 cookies: strict FunnelMetrics gate, PG audit persistence, Footer/legal triggers and version re-consent", async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  const funnelRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/metrics/funnel")) {
      funnelRequests.push(request.url());
    }
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // Banner appears on first visit and analytics is strictly gated OFF before acceptance
  const banner = page.getByTestId("cookie-consent-banner");
  await expect(banner).toBeVisible();
  await page.waitForTimeout(2_300);
  expect(funnelRequests).toHaveLength(0);

  // Choose "Solo necesarias" -> banner closes, funnel still gated OFF, cookie stamped with version
  await banner.getByRole("button", { name: "Solo necesarias" }).click();
  await expect(banner).toHaveCount(0);
  await page.goto("/productos", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2_300);
  expect(funnelRequests).toHaveLength(0);

  // Open from Footer "Configurar cookies", verify marketing gate default OFF, enable Analytics + Marketing and save
  expect(await page.evaluate(() => document.documentElement.dataset.marketingConsent)).toBe("0");
  await page.getByRole("button", { name: "Configurar cookies" }).click();
  const modal = page.getByRole("dialog", { name: "Configura tus preferencias de cookies" });
  await expect(modal).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Desktop 1440px Cookie preferences modal");
  await modal.getByLabel("Analíticas").check();
  await modal.getByLabel("Marketing").check();

  const [auditResponse] = await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes("/api/consent/cookies") && res.request().method() === "POST",
    ),
    modal.getByRole("button", { name: "Guardar preferencias" }).click(),
  ]);
  expect(auditResponse.status()).toBe(202);
  await expect(modal).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.dataset.marketingConsent)).toBe("1");

  // Verify PostgreSQL audit row exists with 0-PII (customerId null, anonymousSubjectHash set)
  const anonConsentCount = await db.consent.count({
    where: {
      customerId: null,
      anonymousSubjectHash: { not: null },
      purpose: "ANALYTICS",
      status: "GRANTED",
    },
  });
  expect(anonConsentCount).toBeGreaterThanOrEqual(1);

  // Verify FunnelMetrics now fires on navigation
  await page.goto("/legal/cookies", { waitUntil: "domcontentloaded" });
  await expect.poll(() => funnelRequests.length, { timeout: 6_000 }).toBeGreaterThanOrEqual(1);

  // Verify /legal/cookies also exposes the reusable "Configurar cookies" trigger
  await expect(
    page.locator("article").getByRole("button", { name: "Configurar cookies" }),
  ).toBeVisible();

  // Bump privacyPolicyVersion from Admin -> triggers automatic re-consent on storefront (with guaranteed cleanup)
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  try {
    await authenticateAdminForHost(adminPage, "127.0.0.1", adminProfile, "aal2");
    await adminPage.goto("http://127.0.0.1:4110/admin/configuracion", {
      waitUntil: "domcontentloaded",
    });
    await expect(adminPage.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
    await adminPage.getByRole("tab", { name: "Identidad Legal y Correos" }).click();
    const versionInput = adminPage.locator("#settings-privacy-version");
    await expect(versionInput).toBeVisible();
    await versionInput.fill("1.2.0");
    await adminPage.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(adminPage.getByRole("status")).toContainText("Configuración");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("cookie-consent-banner")).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.dataset.marketingConsent)).toBe("0");

    // Restore baseline version via Admin UI so subsequent tests observe default privacyPolicyVersion
    await versionInput.fill("1.1.0");
    await adminPage.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(adminPage.getByRole("status")).toContainText("Configuración");
  } finally {
    await db.storeSettings
      .updateMany({ where: { key: "default" }, data: { privacyPolicyVersion: "1.1.0" } })
      .catch(() => undefined);
    await adminContext.close();
  }
});
