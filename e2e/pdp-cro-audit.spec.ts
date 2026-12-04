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
  }));
  expect(
    overflow.scrollWidth,
    `${label}: horizontal overflow ${overflow.scrollWidth} > ${overflow.innerWidth}`,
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
  await expect(productCard.getByTestId("product-card-secondary-image")).toHaveCount(1);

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

  // Progressive accordions: closed by default, heading visible, opens on click
  const shippingAccordion = page.getByTestId("pdp-accordion-shipping");
  const shippingTrigger = shippingAccordion.getByRole("button");
  await expect(shippingTrigger).toHaveAttribute("aria-expanded", "false");
  await shippingTrigger.click();
  await expect(shippingTrigger).toHaveAttribute("aria-expanded", "true");

  // Sticky bar never renders on 1440px desktop
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectAccessibleAndNoOverflow(page, "PDP CRO Desktop 1440px");

  // 3. PDP Mobile 375px checks: sticky CTA bar + cookie banner non-collision + WhatsApp non-collision + WCAG 2.1 AA
  await page.setViewportSize({ width: 375, height: 812 });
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

  // Scroll back to top -> sticky bar hides again when primary CTA is back in viewport
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("pdp-sticky-cta-bar")).toHaveCount(0);
});
