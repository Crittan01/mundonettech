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
    where: { deletedAt: null },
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

test("PDP CRO audit: CLS=0 gallery, PLP hover image, OOS recovery, wholesale tiers, DANE shipping estimator, accordions, and mobile sticky bar without WhatsApp/cookie collisions", async ({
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

  // Wholesale tier quick-fill quantity
  const wholesaleCard = page.getByTestId("pdp-wholesale-tiers");
  await expect(wholesaleCard).toBeVisible();
  await wholesaleCard.getByRole("button", { name: /Desde 3 uds/ }).click();
  await expect(page.getByLabel(/^Cantidad/)).toHaveValue("3");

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

  // Live DANE shipping estimator (cache-safe national municipality lookup via DaneCombobox)
  const estimator = page.getByTestId("pdp-shipping-estimator");
  await expect(estimator).toBeVisible();
  const daneInput = estimator.getByRole("combobox");
  await daneInput.fill("Medellín");
  await page
    .getByRole("option", { name: /Medellín/i })
    .first()
    .click();
  await expect(estimator.getByTestId("pdp-shipping-estimate-result")).toContainText(
    "Envío nacional estándar",
  );

  // Desktop exposes technical content as open Bento blocks and keeps the buy box sticky
  const shippingAccordion = page.getByTestId("pdp-accordion-shipping");
  await expect(shippingAccordion.getByRole("button")).toHaveCount(0);
  await expect(shippingAccordion.getByRole("region")).toBeVisible();
  const buyBoxColumn = page.getByTestId("pdp-buy-box-column");
  await expect(buyBoxColumn).toHaveCSS("position", "sticky");

  // Sticky bar never renders on 1440px desktop
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectAccessibleAndNoOverflow(page, "PDP CRO Desktop 1440px");
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(async () => Math.round((await buyBoxColumn.boundingBox())?.y ?? 0)).toBe(112);
  await page.evaluate(() => window.scrollTo(0, 0));

  // 3. PDP Mobile 375px checks: sticky CTA bar + cookie banner non-collision + WhatsApp non-collision + WCAG 2.1 AA
  await page.setViewportSize({ width: 375, height: 812 });
  const mobileShippingTrigger = shippingAccordion.getByRole("button");
  await expect(mobileShippingTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(shippingAccordion.getByRole("region")).toBeHidden();
  await mobileShippingTrigger.click();
  await expect(mobileShippingTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(shippingAccordion.getByRole("region")).toBeVisible();
  await mobileShippingTrigger.click();

  const galleryTrack = page.getByTestId("pdp-gallery-track");
  await expect(galleryTrack).toHaveCSS("scroll-snap-type", "x mandatory");
  await expect(galleryTrack).toHaveCSS("overscroll-behavior-x", "contain");
  const zoomBox = await page.getByTestId("pdp-zoom-toggle").boundingBox();
  const lightboxBox = await page.getByTestId("pdp-open-lightbox").boundingBox();
  expect(zoomBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(zoomBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(lightboxBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(lightboxBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("1/2");
  await galleryTrack.evaluate((element) => {
    element.scrollTo({ left: element.clientWidth, behavior: "auto" });
  });
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("2/2");
  await page.getByRole("button", { name: /Ver imagen 1 de 2/ }).click();
  await expect(page.getByTestId("pdp-gallery-position")).toHaveText("1/2");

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

  // Scroll back to top (CTA below the fold on 375x812) -> sticky bar remains visible and WhatsApp stays lifted
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(stickyBar).toBeVisible();
  await expect(waButton).toHaveAttribute("data-repositioned", "1");

  // Scroll primary CTA into the viewport -> sticky bar hides cleanly to avoid duplicate buy buttons
  await page
    .getByTestId("pdp-primary-cta-anchor")
    .evaluate((element) => element.scrollIntoView({ behavior: "auto", block: "center" }));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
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
