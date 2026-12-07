import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import { CatalogService, createDatabaseClient } from "../packages/db/dist/index.js";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const runSuffix = randomUUID().slice(0, 8).toLowerCase();
const pngPixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

let db: ReturnType<typeof createDatabaseClient>;
let createdProductId: string | null = null;
let createdWholesaleTierId: string | null = null;
let seededSlug = "";
let seededName = "";

async function expectAccessibleAndNoOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    offenders: [...document.querySelectorAll("body *")]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1);
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          testId: element.getAttribute("data-testid"),
          label: element.getAttribute("aria-label"),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        };
      })
      .slice(0, 20),
  }));
  expect(
    overflow.scrollWidth,
    `${label}: horizontal overflow ${overflow.scrollWidth} > ${overflow.innerWidth}; ${JSON.stringify(overflow.offenders)}`,
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const critical = axe.violations.filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious",
  );
  expect(
    critical,
    `${label}: serious/critical axe violations: ${critical.map((v) => v.id).join(", ")}`,
  ).toEqual([]);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  db = createDatabaseClient({ databaseUrl, maxConnections: 6 });
  const catalog = new CatalogService(db);

  const [brand, category, taxGroup, location, adminUser] = await Promise.all([
    db.brand.findFirstOrThrow({ where: { slug: "sony", deletedAt: null } }),
    db.category.findFirstOrThrow({ where: { slug: "audio", deletedAt: null } }),
    db.taxGroup.findFirstOrThrow(),
    db.stockLocation.findFirstOrThrow({ where: { type: "LOCAL_MAIN", deletedAt: null } }),
    db.adminUser.findFirstOrThrow({ where: { status: "ACTIVE", deletedAt: null } }),
  ]);

  seededSlug = `pdp-cro-audit-${runSuffix}`;
  seededName = `Audífonos Estudio CRO ${runSuffix}`;

  const created = await catalog.createProduct(
    {
      slug: seededSlug,
      name: seededName,
      shortDescription: "Sonido de referencia con cancelación adaptativa para trabajo y viaje.",
      description:
        "Diseñados para jornadas largas con aislamiento acústico preciso.\n\n- Cancelación activa multipunto\n- Hasta 30 horas de autonomía real\n- Carga rápida USB-C",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      status: "ACTIVE",
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
      warrantyMonths: 12,
      trackSerial: true,
      variant: {
        sku: `CRO-${runSuffix.toUpperCase()}-BLK`,
        priceCents: "35000000",
        costCents: "20000000",
        compareAtPriceCents: "42000000",
        weightGrams: 250,
        lengthMillimeters: 200,
        widthMillimeters: 180,
        heightMillimeters: 80,
        isDefault: true,
        status: "ACTIVE",
      },
    },
    { actorAdminUserId: adminUser.id, ipHash: new Uint8Array(32).fill(1), userAgentHash: null },
  );
  createdProductId = created.id;

  const inStockVariant = await db.productVariant.findFirstOrThrow({
    where: { productId: created.id, isDefault: true, deletedAt: null },
  });
  const outOfStockVariant = await db.productVariant.create({
    data: {
      productId: created.id,
      sku: `CRO-${runSuffix.toUpperCase()}-SLV`,
      priceCents: 35_000_000n,
      costCents: 20_000_000n,
      weightGrams: 250,
      lengthMillimeters: 200,
      widthMillimeters: 180,
      heightMillimeters: 80,
      isDefault: false,
      status: "ACTIVE",
    },
  });

  await db.stockLevel.create({
    data: {
      variantId: inStockVariant.id,
      locationId: location.id,
      onHand: 8,
      committed: 0,
      safetyStock: 0,
    },
  });

  const colorOption = await db.optionDefinition.create({
    data: {
      productId: created.id,
      key: "color",
      name: "Color",
      displayType: "SWATCH",
      position: 0,
    },
  });
  const [blackValue, silverValue] = await Promise.all([
    db.optionValue.create({
      data: {
        optionDefinitionId: colorOption.id,
        value: "negro",
        label: "Negro",
        hexColor: "#111111",
        position: 0,
      },
    }),
    db.optionValue.create({
      data: {
        optionDefinitionId: colorOption.id,
        value: "plata",
        label: "Plata",
        hexColor: "#CCCCCC",
        position: 1,
      },
    }),
  ]);
  await db.productVariantOption.createMany({
    data: [
      {
        variantId: inStockVariant.id,
        optionDefinitionId: colorOption.id,
        optionValueId: blackValue.id,
      },
      {
        variantId: outOfStockVariant.id,
        optionDefinitionId: colorOption.id,
        optionValueId: silverValue.id,
      },
    ],
  });

  await db.productMedia.createMany({
    data: [
      {
        productId: created.id,
        variantId: null,
        mediaType: "IMAGE",
        status: "READY",
        storageKey: `catalog/cro-${runSuffix}-wide.png`,
        mimeType: "image/png",
        altText: "Vista principal 4:3",
        width: 1280,
        height: 960,
        position: 0,
      },
      {
        productId: created.id,
        variantId: null,
        mediaType: "IMAGE",
        status: "READY",
        storageKey: `catalog/cro-${runSuffix}-tall.png`,
        mimeType: "image/png",
        altText: "Vista detalle vertical",
        width: 800,
        height: 1000,
        position: 1,
      },
    ],
  });

  const batteryAttr = await db.attributeDefinition.findFirst({
    where: {
      deletedAt: null,
      key: { notIn: ["color", "weight_grams"] },
    },
  });
  if (batteryAttr) {
    await db.productAttributeValue.create({
      data: {
        productId: created.id,
        attributeId: batteryAttr.id,
        textValue: batteryAttr.valueType === "TEXT" ? "30 horas" : null,
        integerValue: batteryAttr.valueType === "INTEGER" ? 30n : null,
        booleanValue: batteryAttr.valueType === "BOOLEAN" ? true : null,
        normalizedValue: batteryAttr.valueType === "BOOLEAN" ? "true" : "30",
      },
    });
  }

  const tier = await db.wholesaleTier.create({
    data: {
      scope: "PRODUCT",
      productId: created.id,
      minimumQuantity: 3,
      unitPriceCents: 29_750_000n,
      active: true,
    },
  });
  createdWholesaleTierId = tier.id;
});

test.afterAll(async () => {
  if (createdWholesaleTierId) {
    await db.wholesaleTier.deleteMany({ where: { id: createdWholesaleTierId } }).catch(() => null);
  }
  if (createdProductId) {
    await db.productMedia.deleteMany({ where: { productId: createdProductId } }).catch(() => null);
    await db.productAttributeValue
      .deleteMany({ where: { productId: createdProductId } })
      .catch(() => null);
    await db.stockLevel
      .deleteMany({ where: { variant: { productId: createdProductId } } })
      .catch(() => null);
    await db.productVariant
      .deleteMany({ where: { productId: createdProductId } })
      .catch(() => null);
    await db.optionDefinition
      .deleteMany({ where: { productId: createdProductId } })
      .catch(() => null);
    await db.product.deleteMany({ where: { id: createdProductId } }).catch(() => null);
  }
  await db.$disconnect();
});

test("PDP CRO audit: compact top spacing, gallery actions, color swatch, clean Buy Box payment mini icons, zero duplications, unified specs, human shipping, compact complements and mobile sticky bar", async ({
  page,
}) => {
  await page.route(`**/catalog/cro-${runSuffix}-*`, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: pngPixel });
  });

  // 1. PLP secondary hover image on ProductCard (1440px)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/productos?q=${encodeURIComponent(runSuffix)}`, {
    waitUntil: "domcontentloaded",
  });
  const productCard = page.locator("article").filter({ hasText: seededName }).first();
  await expect(productCard).toBeVisible();
  const secondaryCardImage = productCard.getByTestId("product-card-secondary-image");
  await expect(secondaryCardImage).toHaveCount(1);
  await expect(secondaryCardImage).toHaveCSS("opacity", "0");
  await productCard.hover();
  await expect(secondaryCardImage).toHaveCSS("opacity", "1");

  // 2. PDP Desktop 1440px checks
  await page.goto(`/producto/${seededSlug}`, { waitUntil: "domcontentloaded" });
  const cookieBanner = page.getByTestId("cookie-consent-banner");
  await expect(cookieBanner).toBeVisible();

  // Zero duplications on PDP
  await expect(page.getByTestId("pdp-colombia-card")).toHaveCount(0);
  await expect(page.getByTestId("pdp-whatsapp-link")).toHaveCount(0);
  await expect(page.getByTestId("pdp-payment-methods")).toHaveCount(0);
  await expect(page.getByTestId("pdp-highlight-bullets")).toHaveCount(0);
  await expect(page.getByTestId("pdp-key-specs")).toHaveCount(0);
  await expect(page.getByText("Disponibilidad en vivo")).toHaveCount(0);
  await expect(page.getByText("Variantes y disponibilidad")).toHaveCount(0);

  // Compact top spacing & 1-line breadcrumb never repeating <h1>
  const breadcrumb = page.getByTestId("pdp-breadcrumb");
  await expect(breadcrumb).not.toContainText(seededName);
  const desktopBreadcrumbBox = await breadcrumb.boundingBox();
  expect(desktopBreadcrumbBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(32);

  // Favorites heart (>= 44x44) in gallery corner; Compare sits in its own editorial bar below accordions (not on photo or Buy Box)
  const wishlistHeart = page.getByTestId("pdp-wishlist-button");
  const compareBar = page.getByTestId("pdp-compare-bar");
  const compareButton = compareBar.getByTestId("pdp-compare-link");
  await expect(wishlistHeart).toBeVisible();
  await expect(compareButton).toBeVisible();
  await expect(compareButton).toContainText("Comparar este producto");
  const heartBox = await wishlistHeart.boundingBox();
  expect(heartBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(heartBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  // Uniform aspect-[4/3] stage -> CLS = 0 across images with different intrinsic ratios
  const galleryStage = page
    .locator(`section[aria-label="Galería de ${seededName}"] picture`)
    .first();
  const initialBox = await galleryStage.boundingBox();
  expect(initialBox).not.toBeNull();
  await page.getByRole("button", { name: /Ver imagen 2 de 2/ }).click();
  const secondBox = await galleryStage.boundingBox();
  expect(secondBox).not.toBeNull();
  expect(Math.abs((initialBox?.height ?? 0) - (secondBox?.height ?? 0))).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: /Ver imagen 1 de 2/ }).click();

  // Clean Buy Box: color swatch visible, no SKU/Dimensiones, no compare link, mini SVG payment icons (18-22px)
  const buyBoxColumn = page.getByTestId("pdp-buy-box-column");
  await expect(buyBoxColumn).not.toContainText(`CRO-${runSuffix.toUpperCase()}-BLK`);
  await expect(buyBoxColumn).not.toContainText("Dimensiones");
  await expect(buyBoxColumn.getByTestId("pdp-compare-link")).toHaveCount(0);
  await expect(buyBoxColumn.getByTestId("pdp-color-display")).toBeVisible();
  await expect(buyBoxColumn.getByTestId("pdp-color-swatch")).toBeVisible();

  const paymentIconsRow = buyBoxColumn.getByTestId("pdp-micro-trust");
  await expect(paymentIconsRow).toBeVisible();
  const paymentSvgs = paymentIconsRow.locator("svg[role='img']");
  const paymentIconCount = await paymentSvgs.count();
  expect(paymentIconCount).toBeGreaterThanOrEqual(1);
  expect(paymentIconCount).toBeLessThanOrEqual(6);
  const firstIconBox = await paymentSvgs.first().boundingBox();
  expect(firstIconBox?.height ?? 0).toBeGreaterThanOrEqual(18);
  expect(firstIconBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(22);

  // Desktop Buy Box shows "Lo que tienes que saber de este producto" right below payment mini icons
  const desktopHighlights = buyBoxColumn.getByTestId("pdp-desktop-highlights");
  await expect(desktopHighlights).toBeVisible();
  await expect(desktopHighlights).toContainText("Lo que tienes que saber de este producto");

  const quantityInput = page.getByLabel("Cantidad");
  await page.getByRole("button", { name: "Sumar una unidad" }).click();
  await expect(quantityInput).toHaveValue("2");
  await page.getByRole("button", { name: "Quitar una unidad" }).click();
  await expect(quantityInput).toHaveValue("1");

  // Wholesale tier quick-fill quantity
  const wholesaleCard = page.getByTestId("pdp-wholesale-tiers");
  await expect(wholesaleCard).toBeVisible();
  await wholesaleCard.getByRole("button", { name: /Desde 3 uds/ }).click();
  await expect(quantityInput).toHaveValue("3");

  // OOS visual marking + 1-click alternative variant recovery
  const oosButton = page.getByRole("button", { name: /Plata/ });
  await expect(oosButton).toHaveAttribute("data-available", "0");
  await expect(oosButton).toContainText("Agotada");
  await oosButton.click();
  const alternatives = page.getByTestId("pdp-oos-alternatives");
  await expect(alternatives).toBeVisible();
  await expect(page.getByTestId("back-in-stock-card")).toBeVisible();
  await alternatives.getByRole("button", { name: /Negro/ }).click();
  await expect(page.getByRole("button", { name: "Añadir al carrito" })).toBeVisible();

  // Unified editorial accordion: 3 canonical sections open cleanly on desktop, 1 single specs table
  const descriptionSection = page.getByTestId("pdp-accordion-description");
  const specsSection = page.getByTestId("pdp-accordion-specs");
  const shippingAccordion = page.getByTestId("pdp-accordion-shipping");
  await expect(descriptionSection.getByRole("region")).toBeVisible();
  await expect(specsSection.getByRole("region")).toBeVisible();
  await expect(specsSection.locator("dl")).toHaveCount(1);
  await expect(specsSection).toContainText(`CRO-${runSuffix.toUpperCase()}-BLK`);
  await expect(shippingAccordion.getByRole("button")).toHaveCount(0);
  await expect(shippingAccordion.getByRole("region")).toBeVisible();

  // Concise shipping & warranty policies: max 1 coverage line + 1 warranty line + 1 returns line with inline links, zero "DANE" / "Ley 1480"
  const policiesBlock = shippingAccordion.getByTestId("pdp-shipping-policies");
  await expect(policiesBlock.locator("p")).toHaveCount(3);
  await expect(policiesBlock.getByTestId("pdp-shipping-coverage-line")).toBeVisible();
  await expect(policiesBlock.getByTestId("pdp-warranty-line")).toContainText("Ver condiciones");
  await expect(policiesBlock.getByTestId("pdp-returns-line")).toContainText("Ver política");
  await expect(policiesBlock).not.toContainText("DANE");
  await expect(policiesBlock).not.toContainText("Ley 1480");
  await expect(policiesBlock).not.toContainText("30 días");

  // Human shipping estimator inside unified shipping section (no "DANE" anywhere)
  const estimator = shippingAccordion.getByTestId("pdp-shipping-estimator");
  await expect(estimator).toBeVisible();
  await expect(estimator).not.toContainText("DANE");
  const cityCombobox = estimator.getByRole("combobox", { name: "¿A qué ciudad te lo enviamos?" });
  await expect(cityCombobox).toBeVisible();
  await cityCombobox.fill("Medellín");
  await page
    .getByRole("option", { name: /Medellín/i })
    .first()
    .click();
  await expect(estimator.getByTestId("pdp-shipping-estimate-result")).toContainText(
    "Envío nacional estándar",
  );

  // Zero reviews collapses to 1 compact row
  await expect(page.getByTestId("pdp-reviews-empty-row")).toBeVisible();
  await expect(page.getByTestId("pdp-reviews-empty-row")).toContainText("Reseñas (0)");

  // Desktop keeps buy box sticky and never renders mobile sticky bar
  await expect(buyBoxColumn).toHaveCSS("position", "sticky");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectAccessibleAndNoOverflow(page, "PDP CRO Desktop 1440px");
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(async () => Math.round((await buyBoxColumn.boundingBox())?.y ?? 0)).toBe(112);
  await page.evaluate(() => window.scrollTo(0, 0));

  // 3. PDP Mobile 375x812 checks
  await page.setViewportSize({ width: 375, height: 812 });

  // Compact top padding + Mobile 1-line breadcrumb: ← Audio (no <h1> repetition)
  await expect(breadcrumb).toContainText("Audio");
  await expect(breadcrumb).not.toContainText(seededName);
  const mobileBreadcrumbBox = await breadcrumb.boundingBox();
  expect(mobileBreadcrumbBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(48);

  // Single row: inline stepper + CTA side-by-side on 375px mobile
  const stepperBox = await page.getByTestId("pdp-quantity-stepper").boundingBox();
  const ctaBox = await page.getByRole("button", { name: "Añadir al carrito" }).boundingBox();
  expect(stepperBox).not.toBeNull();
  expect(ctaBox).not.toBeNull();
  expect(Math.abs((stepperBox?.y ?? 0) - (ctaBox?.y ?? 0))).toBeLessThanOrEqual(4);
  expect((stepperBox?.x ?? 0) + (stepperBox?.width ?? 0)).toBeLessThanOrEqual((ctaBox?.x ?? 0) + 2);

  // Payment mini-icons stay in 1 clean row on 375px mobile; desktop-only highlights stay hidden on mobile
  const mobilePaymentRowBox = await paymentIconsRow.boundingBox();
  expect(mobilePaymentRowBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(30);
  await expect(desktopHighlights).toBeHidden();
  await expect(compareButton).toBeVisible();
  const mobileCompareBox = await compareButton.boundingBox();
  expect(mobileCompareBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  // All 3 unified editorial accordion rows closed by default on mobile
  const mobileDescTrigger = descriptionSection.getByRole("button");
  const mobileSpecsTrigger = specsSection.getByRole("button");
  const mobileShippingTrigger = shippingAccordion.getByRole("button");
  await expect(mobileDescTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(mobileSpecsTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(mobileShippingTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(shippingAccordion.getByRole("region")).toBeHidden();
  await mobileShippingTrigger.click();
  await expect(mobileShippingTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(shippingAccordion.getByRole("region")).toBeVisible();
  await mobileShippingTrigger.click();

  // Collapsed 0-review row stays compact and related complements slide horizontally with compact cards (~180px)
  const emptyReviewBox = await page.getByTestId("pdp-reviews-empty-row").boundingBox();
  expect(emptyReviewBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(110);
  const relatedTrack = page.getByTestId("pdp-related-track");
  if ((await relatedTrack.count()) > 0) {
    await expect(relatedTrack).toHaveCSS("scroll-snap-type", "x mandatory");
    await expect(relatedTrack).toHaveCSS("overflow-x", "auto");
    const firstCompactCard = relatedTrack.getByTestId("pdp-compact-complement-card").first();
    await expect(firstCompactCard).toBeVisible();
    const compactCardBox = await firstCompactCard.boundingBox();
    expect(compactCardBox?.width ?? 0).toBeGreaterThanOrEqual(170);
    expect(compactCardBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(196);
    await expect(firstCompactCard.getByTestId("pdp-compact-quick-add")).toBeVisible();
  }

  // Gallery snap track + 44x44 controls (Heart, Zoom, Lightbox) + mobile dots
  const galleryTrack = page.getByTestId("pdp-gallery-track");
  await expect(galleryTrack).toHaveCSS("scroll-snap-type", "x mandatory");
  await expect(galleryTrack).toHaveCSS("overscroll-behavior-x", "contain");
  const mobileHeartBox = await wishlistHeart.boundingBox();
  const zoomInBox = await page.getByTestId("pdp-zoom-in").boundingBox();
  const zoomOutBox = await page.getByTestId("pdp-zoom-out").boundingBox();
  const lightboxBox = await page.getByTestId("pdp-open-lightbox").boundingBox();
  expect(mobileHeartBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(mobileHeartBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(zoomInBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(zoomInBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(zoomOutBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(zoomOutBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(lightboxBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(lightboxBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("1/2");
  await galleryTrack.evaluate((element) => {
    element.scrollTo({ left: element.clientWidth, behavior: "auto" });
  });
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("2/2");
  await page.getByRole("button", { name: /Ver imagen 1 de 2/ }).click();
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("1/2");

  // Scroll budget check on 375x812 (accordions closed, 0 reviews)
  const pdpContentHeight = await page
    .locator("#contenido-principal")
    .evaluate((el) => el.scrollHeight);
  expect(pdpContentHeight).toBeLessThanOrEqual(812 * 3.5);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight - 700));

  // While cookie banner is open, sticky bar must remain hidden to avoid bottom collisions
  await expect(cookieBanner).toBeVisible();
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);

  // Dismiss cookie banner -> sticky bar appears immediately and WhatsApp lifts cleanly above it
  await cookieBanner.getByRole("button", { name: "Solo necesarias" }).click();
  await expect(cookieBanner).toHaveCount(0);

  const stickyBar = page.getByTestId("pdp-sticky-cta-bar");
  const waButton = page.getByTestId("whatsapp-floating-button");
  await expect(stickyBar).toBeVisible();
  await expect(waButton).toBeVisible();
  await expect(waButton).toHaveAttribute("data-repositioned", "1");

  await expect
    .poll(async () => {
      const stickyBox = await stickyBar.boundingBox();
      const waBox = await waButton.boundingBox();
      if (!stickyBox || !waBox) return false;
      return waBox.y + waBox.height <= stickyBox.y - 4;
    })
    .toBe(true);

  await expectAccessibleAndNoOverflow(page, "PDP CRO Mobile 375px");

  // Scroll back to top: if CTA is above/outside viewport, sticky bar shows; when CTA is visible, sticky bar hides
  await page.evaluate(() => window.scrollTo(0, 0));
  const ctaVisibleAtTop = await page.getByTestId("pdp-primary-cta-anchor").evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  });
  if (ctaVisibleAtTop) {
    await expect(stickyBar).toHaveCount(0);
  } else {
    await expect(stickyBar).toBeVisible();
    await expect(waButton).toHaveAttribute("data-repositioned", "1");
  }

  // Scroll primary CTA into the viewport -> sticky bar hides cleanly to avoid duplicate buy buttons
  await page
    .getByTestId("pdp-primary-cta-anchor")
    .evaluate((element) => element.scrollIntoView({ behavior: "auto", block: "center" }));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
});

test("PDP single-color product renders color swatch in Buy Box without repeating Color or Peso in unified Specs, with rich structured description and tight mobile margins", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/producto/logitech-mx-master-3s", { waitUntil: "domcontentloaded" });

  // Ultra-compact mobile top padding (pt-0.5 = 2px) and tight desktop padding (pt-4 = 16px)
  await expect(page.getByTestId("pdp-page-shell")).toHaveCSS("padding-top", "2px");
  await expect(page.getByTestId("pdp-page-shell")).toHaveCSS("padding-bottom", "0px");

  const buyBox = page.getByTestId("pdp-buy-box-column");
  await expect(buyBox.getByTestId("pdp-color-display")).toBeVisible();
  await expect(buyBox.getByTestId("pdp-color-display")).toContainText("Grafito");
  await expect(buyBox.getByTestId("pdp-color-swatch")).toBeVisible();
  await expect(buyBox.getByTestId("pdp-compare-link")).toHaveCount(0);
  await expect(buyBox.getByTestId("pdp-desktop-highlights")).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId("pdp-page-shell")).toHaveCSS("padding-top", "16px");
  await expect(buyBox.getByTestId("pdp-desktop-highlights")).toBeVisible();
  await expect(page.getByTestId("pdp-description-blocks").locator("h3")).toHaveCount(3);
  const specsDl = page.getByTestId("pdp-accordion-specs").locator("dl");
  await expect(specsDl).toHaveCount(1);
  await expect(specsDl.locator("dt", { hasText: /^Peso$/ })).toHaveCount(1);
  await expect(specsDl.locator("dt", { hasText: /^Color$/i })).toHaveCount(0);
  await expectAccessibleAndNoOverflow(page, "PDP single-color 1440px");
});

test("PDP shipping estimator shows human error without DANE jargon if cities fail to load", async ({
  page,
}) => {
  await page.route(`**/catalog/cro-${runSuffix}-*`, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: pngPixel });
  });
  await page.route("**/api/catalog/dane-municipalities", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/producto/${seededSlug}`, { waitUntil: "domcontentloaded" });

  const estimator = page.getByTestId("pdp-shipping-estimator");
  await expect(estimator).toBeVisible();
  const cityCombobox = estimator.getByRole("combobox", { name: "¿A qué ciudad te lo enviamos?" });
  await cityCombobox.focus();

  await expect(estimator.getByRole("alert")).toHaveText(
    "No pudimos cargar las ciudades. Intenta nuevamente.",
  );
  await expect(
    estimator.getByText("No pudimos cargar las ciudades. Intenta nuevamente."),
  ).toHaveCount(1);
  await expect(
    estimator.getByRole("button", { name: "Reintentar carga de ciudades" }),
  ).toBeVisible();
  await expect(estimator).not.toContainText("DANE");
});

test("PDP responsive matrix: short landscape, tablet, desktop and ultrawide stay collision-free", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.route(`**/catalog/cro-${runSuffix}-*`, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: pngPixel });
  });
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto(`/producto/${seededSlug}`, { waitUntil: "domcontentloaded" });

  const stickyBar = page.getByTestId("pdp-sticky-cta-bar");
  const waButton = page.getByTestId("whatsapp-floating-button");
  const cookieBanner = page.getByTestId("cookie-consent-banner");
  await expect(cookieBanner).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(stickyBar).toHaveCount(0);
  await expect(waButton).toHaveAttribute("data-repositioned", "1");
  await expect
    .poll(async () => {
      const bannerBox = await cookieBanner.boundingBox();
      const waBox = await waButton.boundingBox();
      if (!bannerBox || !waBox) return false;
      return waBox.y + waBox.height <= bannerBox.y - 4;
    })
    .toBe(true);
  await cookieBanner.getByRole("button", { name: "Solo necesarias" }).click();
  await expect(cookieBanner).toHaveCount(0);
  await expect(stickyBar).toHaveCount(0);
  await expect(waButton).toHaveAttribute("data-repositioned", "0");

  const galleryPicture = page
    .locator(`section[aria-label="Galería de ${seededName}"] picture`)
    .first();
  await expect(page.getByTestId("pdp-gallery-position")).toBeVisible();
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("1/2");
  const landscapeBox = await galleryPicture.boundingBox();
  expect(landscapeBox).not.toBeNull();
  expect(landscapeBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(375 * 0.7 + 1);
  await expectAccessibleAndNoOverflow(page, "PDP landscape 667x375");

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(stickyBar).toHaveCount(0);
  await expect(page.getByTestId("pdp-gallery-position")).toBeVisible();
  const wideLandscapeBox = await galleryPicture.boundingBox();
  expect(wideLandscapeBox?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(390 * 0.7 + 1);
  await expectAccessibleAndNoOverflow(page, "PDP landscape 844x390");

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.getByTestId("pdp-buy-box-column")).toHaveCSS("position", "static");
  const tabletShippingTrigger = page.getByTestId("pdp-accordion-shipping").getByRole("button");
  await expect(tabletShippingTrigger).toHaveAttribute("aria-expanded", "false");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(stickyBar).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "PDP tablet 768x1024");

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(stickyBar).toHaveCount(0);
  await expect(page.getByTestId("pdp-buy-box-column")).toHaveCSS("position", "sticky");
  await expect(page.getByTestId("pdp-accordion-shipping").getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("pdp-accordion-shipping").getByRole("region")).toBeVisible();
  await expectAccessibleAndNoOverflow(page, "PDP desktop 1280x800");

  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(stickyBar).toHaveCount(0);
  const main = page.locator("#contenido-principal");
  const mainBox = await main.boundingBox();
  expect(mainBox).not.toBeNull();
  expect(mainBox?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(1441);
  const centering = await main.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const left = rect.left;
    const right = window.innerWidth - rect.right;
    return { left, right, difference: Math.abs(left - right) };
  });
  expect(centering.left).toBeGreaterThan(0);
  expect(centering.right).toBeGreaterThan(0);
  expect(centering.difference, JSON.stringify(centering)).toBeLessThanOrEqual(20);
  await expectAccessibleAndNoOverflow(page, "PDP ultrawide 1600x1000");
});

test("PLP secondary image stays disabled with a coarse touch pointer", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4110",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const touchPage = await context.newPage();
    await touchPage.route(`**/catalog/cro-${runSuffix}-*`, async (route) => {
      await route.fulfill({ status: 200, contentType: "image/png", body: pngPixel });
    });
    await touchPage.goto(`/productos?q=${encodeURIComponent(runSuffix)}`, {
      waitUntil: "domcontentloaded",
    });
    const productCard = touchPage.locator("article").filter({ hasText: seededName }).first();
    await expect(productCard).toBeVisible();
    expect(
      await touchPage.evaluate(
        () => window.matchMedia("(hover: hover) and (pointer: fine)").matches,
      ),
    ).toBe(false);
    const secondaryImage = productCard.getByTestId("product-card-secondary-image");
    await expect(secondaryImage).toBeHidden();
    await productCard.hover();
    await expect(secondaryImage).toBeHidden();
  } finally {
    await context.close();
  }
});
