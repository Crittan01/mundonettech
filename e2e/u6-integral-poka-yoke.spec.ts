import { createHmac, randomBytes, randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { passCheckoutTurnstile, registerCheckoutTurnstileHooks } from "./checkout-turnstile";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient, Prisma, type StoreSettings } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

test.describe.configure({ mode: "serial" });

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().replaceAll("-", "").slice(0, 12).toLowerCase();
const zoneCode = `U6-BOG-${runSuffix.toUpperCase()}`;
const productSlug = `u6-integral-${runSuffix}`;
const productSku = `U6-${runSuffix.toUpperCase()}`;
const buyerEmail = `u6-buyer-${runSuffix}@example.test`;
const trackingCode = "482913";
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
let catalogReferences: { brandId: string; categoryId: string; taxGroupId: string };
let checkoutProduct: { slug: string; variantId: string };

function secretBuffer(): Buffer {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for U6 E2E.");
  return Buffer.from(secret, "base64");
}

async function authenticateAdmin(page: Page, mfaAgeSeconds = 20) {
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
    secret: secretBuffer(),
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

async function expectAccessibleResponsive(page: Page, label: string) {
  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expectAccessibleAndNoOverflow(page, `${label} ${viewport.label}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function openSettings(page: Page) {
  await authenticateAdmin(page);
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
  if (!panelId) throw new Error(`Missing tab panel for ${label}.`);
  await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
}

async function selectBogotaInSettings(page: Page) {
  const city = page.locator("#settings-legal-city");
  await city.fill("bogota");
  await expect(page.getByRole("listbox", { name: "Municipios DANE" })).toBeVisible();
  await expect(page.locator("#settings-legal-city-option-11001")).toBeVisible();
  await city.press("ArrowDown");
  await city.press("Enter");
  await expect(page.locator('input[name="legalCity"]')).toHaveValue("BOGOTÁ, D.C.");
}

async function prepareValidSettings(page: Page, announcementMessage: string): Promise<string> {
  await selectSettingsTab(page, "Fiscal y Operación");
  const uvt = page.locator("#settings-uvt-value");
  await uvt.fill("52374,50");
  await uvt.press("x");
  await expect(uvt).toHaveValue("52374,50");
  await expect(page.locator('input[name="uvtValueCents"]')).toHaveValue("5237450");
  await page.locator("#settings-threshold").fill("3500");
  await page.locator("#settings-prefix").fill("mnt");
  await page.locator("#settings-padding").fill("4");
  await expect(page.locator("#settings-currency")).toHaveValue("COP");
  await expect(page.locator("#settings-timezone")).toHaveValue("America/Bogota");

  await selectSettingsTab(page, "Logística y Pagos");
  await page.locator("#settings-shipping").fill("12500,75");
  await expect(page.locator('input[name="standardShippingCents"]')).toHaveValue("1250075");
  await page.locator("#settings-promise").fill("30");
  await page.locator("#settings-reservation").fill("2");
  await page.locator("#settings-reservation-unit").selectOption("hours");
  await expect(page.locator('input[name="reservationMinutes"]')).toHaveValue("120");

  await selectSettingsTab(page, "Identidad Legal y Correos");
  const holder = page.locator("#settings-legal-holder-name");
  await holder.fill("comercializadora integral s.a.s.");
  await holder.blur();
  await expect(holder).toHaveValue("Comercializadora Integral S.A.S.");
  const nit = page.locator("#settings-legal-tax-id");
  await nit.fill("800197268-5");
  await expect(nit).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#settings-legal-tax-id-error")).toContainText(
    "El dígito de verificación esperado es 4.",
  );
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(page.locator("#settings-legal-tax-id")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(/Configuración guardada/i)).toHaveCount(0);
  await nit.fill("800197268");
  await nit.blur();
  await expect(nit).toHaveValue("800197268-4");
  await expect(page.locator('input[name="legalTaxId"]')).toHaveValue("800197268-4");
  await expect(page.locator("#settings-legal-tax-id-valid")).toContainText(
    "Dígito de verificación: 4",
  );
  await selectBogotaInSettings(page);
  await page.locator("#settings-footer-email").fill(`u6-settings-${runSuffix}@example.test`);
  await page.locator("#settings-legal-privacy-email").fill("privacidad@example.test");
  await page.locator("#settings-legal-b2b-email").fill("empresas@example.test");
  await page.locator("#settings-legal-orders-email").fill("pedidos@example.test");
  await page.locator("#settings-privacy-version").fill("1.9.0");
  await page.locator("#settings-delivery-promise-text").fill(`Entrega integral U6 ${runSuffix}`);
  await page
    .locator("#settings-warranty-summary")
    .fill("Garantía legal de 12 meses para productos nuevos.");

  await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
  await page.locator("#settings-whatsapp-e164").fill("3143066212");
  await expect(page.locator('input[name="whatsappE164"]')).toHaveValue("+573143066212");
  await page.locator("#settings-social-instagram").fill("@integralu6");
  await page.locator("#settings-social-instagram").blur();
  for (const platform of ["facebook", "youtube", "tiktok", "linkedin"] as const) {
    await page.locator(`#settings-social-${platform}`).fill("");
  }

  for (const label of ["Lunes a viernes", "Sábados"] as const) {
    const closed = page.getByRole("switch", { name: `Cerrado en ${label}`, exact: true });
    if ((await closed.getAttribute("aria-checked")) === "true") await closed.click();
  }
  const sundayClosed = page.getByRole("switch", {
    name: "Cerrado en Domingos y festivos",
    exact: true,
  });
  if ((await sundayClosed.getAttribute("aria-checked")) === "true") await sundayClosed.click();
  await expect(page.locator("#settings-footer-hours-law-alert")).toContainText("Ley 2300 de 2023");
  await sundayClosed.click();
  await expect(sundayClosed).toHaveAttribute("aria-checked", "true");
  await page.locator("#settings-footer-hours-weekdays-start-hour").selectOption("08");
  await page.locator("#settings-footer-hours-weekdays-start-minute").selectOption("15");
  await page.locator("#settings-footer-hours-weekdays-end-hour").selectOption("18");
  await page.locator("#settings-footer-hours-weekdays-end-minute").selectOption("00");
  await page.locator("#settings-footer-hours-saturday-start-hour").selectOption("09");
  await page.locator("#settings-footer-hours-saturday-start-minute").selectOption("00");
  await page.locator("#settings-footer-hours-saturday-end-hour").selectOption("13");
  await page.locator("#settings-footer-hours-saturday-end-minute").selectOption("00");
  await expect(page.locator("#settings-footer-hours-law-alert")).toHaveCount(0);
  const businessHours = page.locator('input[name="footerBusinessHours"]');
  await expect(businessHours).toHaveValue(/Lun–Vie 8:15 a\. m\. – 6:00 p\. m\./);
  await expect(businessHours).toHaveValue(/Dom y festivos cerrado/);
  await expect(page.locator("#settings-footer-hours-preview")).toHaveText(
    await businessHours.inputValue(),
  );

  const announcementEnabled = page.locator("#settings-announcement-enabled");
  if (!(await announcementEnabled.isChecked())) await announcementEnabled.check();
  await page.locator("#settings-announcement-message").fill(announcementMessage);
  await page.locator("#settings-announcement-cta-label").fill("Explorar catálogo");
  await page.locator("#settings-announcement-cta-href").fill("/productos");
  const promoEnabled = page.locator("#settings-promo-enabled");
  if (!(await promoEnabled.isChecked())) await promoEnabled.check();
  await page.locator("#settings-promo-cms-slug").fill("");
  await page.locator("#settings-promo-title").fill(`Campaña U6 ${runSuffix}`);
  await page.locator("#settings-promo-body").fill("Beneficio comercial verificado por U6.");
  await page.locator("#settings-promo-cta-label").fill("Ver productos");
  await page.locator("#settings-promo-cta-href").fill("/productos");
  return businessHours.inputValue();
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
      storefrontConfig:
        snapshot.storefrontConfig === null
          ? Prisma.JsonNull
          : (snapshot.storefrontConfig as Prisma.InputJsonValue),
      updatedByAdminUserId: snapshot.updatedByAdminUserId,
      createdAt: snapshot.createdAt,
    },
  });
}

async function restoreSettingsAndInvalidateCache(
  page: Page,
  snapshot: StoreSettings | null,
  testFailed: boolean,
) {
  await restoreStoreSettings(snapshot);
  try {
    await openSettings(page);
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
  } catch (error) {
    if (!testFailed) throw error;
  } finally {
    await restoreStoreSettings(snapshot);
  }
  if (testFailed) return;
  const restored = await db.storeSettings.findUnique({ where: { key: "default" } });
  if (!snapshot || !restored) {
    expect(restored).toEqual(snapshot);
    return;
  }
  expect(restored).toEqual({ ...snapshot, updatedAt: restored.updatedAt });
}

async function openCreateZoneForm(page: Page): Promise<Locator> {
  await page.getByRole("tab", { name: /^Zonas de entrega propia en Bogotá(?: \d+)?$/ }).click();
  const drawer = page.getByTestId("logistics-zone-drawer");
  if (!(await drawer.isVisible())) {
    const trigger = page.getByRole("button", { name: "Crear una zona de entrega propia" });
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await expect(drawer).toBeVisible();
  }
  return drawer.locator("form");
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  const createdAdmin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u6-integral-admin-${runSuffix}@example.test`,
      displayName: "Admin U6 Integral",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = {
    id: createdAdmin.id,
    authUserId: createdAdmin.authUserId,
    email: createdAdmin.email,
  };

  const seedProduct = await db.product.findFirstOrThrow({
    where: { slug: "sony-wh-1000xm5", status: "ACTIVE", deletedAt: null },
    select: {
      brandId: true,
      categoryId: true,
      taxGroupId: true,
      slug: true,
      variants: {
        where: { sku: "SONY-WH1000XM5-BLACK", status: "ACTIVE", deletedAt: null },
        select: { id: true },
      },
    },
  });
  const seedVariant = seedProduct.variants[0];
  if (!seedVariant) throw new Error("The canonical checkout variant is required for U6.");
  catalogReferences = {
    brandId: seedProduct.brandId,
    categoryId: seedProduct.categoryId,
    taxGroupId: seedProduct.taxGroupId,
  };
  checkoutProduct = { slug: seedProduct.slug, variantId: seedVariant.id };

  const municipalities = await db.daneMunicipality.findMany({
    where: { code: "11001", departmentCode: "11" },
    select: { code: true },
  });
  expect(municipalities).toEqual([{ code: "11001" }]);
});

test.afterAll(async () => {
  if (!db) return;
  try {
    await db.localDeliveryZone.deleteMany({ where: { code: zoneCode } });
    const products = await db.product.findMany({
      where: { slug: productSlug },
      select: { id: true },
    });
    const productIds = products.map((product) => product.id);
    if (productIds.length > 0) {
      await db.productVariant.deleteMany({ where: { productId: { in: productIds } } });
      await db.product.deleteMany({ where: { id: { in: productIds } } });
    }
    if (adminProfile) {
      await db.adminUser.update({
        where: { id: adminProfile.id },
        data: { status: "SUSPENDED", deletedAt: new Date() },
      });
    }
  } finally {
    await db.$disconnect();
  }
});

test("U6 saves all settings tabs with exact COP, DIAN identity and structured business hours", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const previousSettings = await db.storeSettings.findUnique({ where: { key: "default" } });
  const announcementMessage = `Anuncio integral U6 ${runSuffix}`;
  let testFailed = false;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSettings(page);
    await expect(page.getByRole("tab")).toHaveCount(settingsTabLabels.length);
    const expectedBusinessHours = await prepareValidSettings(page, announcementMessage);

    await selectSettingsTab(page, "Fiscal y Operación");
    await expect(page.locator("#settings-uvt-value")).toHaveValue("52.374,50");
    await expectAccessibleResponsive(page, "U6 settings tab 1 Fiscal y Operación");
    await selectSettingsTab(page, "Logística y Pagos");
    await expect(page.locator("#settings-shipping")).toHaveValue("12.500,75");
    await expectAccessibleResponsive(page, "U6 settings tab 2 Logística y Pagos");
    await selectSettingsTab(page, "Identidad Legal y Correos");
    await expect(page.locator("#settings-legal-tax-id")).toHaveValue("800197268-4");
    await expectAccessibleResponsive(page, "U6 settings tab 3 Identidad Legal y Correos");
    await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
    await expect(page.locator('input[name="footerBusinessHours"]')).toHaveValue(
      expectedBusinessHours,
    );
    await expectAccessibleResponsive(page, "U6 settings tab 4 Tienda, WhatsApp y Campañas");

    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
    await expect
      .poll(
        async () =>
          (await db.storeSettings.findUnique({ where: { key: "default" } }))?.uvtValueCents,
      )
      .toBe(5_237_450n);

    const saved = await db.storeSettings.findUniqueOrThrow({ where: { key: "default" } });
    expect(saved).toMatchObject({
      annualRevenueAlertUvt: 3500,
      currency: "COP",
      timeZone: "America/Bogota",
      orderNumberPrefix: "MNT",
      orderNumberPadding: 4,
      uvtValueCents: 5_237_450n,
      standardShippingCents: 1_250_075n,
      deliveryPromiseDays: 30,
      reservationMinutes: 120,
      whatsappE164: "+573143066212",
      privacyPolicyVersion: "1.9.0",
      updatedByAdminUserId: adminProfile.id,
    });
    const config = saved.storefrontConfig as PersistedStorefrontConfig;
    expect(config.footer?.supportEmail).toBe(`u6-settings-${runSuffix}@example.test`);
    expect(config.footer?.businessHours).toBe(expectedBusinessHours);
    expect(config.footer?.socialLinks?.instagram).toBe("https://instagram.com/integralu6");
    expect(config.legalIdentity).toMatchObject({
      city: "BOGOTÁ, D.C.",
      holderName: "Comercializadora Integral S.A.S.",
      taxId: "800197268-4",
    });
    expect(config.policies?.deliveryPromiseText).toBe(`Entrega integral U6 ${runSuffix}`);
    expect(config.announcementBar?.message).toBe(announcementMessage);
    expect(config.promoBanner?.title).toBe(`Campaña U6 ${runSuffix}`);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#settings-uvt-value")).toHaveValue("52.374,50");
    await selectSettingsTab(page, "Logística y Pagos");
    await expect(page.locator("#settings-shipping")).toHaveValue("12.500,75");
    await selectSettingsTab(page, "Identidad Legal y Correos");
    await expect(page.locator("#settings-legal-tax-id")).toHaveValue("800197268-4");
    await expect(page.locator("#settings-legal-city")).toHaveValue("BOGOTÁ, D.C.");
    await selectSettingsTab(page, "Tienda, WhatsApp y Campañas");
    await expect(page.locator('input[name="footerBusinessHours"]')).toHaveValue(
      expectedBusinessHours,
    );
    await expect(page.locator("#settings-footer-hours-weekdays-start-minute")).toHaveValue("15");
  } catch (error) {
    testFailed = true;
    throw error;
  } finally {
    await restoreSettingsAndInvalidateCache(page, previousSettings, testFailed);
  }
});

test("U6 creates and edits a Bogotá delivery zone with exact COP, HH:MM and DANE persistence", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const zoneName = `Bogotá integral U6 ${runSuffix}`;
  const polygon = "4.600000,-74.200000;4.600000,-74.000000;4.800000,-74.000000;4.800000,-74.200000";
  try {
    await authenticateAdmin(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const response = await page.goto("/admin/logistica", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const form = await openCreateZoneForm(page);
    await form.locator("#zone-code-new").fill(zoneCode.toLowerCase());
    await form.locator("#zone-code-new").blur();
    await expect(form.locator("#zone-code-new")).toHaveValue(zoneCode);
    await form.locator("#zone-name-new").fill(zoneName);
    await form.locator("#zone-polygon-new").fill(polygon);

    const baseFee = form.locator("#zone-fee-new");
    await baseFee.fill("");
    await baseFee.pressSequentially("12ab345,67");
    await expect(baseFee).toHaveValue("12345,67");
    await expect(form.locator('input[name="baseFeeCents"]')).toHaveValue("1234567");
    await form.locator("#zone-free-new").fill("200000,50");
    await expect(form.locator('input[name="freeShippingThresholdCents"]')).toHaveValue("20000050");
    const cutoff = form.locator("#zone-cutoff-new");
    await cutoff.fill("25:00");
    await expect(cutoff).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator("#zone-cutoff-new-error")).toBeVisible();
    await expect(form.locator('input[name="cutoffMinutes"]')).toHaveValue("");
    await form.getByRole("button", { name: "Crear zona", exact: true }).click();
    expect(await db.localDeliveryZone.count({ where: { code: zoneCode } })).toBe(0);
    await cutoff.fill("14:35");
    await expect(form.locator('input[name="cutoffMinutes"]')).toHaveValue("875");
    await form.locator("#zone-promise-new-unit").selectOption("hours");
    await form.locator("#zone-promise-new").fill("3");
    await expect(form.locator('input[name="deliveryPromiseMinutes"]')).toHaveValue("180");

    const municipalities = form.locator("#zone-municipalities-new");
    await municipalities.fill("bogota");
    await expect(form.locator("#zone-municipalities-new-option-11001")).toBeVisible();
    await municipalities.press("ArrowDown");
    await municipalities.press("Enter");
    await municipalities.fill("soacha");
    await expect(form.locator("#zone-municipalities-new-option-25754")).toBeVisible();
    await municipalities.press("ArrowDown");
    await municipalities.press("Enter");
    await expect(form.locator('input[name="municipalityCodes"]')).toHaveValue("11001,25754");
    await form.getByRole("button", { name: /^Quitar .*Soacha/i }).click();
    await expect(form.locator('input[name="municipalityCodes"]')).toHaveValue("11001");
    await expect(form.getByRole("list", { name: "Municipios seleccionados" })).toContainText(
      /Bogotá, D.C./i,
    );
    await expectAccessibleResponsive(page, "U6 Bogotá delivery zone");

    await form.getByRole("button", { name: "Crear zona", exact: true }).click();
    await expect(
      page.getByText("Zona de entrega propia creada y disponible para cotización.", {
        exact: true,
      }),
    ).toBeVisible();
    const created = await db.localDeliveryZone.findFirstOrThrow({ where: { code: zoneCode } });
    expect(created).toMatchObject({
      code: zoneCode,
      name: zoneName,
      active: true,
      municipalityCodes: ["11001"],
      baseFeeCents: 1_234_567n,
      freeShippingThresholdCents: 20_000_050n,
      cutoffMinutes: 875,
      deliveryPromiseMinutes: 180,
      createdByAdminUserId: adminProfile.id,
      updatedByAdminUserId: adminProfile.id,
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    const zoneCard = page.locator("li").filter({ hasText: zoneCode }).first();
    const editButton = zoneCard.getByRole("button", { name: "Editar cobertura y tarifa" });
    await expect(editButton).toBeEnabled();
    await editButton.click();
    const editForm = page.getByTestId("logistics-zone-drawer").locator("form");
    await expect(editForm.locator('input[name="zoneId"]')).toHaveValue(created.id);
    await expect(editForm.locator('input[name="municipalityCodes"]')).toHaveValue("11001");
    await expect(editForm.locator(`#zone-fee-${created.id}`)).toHaveValue("12.345,67");
    await expect(editForm.locator(`#zone-cutoff-${created.id}`)).toHaveValue("14:35");
    await editForm.locator(`#zone-name-${created.id}`).fill(`${zoneName} editada`);
    await editForm.locator(`#zone-fee-${created.id}`).fill("15000,99");
    await expect(editForm.locator('input[name="baseFeeCents"]')).toHaveValue("1500099");
    await editForm.locator(`#zone-free-${created.id}`).fill("");
    await editForm.locator(`#zone-cutoff-${created.id}`).fill("16:05");
    await expect(editForm.locator('input[name="cutoffMinutes"]')).toHaveValue("965");
    await editForm.locator(`#zone-promise-${created.id}-unit`).selectOption("hours");
    await editForm.locator(`#zone-promise-${created.id}`).fill("4");
    await expect(editForm.locator('input[name="deliveryPromiseMinutes"]')).toHaveValue("240");
    await editForm.getByRole("button", { name: "Guardar zona", exact: true }).click();
    await expect(
      editForm.getByText("Zona de entrega propia actualizada con control optimista.", {
        exact: true,
      }),
    ).toBeVisible();

    await expect
      .poll(
        async () =>
          (await db.localDeliveryZone.findUniqueOrThrow({ where: { id: created.id } }))
            .baseFeeCents,
      )
      .toBe(1_500_099n);
    expect(
      await db.localDeliveryZone.findUniqueOrThrow({ where: { id: created.id } }),
    ).toMatchObject({
      name: `${zoneName} editada`,
      municipalityCodes: ["11001"],
      baseFeeCents: 1_500_099n,
      freeShippingThresholdCents: null,
      cutoffMinutes: 965,
      deliveryPromiseMinutes: 240,
      updatedByAdminUserId: adminProfile.id,
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    const reloadedCard = page.locator("li").filter({ hasText: zoneCode }).first();
    const reloadedEditButton = reloadedCard.getByRole("button", {
      name: "Editar cobertura y tarifa",
    });
    await expect(reloadedEditButton).toBeEnabled();
    await reloadedEditButton.click();
    const reloadedEditForm = page.getByTestId("logistics-zone-drawer").locator("form");
    await expect(reloadedEditForm.locator(`#zone-fee-${created.id}`)).toHaveValue("15.000,99");
    await expect(reloadedEditForm.locator(`#zone-cutoff-${created.id}`)).toHaveValue("16:05");
  } finally {
    await db.localDeliveryZone.deleteMany({ where: { code: zoneCode } });
    expect(await db.localDeliveryZone.count({ where: { code: zoneCode } })).toBe(0);
  }
});

test("U6 creates and edits catalog prices with exact integer serialization and live margin", async ({
  page,
}) => {
  test.setTimeout(180_000);
  try {
    await authenticateAdmin(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const response = await page.goto("/admin/catalogo/nuevo", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await page.locator("#product-slug").fill(productSlug);
    await page.locator("#product-name").fill(`Producto integral U6 ${runSuffix}`);
    await page.locator("#product-brand").selectOption(catalogReferences.brandId);
    await page.locator("#product-category").selectOption(catalogReferences.categoryId);
    await page.locator("#product-tax").selectOption(catalogReferences.taxGroupId);
    await page.locator("#product-status").selectOption("DRAFT");
    await page.locator("#product-warranty").fill("12");
    await page.locator("#initial-variant-sku").fill(productSku);

    const price = page.locator("#initial-variant-price");
    await price.fill("1000,50");
    await price.press("e");
    await expect(price).toHaveValue("1000,50");
    await page.locator("#initial-variant-cost").fill("700,25");
    await expect(page.locator('input[name="priceCents"]')).toHaveValue("100050");
    await expect(page.locator('input[name="costCents"]')).toHaveValue("70025");
    const margin = page.getByRole("region", { name: "Rentabilidad en vivo" });
    await expect(margin).toContainText("30,01 %");
    await expect(margin).toContainText("$ 300,25");
    await page.locator("#initial-variant-compare").fill("1200,75");
    await expect(page.locator('input[name="compareAtPriceCents"]')).toHaveValue("120075");
    await page.locator("#initial-variant-weight").fill("250");
    await page.locator("#initial-variant-length").fill("20");
    await page.locator("#initial-variant-length-remainder").fill("0");
    await page.locator("#initial-variant-width").fill("18");
    await page.locator("#initial-variant-height").fill("8");
    await expect(page.locator('input[name="lengthMillimeters"]')).toHaveValue("200");
    await expect(page.locator('input[name="widthMillimeters"]')).toHaveValue("180");
    await expect(page.locator('input[name="heightMillimeters"]')).toHaveValue("80");
    const gtin = page.locator("#initial-variant-gtin");
    await gtin.fill("7701234567890");
    await expect(gtin).toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Crear producto", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/catalogo\/nuevo$/);
    expect(await db.product.count({ where: { slug: productSlug } })).toBe(0);
    await gtin.fill("7701234567897");
    await expect(gtin).not.toHaveAttribute("aria-invalid", "true");
    await expectAccessibleResponsive(page, "U6 catalog price and margin");

    await page.getByRole("button", { name: "Crear producto", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/catalogo\/[0-9a-f-]+\?created=1$/);
    const created = await db.product.findFirstOrThrow({
      where: { slug: productSlug },
      include: { variants: true },
    });
    expect(created.variants).toHaveLength(1);
    const createdVariant = created.variants[0];
    if (!createdVariant) throw new Error("The initial U6 variant was not persisted.");
    expect(createdVariant).toMatchObject({
      sku: productSku,
      priceCents: 100_050n,
      costCents: 70_025n,
      compareAtPriceCents: 120_075n,
      weightGrams: 250,
      lengthMillimeters: 200,
      widthMillimeters: 180,
      heightMillimeters: 80,
      isDefault: true,
    });

    await page.getByRole("tab", { name: /^Variantes/ }).click();
    const editForm = page.locator(
      `form:has(input[name="variantId"][value="${createdVariant.id}"])`,
    );
    await expect(editForm.getByLabel("Precio de venta (COP)")).toHaveValue("1.000,50");
    await expectAccessibleResponsive(page, "U6 catalog detail variants tab");
    await expect(editForm.getByLabel("Costo unitario (COP)")).toHaveValue("700,25");
    await editForm.getByLabel("Precio de venta (COP)").fill("1100,75");
    await expect(editForm.locator('input[name="priceCents"]')).toHaveValue("110075");
    await expect(editForm.locator('input[name="costCents"]')).toHaveValue("70025");
    const editMargin = editForm.getByRole("region", { name: "Rentabilidad en vivo" });
    await expect(editMargin).toContainText("36,38 %");
    await expect(editMargin).toContainText("$ 400,50");
    await editForm.getByRole("button", { name: "Guardar variante", exact: true }).click();
    await expect(
      page.getByText("Variante guardada y cambio registrado en auditoría."),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await db.productVariant.findUniqueOrThrow({ where: { id: createdVariant.id } }))
            .priceCents,
      )
      .toBe(110_075n);
    expect(
      await db.productVariant.findUniqueOrThrow({ where: { id: createdVariant.id } }),
    ).toMatchObject({ priceCents: 110_075n, costCents: 70_025n });

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: /^Variantes/ }).click();
    await expect(editForm.getByLabel("Precio de venta (COP)")).toHaveValue("1.100,75");
    await expect(editForm.locator('input[name="priceCents"]')).toHaveValue("110075");
  } finally {
    const product = await db.product.findFirst({
      where: { slug: productSlug },
      select: { id: true },
    });
    if (product) {
      await db.productVariant.deleteMany({ where: { productId: product.id } });
      await db.product.delete({ where: { id: product.id } });
    }
    expect(await db.product.count({ where: { slug: productSlug } })).toBe(0);
    expect(await db.productVariant.count({ where: { sku: productSku } })).toBe(0);
  }
});

test("U6 checkout and tracking use real Server Actions with inline identity blocking and OTP access", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const checkoutStartedAt = new Date(Date.now() - 1000);
  let cartId: string | undefined;
  let createdOrderId: string | undefined;
  try {
    await page.context().clearCookies();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/producto/${checkoutProduct.slug}`, { waitUntil: "domcontentloaded" });
    await page.getByLabel(/^Cantidad(?:\s*\*)?$/).fill("1");
    await page.getByRole("button", { name: "Añadir al carrito" }).click();
    await expect(page.getByText(/Producto añadido/)).toBeVisible();
    const cart = await db.cart.findFirstOrThrow({
      where: {
        createdAt: { gte: checkoutStartedAt },
        items: { some: { variantId: checkoutProduct.variantId } },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    cartId = cart.id;

    await page.goto("/checkout", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Finalizar compra");
    await expect(page.getByRole("button", { name: "Continuar al paso 2" })).toBeEnabled();
    const email = page.getByLabel(/^Correo electrónico(?:\s*\*)?$/);
    await email.fill(buyerEmail.toUpperCase());
    await expect(email).toHaveValue(buyerEmail);
    await page.getByLabel("Nombres").fill("Laura");
    await page.getByLabel("Apellidos").fill("Rodríguez");
    await page.getByLabel("Persona que recibe").fill("Laura Rodríguez");
    await page.getByLabel("Teléfono").fill("3001234567");
    await expect(page.locator('input[name="phoneE164"]')).toHaveValue("+573001234567");
    const buyerTaxRegime = page.locator("#checkout-buyer-tax-regime");
    if ((await buyerTaxRegime.count()) > 0) {
      await buyerTaxRegime.selectOption("NO_RESPONSABLE_IVA");
    }
    await page.getByLabel("Tipo de documento").selectOption("NIT");
    const document = page.getByLabel("Documento de identidad");
    await document.fill("800197268-5");
    await expect(document).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#checkout-document-number-error")).toContainText(
      "El dígito de verificación esperado es 4.",
    );

    const municipality = page.getByRole("combobox", { name: /^Ciudad o municipio/ });
    await expect(municipality).toBeEnabled();
    await municipality.fill("bogota");
    await expect(
      page.getByRole("listbox", { name: "Ciudades y municipios de Colombia" }),
    ).toBeVisible();
    await expect(page.locator("#checkout-municipality-option-11001")).toBeVisible();
    await municipality.press("ArrowDown");
    await municipality.press("Enter");
    await expect(municipality).toHaveValue(/Bogotá, D\.C\./i);
    await expect(page.locator('input[name="municipalityCode"]')).toHaveValue("11001");
    await expect(page.locator('input[name="departmentCode"]')).toHaveValue("11");
    await page.locator("#checkout-via-type").selectOption("Carrera");
    await page.locator("#checkout-via-number").fill("7");
    await page.locator("#checkout-cruce-number").fill("71-21");
    await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");

    await page.getByRole("button", { name: "Continuar al paso 2" }).click();
    await expect(page.getByRole("button", { name: "Continuar al paso 2" })).toBeVisible();
    await expect(document).toHaveAttribute("aria-invalid", "true");
    await expect(document).toHaveAttribute("aria-describedby", /checkout-document-number-error/);
    await expect(page.locator("#checkout-document-number-error")).toContainText(
      "El dígito de verificación esperado es 4.",
    );
    expect(await db.order.count({ where: { emailSnapshot: buyerEmail } })).toBe(0);

    await document.fill("800197268");
    await document.blur();
    await expect(document).toHaveValue("800197268-4");
    await expect(page.locator('input[name="buyerDocumentNumber"]')).toHaveValue("800197268-4");
    await expect(page.locator("#checkout-document-number-valid")).toContainText(
      "Dígito de verificación: 4",
    );
    await expectAccessibleResponsive(page, "U6 checkout smart identity and DANE");
    await page.getByRole("button", { name: "Continuar al paso 2" }).click();
    await expect(page.getByRole("button", { name: "Continuar al paso 3" })).toBeVisible();
    await expect(page.getByText(/Destino:/)).toContainText(/Bogotá, D\.C\./i);
    await expectAccessibleResponsive(page, "U6 checkout step 2 delivery");
    await page.getByRole("button", { name: "Continuar al paso 3" }).click();

    const bankTransfer = page.locator('input[name="paymentMethod"][value="BANK_TRANSFER"]');
    const cod = page.locator('input[name="paymentMethod"][value="COD"]');
    if ((await bankTransfer.count()) > 0) {
      await bankTransfer.check();
    } else if ((await cod.count()) > 0) {
      await cod.check();
    } else {
      throw new Error("A non-external payment method is required for the U6 real checkout.");
    }
    await expectAccessibleResponsive(page, "U6 checkout step 3 payment");
    await page.locator('input[name="termsAccepted"]').check();
    await page.locator('input[name="dataProcessingAccepted"]').check();
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();
    await expect(page).toHaveURL(/\/recibo\/[A-Za-z0-9_-]+\?confirmado=1/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu pedido quedó registrado");
    await expectAccessibleResponsive(page, "U6 order receipt");

    const createdOrder = await db.order.findFirstOrThrow({
      where: { emailSnapshot: buyerEmail },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        orderNumber: true,
        cartId: true,
        emailSnapshot: true,
        phoneE164Snapshot: true,
        buyerDocumentTypeSnapshot: true,
        buyerDocumentNumberSnapshot: true,
        departmentCode: true,
        municipalityCode: true,
      },
    });
    createdOrderId = createdOrder.id;
    expect(createdOrder).toMatchObject({
      cartId,
      emailSnapshot: buyerEmail,
      phoneE164Snapshot: "+573001234567",
      buyerDocumentTypeSnapshot: "31",
      buyerDocumentNumberSnapshot: "800197268-4",
      departmentCode: "11",
      municipalityCode: "11001",
    });
    await expect(page.getByRole("main")).toContainText(createdOrder.orderNumber);

    await page.goto("/rastrear", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rastrea tu pedido");
    const orderCode = page.getByLabel("Número de pedido");
    await orderCode.fill("MNT-12");
    await orderCode.blur();
    await expect(orderCode).toHaveAttribute("aria-invalid", "true");
    await expectAccessibleResponsive(page, "U6 tracking step 1");
    await orderCode.fill(createdOrder.orderNumber.toLowerCase().replaceAll("-", ""));
    await expect(orderCode).toHaveValue(createdOrder.orderNumber);
    await expect(orderCode).not.toHaveAttribute("aria-invalid", "true");
    await page.getByLabel(/^Correo electrónico(?:\s*\*)?$/).fill(buyerEmail);
    await page.getByRole("button", { name: "Enviar código de seguimiento" }).click();
    await expect(
      page.getByText(/Si el número de pedido y el correo coinciden con una compra activa/),
    ).toBeVisible();
    await expect(page.getByLabel("Dígito 1 de 6", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Número de pedido")).toHaveValue(createdOrder.orderNumber);

    const requestedChallenge = await db.guestOrderChallenge.findFirstOrThrow({
      where: { orderId: createdOrder.id },
      orderBy: { createdAt: "desc" },
    });
    if (!["CONSUMED", "EXPIRED"].includes(requestedChallenge.status)) {
      await db.guestOrderChallenge.update({
        where: { id: requestedChallenge.id },
        data: { status: "EXPIRED" },
      });
    }
    const challengeId = randomUUID();
    await db.guestOrderChallenge.create({
      data: {
        id: challengeId,
        orderId: createdOrder.id,
        idempotencyKey: `e2e-u6-track-${runSuffix}`,
        codeHash: createHmac("sha256", secretBuffer())
          .update(`guest-order-access:v1:${challengeId}:${createdOrder.id}:${trackingCode}`)
          .digest(),
        requestIpHash: randomBytes(32),
        status: "SENT",
        lastSentAt: new Date(),
        providerMessageId: `msg_u6_${runSuffix}`,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    const firstOtpDigit = page.getByLabel("Dígito 1 de 6", { exact: true });
    await firstOtpDigit.pressSequentially("ab");
    await expect(firstOtpDigit).toHaveValue("");
    await firstOtpDigit.fill("000000");
    for (let index = 1; index <= 6; index += 1) {
      await expect(page.getByLabel(`Dígito ${index} de 6`, { exact: true })).toHaveValue("0");
    }
    await expect(page.locator('input[type="hidden"][name="code"]')).toHaveValue("000000");
    await expectAccessibleResponsive(page, "U6 tracking order code and OTP");
    await page.getByRole("button", { name: "Consultar pedido" }).click();
    await expect(page.getByText(/No pudimos validar el código/)).toBeVisible();
    await expect
      .poll(
        async () =>
          (await db.guestOrderChallenge.findUniqueOrThrow({ where: { id: challengeId } })).attempts,
      )
      .toBe(1);

    await firstOtpDigit.evaluate((element, code) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", code);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: dataTransfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, trackingCode);
    for (const [index, digit] of [...trackingCode].entries()) {
      await expect(page.getByLabel(`Dígito ${index + 1} de 6`, { exact: true })).toHaveValue(digit);
    }
    const sixthOtpDigit = page.getByLabel("Dígito 6 de 6", { exact: true });
    await sixthOtpDigit.focus();
    await sixthOtpDigit.press("Backspace");
    await expect(sixthOtpDigit).toHaveValue("");
    await sixthOtpDigit.press("ArrowLeft");
    await expect(page.getByLabel("Dígito 5 de 6", { exact: true })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(sixthOtpDigit).toBeFocused();
    await sixthOtpDigit.press(trackingCode[5]!);
    await expect(page.locator('input[type="hidden"][name="code"]')).toHaveValue(trackingCode);
    await page.getByRole("button", { name: "Consultar pedido" }).click();
    await expect(page.getByText(`Pedido ${createdOrder.orderNumber}`)).toBeVisible();
    await expect(page.getByTestId("order-timeline")).toBeVisible();
    await expectAccessibleResponsive(page, "U6 tracking authenticated timeline");
    expect(
      await db.guestOrderChallenge.findUniqueOrThrow({ where: { id: challengeId } }),
    ).toMatchObject({ status: "CONSUMED", consumedAt: expect.any(Date) });
    const session = await db.guestOrderSession.findFirstOrThrow({
      where: { orderId: createdOrder.id, challengeId },
    });
    expect(session.revokedAt).toBeNull();

    await page.getByTestId("order-tracking-signout").click();
    await expect(page.getByRole("button", { name: "Enviar código de seguimiento" })).toBeVisible();
    await expect
      .poll(
        async () =>
          (await db.guestOrderSession.findUniqueOrThrow({ where: { id: session.id } }))
            .revokedAt !== null,
      )
      .toBe(true);
  } finally {
    if (createdOrderId) {
      const signOut = page.getByTestId("order-tracking-signout");
      if ((await signOut.count()) > 0) {
        await signOut.click();
        await expect(
          page.getByRole("button", { name: "Enviar código de seguimiento" }),
        ).toBeVisible();
      }
      const cronSecret = process.env.ORDER_CRON_SECRET;
      if (cronSecret) {
        await db.order.update({
          where: { id: createdOrderId },
          data: { reservationExpiresAt: new Date(Date.now() - 1_000) },
        });
        const expired = await page.request.post("/api/jobs/orders", {
          headers: { authorization: `Bearer ${cronSecret}` },
        });
        expect(expired.status()).toBe(200);
      }
    }
    if (cartId) {
      const linkedOrder = await db.order.findUnique({
        where: { cartId },
        select: { id: true },
      });
      if (!linkedOrder) {
        await db.cartItem.deleteMany({ where: { cartId } });
        await db.cart.deleteMany({ where: { id: cartId } });
        expect(await db.cart.count({ where: { id: cartId } })).toBe(0);
      }
    }
  }
});
