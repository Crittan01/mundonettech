import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { calculateNitVerificationDigit } from "../apps/web/components/forms/identity-utils.js";
import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let contactId: string;
let opportunityId: string;
let assistedCartId = "";
let variant: { sku: string; priceCents: bigint };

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
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
    {
      name: "admin_activity",
      value: activity,
      domain: "127.0.0.1",
      path: "/",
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

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

function uniqueNit(): string {
  const base = String(800_000_000 + Math.floor(Math.random() * 90_000_000));
  return `${base}-${calculateNitVerificationDigit(base)}`;
}

function copInputValue(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, "0");
  return fraction === "00" ? whole.toString() : `${whole},${fraction}`;
}

async function openCrmManagement(page: Page, summary: "Organizaciones" | "Crear contacto") {
  await page.getByRole("tab", { name: "Gestión comercial", exact: true }).click();
  const buttonName = summary === "Organizaciones" ? "Gestionar organizaciones" : "Crear contacto";
  const drawerId = summary === "Organizaciones" ? "crm-organization-drawer" : "crm-contact-drawer";
  const openBtn = page.getByRole("button", { name: buttonName, exact: true });
  await expect(openBtn).toBeEnabled();
  await openBtn.click();
  return page.getByTestId(drawerId);
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  adminProfile = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `u4-crm-b2b-${runSuffix.toLowerCase()}@example.test`,
      displayName: "Admin CRM B2B U4",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const candidates = await db.productVariant.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      priceCents: { gt: 1000n },
      product: {
        status: "ACTIVE",
        deletedAt: null,
        brand: { deletedAt: null },
        category: { deletedAt: null },
        variants: { none: { isDefault: false } },
      },
    },
    select: {
      sku: true,
      priceCents: true,
      stockLevels: {
        where: { location: { deletedAt: null, type: { not: "QUARANTINE" } } },
        select: { onHand: true, committed: true, safetyStock: true },
      },
    },
    orderBy: { sku: "asc" },
    take: 100,
  });
  const sellable = candidates.find(
    (candidate) =>
      candidate.stockLevels.reduce(
        (available, level) =>
          available + Math.max(0, level.onHand - level.committed - level.safetyStock),
        0,
      ) > 0,
  );
  if (!sellable) throw new Error("A sellable variant is required for U4 E2E.");
  variant = { sku: sellable.sku, priceCents: sellable.priceCents };

  const organization = await db.organization.create({
    data: {
      legalName: `Organización Tabs U4 ${runSuffix}`,
      commercialName: `Tabs U4 ${runSuffix}`,
      taxId: uniqueNit(),
    },
  });
  const contact = await db.contact.create({
    data: {
      organizationId: organization.id,
      givenName: "Contacto",
      familyName: `U4 ${runSuffix}`,
      email: `u4-tabs-${runSuffix.toLowerCase()}@example.test`,
      phoneE164: `+5731455${String(Math.floor(Math.random() * 100_000)).padStart(5, "0")}`,
      source: "e2e-u4",
      retentionReviewAt: new Date(Date.now() + 90 * 86_400_000),
    },
  });
  contactId = contact.id;
  const opportunity = await db.opportunity.create({
    data: {
      organizationId: organization.id,
      contactId: contact.id,
      source: "e2e-u4",
      requirements: "Propuesta real para verificar controles U4 y persistencia exacta.",
      privacyPolicyVersion: "e2e-u4",
      acceptanceProofHash: randomBytes(32),
      acceptanceIpHash: randomBytes(32),
      acceptedAt: new Date(),
    },
  });
  opportunityId = opportunity.id;
});

test.afterAll(async () => {
  if (db && adminProfile) {
    await db.adminUser.update({
      where: { id: adminProfile.id },
      data: { status: "SUSPENDED", deletedAt: new Date() },
    });
  }
  if (db) await db.$disconnect();
});

test("U4 CRM validates NIT and channels, then persists organization and contact with audit", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto("/admin/crm", { waitUntil: "domcontentloaded" });
  const organizations = await openCrmManagement(page, "Organizaciones");
  const legalName = `Empresa Poka Yoke U4 ${runSuffix}`;
  const nit = uniqueNit();
  await organizations.locator("#org-legal").fill(legalName);
  const wrongVerificationDigit = String((Number(nit.at(-1)) + 1) % 10);
  await organizations.locator("#org-tax").fill(`${nit.slice(0, -1)}${wrongVerificationDigit}`);
  await organizations.getByRole("button", { name: "Crear organización", exact: true }).click();
  await expect(organizations.locator("#org-tax")).toHaveAttribute("aria-invalid", "true");
  await expect(organizations.locator("#org-tax-error")).toContainText("esperado");
  expect(await db.organization.count({ where: { legalName } })).toBe(0);

  const nitBase = nit.slice(0, -2);
  await organizations.locator("#org-tax").fill(nitBase);
  await organizations.locator("#org-tax").press("Tab");
  await expect(organizations.locator('form:has(#org-legal) input[name="taxId"]')).toHaveValue(nit);
  await organizations.getByRole("button", { name: "Crear organización", exact: true }).click();
  await expect(
    organizations.getByText("Organización creada con auditoría.", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(organizations).toBeHidden();
  const organization = await db.organization.findFirstOrThrow({ where: { legalName } });
  expect(organization.taxId).toBe(nit);
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "CRM_ORGANIZATION_CREATED",
        targetId: organization.id,
      },
    }),
  ).toBe(1);

  const contacts = await openCrmManagement(page, "Crear contacto");
  await contacts.locator("#new-contact-given").fill("Laura");
  await contacts.locator("#new-contact-family").fill("Rodríguez");
  await contacts.getByRole("button", { name: "Crear contacto", exact: true }).click();
  await expect(contacts.locator("#new-contact-email-error")).toContainText("correo o el teléfono");
  await expect(contacts.locator("#new-contact-email")).toBeFocused();

  const email = `u4-contact-${runSuffix.toLowerCase()}@example.test`;
  const phoneDigits = `314${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;
  await contacts.locator("#new-contact-email").fill(email.toUpperCase());
  await contacts
    .locator("#new-contact-phone")
    .pressSequentially(`${phoneDigits.slice(0, 3)}ab${phoneDigits.slice(3)}`);
  await expect(
    contacts.locator('form:has(#new-contact-given) input[name="phoneE164"]'),
  ).toHaveValue(`+57${phoneDigits}`);
  await contacts.getByRole("button", { name: "Crear contacto", exact: true }).click();
  await expect(page.getByText(/Contacto creado/)).toBeVisible();
  const contact = await db.contact.findFirstOrThrow({ where: { email } });
  expect(contact.phoneE164).toBe(`+57${phoneDigits}`);
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "CRM_CONTACT_CREATED",
        targetId: contact.id,
      },
    }),
  ).toBe(1);
});

test("U4 B2B price list blocks invalid input and persists exact COP with audit", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto("/admin/b2b", { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: /^Listas de precios/ }).click();
  const openCreateList = page.getByRole("button", { name: "Crear lista de precios", exact: true });
  await expect(openCreateList).toBeEnabled();
  await openCreateList.click();
  const details = page.getByTestId("b2b-price-list-create-drawer");
  const code = `U4-${runSuffix}`;
  await details.locator("#price-code-new").fill("1-INVALID");
  await details.locator("#price-name-new").fill("Lista exacta U4");
  await details.getByRole("button", { name: "Crear lista en borrador" }).click();
  await expect(details.locator("#price-code-new-error")).toContainText("inicia con una letra");
  expect(await db.priceList.count({ where: { code } })).toBe(0);

  await details.locator("#price-code-new").fill(code.toLowerCase());
  await details.locator("#price-from-new").fill("2027-01-02T10:00");
  await details.locator("#price-to-new").fill("2027-01-02T10:00");
  await expect(details.locator("#price-to-new-error")).toContainText("posteriores");
  await details.locator("#price-to-new").fill("2027-01-03T10:00");
  await details.getByRole("button", { name: "Crear lista en borrador" }).click();
  await expect(details.getByText(`Lista ${code} creada como borrador.`)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await page
    .getByRole("link", { name: new RegExp(code) })
    .first()
    .click();

  const skuInput = page.locator('input[id^="item-sku-"]');
  await skuInput.fill("SKU CON ESPACIOS");
  await expect(skuInput).toHaveAttribute("aria-invalid", "true");
  await skuInput.fill(variant.sku);
  const listPriceCents = (variant.priceCents * 90n) / 100n;
  const priceInput = page.locator('input[id^="item-price-"]');
  await priceInput.fill(copInputValue(listPriceCents));
  const itemForm = page.locator('form:has(input[name="priceListId"])').filter({
    has: page.getByRole("button", { name: "Guardar precio", exact: true }),
  });
  await expect(itemForm.locator('input[name="unitPrice"]')).toHaveValue(listPriceCents.toString());
  await itemForm.getByRole("button", { name: "Guardar precio", exact: true }).click();
  await expect(
    page.getByText("Precio de variante guardado y versión de la lista incrementada."),
  ).toBeVisible();
  const saved = await db.priceList.findFirstOrThrow({
    where: { code },
    include: { items: true },
  });
  expect(saved.items).toHaveLength(1);
  const savedItem = saved.items[0];
  if (!savedItem) throw new Error("The saved price list item is required.");
  expect(savedItem.unitPriceCents).toBe(listPriceCents);
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "B2B_PRICE_LIST_ITEM_UPSERTED",
        targetId: savedItem.id,
      },
    }),
  ).toBe(1);
});

test("U4 B2B proposal validates rows and seals exact decimal COP through the real action", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto(`/admin/b2b/${opportunityId}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Nueva propuesta", exact: true }).click();
  const sku = page.locator('input[id^="proposal-sku-"]');
  await sku.fill("SKU CON ESPACIOS");
  await expect(sku).toHaveAttribute("aria-invalid", "true");
  await sku.fill(variant.sku);
  const quantity = page.locator('input[id^="proposal-quantity-"]');
  await quantity.fill("0");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await quantity.fill("1");

  const proposalCents = variant.priceCents - 1n;
  const price = page.locator('input[id^="proposal-price-"]');
  await price.fill(copInputValue(proposalCents));
  const form = page.locator('form:has(input[name="opportunityId"])').filter({
    has: page.getByRole("button", { name: "Crear nueva versión en borrador" }),
  });
  await expect(form.locator('input[name="unitPrice"]')).toHaveValue(proposalCents.toString());
  const expiry = page.locator("#proposal-expiry");
  const validExpiry = await expiry.inputValue();
  await expiry.fill("2020-01-01T00:00");
  await expect(page.locator("#proposal-expiry-error")).toContainText("más de una hora");
  await form.getByRole("button", { name: "Crear nueva versión en borrador" }).click();
  expect(await db.opportunityProposal.count({ where: { opportunityId } })).toBe(0);
  await expiry.fill(validExpiry);
  await form.getByRole("button", { name: "Crear nueva versión en borrador" }).click();
  await expect(page.getByText(/Borrador 1 creado con impuestos y totales sellados/)).toBeVisible();

  const proposal = await db.opportunityProposal.findFirstOrThrow({
    where: { opportunityId },
    include: { items: true },
    orderBy: { version: "desc" },
  });
  expect(proposal.items).toHaveLength(1);
  expect(proposal.items[0]?.unitPriceCents).toBe(proposalCents);
  expect(proposal.items[0]?.lineTotalCents).toBe(proposalCents);
  expect(proposal.subtotalCents).toBe(variant.priceCents);
  expect(proposal.discountCents).toBe(1n);
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "B2B_PROPOSAL_VERSION_CREATED",
        targetId: proposal.id,
      },
    }),
  ).toBe(1);
  await page.getByRole("tab", { name: /^Versiones de propuesta/ }).click();
  await expect(page.getByRole("heading", { name: /Versión 1/ })).toBeVisible();
});

test("U4 assisted sale validates controls and persists cart, link and cancellation with audit", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await authenticateAdmin(page);
  await page.goto("/admin/venta-asistida", { waitUntil: "domcontentloaded" });
  await page.locator("#assisted-customer").fill("cliente@");
  await expect(page.locator("#assisted-customer-error")).toContainText("correo completo");
  await page.locator("#assisted-customer").fill("");
  await page.locator("#assisted-hours").fill("0");
  await expect(page.locator("#assisted-hours")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#assisted-hours").fill("72");
  await page.getByRole("button", { name: "Crear venta asistida", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/venta-asistida\/[0-9a-f-]+\?creado=1/);
  assistedCartId = page.url().match(/venta-asistida\/([0-9a-f-]+)\?/)?.[1] ?? "";
  expect(assistedCartId).not.toBe("");
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "ASSISTED_CART_CREATED",
        targetId: assistedCartId,
      },
    }),
  ).toBe(1);

  await page.locator("#assisted-sku").fill("SKU CON ESPACIOS");
  await expect(page.locator("#assisted-sku-error")).toContainText("sin espacios");
  await page.locator("#assisted-sku").fill(variant.sku);
  await page.locator("#assisted-variant-quantity").fill("0");
  await expect(page.locator("#assisted-variant-quantity")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#assisted-variant-quantity").fill("1");
  await page.getByRole("button", { name: "Añadir variante", exact: true }).click();
  await expect(page.getByText(/Venta actualizada, auditada/)).toBeVisible();
  expect(await db.cartItem.count({ where: { cartId: assistedCartId } })).toBe(1);

  await page.getByRole("tab", { name: "Resumen, cupón y enlace", exact: true }).click();
  await page.locator("#issue-expiration").fill("0");
  await expect(page.locator("#issue-expiration")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#issue-expiration").fill("2");
  await page.getByRole("button", { name: "Emitir enlace de venta", exact: true }).click();
  await expect(page.getByLabel("Enlace visible solo esta vez")).toBeVisible();
  expect(
    (await db.cart.findUniqueOrThrow({ where: { id: assistedCartId } })).assistedTokenHash,
  ).not.toBeNull();
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "ASSISTED_PAYMENT_LINK_ISSUED",
        targetId: assistedCartId,
      },
    }),
  ).toBe(1);
  await page.getByRole("button", { name: "Cancelar venta e invalidar enlace" }).click();
  await expect
    .poll(async () => (await db.cart.findUniqueOrThrow({ where: { id: assistedCartId } })).status)
    .toBe("CANCELLED");
  expect(
    await db.adminActionLog.count({
      where: {
        actorAdminUserId: adminProfile.id,
        action: "ASSISTED_CART_CANCELLED",
        targetId: assistedCartId,
      },
    }),
  ).toBe(1);
});

test("U4 mounted tabs preserve state and pass WCAG 2.1 AA without overflow at 375px and 1440px", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await authenticateAdmin(page);
  if (!assistedCartId) {
    await page.goto("/admin/venta-asistida", { waitUntil: "domcontentloaded" });
    await page.locator("#assisted-hours").fill("72");
    await page.getByRole("button", { name: "Crear venta asistida", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/venta-asistida\/[0-9a-f-]+\?creado=1/);
    assistedCartId = page.url().match(/venta-asistida\/([0-9a-f-]+)\?/)?.[1] ?? "";
  }
  expect(assistedCartId).not.toBe("");
  const routes = [
    { path: "/admin/crm", tablist: "Módulos del CRM" },
    { path: `/admin/crm/${contactId}`, tablist: "Secciones de la ficha CRM" },
    { path: "/admin/b2b", tablist: "Módulos del canal B2B" },
    { path: `/admin/b2b/${opportunityId}`, tablist: "Secciones de la oportunidad B2B" },
    { path: "/admin/venta-asistida", tablist: null },
    { path: `/admin/venta-asistida/${assistedCartId}`, tablist: "Gestión de la venta asistida" },
  ] as const;

  for (const viewport of [
    { width: 375, height: 812, label: "375px" },
    { width: 1440, height: 900, label: "1440px" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const route of routes) {
      const response = await page.goto(route.path, { waitUntil: "domcontentloaded" });
      expect(response?.status(), `Status for ${route.path}`).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      if (!route.tablist) {
        await expectAccessibleAndNoOverflow(page, `${route.path} ${viewport.label}`);
        continue;
      }
      const tablist = page.getByRole("tablist", { name: route.tablist, exact: true });
      const tabs = tablist.getByRole("tab");
      const count = await tabs.count();
      expect(count, `${route.path} must expose mounted tabs`).toBeGreaterThan(0);
      await tabs.first().focus();
      await tabs.first().press("End");
      await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
      await tabs.last().press("Home");
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
      for (let index = 0; index < count; index += 1) {
        const tab = tabs.nth(index);
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
        const panelId = await tab.getAttribute("aria-controls");
        expect(panelId).toBeTruthy();
        await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
        const visibleText = await page.locator("#admin-content").innerText();
        expect(visibleText).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
        await expectAccessibleAndNoOverflow(
          page,
          `${route.path} tab ${index + 1} ${viewport.label}`,
        );
        await capture(
          page,
          testInfo,
          `u4-${route.path.replaceAll(/[^a-zA-Z0-9]+/g, "-")}-tab-${index + 1}-${viewport.label}`,
        );
      }
    }
  }

  await page.goto(`/admin/crm/${contactId}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Identidad y edición", exact: true }).click();
  const edit = page.locator("details").filter({ hasText: "Editar datos sin revelar PII" });
  await edit.locator("summary").click();
  const givenName = page.locator(`#edit-${contactId}-given`);
  await givenName.fill("Estado conservado U4");
  await page.getByRole("tab", { name: /^Tareas/ }).click();
  await page.getByRole("tab", { name: "Identidad y edición", exact: true }).click();
  await expect(givenName).toHaveValue("Estado Conservado U4");
});
