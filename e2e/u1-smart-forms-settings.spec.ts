import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient, type StoreSettings } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();
const settingsTabLabels = [
  "Fiscal y Operación",
  "Logística y Pagos",
  "Identidad Legal y Correos",
  "Tienda, WhatsApp y Campañas",
] as const;

type SettingsTabLabel = (typeof settingsTabLabels)[number];

interface PersistedStorefrontConfig {
  readonly announcementBar?: { readonly message?: string };
  readonly promoBanner?: { readonly title?: string };
  readonly footer?: {
    readonly supportEmail?: string;
    readonly businessHours?: string;
    readonly socialLinks?: { readonly instagram?: string | null };
  };
  readonly policies?: { readonly deliveryPromiseText?: string };
  readonly legalIdentity?: {
    readonly city?: string;
    readonly holderName?: string | null;
    readonly taxId?: string | null;
  };
}

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: adminProfile.authUserId,
    email: adminProfile.email,
    factorId: randomUUID(),
    aal: "aal2",
    hasVerifiedFactor: true,
    mfaAgeSeconds,
  });
  const activity = createTimeoutToken({
    kind: "admin",
    subject: adminProfile.authUserId,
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

async function openSettings(page: Page, mfaAgeSeconds = 20) {
  await authenticateAdmin(page, mfaAgeSeconds);
  const response = await page.goto("/admin/configuracion", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Configuración", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
}

async function selectSettingsTab(page: Page, label: SettingsTabLabel) {
  const tab = page.getByRole("tab", { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const panelId = await tab.getAttribute("aria-controls");
  expect(panelId).toBeTruthy();
  await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
}

async function selectBogota(page: Page) {
  const city = page.locator("#settings-legal-city");
  await city.fill("bogota");
  const listbox = page.getByRole("listbox", { name: "Municipios DANE" });
  await expect(listbox).toBeVisible();
  const option = page.locator("#settings-legal-city-option-11001");
  await expect(option).toBeVisible();
  await city.press("ArrowDown");
  await city.press("Enter");
  await expect(page.locator('input[name="legalCity"]')).toHaveValue("BOGOTÁ, D.C.");
}

async function prepareValidSettingsForSubmit(page: Page, announcementMessage: string) {
  await selectSettingsTab(page, "Fiscal y Operación");
  await page.locator("#settings-uvt-value").fill("52374");
  await page.locator("#settings-threshold").fill("3500");
  await page.locator("#settings-prefix").fill("mnt");
  await page.locator("#settings-padding").fill("4");

  await selectSettingsTab(page, "Logística y Pagos");
  await page.locator("#settings-shipping").fill("12500");
  await page.locator("#settings-promise").fill("30");
  await page.locator("#settings-reservation").fill("2");
  await page.locator("#settings-reservation-unit").selectOption("hours");
  await expect(page.locator('input[name="reservationMinutes"]')).toHaveValue("120");

  await selectSettingsTab(page, "Identidad Legal y Correos");
  const holder = page.locator("#settings-legal-holder-name");
  await holder.fill("comercializadora de pruebas s.a.s.");
  await holder.blur();
  await page.locator("#settings-legal-tax-id").fill("800197268-4");
  await selectBogota(page);
  await page.locator("#settings-footer-email").fill(`u1-${runSuffix}@example.test`);
  await page.locator("#settings-legal-privacy-email").fill("privacidad@example.test");
  await page.locator("#settings-legal-b2b-email").fill("empresas@example.test");
  await page.locator("#settings-legal-orders-email").fill("pedidos@example.test");
  await page.locator("#settings-privacy-version").fill("1.9.0");
  await page.locator("#settings-delivery-promise-text").fill(`Entrega controlada U1 ${runSuffix}`);
  await page
    .locator("#settings-warranty-summary")
    .fill("Garantía legal de 12 meses para productos nuevos.");

  await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
  await page.locator("#settings-whatsapp-e164").fill("3143066212");
  await page.locator("#settings-social-instagram").fill("@usuario");
  await page.locator("#settings-social-instagram").blur();
  for (const platform of ["facebook", "youtube", "tiktok", "linkedin"] as const) {
    await page.locator(`#settings-social-${platform}`).fill("");
  }
  const sundaySwitch = page.getByRole("switch", {
    name: "Cerrado en Domingos y festivos",
    exact: true,
  });
  await sundaySwitch.click();
  await sundaySwitch.click();
  const announcementEnabled = page.locator("#settings-announcement-enabled");
  if (!(await announcementEnabled.isChecked())) await announcementEnabled.check();
  await page.locator("#settings-announcement-message").fill(announcementMessage);
  await page.locator("#settings-announcement-cta-label").fill("Explorar catálogo");
  await page.locator("#settings-announcement-cta-href").fill("/productos");
  const promoEnabled = page.locator("#settings-promo-enabled");
  if (!(await promoEnabled.isChecked())) await promoEnabled.check();
  await page.locator("#settings-promo-cms-slug").fill("");
  await page.locator("#settings-promo-title").fill(`Campaña U1 ${runSuffix}`);
  await page
    .locator("#settings-promo-body")
    .fill("Beneficio comercial controlado por la suite U1.");
  await page.locator("#settings-promo-cta-label").fill("Ver productos");
  await page.locator("#settings-promo-cta-href").fill("/productos");
}

async function restoreStoreSettings(snapshot: StoreSettings | null) {
  if (!snapshot) {
    await db.storeSettings.deleteMany({ where: { key: "default" } });
    return;
  }
  await db.storeSettings.update({
    where: { key: "default" },
    data: {
      taxRegime: snapshot.taxRegime,
      annualRevenueAlertUvt: snapshot.annualRevenueAlertUvt,
      currency: snapshot.currency,
      timeZone: snapshot.timeZone,
      orderNumberPrefix: snapshot.orderNumberPrefix,
      orderNumberPadding: snapshot.orderNumberPadding,
      uvtValueCents: snapshot.uvtValueCents,
      uvtYear: snapshot.uvtYear,
      standardShippingCents: snapshot.standardShippingCents,
      deliveryPromiseDays: snapshot.deliveryPromiseDays,
      reservationMinutes: snapshot.reservationMinutes,
      clickAndCollectEnabled: snapshot.clickAndCollectEnabled,
      localDeliveryEnabled: snapshot.localDeliveryEnabled,
      codEnabled: snapshot.codEnabled,
      whatsappE164: snapshot.whatsappE164,
      privacyPolicyVersion: snapshot.privacyPolicyVersion,
      storefrontConfig: snapshot.storefrontConfig ?? {},
      updatedByAdminUserId: snapshot.updatedByAdminUserId,
      createdAt: snapshot.createdAt,
      updatedAt: snapshot.updatedAt,
    },
  });
}

async function restoreStoreSettingsWithCacheInvalidation(
  page: Page,
  snapshot: StoreSettings | null,
) {
  try {
    await restoreStoreSettings(snapshot);
    await openSettings(page);
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
  } catch {
    // Fallback below ensures database restoration even if UI save fails.
  } finally {
    await restoreStoreSettings(snapshot);
  }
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
      email: `u1-e2e-super-${runSuffix}@example.test`,
      displayName: "Admin U1 Smart Forms",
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
  if (db) await db.$disconnect();
});

test("U1 smart controls validate, serialize and preserve state across all four tabs", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSettings(page);
  await expect(page.getByRole("tab")).toHaveCount(4);

  await selectSettingsTab(page, "Fiscal y Operación");
  const uvt = page.locator("#settings-uvt-value");
  await uvt.fill("0");
  await expect(uvt).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-uvt-value-error")).toHaveText(
    "La UVT debe ser mayor que $ 0.",
  );
  await uvt.fill("52ab374");
  await expect(uvt).toHaveValue("0");
  await uvt.fill("");
  await uvt.pressSequentially("52ab374");
  await expect(uvt).toHaveValue("52374");
  await uvt.press("a");
  await expect(uvt).toHaveValue("52374");
  await expect(page.locator('input[name="uvtValueCents"]')).toHaveValue("5237400");
  await uvt.blur();
  await expect(uvt).toHaveValue("52.374");
  await uvt.click();
  await uvt.press("End");
  await uvt.press("0");
  await expect(uvt).toHaveValue("523740");
  await uvt.blur();
  await expect(uvt).toHaveValue("523.740");
  await uvt.click();
  await uvt.press("End");
  await uvt.press("Backspace");
  await expect(uvt).toHaveValue("52374");
  await uvt.blur();
  await expect(uvt).toHaveValue("52.374");
  await page.locator("#settings-threshold").fill("3500");
  await expect(page.getByText(/3\.500 UVT equivalen a \$ 183\.309\.000 COP\./)).toBeVisible();

  const currentBogotaYear = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    year: "numeric",
  }).format(new Date());
  await page.locator("#settings-prefix").fill("mnt");
  await expect(page.locator("#settings-prefix")).toHaveValue("MNT");
  await page.locator("#settings-padding").fill("4");
  await expect(page.getByText(`MNT-${currentBogotaYear}-0001`, { exact: true })).toBeVisible();

  await selectSettingsTab(page, "Logística y Pagos");
  const shipping = page.locator("#settings-shipping");
  await shipping.fill("12500");
  await expect(page.locator('input[name="standardShippingCents"]')).toHaveValue("1250000");
  await shipping.blur();
  await expect(shipping).toHaveValue("12.500");
  await page.locator("#settings-reservation").fill("2");
  await page.locator("#settings-reservation-unit").selectOption("hours");
  await expect(page.locator('input[name="reservationMinutes"]')).toHaveValue("120");

  await selectSettingsTab(page, "Identidad Legal y Correos");
  const holder = page.locator("#settings-legal-holder-name");
  await holder.fill("comercializadora de pruebas s.a.s.");
  await holder.blur();
  await expect(holder).toHaveValue("Comercializadora de Pruebas S.A.S.");
  const nit = page.locator("#settings-legal-tax-id");
  await nit.fill("800197268-4");
  await expect(page.locator('input[name="legalTaxId"]')).toHaveValue("800197268-4");
  await expect(page.locator("#settings-legal-tax-id-valid")).toContainText(
    "Dígito de verificación: 4",
  );
  await nit.fill("800197268-5");
  await expect(nit).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-legal-tax-id-error")).toContainText(
    "El dígito de verificación esperado es 4.",
  );
  await nit.fill("800197268-4");
  const cityInput = page.locator("#settings-legal-city");
  await cityInput.fill("armenia quindio");
  await expect(page.locator("#settings-legal-city-option-63001")).toBeVisible();
  await cityInput.press("ArrowDown");
  await cityInput.press("Enter");
  await expect(page.locator('input[name="legalCity"]')).toHaveValue(/ARMENIA,\s*QUIND[IÍ]O/i);
  await selectBogota(page);

  const footerEmail = page.locator("#settings-footer-email");
  await footerEmail.fill("correo-invalido");
  await expect(footerEmail).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-footer-email-error")).toContainText(
    "Ingresa un correo completo",
  );
  await selectSettingsTab(page, "Fiscal y Operación");
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(
    page.getByRole("tab", { name: "Identidad Legal y Correos", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(footerEmail).toBeVisible();
  await footerEmail.fill(" U1-Admin@Example.TEST ");
  await expect(footerEmail).toHaveValue("u1-admin@example.test");

  await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
  const phone = page.locator("#settings-whatsapp-e164");
  await phone.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "+57 314 306 6212");
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(phone).toHaveValue("314 306 6212");
  await expect(page.locator('input[name="whatsappE164"]')).toHaveValue("+573143066212");

  const instagram = page.locator("#settings-social-instagram");
  await instagram.fill("https://facebook.com/usuario");
  await expect(instagram).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-social-instagram-error")).toContainText(
    "URL https válida de Instagram",
  );
  await expect(page.locator('input[name="socialInstagram"]')).toHaveValue("");
  await instagram.fill("@usuario");
  await instagram.blur();
  await expect(instagram).toHaveValue("https://instagram.com/usuario");
  await expect(page.locator('input[name="socialInstagram"]')).toHaveValue(
    "https://instagram.com/usuario",
  );

  const sundaySwitch = page.getByRole("switch", {
    name: "Cerrado en Domingos y festivos",
    exact: true,
  });
  if ((await sundaySwitch.getAttribute("aria-checked")) === "false") {
    await sundaySwitch.click();
  }
  await expect(sundaySwitch).toHaveAttribute("aria-checked", "true");
  const businessHours = page.locator('input[name="footerBusinessHours"]');
  const closedHours = await businessHours.inputValue();
  await sundaySwitch.click();
  await expect(sundaySwitch).toHaveAttribute("aria-checked", "false");
  await expect(businessHours).not.toHaveValue(closedHours);
  await expect(businessHours).toHaveValue(/Dom y festivos/);
  await expect(page.locator("#settings-footer-hours-law-alert")).toContainText(
    "Domingos y festivos",
  );

  const announcementMessage = `Anuncio inteligente U1 ${runSuffix}`;
  const promoTitle = `Campaña inteligente U1 ${runSuffix}`;
  const announcementEnabled = page.locator("#settings-announcement-enabled");
  if (!(await announcementEnabled.isChecked())) await announcementEnabled.check();
  await page.locator("#settings-announcement-message").fill(announcementMessage);
  const announcementPreview = page
    .getByText("Vista previa compacta de la barra", { exact: true })
    .locator("..")
    .locator("output");
  await expect(announcementPreview).toContainText(announcementMessage);
  const promoEnabled = page.locator("#settings-promo-enabled");
  if (!(await promoEnabled.isChecked())) await promoEnabled.check();
  await page.locator("#settings-promo-title").fill(promoTitle);
  const promoPreview = page
    .getByText("Vista previa compacta del banner", { exact: true })
    .locator("..")
    .locator("output");
  await expect(promoPreview).toContainText(promoTitle);

  await selectSettingsTab(page, "Fiscal y Operación");
  await expect(uvt).toHaveValue("52.374");
  await expect(page.locator("#settings-prefix")).toHaveValue("MNT");
  await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
  await expect(page.locator("#settings-announcement-message")).toHaveValue(announcementMessage);
});

test("U1 saves through the real Server Action and persists exact values in PostgreSQL", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const previousSettings = await db.storeSettings.findUnique({ where: { key: "default" } });
  const announcementMessage = `Persistencia U1 ${runSuffix}`;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSettings(page);
    await prepareValidSettingsForSubmit(page, announcementMessage);
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();

    await expect
      .poll(async () => {
        const saved = await db.storeSettings.findUnique({
          where: { key: "default" },
          select: { uvtValueCents: true },
        });
        return saved?.uvtValueCents;
      })
      .toBe(5_237_400n);

    const saved = await db.storeSettings.findUnique({ where: { key: "default" } });
    expect(saved, "StoreSettings must be persisted by the real action").not.toBeNull();
    if (!saved) throw new Error("StoreSettings was not persisted.");
    expect(saved.uvtValueCents).toBe(5_237_400n);
    expect(saved.annualRevenueAlertUvt).toBe(3500);
    expect(saved.orderNumberPrefix).toBe("MNT");
    expect(saved.standardShippingCents).toBe(1_250_000n);
    expect(saved.reservationMinutes).toBe(120);
    expect(saved.whatsappE164).toBe("+573143066212");
    expect(saved.privacyPolicyVersion).toBe("1.9.0");
    const config = saved.storefrontConfig as PersistedStorefrontConfig;
    expect(config.footer?.supportEmail).toBe(`u1-${runSuffix}@example.test`);
    expect(config.footer?.businessHours).toContain("(hora Colombia)");
    expect(config.footer?.socialLinks?.instagram).toBe("https://instagram.com/usuario");
    expect(config.legalIdentity?.city).toBe("BOGOTÁ, D.C.");
    expect(config.legalIdentity?.holderName).toBe("Comercializadora de Pruebas S.A.S.");
    expect(config.legalIdentity?.taxId).toBe("800197268-4");
    expect(config.announcementBar?.message).toBe(announcementMessage);
    expect(config.promoBanner?.title).toBe(`Campaña U1 ${runSuffix}`);
    expect(config.policies?.deliveryPromiseText).toBe(`Entrega controlada U1 ${runSuffix}`);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
    await expect(page.locator("#settings-uvt-value")).toHaveValue("52.374");
    await selectSettingsTab(page, "Logística y Pagos");
    await expect(page.locator("#settings-shipping")).toHaveValue("12.500");
    await expect(page.locator("#settings-reservation")).toHaveValue("2");
    await expect(page.locator("#settings-reservation-unit")).toHaveValue("hours");
    await selectSettingsTab(page, "Identidad Legal y Correos");
    await expect(page.locator("#settings-legal-tax-id")).toHaveValue("800197268-4");
    await expect(page.locator("#settings-legal-city")).toHaveValue("BOGOTÁ, D.C.");
    await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
    await expect(page.locator("#settings-whatsapp-e164")).toHaveValue("314 306 6212");
  } finally {
    await restoreStoreSettingsWithCacheInvalidation(page, previousSettings);
  }
});

test("U1 stale MFA invokes the real step-up path and preserves edited values without saving", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const previousSettings = await db.storeSettings.findUnique({ where: { key: "default" } });
  const announcementMessage = `MFA pendiente U1 ${runSuffix}`;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSettings(page, 900);
    await prepareValidSettingsForSubmit(page, announcementMessage);
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(
      page.getByText("Confirma tu autenticador antes de guardar este cambio.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reautenticar aquí (sin perder cambios)" }),
    ).toBeVisible();
    await expect(page.locator("#settings-announcement-message")).toHaveValue(announcementMessage);
    await expect(page.locator('input[name="uvtValueCents"]')).toHaveValue("5237400");

    const persisted = await db.storeSettings.findUnique({ where: { key: "default" } });
    expect(persisted?.updatedAt.getTime()).toBe(previousSettings?.updatedAt.getTime());
  } finally {
    await restoreStoreSettings(previousSettings);
  }
});

test("U1 configuration tabs pass WCAG 2.1 AA and avoid overflow at 375px and 1440px", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openSettings(page);

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const tabLabel of settingsTabLabels) {
      await selectSettingsTab(page, tabLabel);
      const visibleText = await page.locator("#admin-content").innerText();
      expect(visibleText, `${tabLabel} must avoid internal accounting jargon`).not.toMatch(
        /centavos|\bbps\b|\bFlex\b/i,
      );
      await expectAccessibleAndNoOverflow(page, `${tabLabel} ${viewport.label}`);

      if (viewport.width === 375 && tabLabel === "Identidad Legal y Correos") {
        await page.locator("#settings-legal-city").fill("bogota");
        await expect(page.getByRole("listbox", { name: "Municipios DANE" })).toBeVisible();
        await expectAccessibleAndNoOverflow(page, "DANE listbox open 375px");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox", { name: "Municipios DANE" })).toHaveCount(0);
      }
    }
  }
});
