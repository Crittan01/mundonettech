import { randomBytes, randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken, parseHmacSecret } from "../packages/core/dist/index.js";
import { NewsletterService, createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";
import { retireTemporaryStockLocation } from "./canonical-state";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();

let db: ReturnType<typeof createDatabaseClient>;
let adminProfile: { id: string; authUserId: string; email: string };
let seededProductSlug = "";
let seededCategorySlug = "";
let seededReviewId = "";
let seededLocationId = "";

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
  const created = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p2-e2e-admin-${runSuffix}@example.test`,
      displayName: "Admin P2 E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  adminProfile = {
    id: created.id,
    authUserId: created.authUserId,
    email: created.email,
  };

  // Seed a published featured verified review on an existing active product so Home & ProductCard show real ratings
  const activeProduct = await db.product.findFirst({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      slug: { not: "jbl-charge-5" },
      category: { deletedAt: null },
      variants: { some: { status: "ACTIVE", deletedAt: null } },
    },
    include: {
      category: { select: { slug: true } },
      variants: { where: { status: "ACTIVE", deletedAt: null }, take: 1 },
    },
  });

  expect(activeProduct, "E2E requires at least one active seeded product").not.toBeNull();
  const activeVariant = activeProduct?.variants[0];
  expect(activeVariant, "Active product must have an active variant").toBeDefined();
  if (!activeProduct || !activeVariant) {
    throw new Error("E2E requires at least one active seeded product with an active variant.");
  }

  seededProductSlug = activeProduct.slug;
  seededCategorySlug = activeProduct.category.slug;
  {
    const buyer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-e2e-reviewer-${runSuffix}@example.test`,
        givenName: "Andres",
        familyName: "Vargas",
        status: "ACTIVE",
      },
    });
    const order = await db.order.create({
      data: {
        orderNumber: `MNT-2026-R${runSuffix.slice(0, 5).toUpperCase()}`,
        customerId: buyer.id,
        emailSnapshot: buyer.email,
        recipientNameSnapshot: "Andres Vargas",
        phoneE164Snapshot: "+573001112233",
        buyerDocumentTypeSnapshot: "13",
        buyerDocumentNumberSnapshot: "1020304050",
        orderStatus: "CONFIRMED",
        paymentStatus: "PAID",
        fulfillmentStatus: "FULFILLED",
        fulfillmentMethod: "HOME_DELIVERY",
        taxRegime: "NO_RESPONSABLE_IVA",
        subtotalCents: activeVariant.priceCents,
        discountCents: 0n,
        taxCents: 0n,
        shippingCents: 0n,
        totalCents: activeVariant.priceCents,
        confirmedAt: new Date(),
      },
    });
    const location = await db.stockLocation.create({
      data: {
        code: `P2-REV-${runSuffix.toUpperCase()}`,
        name: "Bodega P2 E2E",
        type: "LOCAL_MAIN",
      },
    });
    seededLocationId = location.id;
    const orderItem = await db.orderItem.create({
      data: {
        orderId: order.id,
        variantId: activeVariant.id,
        titleSnapshot: activeProduct.name,
        productSlugSnapshot: activeProduct.slug,
        skuSnapshot: activeVariant.sku,
        quantity: 1,
        unitPriceCents: activeVariant.priceCents,
        unitCostWacCents: activeVariant.costCents,
        discountCents: 0n,
        taxCents: 0n,
        lineTotalCents: activeVariant.priceCents,
      },
    });
    const deliveredAt = new Date();
    const shipment = await db.shipment.create({
      data: {
        orderId: order.id,
        originLocationId: location.id,
        kind: "DELIVERY",
        status: "DELIVERED",
        promisedAt: deliveredAt,
        deliveredAt,
      },
    });
    await db.shipmentItem.create({
      data: {
        shipmentId: shipment.id,
        orderItemId: orderItem.id,
        quantity: 1,
        declaredValueCents: activeVariant.priceCents,
      },
    });
    const createdReview = await db.review.create({
      data: {
        orderItemId: orderItem.id,
        productId: activeProduct.id,
        requesterCustomerId: buyer.id,
        idempotencyKey: `p2-e2e-rev-${runSuffix}`,
        requestHash: Uint8Array.from(randomBytes(32)),
        rating: 5,
        title: `Excelente experiencia P2 ${runSuffix}`,
        body: "Entrega puntual en Colombia, empaque seguro y equipo original verificado.",
        authorDisplayName: "Andres V.",
        status: "PUBLISHED",
        featured: false,
        moderatedByAdminUserId: adminProfile.id,
        moderatedAt: new Date(),
      },
    });
    seededReviewId = createdReview.id;
  }
});

test.afterAll(async () => {
  if (!db) return;
  if (seededReviewId) {
    await db.review
      .update({
        where: { id: seededReviewId },
        data: { status: "REJECTED", featured: false },
      })
      .catch(() => undefined);
  }
  if (seededLocationId) {
    await retireTemporaryStockLocation(db, seededLocationId).catch(() => undefined);
  }
  await db.$disconnect();
});

test("P2 Footer 4 columns, Newsletter Ley 1581 + /admin/newsletter + 1-click RFC 8058 unsubscribe", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const subscriberEmail = `p2-club-${runSuffix}@example.test`;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // Resolve cookies first so footer & interactive areas are fully clear
  const cookieBanner = page.getByTestId("cookie-consent-banner");
  if (await cookieBanner.isVisible()) {
    await cookieBanner.getByRole("button", { name: "Solo necesarias" }).click();
    await expect(cookieBanner).toBeHidden();
  }

  // Verify 4-column footer landmarks, live categories, payment badges, WhatsApp link, SIC, and cookie trigger
  const footer = page.locator("footer");
  await expect(footer.getByTestId("footer-newsletter")).toBeVisible();
  await expect(footer.getByTestId("footer-categories")).toBeVisible();
  await expect(footer.getByTestId("footer-whatsapp-link")).toHaveAttribute("href", /wa\.me/);
  await expect(footer.getByTestId("footer-payment-methods")).toBeVisible();
  await expect(footer.getByRole("link", { name: /Rastrear tu pedido/i })).toBeVisible();
  await expect(
    footer.getByRole("link", { name: /Superintendencia de Industria y Comercio/i }),
  ).toBeVisible();
  await expect(footer.getByRole("button", { name: /Configurar cookies/i })).toBeVisible();

  // Negative test: submit without Ley 1581 consent checkbox
  const newsletterBox = footer.getByTestId("footer-newsletter");
  const newsletterEmail = newsletterBox.locator('input[type="email"]');
  await expect(newsletterBox.getByRole("button", { name: "Suscribirme" })).toBeEnabled();
  await newsletterEmail.fill(subscriberEmail);
  await newsletterBox.getByRole("button", { name: "Suscribirme" }).click();
  await expect(newsletterBox.getByTestId("newsletter-error")).toBeVisible();

  // Positive test: accept Ley 1581 consent and subscribe
  await newsletterBox.locator('input[type="checkbox"]').check();
  await newsletterBox.getByRole("button", { name: "Suscribirme" }).click();
  await expect(newsletterBox.getByTestId("newsletter-success")).toBeVisible();

  // Check accessibility & zero overflow on desktop and mobile
  await expectAccessibleAndNoOverflow(page, "Home 1440px P2");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Home 375px P2");

  // Verify Contact + Consent persisted in DB and visible (masked) in /admin/newsletter
  const contact = await db.contact.findFirst({
    where: { email: subscriberEmail, status: "ACTIVE" },
  });
  expect(contact).not.toBeNull();

  // Anonymous access to /admin/newsletter redirects cleanly to /admin/login
  await page.context().clearCookies();
  await page.goto("/admin/newsletter", { waitUntil: "domcontentloaded" });
  expect(new URL(page.url()).pathname).toBe("/admin/login");

  await page.setViewportSize({ width: 1440, height: 900 });
  await authenticateAdmin(page, adminProfile);
  await page.goto("/admin/newsletter", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Newsletter y suscriptores" })).toBeVisible();
  await expect(page.getByTestId("admin-newsletter-row").first()).toBeVisible();
  // Ensure raw email is never leaked in Admin HTML
  const adminHtml = await page.content();
  expect(adminHtml).not.toContain(subscriberEmail);
  await expectAccessibleAndNoOverflow(page, "Admin Newsletter 1440px");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Admin Newsletter 375px");
  await page.setViewportSize({ width: 1440, height: 900 });

  // Exercise 1-click RFC 8058 unsubscribe endpoint (/email/baja/nl.<contactId>.<sig>)
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  expect(secret).toBeTruthy();
  const nlService = new NewsletterService(db, {
    hmacSecret: Buffer.from(parseHmacSecret(secret!)).toString("base64"),
  });
  const unsubToken = nlService.createUnsubscribeToken(contact!.id, subscriberEmail);

  await page.goto(`/email/baja/${unsubToken}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: /Confirmar baja/i })).toBeVisible();
  await page.getByRole("button", { name: "Confirmar baja" }).click();
  await expect(page.getByRole("heading", { name: /Baja confirmada/i })).toBeVisible();
});

test("P2 WhatsApp floating button is exclusive to catalog/PDP and repositions cleanly with Cookies", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.context().clearCookies();

  // Hidden on Home
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("whatsapp-floating-button")).toHaveCount(0);

  // Visible on /productos and repositioned above open cookie banner (375px and 1440px)
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/productos", { waitUntil: "domcontentloaded" });
  const cookieBanner = page.getByTestId("cookie-consent-banner");
  const waButton = page.getByTestId("whatsapp-floating-button");
  await expect(cookieBanner).toBeVisible();
  await expect(waButton).toBeVisible();
  await expect(waButton).toHaveAttribute("data-repositioned", "1");

  await expect
    .poll(async () => {
      const bannerBox = await cookieBanner.boundingBox();
      const waBox = await waButton.boundingBox();
      if (!bannerBox || !waBox) return false;
      return waBox.y + waBox.height <= bannerBox.y - 4;
    })
    .toBe(true);
  await expectAccessibleAndNoOverflow(page, "Catalog 375px P2");

  // Also check repositioned WhatsApp and a11y/overflow on 1440px desktop
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(waButton).toHaveAttribute("data-repositioned", "1");
  await expect
    .poll(async () => {
      const bannerBox = await cookieBanner.boundingBox();
      const waBox = await waButton.boundingBox();
      if (!bannerBox || !waBox) return false;
      return waBox.y + waBox.height <= bannerBox.y - 4;
    })
    .toBe(true);
  await expectAccessibleAndNoOverflow(page, "Catalog 1440px P2");

  // After resolving cookies, WhatsApp button returns to normal bottom position
  await cookieBanner.getByRole("button", { name: "Solo necesarias" }).click();
  await expect(cookieBanner).toBeHidden();
  await expect(waButton).toHaveAttribute("data-repositioned", "0");

  // Visible on category page (/categoria/[slug])
  await page.goto(`/categoria/${seededCategorySlug}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("whatsapp-floating-button")).toBeVisible();

  // Visible on PDP with contextual floating WhatsApp (no duplicate inline button or 8-chip payment card)
  await page.goto(`/producto/${seededProductSlug}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("whatsapp-floating-button")).toBeVisible();
  await expect(page.getByTestId("whatsapp-floating-button")).toHaveAttribute("href", /wa\.me/);
  await expect(page.getByTestId("pdp-whatsapp-link")).toHaveCount(0);
  await expect(page.getByTestId("pdp-colombia-card")).toHaveCount(0);
  await expect(page.getByTestId("pdp-micro-trust")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "PDP 1440px P2");
  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "PDP 375px P2");

  // Hidden on /checkout and /admin
  await page.goto("/checkout", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("whatsapp-floating-button")).toHaveCount(0);
  await expect(page.getByTestId("home-promo-banner")).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await authenticateAdmin(page, adminProfile);
  await page.goto("/admin/hoy", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("whatsapp-floating-button")).toHaveCount(0);
  await expect(page.getByTestId("home-promo-banner")).toHaveCount(0);
});

test("P2 Verified reviews propagate from /admin/resenas to Home & ProductCard and Home promo banner waits for cookies (1x/session)", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Feature the seeded published review from /admin/resenas -> triggers immediate updateTag("storefront:reviews", "storefront:home", "reviews")
  await authenticateAdmin(page, adminProfile);
  await page.goto("/admin/resenas?estado=PUBLISHED", { waitUntil: "domcontentloaded" });
  await page.locator("tbody tr").first().getByRole("button", { name: "Moderar" }).click();
  const reviewDrawer = page.getByTestId("review-moderation-drawer");
  const featureBtn = reviewDrawer.getByRole("button", { name: "Destacar en Home (MFA)" });
  await expect(featureBtn).toBeVisible();
  await featureBtn.click();
  await expect(
    reviewDrawer.getByRole("button", { name: "Quitar de destacadas (MFA)" }),
  ).toBeVisible();

  await page.context().clearCookies();
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // Verified reviews section visible on Home and ProductCard star rating visible
  const reviewsSection = page.getByTestId("home-verified-reviews");
  await expect(reviewsSection).toBeVisible();
  await expect(page.getByTestId("home-review-card").first()).toBeVisible();
  await expect(page.getByTestId("home-review-card").first()).toHaveAttribute(
    "data-review-featured",
    "1",
  );
  await page.goto("/productos", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("product-card-rating").first()).toBeVisible();
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // Before resolving cookies: promo banner MUST NOT collide with cookie banner
  const cookieBanner = page.getByTestId("cookie-consent-banner");
  await expect(cookieBanner).toBeVisible();
  await expect(page.getByTestId("home-promo-banner")).toHaveCount(0);

  // Resolve cookies -> promo banner appears once
  await cookieBanner.getByRole("button", { name: "Solo necesarias" }).click();
  await expect(cookieBanner).toBeHidden();
  const promoBanner = page.getByTestId("home-promo-banner");
  await expect(promoBanner).toBeVisible();

  // Dismiss promo banner and reload -> must NOT reappear in the same browser session
  await promoBanner.getByRole("button", { name: "Cerrar promoción destacada" }).click();
  await expect(promoBanner).toBeHidden();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("home-promo-banner")).toHaveCount(0);
});
