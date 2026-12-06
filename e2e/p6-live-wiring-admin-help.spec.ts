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
let cmsEditorProfile: { id: string; authUserId: string; email: string };

async function authenticateAdmin(page: Page, profile: { authUserId: string; email: string }) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal2",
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
    domain: "127.0.0.1",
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
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      url: "http://127.0.0.1:4110/",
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
  const [superCreated, editorCreated] = await Promise.all([
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p6-e2e-super-${runSuffix}@example.test`,
        displayName: "Admin P6 E2E",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    }),
    db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p6-e2e-cms-${runSuffix}@example.test`,
        displayName: "Editor P6 E2E",
        role: "CMS_EDITOR",
        status: "ACTIVE",
      },
    }),
  ]);
  adminProfile = {
    id: superCreated.id,
    authUserId: superCreated.authUserId,
    email: superCreated.email,
  };
  cmsEditorProfile = {
    id: editorCreated.id,
    authUserId: editorCreated.authUserId,
    email: editorCreated.email,
  };
});

test.afterAll(async () => {
  if (db) await db.$disconnect();
});

test("P6 Live Wiring: StoreSettings updateTag propagates immediately to Storefront and legal tokens without unresolved markers", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const previousSettings = await db.storeSettings.findUnique({ where: { key: "default" } });
  const testAnnouncement = `Envío verificado P6 ${runSuffix}`;
  const testSupportEmail = `p6-${runSuffix}@mundonettech.co`;
  const testPromise = `Entrega nacional P6 en ${runSuffix}`;
  const testPrivacyVersion = "2.9.0";

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await authenticateAdmin(page, adminProfile);
    await page.goto("/admin/configuracion", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
    await expect(page.getByRole("heading", { name: "Configuración" })).toBeVisible();

    await page.getByRole("tab", { name: "Tienda, WhatsApp y Campañas" }).click();
    await page.locator("#settings-announcement-message").fill(testAnnouncement);
    await page.getByRole("tab", { name: "Identidad Legal y Correos" }).click();
    await page.locator("#settings-footer-email").fill(testSupportEmail);
    await page.locator("#settings-delivery-promise-text").fill(testPromise);
    await page.locator("#settings-privacy-version").fill(testPrivacyVersion);
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();

    await page.context().clearCookies();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(testAnnouncement)).toBeVisible();
    await expect(page.locator("footer")).toContainText(testSupportEmail);

    await page.goto("/legal/privacidad", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(`Versión ${testPrivacyVersion}`)).toBeVisible();
    const legalPrivBody = await page.locator("main").innerText();
    expect(legalPrivBody).not.toContain("{{");
    expect(legalPrivBody).not.toContain("}}");
    await expectAccessibleAndNoOverflow(page, "Legal Privacidad 1440px");

    await page.goto("/legal/envios-y-entregas", { waitUntil: "domcontentloaded" });
    await expect(page.locator("main")).toContainText(testPromise);
    const legalEnviosBody = await page.locator("main").innerText();
    expect(legalEnviosBody).not.toContain("{{");
    expect(legalEnviosBody).not.toContain("}}");

    await page.goto("/legal", { waitUntil: "domcontentloaded" });
    const legalIndexBody = await page.locator("main").innerText();
    expect(legalIndexBody).not.toContain("{{");
    expect(legalIndexBody).not.toContain("}}");
  } finally {
    if (previousSettings) {
      const prevConfig = (previousSettings.storefrontConfig ?? {}) as {
        announcementBar?: { message?: string };
        footer?: { supportEmail?: string };
        policies?: { deliveryPromiseText?: string };
      };
      try {
        await authenticateAdmin(page, adminProfile);
        await page.goto("/admin/configuracion", { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
        await page.getByRole("tab", { name: "Tienda, WhatsApp y Campañas" }).click();
        await page
          .locator("#settings-announcement-message")
          .fill(prevConfig.announcementBar?.message ?? "");
        await page.getByRole("tab", { name: "Identidad Legal y Correos" }).click();
        await page.locator("#settings-footer-email").fill(prevConfig.footer?.supportEmail ?? "");
        await page
          .locator("#settings-delivery-promise-text")
          .fill(prevConfig.policies?.deliveryPromiseText ?? "");
        await page.locator("#settings-privacy-version").fill(previousSettings.privacyPolicyVersion);
        await page.getByRole("button", { name: "Guardar configuración" }).click();
        await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
      } catch {
        await db.storeSettings
          .update({
            where: { key: "default" },
            data: {
              privacyPolicyVersion: previousSettings.privacyPolicyVersion,
              storefrontConfig: previousSettings.storefrontConfig ?? {},
            },
          })
          .catch(() => undefined);
      }
    }
  }
});

test("P6 Opt-in Live Edit (aal2) respects RBAC, has zero public cache footprint and exits cleanly via POST", async ({
  page,
}) => {
  test.setTimeout(90_000);

  // Anonymous or forged live-edit cookie never activates overlay or [data-cms-key]
  await page.setViewportSize({ width: 1440, height: 900 });
  const anonCdp = await page.context().newCDPSession(page);
  await anonCdp.send("Network.setCookie", {
    name: "__Host-mnt_live_edit",
    value: "1",
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    sourceScheme: "Secure",
  });
  await anonCdp.detach();
  await page.context().addCookies([
    {
      name: "mnt_live_edit",
      value: "1",
      url: "http://127.0.0.1:4110/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "mnt_live_edit_hint",
      value: "1",
      url: "http://127.0.0.1:4110/",
      httpOnly: false,
      sameSite: "Strict",
    },
  ]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("live-edit-bar")).toHaveCount(0);
  expect(await page.locator("[data-cms-key]").count()).toBe(0);

  // CMS_EDITOR (content:write, NO settings:write) activates opt-in Live Edit without settings:* links
  await authenticateAdmin(page, cmsEditorProfile);
  await page.goto("/admin/paginas", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("cms-privacy-version-notice")).toBeVisible();
  await expect(
    page.getByTestId("cms-privacy-version-notice").locator('a[href*="/admin/configuracion"]'),
  ).toHaveCount(0);
  await page.getByTestId("enable-live-edit-button").click();
  await page.waitForURL("**/");

  const bar = page.getByTestId("live-edit-bar");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Modo edición");
  expect(await page.locator('[data-cms-key^="settings:"]').count()).toBe(0);
  await expectAccessibleAndNoOverflow(page, "LiveEditOverlay 1440px");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "LiveEditOverlay 375px");
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByTestId("live-edit-exit-button").click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("live-edit-bar")).toHaveCount(0);
  expect(await page.locator("[data-cms-key]").count()).toBe(0);

  // SUPERADMIN (content:write + settings:write) clicks settings:announcement-bar and lands on /admin/configuracion
  await authenticateAdmin(page, adminProfile);
  await page.goto("/admin/paginas", { waitUntil: "domcontentloaded" });
  await page.getByTestId("enable-live-edit-button").click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("live-edit-bar")).toBeVisible();
  const announcementTarget = page.locator('[data-cms-key="settings:announcement-bar"]');
  await expect(announcementTarget).toBeVisible();
  await announcementTarget.click();
  await page.waitForURL("**/admin/configuracion**");
  await expect(page.locator("#settings-announcement-message")).toBeVisible();

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("live-edit-exit-button").click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("live-edit-bar")).toHaveCount(0);
});

test("P6 /admin/ayuda, Bloque B role-based training, contextual ? drawer, PG release notes and RBAC unread counters", async ({
  page,
}) => {
  test.setTimeout(120_000);

  await page.setViewportSize({ width: 1440, height: 900 });
  await authenticateAdmin(page, cmsEditorProfile);
  await page.goto("/admin/ayuda", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("heading", { name: "Centro de ayuda y novedades" })).toBeVisible();
  const sidebarBadge = page.getByTestId("admin-nav-unread-releases").first();
  const sidebarBadgeNumber = sidebarBadge.locator('[aria-hidden="true"]');
  await expect(sidebarBadge).toBeVisible();
  const initialCount = Number.parseInt((await sidebarBadgeNumber.innerText()).trim(), 10);
  expect(initialCount).toBeGreaterThanOrEqual(2);

  await expectAccessibleAndNoOverflow(page, "Admin Ayuda 1440px");

  // Non-SUPERADMIN cannot escalate via ?rol=SUPERADMIN (silently clamped, no simulation banner, no /admin/usuarios)
  await page.goto("/admin/ayuda?rol=SUPERADMIN&tab=modulos", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("help-role-simulation-banner")).toHaveCount(0);
  await expect(page.getByTestId("help-role-simulator-select")).toHaveCount(0);
  await expect(page.getByTestId("module-guide-card-mod-usuarios")).toHaveCount(0);
  await expect(page.getByTestId("module-guide-card-mod-paginas")).toBeVisible();

  // Day 1 onboarding interactive progress persists in PostgreSQL across reload
  await page.goto("/admin/ayuda?tab=dia-1", { waitUntil: "domcontentloaded" });
  const day1Guide = page.getByTestId("interactive-guide-onboarding-cms-editor");
  await expect(day1Guide).toBeVisible();
  await day1Guide.getByTestId("interactive-guide-next-onboarding-cms-editor").click();
  await expect(day1Guide).toContainText("Avance guardado en tu perfil.");
  // Jump to last step and complete guide
  const stepButtons = day1Guide.locator('ol[aria-label="Selector de pasos"] button');
  await stepButtons.last().click();
  await day1Guide.getByTestId("interactive-guide-complete-onboarding-cms-editor").click();
  await expect(day1Guide).toContainText(
    "Guía marcada como completada en tu historial de capacitación.",
  );
  await expect(day1Guide).toContainText("Completado");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("interactive-guide-onboarding-cms-editor")).toContainText(
    "Completado",
  );

  // Module detail view + feedback persistence in PostgreSQL
  await page.goto("/admin/ayuda?guia=mod-paginas", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Páginas CMS", exact: true })).toBeVisible();
  await page.getByTestId("help-feedback-yes-mod-paginas").click();
  await expect(page.getByTestId("help-feedback-yes-mod-paginas")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("help-feedback-mod-paginas")).toContainText("Gracias");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("help-feedback-yes-mod-paginas")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Release notes tab: mark one release note as read and verify persistence after reload + decremented badge
  await page.goto("/admin/ayuda?tab=novedades", { waitUntil: "domcontentloaded" });
  const firstMarkButton = page.locator('[data-testid^="mark-release-read-"]').first();
  await expect(firstMarkButton).toBeVisible();
  await firstMarkButton.click();
  await expect(sidebarBadgeNumber).toHaveText(String(initialCount - 1));
  await expect(page.getByTestId("help-tab-unread-count")).toHaveText(String(initialCount - 1));

  await page.reload({ waitUntil: "domcontentloaded" });
  const afterCountText = (
    await page
      .getByTestId("admin-nav-unread-releases")
      .first()
      .locator('[aria-hidden="true"]')
      .innerText()
  ).trim();
  expect(Number.parseInt(afterCountText, 10)).toBe(initialCount - 1);

  // Test `?` shortcut immunity inside unified search input vs outside input
  const searchInput = page.locator("#admin-help-guide-search");
  await searchInput.click();
  await page.keyboard.press("?");
  await expect(page.getByTestId("admin-contextual-help-drawer")).toHaveCount(0);

  await searchInput.blur();
  await page.locator("h1").click();
  await page.keyboard.press("?");
  const drawer = page.getByTestId("admin-contextual-help-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Centro de ayuda y novedades");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);

  // Contextual `?` drawer on /admin/paginas jumps directly to /admin/ayuda?guia=mod-paginas
  await page.goto("/admin/paginas", { waitUntil: "domcontentloaded" });
  await page.getByTestId("admin-contextual-help-trigger").click();
  await expect(page.getByTestId("admin-contextual-help-drawer")).toBeVisible();
  await page.getByTestId("drawer-open-module-guide").click();
  await page.waitForURL("**/admin/ayuda?guia=mod-paginas");
  await expect(page.getByRole("heading", { name: "Páginas CMS", exact: true })).toBeVisible();

  // Check Referencia y RBAC tab & mobile 375px layout with zero overflow
  await page.goto("/admin/ayuda?tab=referencia", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Tu rol", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Admin Ayuda 375px");

  // SUPERADMIN role simulator previews FULFILLMENT modules safely in read-only mode
  await page.setViewportSize({ width: 1440, height: 900 });
  await authenticateAdmin(page, adminProfile);
  await page.goto("/admin/ayuda?rol=FULFILLMENT&tab=modulos", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("help-role-simulation-banner")).toBeVisible();
  await expect(page.getByTestId("module-guide-card-mod-logistica")).toBeVisible();
  await expect(page.getByTestId("module-guide-card-mod-usuarios")).toHaveCount(0);
});
