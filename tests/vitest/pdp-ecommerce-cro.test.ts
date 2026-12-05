import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type {
  CatalogAttributeValue,
  CatalogMedia,
  CatalogProductSummary,
  CatalogVariant,
} from "../../packages/db/dist/index.js";

vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/dane-combobox",
  async () => import("../../apps/web/components/forms/dane-combobox"),
);
vi.mock("@/components/ui/button", async () => import("../../apps/web/components/ui/button"));
vi.mock("@/components/ui/input", async () => import("../../apps/web/components/ui/input"));
vi.mock("@/components/ui/label", async () => import("../../apps/web/components/ui/label"));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock(
  "@/components/catalog/media-url",
  async () => import("../../apps/web/components/catalog/media-url"),
);
vi.mock(
  "@/components/catalog/pdp-accordion",
  async () => import("../../apps/web/components/catalog/pdp-accordion"),
);
vi.mock("@/components/catalog/pdp-review-form", () => ({ PdpReviewForm: () => null }));
vi.mock(
  "@/components/catalog/product-media-gallery",
  async () => import("../../apps/web/components/catalog/product-media-gallery"),
);
vi.mock(
  "@/components/catalog/product-shipping-estimator",
  async () => import("../../apps/web/components/catalog/product-shipping-estimator"),
);
vi.mock(
  "@/components/catalog/product-sticky-bar",
  async () => import("../../apps/web/components/catalog/product-sticky-bar"),
);
vi.mock(
  "@/components/catalog/back-in-stock-form",
  async () => import("../../apps/web/components/catalog/back-in-stock-form"),
);
vi.mock(
  "@/components/cart/add-to-cart-form",
  async () => import("../../apps/web/components/cart/add-to-cart-form"),
);
vi.mock("@/components/catalog/wishlist-button", () => ({
  WishlistButton: ({
    testId,
    size,
    productName,
  }: {
    testId?: string;
    size?: "sm" | "lg";
    productName: string;
  }) =>
    createElement(
      "button",
      {
        type: "button",
        "data-testid": testId ?? "wishlist-toggle",
        className: size === "lg" ? "size-11" : "size-9",
        "aria-label": `Guardar ${productName} en favoritos`,
      },
      "♥",
    ),
}));
vi.mock(
  "@/components/forms/identity-utils",
  async () => import("../../apps/web/components/forms/identity-utils"),
);
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/numeric-utils",
  async () => import("../../apps/web/components/forms/numeric-utils"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/catalog-ui-helpers", async () => import("../../apps/web/lib/catalog-ui-helpers"));
vi.mock("@/lib/pdp-cro-helpers", async () => import("../../apps/web/lib/pdp-cro-helpers"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/cart", () => ({
  addCartVariantAction: vi.fn(),
  addCartBundleAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../apps/web/node_modules/next/navigation.js", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

import { AddToCartForm } from "../../apps/web/components/cart/add-to-cart-form";
import {
  resolveCatalogCardImages,
  resolveResponsiveImageSources,
} from "../../apps/web/components/catalog/media-url";
import {
  PdpAccordionList,
  PdpAccordionSection,
} from "../../apps/web/components/catalog/pdp-accordion";
import { ProductCard } from "../../apps/web/components/catalog/product-card";
import { ProductMediaGallery } from "../../apps/web/components/catalog/product-media-gallery";
import { ProductReviews } from "../../apps/web/components/catalog/product-reviews";
import { ProductShowcase } from "../../apps/web/components/catalog/product-variant-panel";
import {
  buildProductHighlights,
  buildProductKeySpecLine,
  estimateShippingForMunicipality,
  findAlternativeAvailableVariants,
  formatActivePaymentSummary,
  getGlobalFreeShippingHint,
  isOptionChoiceAvailable,
  parseProductDescriptionBlocks,
} from "../../apps/web/lib/pdp-cro-helpers";
import type { PublicShippingEstimateConfig } from "../../apps/web/lib/storefront";

const root = resolve(__dirname, "../..");
const validHash = "a".repeat(64);
const mediaOrigin = "https://media.mundonettech.co";

function makeImageMedia(id: string, suffix: string, width = 1280, height = 960): CatalogMedia {
  return {
    id,
    variantId: null,
    mediaType: "IMAGE",
    storageKey: `catalog/${suffix}/${validHash}/${width}.webp`,
    altText: `Foto ${suffix}`,
    width,
    height,
    focalX: null,
    focalY: null,
    frames: [],
    posterKey: null,
    usdzKey: null,
  };
}

function makeVariant(overrides: Partial<CatalogVariant> = {}): CatalogVariant {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    sku: "MNT-AUDIO-BLK",
    priceCents: "35000000",
    compareAtPriceCents: "42000000",
    gtin: null,
    ean: null,
    mpn: "XM5-BLK",
    weightGrams: 250,
    lengthMillimeters: 200,
    widthMillimeters: 180,
    heightMillimeters: 80,
    isDefault: true,
    available: 6,
    options: [
      {
        key: "color",
        name: "Color",
        displayType: "SWATCH",
        label: "Negro",
        value: "negro",
        hexColor: "#111111",
      },
    ],
    wholesaleTiers: [
      { minimumQuantity: 3, unitPriceCents: "31500000", savingsPercent: 10 },
      { minimumQuantity: 6, unitPriceCents: "29750000", savingsPercent: 15 },
    ],
    ...overrides,
  };
}

const shippingConfigWithFreeThreshold: PublicShippingEstimateConfig = {
  standardShippingCents: "1800000",
  deliveryPromiseDays: 5,
  deliveryPromiseText: "Envíos nacionales vía Aveonline en 2 a 5 días hábiles.",
  daneCoverageText: "Cobertura nacional verificada en toda Colombia",
  localDeliveryEnabled: true,
  clickAndCollectEnabled: true,
  localZones: [
    {
      code: "BOG-NORTE",
      name: "Bogotá Norte",
      municipalityCodes: ["11001"],
      baseFeeCents: "1200000",
      freeShippingThresholdCents: "30000000",
      cutoffMinutes: 900,
      deliveryPromiseMinutes: 360,
    },
  ],
};

describe("PDP E-commerce CRO — helpers puros", () => {
  it("resuelve imagen primaria, secundaria distinta y derivadas AVIF/WebP para tarjetas PLP", () => {
    const first = makeImageMedia("m1", "principal", 1280, 960);
    const duplicate = makeImageMedia("m1-dup", "principal", 1280, 960);
    const second = makeImageMedia("m2", "detalle", 1280, 960);

    const images = resolveCatalogCardImages([first, duplicate, second], "Audífonos", mediaOrigin);
    expect(images.primary?.src).toContain("/principal/");
    expect(images.secondary?.src).toContain("/detalle/");

    const picture = resolveResponsiveImageSources(first, mediaOrigin, "25vw");
    expect(picture?.sources.map((source) => source.type)).toEqual(["image/avif", "image/webp"]);
    expect(picture?.sources[0]?.srcSet).toContain("480.avif");
    expect(picture?.sources[1]?.srcSet).toContain("1280.webp");
  });

  it("calcula envío local, umbral de envío gratis dinámico sin invención y tarifa nacional en BigInt", () => {
    const qualifyingHint = getGlobalFreeShippingHint(shippingConfigWithFreeThreshold, "35000000");
    expect(qualifyingHint).toEqual({
      minimumThresholdCents: "30000000",
      qualifiesWithSingleUnit: true,
      remainingCents: "0",
      zoneNames: ["Bogotá Norte"],
    });

    const partialHint = getGlobalFreeShippingHint(shippingConfigWithFreeThreshold, "20000000");
    expect(partialHint?.qualifiesWithSingleUnit).toBe(false);
    expect(partialHint?.remainingCents).toBe("10000000");

    const noThresholdConfig: PublicShippingEstimateConfig = {
      ...shippingConfigWithFreeThreshold,
      localZones: [
        {
          ...shippingConfigWithFreeThreshold.localZones[0]!,
          freeShippingThresholdCents: null,
        },
      ],
    };
    expect(getGlobalFreeShippingHint(noThresholdConfig, "35000000")).toBeNull();

    const bogotaFree = estimateShippingForMunicipality(
      shippingConfigWithFreeThreshold,
      "11001",
      "35000000",
    );
    expect(bogotaFree?.kind).toBe("local");
    if (bogotaFree?.kind === "local") {
      expect(bogotaFree.qualifiesFreeShipping).toBe(true);
      expect(bogotaFree.feeCents).toBe("0");
      expect(bogotaFree.remainingForFreeShippingCents).toBe("0");
    }

    const bogotaPaid = estimateShippingForMunicipality(
      shippingConfigWithFreeThreshold,
      "11001",
      "20000000",
    );
    expect(bogotaPaid?.kind).toBe("local");
    if (bogotaPaid?.kind === "local") {
      expect(bogotaPaid.qualifiesFreeShipping).toBe(false);
      expect(bogotaPaid.feeCents).toBe("1200000");
      expect(bogotaPaid.remainingForFreeShippingCents).toBe("10000000");
    }

    const medellin = estimateShippingForMunicipality(
      shippingConfigWithFreeThreshold,
      "05001",
      "20000000",
    );
    expect(medellin?.kind).toBe("national");
    if (medellin?.kind === "national") {
      expect(medellin.feeCents).toBe("1800000");
      expect(medellin.isFreeStandard).toBe(false);
    }

    expect(
      estimateShippingForMunicipality(shippingConfigWithFreeThreshold, "abc", "20000000"),
    ).toBeNull();
  });

  it("detecta disponibilidad por opción OOS y sugiere variantes disponibles alternativas", () => {
    const inStockBlack = makeVariant({
      id: "v-black",
      sku: "SKU-BLK",
      available: 4,
      options: [
        {
          key: "color",
          name: "Color",
          displayType: "SWATCH",
          label: "Negro",
          value: "negro",
          hexColor: "#111111",
        },
      ],
    });
    const outOfStockSilver = makeVariant({
      id: "v-silver",
      sku: "SKU-SLV",
      available: 0,
      isDefault: false,
      options: [
        {
          key: "color",
          name: "Color",
          displayType: "SWATCH",
          label: "Plata",
          value: "plata",
          hexColor: "#CCCCCC",
        },
      ],
    });
    const variants = [inStockBlack, outOfStockSilver];

    expect(isOptionChoiceAvailable(variants, new Map([["color", "negro"]]), "color", "negro")).toBe(
      true,
    );
    expect(isOptionChoiceAvailable(variants, new Map([["color", "negro"]]), "color", "plata")).toBe(
      false,
    );
    expect(findAlternativeAvailableVariants(variants, "v-silver").map((v) => v.id)).toEqual([
      "v-black",
    ]);
  });

  it("formatea párrafos, viñetas, línea breve de specs clave y resumen real de medios de pago", () => {
    const blocks = parseProductDescriptionBlocks(
      "Audio de alta resolución para trabajo y viaje.\n\n- Cancelación activa de ruido\n• Hasta 30 horas de batería\n* Carga rápida USB-C",
    );
    expect(blocks).toEqual([
      { kind: "paragraph", text: "Audio de alta resolución para trabajo y viaje." },
      {
        kind: "list",
        items: ["Cancelación activa de ruido", "Hasta 30 horas de batería", "Carga rápida USB-C"],
      },
    ]);

    const attrs: CatalogAttributeValue[] = [
      {
        key: "battery",
        name: "Batería",
        valueType: "INTEGER",
        unit: "h",
        value: "30",
        normalizedValue: "30",
      },
      {
        key: "manual",
        name: "Manual",
        valueType: "URL",
        unit: null,
        value: "https://example.com",
        normalizedValue: "https://example.com",
      },
      {
        key: "bluetooth",
        name: "Bluetooth",
        valueType: "TEXT",
        unit: null,
        value: "5.3",
        normalizedValue: "5.3",
      },
    ];
    expect(buildProductHighlights(attrs, 4)).toEqual(["Batería: 30 h", "Bluetooth: 5.3"]);
    expect(buildProductKeySpecLine(attrs, 3)).toBe("Batería: 30 h · Bluetooth: 5.3");
    expect(
      formatActivePaymentSummary(
        {
          wompi: true,
          visa: true,
          mastercard: true,
          pse: true,
          nequi: true,
          bancolombia: false,
          daviplata: false,
        },
        true,
      ),
    ).toBe("Wompi, PSE, Nequi, Tarjetas");
    expect(
      formatActivePaymentSummary(
        {
          wompi: false,
          visa: false,
          mastercard: false,
          pse: true,
          nequi: false,
          bancolombia: false,
          daviplata: false,
        },
        true,
      ),
    ).toBe("PSE, Contraentrega");
  });
});

describe("PDP E-commerce CRO — renderizado SSR y contratos UI sin duplicidades", () => {
  it("renderiza ProductCard con imagen secundaria exclusiva para hover y puntero fino", () => {
    const product: CatalogProductSummary = {
      id: "p1",
      slug: "audifonos-pro",
      name: "Audífonos Pro ANC",
      shortDescription: "Cancelación activa de ruido.",
      brand: { slug: "sony", name: "Sony" },
      category: { slug: "audio", name: "Audio" },
      priceCents: "35000000",
      maxPriceCents: "35000000",
      compareAtPriceCents: "42000000",
      available: 5,
      variantCount: 1,
      defaultVariantId: "v1",
      reviewCount: 4,
      averageRating: 4.8,
      media: [makeImageMedia("m1", "frontal"), makeImageMedia("m2", "uso")],
    };

    const html = renderToStaticMarkup(createElement(ProductCard, { product, mediaOrigin }));
    expect(html).toContain("aspect-[4/3]");
    expect(html).toContain('data-testid="product-card-secondary-image"');
    expect(html).toContain("hover-fine:group-hover:opacity-100");
    expect(html).toContain("hover-fine:group-hover:opacity-0");
    expect(html).not.toContain("sm:group-hover:opacity-0");
    expect(html).toContain('type="image/avif"');
    expect(html).toContain('type="image/webp"');
  });

  it("renderiza galería táctil con corazón 44x44 en esquina, puntos móviles, landscape acotado y LCP", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [makeImageMedia("m1", "frontal"), makeImageMedia("m2", "detalle")],
        origin: mediaOrigin,
        productName: "Audífonos Pro ANC",
        topRightAction: createElement("button", {
          type: "button",
          "data-testid": "pdp-wishlist-button",
          className: "size-11",
        }),
      }),
    );
    expect(html).toContain("aspect-[4/3]");
    expect(html).toContain("snap-x snap-mandatory");
    expect(html).toContain("overscroll-x-contain");
    expect(html).toContain("short-landscape:max-h-[70svh]");
    expect(html).toContain("short-landscape:inline-flex");
    expect(html).toContain("short-landscape:p-3");
    expect(html).toContain("size-11");
    expect(html).toContain('data-testid="pdp-wishlist-button"');
    expect(html).toContain('data-testid="pdp-gallery-position"');
    expect(html).toContain('data-testid="pdp-gallery-dots"');
    expect(html).toContain('tabindex="0"');
    expect(html).toMatch(/fetchpriority="high"/i);
    expect(html).toContain('loading="eager"');
    expect(html).toContain('type="image/avif"');
  });

  it("renderiza AddToCartForm en fila única con stepper compacto − 1 + y CTA dominante", () => {
    const html = renderToStaticMarkup(
      createElement(AddToCartForm, {
        variantId: "v-1",
        available: 8,
      }),
    );
    expect(html).toContain('data-testid="pdp-quantity-stepper"');
    expect(html).toContain('aria-label="Disminuir cantidad"');
    expect(html).toContain('aria-label="Aumentar cantidad"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('name="quantity" value="1"');
    expect(html).not.toContain('type="number"');
    expect(html).toContain("flex items-center gap-2.5");
    expect(html).toContain("Añadir al carrito");
  });

  it("renderiza ProductShowcase limpio: corazón en galería, micro-confianza, acordeón editorial único y envío humano sin DANE", () => {
    const outVariant = makeVariant({
      id: "v-oos",
      sku: "MNT-AUDIO-SLV",
      available: 0,
      options: [
        {
          key: "color",
          name: "Color",
          displayType: "SWATCH",
          label: "Plata",
          value: "plata",
          hexColor: "#CCCCCC",
        },
      ],
    });
    const inStockVariant = makeVariant({
      id: "v-ok",
      sku: "MNT-AUDIO-BLK",
      available: 6,
    });

    const htmlInStock = renderToStaticMarkup(
      createElement(ProductShowcase, {
        productSlug: "audifonos-pro",
        productName: "Audífonos Pro ANC",
        media: [makeImageMedia("m1", "frontal")],
        mediaOrigin,
        defaultVariantId: inStockVariant.id,
        variants: [inStockVariant, outVariant],
        header: createElement("h1", null, "Audífonos Pro ANC"),
        microTrustLine: "Wompi, PSE, Nequi · Garantía 12 meses · Original",
        shippingConfig: shippingConfigWithFreeThreshold,
        showWholesaleTiers: true,
      }),
    );
    expect(htmlInStock).toContain('data-testid="pdp-wishlist-button"');
    expect(htmlInStock).toContain('data-testid="pdp-quantity-stepper"');
    expect(htmlInStock).toContain('data-testid="pdp-micro-trust"');
    expect(htmlInStock).toContain('data-testid="pdp-compare-link"');
    expect(htmlInStock).toContain('data-testid="pdp-wholesale-tiers"');
    expect(htmlInStock).toContain('href="/empresas"');
    expect(htmlInStock).toContain("Desde 3 uds");
    expect(htmlInStock).toContain('data-testid="pdp-buy-box-column"');
    expect(htmlInStock).toContain("lg:sticky lg:top-28");
    expect(htmlInStock).toContain('data-testid="pdp-accordions"');
    expect(htmlInStock).toContain("divide-y divide-border");
    expect(htmlInStock).toContain("Descripción");
    expect(htmlInStock).toContain("Especificaciones y medidas");
    expect(htmlInStock).toContain("Envíos y entrega · Calcula tu ciudad");
    expect(htmlInStock).toContain('data-testid="pdp-variant-metadata"');
    expect(htmlInStock).toContain('data-testid="pdp-shipping-estimator"');
    expect(htmlInStock).toContain("¿A qué ciudad te lo enviamos?");
    expect(htmlInStock).not.toContain("Municipio de destino (DANE)");
    expect(htmlInStock).toContain('data-testid="pdp-free-shipping-badge"');
    expect(htmlInStock).toContain('data-available="0"');
    expect(htmlInStock).toContain("Agotada");
    expect(htmlInStock).not.toContain('data-testid="pdp-colombia-card"');
    expect(htmlInStock).not.toContain('data-testid="pdp-whatsapp-link"');

    // Technical metadata (SKU/Peso/Dimensiones) lives inside Especificaciones accordion, NOT Buy Box
    const buyBoxSplit = htmlInStock.split('data-testid="pdp-accordions"');
    expect(buyBoxSplit[0]).not.toContain("MNT-AUDIO-BLK");
    expect(buyBoxSplit[0]).not.toContain("Dimensiones");
    expect(buyBoxSplit[1]).toContain("MNT-AUDIO-BLK");
    expect(buyBoxSplit[1]).toContain("Dimensiones");

    const htmlOutOfStock = renderToStaticMarkup(
      createElement(ProductShowcase, {
        productSlug: "audifonos-pro",
        productName: "Audífonos Pro ANC",
        media: [makeImageMedia("m1", "frontal")],
        mediaOrigin,
        defaultVariantId: outVariant.id,
        variants: [inStockVariant, outVariant],
        header: createElement("h1", null, "Audífonos Pro ANC"),
        shippingConfig: shippingConfigWithFreeThreshold,
        showWholesaleTiers: true,
      }),
    );
    expect(htmlOutOfStock).toContain('data-testid="pdp-oos-alternatives"');
    expect(htmlOutOfStock).toContain("Disponible ahora en otra opción:");
    expect(htmlOutOfStock).toContain('data-testid="back-in-stock-card"');
  });

  it("renderiza acordeón editorial único (divide-y) cerrado en móvil y abierto en desktop sin tarjetas ni eyebrows", () => {
    const html = renderToStaticMarkup(
      createElement(
        PdpAccordionList,
        null,
        createElement(
          PdpAccordionSection,
          {
            id: "specs-title",
            title: "Especificaciones y medidas",
            testId: "pdp-accordion-specs",
          },
          createElement("p", null, "Contenido técnico"),
        ),
      ),
    );
    expect(html).toContain("divide-y divide-border");
    expect(html).toContain('<h2 id="specs-title"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-labelledby="specs-title"');
    expect(html).toContain("hidden");
    expect(html).toContain("lg:block");
    expect(html).toContain("lg:hidden");
    expect(html).not.toContain("rounded-[22px]");
  });

  it("colapsa reseñas a 1 fila compacta con 0 reseñas y usa tira snap-x horizontal cuando hay reseñas", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(ProductReviews, {
        slug: "audifonos-pro",
        variantId: undefined,
        reviews: {
          count: 0,
          averageRating: null,
          distribution: ([5, 4, 3, 2, 1] as const).map((rating) => ({
            rating,
            count: 0,
            percentage: 0,
          })),
          items: [],
          nextCursor: null,
        },
      }),
    );
    expect(emptyHtml).toContain('data-testid="pdp-reviews-empty-row"');
    expect(emptyHtml).toContain("Reseñas (0)");
    expect(emptyHtml).not.toContain('data-testid="pdp-reviews-histogram"');

    const populatedHtml = renderToStaticMarkup(
      createElement(ProductReviews, {
        slug: "audifonos-pro",
        variantId: undefined,
        reviews: {
          count: 2,
          averageRating: 5,
          distribution: [
            { rating: 5, count: 2, percentage: 100 },
            { rating: 4, count: 0, percentage: 0 },
            { rating: 3, count: 0, percentage: 0 },
            { rating: 2, count: 0, percentage: 0 },
            { rating: 1, count: 0, percentage: 0 },
          ],
          items: [
            {
              id: "r1",
              rating: 5,
              title: "Sonido impecable",
              body: "Excelente aislamiento y empaque sellado.",
              authorDisplayName: "Camila R.",
              createdAt: new Date("2026-10-10T12:00:00Z"),
            },
          ],
          nextCursor: null,
        },
      }),
    );
    expect(populatedHtml).toContain('data-testid="pdp-reviews-track"');
    expect(populatedHtml).toContain("snap-x snap-mandatory");
    expect(populatedHtml).toContain("overflow-x-auto");
  });

  it("verifica cero duplicidades en page.tsx y coordinación sticky/WhatsApp/cookies sin colores en duro", () => {
    const pageSource = readFileSync(
      resolve(root, "apps/web/app/(storefront)/producto/[slug]/page.tsx"),
      "utf8",
    );
    const stickySource = readFileSync(
      resolve(root, "apps/web/components/catalog/product-sticky-bar.tsx"),
      "utf8",
    );
    const whatsappSource = readFileSync(
      resolve(root, "apps/web/components/layout/whatsapp-floating-widget.tsx"),
      "utf8",
    );
    const globalStyles = readFileSync(resolve(root, "apps/web/app/globals.css"), "utf8");

    expect(pageSource).not.toContain("ProductColombiaCard");
    expect(pageSource).not.toContain("Disponibilidad en vivo");
    expect(pageSource).not.toContain("Variantes y disponibilidad");
    expect(pageSource).not.toContain("pdp-whatsapp-link");
    expect(pageSource).toContain('data-testid="pdp-breadcrumb"');
    expect(pageSource).toContain('data-testid="pdp-related-track"');
    expect(pageSource).toContain("snap-x snap-mandatory");

    expect(stickySource).toContain("IntersectionObserver");
    expect(stickySource).toContain("setCtaOutOfView(!entry.isIntersecting)");
    expect(stickySource).toContain("rect.top < window.innerHeight");
    expect(stickySource).toContain("(orientation: landscape) and (max-height: 480px)");
    expect(stickySource).toContain("!shortLandscapeQuery.matches");
    expect(globalStyles).toContain("@media (hover: hover) and (pointer: fine)");
    expect(globalStyles).toContain("@media (orientation: landscape) and (max-height: 480px)");
    expect(stickySource).toContain("data-cookie-banner-open");
    expect(stickySource).toContain("data-cookie-modal-open");
    expect(stickySource).toContain("pdpStickyBarOpen");
    expect(whatsappSource).toContain("data-pdp-sticky-bar-open");
    expect(whatsappSource).toContain('[data-testid="pdp-sticky-cta-bar"]');
    expect(stickySource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(whatsappSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
