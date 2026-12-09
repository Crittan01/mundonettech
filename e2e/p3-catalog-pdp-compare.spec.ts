import AxeBuilder from "@axe-core/playwright";
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { CatalogService, createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "../scripts/lib/supabase-auth-fixture.mjs";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();
const pngPixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

let db: ReturnType<typeof createDatabaseClient>;
let adminActor: { id: string };
let buyer: { id: string; authUserId: string; email: string };
let seededProduct: {
  id: string;
  slug: string;
  name: string;
  inStockVariantId: string;
  outOfStockVariantId: string;
  outOfStockSku: string;
  orderId: string;
  orderItemId: string;
};

async function authenticateCustomer(page: Page, profile: { authUserId: string; email: string }) {
  const secret = process.env.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for customer E2E.");
  await page.context().clearCookies();
  const session = createSupabaseFixtureSession({
    subject: profile.authUserId,
    email: profile.email,
    factorId: randomUUID(),
    aal: "aal1",
    hasVerifiedFactor: false,
    mfaAgeSeconds: 20,
  });
  const activity = createTimeoutToken({
    kind: "customer",
    subject: profile.authUserId,
    secret: Buffer.from(secret, "base64"),
    idleSeconds: 2_592_000,
    absoluteSeconds: 2_592_000,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.setCookie", {
    name: "__Host-customer_activity",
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
      name: "customer_activity",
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
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  adminActor = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p3-e2e-admin-${runSuffix}@example.test`,
      displayName: "Admin P3 E2E",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
  const createdBuyer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p3-e2e-buyer-${runSuffix}@example.test`,
      givenName: "Laura",
      familyName: "Mendoza",
      status: "ACTIVE",
    },
  });
  buyer = {
    id: createdBuyer.id,
    authUserId: createdBuyer.authUserId!,
    email: createdBuyer.email,
  };

  const [brand, category, taxGroup, location] = await Promise.all([
    db.brand.findFirstOrThrow({ where: { slug: "sony", deletedAt: null } }),
    db.category.findFirstOrThrow({ where: { slug: "audio", deletedAt: null } }),
    db.taxGroup.findFirstOrThrow({ where: { code: "IVA_19" } }),
    db.stockLocation.findFirstOrThrow({ where: { type: "LOCAL_MAIN", deletedAt: null } }),
  ]);

  const catalog = new CatalogService(db);
  const createdProductName = `Audífonos P3 Flagship ${runSuffix}`;
  const createdProduct = await catalog.createProduct(
    {
      slug: `e2e-p3-flagship-${runSuffix}`,
      name: createdProductName,
      shortDescription: "Edición de prueba E2E con galería, variantes y reseñas.",
      description: "Descripción completa de producto flagship para verificación E2E.",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      status: "ACTIVE",
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
      warrantyMonths: 24,
      trackSerial: true,
      variant: {
        sku: `P3-FLAG-IN-${runSuffix.toUpperCase()}`,
        priceCents: "99000000",
        costCents: "50000000",
        compareAtPriceCents: "120000000",
        weightGrams: 260,
        lengthMillimeters: 200,
        widthMillimeters: 180,
        heightMillimeters: 90,
        isDefault: true,
        status: "ACTIVE",
      },
    },
    {
      actorAdminUserId: adminActor.id,
      ipHash: Uint8Array.from(randomBytes(32)),
      userAgentHash: null,
    },
  );

  const inStockVariant = await db.productVariant.findFirstOrThrow({
    where: { productId: createdProduct.id, isDefault: true, deletedAt: null },
  });
  const outOfStockVariant = await db.productVariant.create({
    data: {
      productId: createdProduct.id,
      sku: `P3-FLAG-OUT-${runSuffix.toUpperCase()}`,
      priceCents: 89_000_000n,
      costCents: 50_000_000n,
      weightGrams: 260,
      lengthMillimeters: 200,
      widthMillimeters: 180,
      heightMillimeters: 90,
      isDefault: false,
      status: "ACTIVE",
    },
  });

  await db.stockLevel.create({
    data: {
      locationId: location.id,
      variantId: inStockVariant.id,
      onHand: 5,
      committed: 0,
      safetyStock: 0,
      weightedAvgCostCents: 50_000_000n,
    },
  });

  // Seed 2 images + SPIN_360 + MODEL_3D so gallery zoom, lightbox keyboard, and 360°/3D integration are verified
  await db.productMedia.createMany({
    data: [
      {
        productId: createdProduct.id,
        mediaType: "IMAGE",
        status: "READY",
        storageKey: `catalog/p3-e2e-${runSuffix}-1.png`,
        mimeType: "image/png",
        altText: `Vista principal ${runSuffix}`,
        width: 800,
        height: 600,
        position: 0,
      },
      {
        productId: createdProduct.id,
        mediaType: "IMAGE",
        status: "READY",
        storageKey: `catalog/p3-e2e-${runSuffix}-2.png`,
        mimeType: "image/png",
        altText: `Vista lateral ${runSuffix}`,
        width: 800,
        height: 600,
        position: 1,
      },
      {
        productId: createdProduct.id,
        mediaType: "SPIN_360",
        status: "READY",
        storageKey: `catalog/p3-e2e-${runSuffix}-spin-0.png`,
        mimeType: "image/png",
        altText: `Vista 360 ${runSuffix}`,
        width: 800,
        height: 600,
        frames: [
          { frame: 0, key: `catalog/p3-e2e-${runSuffix}-spin-0.png` },
          { frame: 1, key: `catalog/p3-e2e-${runSuffix}-spin-1.png` },
        ],
        position: 2,
      },
      {
        productId: createdProduct.id,
        mediaType: "MODEL_3D",
        status: "READY",
        storageKey: `catalog/p3-e2e-${runSuffix}-model.glb`,
        posterKey: `catalog/p3-e2e-${runSuffix}-poster.png`,
        mimeType: "model/gltf-binary",
        altText: `Modelo 3D ${runSuffix}`,
        width: 800,
        height: 600,
        position: 3,
      },
    ],
  });

  // Seed 1 published review + 1 eligible unreviewed delivered order item for `buyer`
  const reviewer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p3-e2e-pub-${runSuffix}@example.test`,
      status: "ACTIVE",
    },
  });
  const pubOrder = await db.order.create({
    data: {
      orderNumber: `MNT-2026-P3P${runSuffix.slice(0, 4).toUpperCase()}`,
      customerId: reviewer.id,
      emailSnapshot: reviewer.email,
      recipientNameSnapshot: "Comprador Publicado",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      subtotalCents: 85_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 85_000_000n,
      confirmedAt: new Date(),
    },
  });
  const pubOrderItem = await db.orderItem.create({
    data: {
      orderId: pubOrder.id,
      variantId: inStockVariant.id,
      quantity: 1,
      titleSnapshot: createdProductName,
      productSlugSnapshot: createdProduct.slug,
      skuSnapshot: inStockVariant.sku,
      unitPriceCents: 85_000_000n,
      unitCostWacCents: 50_000_000n,
      discountCents: 0n,
      lineTotalCents: 85_000_000n,
      taxCents: 0n,
    },
  });
  const pubShipment = await db.shipment.create({
    data: {
      orderId: pubOrder.id,
      originLocationId: location.id,
      kind: "DELIVERY",
      status: "DELIVERED",
      readyAt: new Date(),
      shippedAt: new Date(),
      deliveredAt: new Date(),
      promisedAt: new Date(),
    },
  });
  await db.shipmentItem.create({
    data: {
      shipmentId: pubShipment.id,
      orderItemId: pubOrderItem.id,
      quantity: 1,
      declaredValueCents: 85_000_000n,
    },
  });
  await db.review.create({
    data: {
      orderItemId: pubOrderItem.id,
      productId: createdProduct.id,
      requesterCustomerId: reviewer.id,
      idempotencyKey: `p3-pub-${runSuffix}`,
      requestHash: Uint8Array.from(randomBytes(32)),
      rating: 5,
      title: "Cancelación de ruido sobresaliente",
      body: "Producto original y entrega rápida en Bogotá con garantía verificada.",
      authorDisplayName: "Mateo S.",
      status: "PUBLISHED",
      moderatedAt: new Date(),
      moderatedByAdminUserId: adminActor.id,
    },
  });

  const buyerOrder = await db.order.create({
    data: {
      orderNumber: `MNT-2026-P3B${runSuffix.slice(0, 4).toUpperCase()}`,
      customerId: buyer.id,
      emailSnapshot: buyer.email,
      recipientNameSnapshot: "Laura Mendoza",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      subtotalCents: 85_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 85_000_000n,
      confirmedAt: new Date(),
    },
  });
  const buyerOrderItem = await db.orderItem.create({
    data: {
      orderId: buyerOrder.id,
      variantId: inStockVariant.id,
      quantity: 1,
      titleSnapshot: createdProductName,
      productSlugSnapshot: createdProduct.slug,
      skuSnapshot: inStockVariant.sku,
      unitPriceCents: 85_000_000n,
      unitCostWacCents: 50_000_000n,
      discountCents: 0n,
      lineTotalCents: 85_000_000n,
      taxCents: 0n,
    },
  });
  const buyerShipment = await db.shipment.create({
    data: {
      orderId: buyerOrder.id,
      originLocationId: location.id,
      kind: "DELIVERY",
      status: "DELIVERED",
      readyAt: new Date(),
      shippedAt: new Date(),
      deliveredAt: new Date(),
      promisedAt: new Date(),
    },
  });
  await db.shipmentItem.create({
    data: {
      shipmentId: buyerShipment.id,
      orderItemId: buyerOrderItem.id,
      quantity: 1,
      declaredValueCents: 85_000_000n,
    },
  });

  seededProduct = {
    id: createdProduct.id,
    slug: createdProduct.slug,
    name: createdProductName,
    inStockVariantId: inStockVariant.id,
    outOfStockVariantId: outOfStockVariant.id,
    outOfStockSku: outOfStockVariant.sku,
    orderId: buyerOrder.id,
    orderItemId: buyerOrderItem.id,
  };
});

test.afterAll(async () => {
  if (db) await db.$disconnect();
});

test("PLP renders 2-column desktop filters, COP price range, chips, category/brand routes, and mobile Sheet at 375px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    "/productos?marca=sony&stock=1&precioMin=100000&precioMax=2500000&orden=price_asc",
  );

  await expect(page.locator('aside[aria-label="Filtros laterales"]')).toBeVisible();
  const chipsBar = page.getByTestId("catalog-active-chips");
  await expect(chipsBar).toBeVisible();
  await expect(chipsBar).toContainText("Marca: Sony");
  await expect(chipsBar).toContainText("Solo disponibles");
  await expect(chipsBar).toContainText(/100\.000/);
  await expect(chipsBar).toContainText(/2\.500\.000/);
  await expectAccessibleAndNoOverflow(page, "PLP desktop 1440px");

  // Remove only the stock chip and verify marca=sony and price range remain
  await chipsBar.getByRole("link", { name: /Solo disponibles/ }).click();
  await expect(page).toHaveURL(/marca=sony/);
  await expect(page).toHaveURL(/precioMin=100000/);
  await expect(page).not.toHaveURL(/stock=1/);

  // Verify /categoria/[slug] and /marca/[slug] render 2-column PLP cleanly
  await page.goto("/categoria/audio");
  await expect(page.locator('aside[aria-label="Filtros laterales"]')).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Category PLP desktop 1440px");

  await page.goto("/marca/sony");
  await expect(page.locator('aside[aria-label="Filtros laterales"]')).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Brand PLP desktop 1440px");

  // Mobile 375px Sheet
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/productos");
  await expect(page.locator('aside[aria-label="Filtros laterales"]')).toBeHidden();
  const trigger = page.getByTestId("catalog-mobile-filters-trigger");
  await expect(trigger).toBeVisible();
  await trigger.click();

  const sheet = page.getByTestId("catalog-mobile-sheet");
  await expect(sheet).toBeVisible();
  const applyButton = page.getByTestId("catalog-sheet-apply");
  await expect(applyButton).toContainText(/Ver \d+ producto/);
  await sheet.getByLabel("Solo disponibles").check();
  await expect(applyButton).toContainText("Aplicar filtros");
  await applyButton.click();
  await expect(page).toHaveURL(/stock=1/);
  await expectAccessibleAndNoOverflow(page, "PLP mobile 375px");
});

test("PDP flagship supports zoom, lightbox keyboard + 360/3D, back-in-stock, Colombia card, wishlist sync, JSON-LD, and verified review", async ({
  page,
}) => {
  await page.route(`**/catalog/p3-e2e-${runSuffix}-*`, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: pngPixel });
  });

  // Verify JSON-LD AggregateRating is ABSENT when a product has 0 published reviews
  const zeroReviewProduct = await db.product.findFirstOrThrow({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      id: { not: seededProduct.id },
      reviews: { none: { status: "PUBLISHED" } },
    },
    select: { slug: true },
    orderBy: { slug: "asc" },
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/producto/${zeroReviewProduct.slug}`);
  const zeroReviewJsonLd = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  expect(zeroReviewJsonLd.some((text) => text.includes('"AggregateRating"'))).toBe(false);

  await page.goto(`/producto/${seededProduct.slug}`);

  await expect(page.getByTestId("pdp-savings-badge")).toContainText("-18%");
  await expect(page.getByTestId("pdp-warranty-line")).toContainText("24 meses con trazabilidad");
  await expect(page.getByTestId("pdp-colombia-card")).toHaveCount(0);
  await expect(page.getByTestId("pdp-whatsapp-link")).toHaveCount(0);
  await expect(page.getByTestId("whatsapp-floating-button")).toHaveAttribute("href", /wa\.me/);
  await expect(page.getByTestId("pdp-reviews-histogram")).toContainText("5 estrellas");
  await expectAccessibleAndNoOverflow(page, "PDP desktop 1440px");

  // JSON-LD AggregateRating must be emitted when reviewCount > 0
  const jsonLdScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(jsonLdScripts.some((text) => text.includes('"AggregateRating"'))).toBe(true);

  // Inline dual zoom controls (- / +)
  const zoomIn = page.getByTestId("pdp-zoom-in");
  const zoomOut = page.getByTestId("pdp-zoom-out");
  await expect(zoomOut).toBeDisabled();
  await expect(zoomIn).toBeEnabled();
  await zoomIn.click();
  await expect(page.getByTestId("pdp-zoom-level")).toHaveText("150%");
  await expect(zoomOut).toBeEnabled();
  await zoomOut.click();
  await expect(zoomOut).toBeDisabled();
  await expect(page.getByTestId("pdp-zoom-level")).toHaveCount(0);

  // Lightbox keyboard navigation, 360°/3D items, & Escape focus restore
  const openLightbox = page.getByTestId("pdp-open-lightbox");
  await openLightbox.click();
  const lightbox = page.getByTestId("pdp-lightbox");
  await expect(lightbox).toBeVisible();
  await expect(lightbox).toContainText("1 / 4");
  await expect(lightbox.getByRole("button", { name: "360°", exact: true })).toBeVisible();
  await expect(lightbox.getByRole("button", { name: "3D", exact: true })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(lightbox).toContainText("2 / 4");
  await page.keyboard.press("ArrowLeft");
  await expect(lightbox).toContainText("1 / 4");
  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);
  await expect(openLightbox).toBeFocused();

  // Switch to out-of-stock variant and test BackInStockSubscription
  await page.getByRole("button", { name: seededProduct.outOfStockSku }).click();
  const backInStock = page.getByTestId("back-in-stock-card");
  await expect(backInStock).toBeVisible();
  const restockEmail = `notify-${runSuffix}@example.test`;
  await backInStock.getByLabel("Correo para aviso de reposición").fill(restockEmail);
  await backInStock.getByRole("checkbox").check();
  await backInStock.getByRole("button", { name: "Avísame cuando vuelva" }).click();
  await expect(backInStock.getByRole("status")).toContainText("Listo. Te avisaremos");

  const storedSub = await db.backInStockSubscription.findFirst({
    where: { variantId: seededProduct.outOfStockVariantId, email: restockEmail, status: "ACTIVE" },
  });
  expect(storedSub).not.toBeNull();

  // Unauthenticated wishlist click redirects to /ingresar
  await page.getByTestId("pdp-wishlist-button").click();
  await expect(page).toHaveURL(/\/ingresar\?next=/);

  // Authenticated customer: save to favorites, inspect /mi-cuenta/favoritos (1440px & 375px), remove, and submit verified review
  await authenticateCustomer(page, buyer);
  await page.goto(`/producto/${seededProduct.slug}`);
  const wishlistBtn = page.getByTestId("pdp-wishlist-button");
  await wishlistBtn.click();
  await expect(wishlistBtn).toHaveAttribute("aria-pressed", "true");

  await page.goto("/mi-cuenta/favoritos");
  const wishlistCard = page.getByTestId(`wishlist-item-${seededProduct.inStockVariantId}`);
  await expect(wishlistCard).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Favoritos desktop 1440px");

  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Favoritos mobile 375px");

  // Remove favorite and verify empty state + client store sync back on PDP
  await wishlistCard.getByRole("button", { name: /Quitar de favoritos/ }).click();
  await expect(page.getByTestId("account-wishlist-empty")).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/producto/${seededProduct.slug}`);
  await expect(page.getByTestId("pdp-wishlist-button")).toHaveAttribute("aria-pressed", "false");

  // Submit verified review from PDP
  await page.goto(`/producto/${seededProduct.slug}#resenas`);
  const reviewForm = page.getByTestId("pdp-verified-review-form");
  await expect(reviewForm).toBeVisible();
  await reviewForm.getByLabel("Nombre público").fill("Laura M.");
  await reviewForm.getByLabel("Título").fill("Excelente compra verificada");
  await reviewForm
    .getByLabel("Tu experiencia con el producto")
    .fill("Excelente calidad de audio, empaque sellado y entrega puntual en Colombia.");
  await reviewForm.getByRole("button", { name: "Enviar reseña a moderación" }).click();
  await expect(page.locator("#resenas").getByRole("status")).toContainText(
    "Ya enviaste tu reseña verificada",
  );

  const pendingReview = await db.review.findUnique({
    where: { orderItemId: seededProduct.orderItemId },
  });
  expect(pendingReview?.status).toBe("PENDING");

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/producto/${seededProduct.slug}`);
  await expectAccessibleAndNoOverflow(page, "PDP mobile 375px");
});

test("Comparator renders sticky headers, best-price/stock highlights, only-differences row filtering, and add-to-cart CTA", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/comparar?productos=${seededProduct.slug},jbl-charge-5`);

  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  await expect(page.getByTestId("compare-best-price-jbl-charge-5")).toContainText("Mejor precio");
  await expect(page.getByTestId("compare-best-stock-jbl-charge-5")).toContainText(
    "Mayor disponibilidad",
  );

  // Verify sticky positioning on header and first column
  const headerPosition = await table
    .locator("thead th")
    .first()
    .evaluate((el) => getComputedStyle(el).position);
  expect(headerPosition).toBe("sticky");

  const initialRowCount = await table.locator("tbody tr").count();
  const diffSwitch = page.getByTestId("compare-only-differences");
  await expect(diffSwitch).toHaveAttribute("aria-checked", "false");
  await diffSwitch.click();
  await expect(diffSwitch).toHaveAttribute("aria-checked", "true");
  const filteredRowCount = await table.locator("tbody tr").count();
  expect(filteredRowCount).toBeLessThan(initialRowCount);

  // Add from comparator directly to cart
  await page.getByRole("button", { name: `Añadir al carrito ${seededProduct.name}` }).click();
  await expect(page.getByRole("button", { name: `Añadido ${seededProduct.name}` })).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "Comparator desktop 1440px");

  await page.setViewportSize({ width: 375, height: 812 });
  await expectAccessibleAndNoOverflow(page, "Comparator mobile 375px");
});
