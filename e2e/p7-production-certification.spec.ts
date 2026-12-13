import { createHmac, randomBytes, randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  createUniqueColombianIdentity,
  passCheckoutTurnstile,
  registerCheckoutTurnstileHooks,
} from "./checkout-turnstile";

registerCheckoutTurnstileHooks();

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const trackGuestCode = "749205";

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };

function secretBuffer(): Buffer {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for E2E.");
  return Buffer.from(secret, "base64");
}

async function authenticateAdmin(page: Page, profile: { authUserId: string; email: string }) {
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

async function expectCertifiedSurface(
  page: Page,
  label: string,
  options: { readonly allowDocTokens?: boolean } = {},
) {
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

  if (!options.allowDocTokens) {
    const visibleText = await page.locator("body").innerText();
    expect(visibleText, `${label} contains unresolved {{`).not.toContain("{{");
    expect(visibleText, `${label} contains unresolved }}`).not.toContain("}}");
  }
}

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 4 });
  const created = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p7-e2e-super-${randomUUID().slice(0, 8)}@example.test`,
      displayName: "Admin P7 Certificador",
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

test("P7 Integral Admin ↔ Storefront: live settings, catalog stock, focused COD checkout, /rastrear OTP, and /admin/pedidos/[id] audit", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /hydration|instant-shell-url-data/i.test(msg.text())) {
      hydrationErrors.push(msg.text());
    }
  });

  const runSuffix = randomUUID().slice(0, 8).toLowerCase();
  const buyerIdentity = createUniqueColombianIdentity();
  const previousSettings = await db.storeSettings.findUnique({ where: { key: "default" } });
  const testAnnouncement = `Envío nacional P7 ${runSuffix}`;
  const testDeliveryPromise = `Entrega certificada P7 en ${runSuffix}`;
  const buyerEmail = `p7-buyer-${runSuffix}@example.test`;

  try {
    // 1. Admin configures live announcement, delivery promise, and COD enabled
    await page.setViewportSize({ width: 1440, height: 900 });
    await authenticateAdmin(page, adminProfile);
    await page.goto("/admin/configuracion", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
    await expect(page.getByRole("heading", { name: "Configuración" })).toBeVisible();

    await page.getByRole("tab", { name: "Tienda, WhatsApp y Campañas" }).click();
    await page.locator("#settings-announcement-message").fill(testAnnouncement);
    await page.getByRole("tab", { name: "Identidad Legal y Correos" }).click();
    await page.locator("#settings-delivery-promise-text").fill(testDeliveryPromise);
    await page.getByRole("tab", { name: "Logística y Pagos" }).click();
    const codCheckbox = page.locator('input[name="codEnabled"]');
    if (!(await codCheckbox.isChecked())) {
      await codCheckbox.check();
    }
    await page.getByRole("button", { name: "Guardar configuración" }).click();
    await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
    await db.storeSettings.update({
      where: { key: "default" },
      data: {
        shippingConfig: {
          ownCarrier: {
            enabled: true,
            label: "Envío propio P7",
            priceCents: "0",
            cutoffHour: 14,
            codEnabled: true,
            zones: { "11001": ["chapinero"] },
          },
        },
      },
    });

    // 2. Verify catalog visibility chip in /admin/catalogo
    await page.goto("/admin/catalogo?q=sony-wh-1000xm5", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Sony WH-1000XM5").first()).toBeVisible();
    await expect(page.getByText("Visible en tienda").first()).toBeVisible();

    // 3. Switch to anonymous public visitor and verify Storefront chrome & live wiring
    await page.context().clearCookies();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const announcementRegion = page.getByRole("region", { name: "Anuncio de la tienda" });
    await expect(announcementRegion).toBeVisible();
    await expect(announcementRegion).toContainText(testAnnouncement);

    const footer = page.locator("footer");
    await expect(footer).toBeVisible();
    await expect(footer.getByTestId("footer-newsletter")).toBeVisible();
    await expect(footer.getByTestId("footer-categories")).toBeVisible();
    await expect(footer.getByTestId("footer-payment-methods")).toBeVisible();

    await page.getByRole("button", { name: "Abrir menú de categorías y marcas" }).click();
    const megaMenu = page.getByRole("region", { name: "Categorías y marcas del catálogo" });
    await expect(megaMenu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(megaMenu).toHaveCount(0);

    await page.keyboard.press("Control+k");
    const searchDialog = page.getByRole("dialog", { name: "Búsqueda rápida de productos" });
    await expect(searchDialog).toBeVisible();
    await searchDialog.getByRole("combobox", { name: "Buscar en el catálogo" }).fill("Sony");
    await expect(searchDialog.getByRole("option").first()).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(searchDialog).toHaveCount(0);

    const cookieBanner = page.getByTestId("cookie-consent-banner");
    if ((await cookieBanner.count()) > 0) {
      await cookieBanner.getByRole("button", { name: "Aceptar todas" }).click();
      await expect(cookieBanner).toHaveCount(0);
    }
    await expectCertifiedSurface(page, "P7 Storefront Home 1440px");

    // 4. PLP & PDP: WhatsApp floating widget + live delivery promise + add to cart
    await page.goto("/productos", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("whatsapp-floating-button")).toBeVisible();

    await page.goto("/producto/sony-wh-1000xm5", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("whatsapp-floating-button")).toBeVisible();
    await expect(page.getByTestId("pdp-colombia-card")).toHaveCount(0);
    const shippingSection = page.getByTestId("pdp-accordion-shipping");
    await expect(shippingSection).toBeVisible();
    await expect(shippingSection).toContainText(testDeliveryPromise);

    await page.getByRole("button", { name: "Añadir al carrito" }).click();
    await expect(page.getByText(/Producto añadido/)).toBeVisible();

    // 5. Cart -> Focused Checkout COD -> Printable Receipt
    await page.goto("/carrito", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu carrito");
    await page.getByRole("link", { name: "Finalizar compra" }).click();
    await expect(page).toHaveURL(/\/checkout$/);

    await expect(page.getByRole("navigation", { name: "Navegación principal" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Anuncio de la tienda" })).toHaveCount(0);
    await expect(page.getByTestId("footer-newsletter")).toHaveCount(0);
    await expect(page.getByTestId("footer-categories")).toHaveCount(0);
    await expect(page.getByTestId("whatsapp-floating-button")).toHaveCount(0);
    await expect(page.getByTestId("home-promo-banner")).toHaveCount(0);
    await expectCertifiedSurface(page, "P7 Focused Checkout 1440px");

    await page.getByLabel(/^Correo electrónico(?:\s*\*)?$/).fill(buyerEmail);
    await page.getByLabel("Nombres").fill("Camila");
    await page.getByLabel("Apellidos").fill("Restrepo");
    await page.getByLabel("Persona que recibe").fill("Camila Restrepo");
    await page.getByLabel(/^Teléfono/).fill(buyerIdentity.phone);
    await page.getByLabel("Documento de identidad").fill(buyerIdentity.documentNumber);
    const municipality = page.getByLabel("Ciudad o municipio");
    await municipality.fill("bogota");
    await page.getByRole("option", { name: /Bogotá, D\.C\./i }).click();
    await expect(page.locator('input[name="departmentCode"]')).toHaveValue("11");
    await page.locator("#checkout-via-type").selectOption("Carrera");
    await page.locator("#checkout-via-number").fill("7");
    await page.locator("#checkout-cruce-number").fill("71-21");
    await expect(page.locator("#checkout-locality")).toHaveValue("chapinero");

    await page.getByRole("button", { name: "Continuar al paso 2" }).click();
    await expect(page.getByText(/Destino:/)).toBeVisible();
    await expect(page.locator('input[name="selectedShippingQuoteId"]:checked')).toHaveCount(1, {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Continuar al paso 3" }).click();

    const retractoNotice = page.getByTestId("checkout-retracto-notice");
    await expect(retractoNotice).toBeVisible();
    await expect(retractoNotice).toContainText("5 días hábiles");
    await expect(retractoNotice).toContainText("Ley 1480 de 2011");

    const codRadio = page.locator('input[name="paymentMethod"][value="COD"]');
    await expect(codRadio).toBeVisible();
    await codRadio.check();
    await page.locator('input[name="termsAccepted"]').check();
    await page.locator('input[name="dataProcessingAccepted"]').check();
    await passCheckoutTurnstile(page);
    await page.getByRole("button", { name: "Registrar pedido e iniciar pago" }).click();

    await expect(page).toHaveURL(/\/recibo\/[A-Za-z0-9_-]+/);
    await expect(page.getByRole("button", { name: "Imprimir comprobante" })).toBeVisible();
    await expect(page.getByText(/Este documento no acredita ningún cobro/)).toBeVisible();
    await expectCertifiedSurface(page, "P7 Printable Receipt 1440px");

    const receiptText = await page.getByRole("main").innerText();
    const orderMatch = /Pedido\s+(MNT-\d{4}-\d+)/.exec(receiptText);
    expect(orderMatch?.[1], "Receipt must display created order number").toBeTruthy();
    const createdOrderNumber = orderMatch![1]!;

    const createdOrder = await db.order.findFirst({
      where: { orderNumber: createdOrderNumber },
      select: { id: true, orderNumber: true, totalCents: true },
    });
    expect(createdOrder, "Order must persist in PostgreSQL").not.toBeNull();

    // 6. Public /rastrear OTP request + verification
    await page.goto("/rastrear", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Número de pedido").fill(createdOrderNumber);
    await page.getByLabel(/^Correo electrónico(?:\s*\*)?$/).fill(buyerEmail);
    await page.getByRole("button", { name: "Enviar código de seguimiento" }).click();
    await expect(
      page.getByText(/Si el número de pedido y el correo coinciden con una compra activa/),
    ).toBeVisible();

    const challenge = await db.guestOrderChallenge.findFirst({
      where: { orderId: createdOrder!.id },
      orderBy: { createdAt: "desc" },
    });
    expect(challenge, "GuestOrderChallenge must be persisted").not.toBeNull();

    if (challenge!.status !== "CONSUMED" && challenge!.status !== "EXPIRED") {
      await db.guestOrderChallenge.update({
        where: { id: challenge!.id },
        data: { status: "EXPIRED" },
      });
    }
    const deterministicChallengeId = randomUUID();
    const deterministicHash = createHmac("sha256", secretBuffer())
      .update(
        `guest-order-access:v1:${deterministicChallengeId}:${createdOrder!.id}:${trackGuestCode}`,
      )
      .digest();
    await db.guestOrderChallenge.create({
      data: {
        id: deterministicChallengeId,
        orderId: createdOrder!.id,
        idempotencyKey: `e2e-p7-track-${runSuffix}`,
        codeHash: deterministicHash,
        requestIpHash: randomBytes(32),
        status: "SENT",
        lastSentAt: new Date(),
        providerMessageId: `msg_p7_${runSuffix}`,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });

    await page.getByLabel("Dígito 1 de 6").fill(trackGuestCode);
    await page.getByRole("button", { name: "Consultar pedido" }).click();
    await expect(page.getByText(`Pedido ${createdOrderNumber}`)).toBeVisible();
    await expect(page.getByTestId("order-timeline")).toBeVisible();
    await expectCertifiedSurface(page, "P7 Track Order OTP Result 1440px");

    // 7. Re-authenticate Admin (aal2) -> inspect /admin/pedidos/[id] (1440px & 375px), ? drawer, and /admin/ayuda
    await authenticateAdmin(page, adminProfile);
    await page.goto(`/admin/pedidos/${createdOrder!.id}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1, name: createdOrderNumber })).toBeVisible();
    await expect(page.locator("#linea-tiempo")).toBeVisible();
    await expectCertifiedSurface(page, `P7 Admin Order Detail ${createdOrderNumber} 1440px`);
    await page.setViewportSize({ width: 375, height: 812 });
    await expectCertifiedSurface(page, `P7 Admin Order Detail ${createdOrderNumber} 375px`);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByTestId("admin-contextual-help-trigger").click();
    const helpDrawer = page.getByTestId("admin-contextual-help-drawer");
    await expect(helpDrawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(helpDrawer).toHaveCount(0);

    await page.goto("/admin/ayuda", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Centro de ayuda y novedades" })).toBeVisible();
    await expectCertifiedSurface(page, "P7 Admin Ayuda 1440px");

    expect(pageErrors, "Zero uncaught page errors").toEqual([]);
    expect(hydrationErrors, "Zero hydration errors").toEqual([]);
  } finally {
    const prevConfig = (previousSettings?.storefrontConfig ?? {}) as {
      announcementBar?: { message?: string };
      policies?: { deliveryPromiseText?: string };
    };
    const restoreCod = previousSettings?.codEnabled ?? true;
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await authenticateAdmin(page, adminProfile);
      await page.goto("/admin/configuracion", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("button", { name: "Guardar configuración" })).toBeEnabled();
      await page.getByRole("tab", { name: "Tienda, WhatsApp y Campañas" }).click();
      await page
        .locator("#settings-announcement-message")
        .fill(prevConfig.announcementBar?.message ?? "");
      await page.getByRole("tab", { name: "Identidad Legal y Correos" }).click();
      await page
        .locator("#settings-delivery-promise-text")
        .fill(prevConfig.policies?.deliveryPromiseText ?? "");
      await page.getByRole("tab", { name: "Logística y Pagos" }).click();
      const codCheckbox = page.locator('input[name="codEnabled"]');
      if (restoreCod !== (await codCheckbox.isChecked())) {
        if (restoreCod) await codCheckbox.check();
        else await codCheckbox.uncheck();
      }
      await page.getByRole("button", { name: "Guardar configuración" }).click();
      await expect(page.getByText(/Configuración guardada/i)).toBeVisible();
    } catch {
      if (previousSettings) {
        await db.storeSettings
          .update({
            where: { key: "default" },
            data: {
              codEnabled: previousSettings.codEnabled,
              storefrontConfig: previousSettings.storefrontConfig ?? {},
            },
          })
          .catch(() => undefined);
      }
    }
    await db.storeSettings.updateMany({
      where: { key: "default" },
      data: { shippingConfig: previousSettings?.shippingConfig ?? {} },
    });
  }
});

test("P7 Cross-Surface Certification Matrix: WCAG 2.1 AA, zero horizontal overflow (375px & 1440px), and zero unresolved tokens", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const pageErrors: string[] = [];
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /hydration|instant-shell-url-data/i.test(msg.text())) {
      hydrationErrors.push(msg.text());
    }
  });

  const storefrontRoutes = [
    "/",
    "/productos",
    "/producto/sony-wh-1000xm5",
    "/comparar?productos=sony-wh-1000xm5,jbl-charge-5",
    "/carrito",
    "/rastrear",
    "/empresas",
    "/ayuda",
    "/legal",
    "/legal/privacidad",
  ];
  const adminRoutes = [
    "/admin/hoy",
    "/admin/catalogo",
    "/admin/inventario",
    "/admin/pedidos",
    "/admin/configuracion",
    "/admin/ayuda",
  ];

  await page.context().clearCookies();
  for (const route of storefrontRoutes) {
    for (const viewport of [
      { width: 1440, height: 900, label: "1440px" },
      { width: 375, height: 812, label: "375px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status() ?? 500, `HTTP status for ${route}`).toBeLessThan(400);
      await expectCertifiedSurface(page, `Storefront ${route} ${viewport.label}`);
    }
  }

  await authenticateAdmin(page, adminProfile);
  for (const route of adminRoutes) {
    for (const viewport of [
      { width: 1440, height: 900, label: "1440px" },
      { width: 375, height: 812, label: "375px" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status() ?? 500, `HTTP status for ${route}`).toBeLessThan(400);
      await expectCertifiedSurface(page, `Admin ${route} ${viewport.label}`, {
        allowDocTokens: route === "/admin/configuracion",
      });
    }
  }

  expect(pageErrors, "Zero uncaught page errors across certification matrix").toEqual([]);
  expect(hydrationErrors, "Zero hydration errors across certification matrix").toEqual([]);
});
