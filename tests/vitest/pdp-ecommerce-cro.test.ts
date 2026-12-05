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
  WishlistButton: () => createElement("button", { type: "button" }, "Guardar en favoritos"),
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

import {
  resolveCatalogCardImages,
  resolveResponsiveImageSources,
} from "../../apps/web/components/catalog/media-url";
import { PdpAccordionSection } from "../../apps/web/components/catalog/pdp-accordion";
import { ProductCard } from "../../apps/web/components/catalog/product-card";
import { ProductMediaGallery } from "../../apps/web/components/catalog/product-media-gallery";
import { ProductShowcase } from "../../apps/web/components/catalog/product-variant-panel";
import {
  buildProductHighlights,
  estimateShippingForMunicipality,
  findAlternativeAvailableVariants,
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
  daneCoverageText: "Cobertura nacional verificada DANE en toda Colombia",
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

  it("formatea párrafos y viñetas verificables de descripción y atributos clave", () => {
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
  });
});

describe("PDP E-commerce CRO — renderizado SSR y contratos UI", () => {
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

  it("renderiza galería táctil con altura landscape acotada, indicador y prioridad LCP", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [makeImageMedia("m1", "frontal"), makeImageMedia("m2", "detalle")],
        origin: mediaOrigin,
        productName: "Audífonos Pro ANC",
      }),
    );
    expect(html).toContain("aspect-[4/3]");
    expect(html).toContain("snap-x snap-mandatory");
    expect(html).toContain("overscroll-x-contain");
    expect(html).not.toContain("overscroll-behavior-x-contain");
    expect(html).toContain("short-landscape:max-h-[70svh]");
    expect(html).toContain("short-landscape:inline-flex");
    expect(html).toContain("short-landscape:p-3");
    expect(html).toContain("size-11");
    expect(html).toContain('data-testid="pdp-gallery-position"');
    expect(html).toContain('tabindex="0"');
    expect(html).toMatch(/fetchpriority="high"/i);
    expect(html).toContain('loading="eager"');
    expect(html).toContain('type="image/avif"');
  });

  it("renderiza ProductShowcase con escalas mayoristas, estimador DANE, OOS marcado y alternativas en stock", () => {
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
        shippingConfig: shippingConfigWithFreeThreshold,
        showWholesaleTiers: true,
      }),
    );
    expect(htmlInStock).toContain('data-testid="pdp-wholesale-tiers"');
    expect(htmlInStock).toContain('href="/empresas"');
    expect(htmlInStock).not.toContain('href="/mayoristas"');
    expect(htmlInStock).toContain("Desde 3 uds");
    expect(htmlInStock).toContain('data-testid="pdp-shipping-estimator"');
    expect(htmlInStock).toContain('data-testid="pdp-buy-box-column"');
    expect(htmlInStock).toContain("lg:sticky lg:top-28");
    expect(htmlInStock).toContain('data-testid="pdp-free-shipping-badge"');
    expect(htmlInStock).toContain('data-available="0"');
    expect(htmlInStock).toContain("Agotada");
    expect(htmlInStock).not.toContain("opacity-80");
    expect(htmlInStock).toContain("w-full");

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

  it("renderiza acordeón móvil cerrado y bloque desktop abierto con ARIA accesible", () => {
    const html = renderToStaticMarkup(
      createElement(
        PdpAccordionSection,
        {
          id: "specs-title",
          title: "Ficha técnica",
          summary: "5 especificaciones verificadas",
          testId: "pdp-accordion-specs",
        },
        createElement("p", null, "Contenido técnico"),
      ),
    );
    expect(html).toContain('<h2 id="specs-title"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-labelledby="specs-title"');
    expect(html).toContain("hidden");
    expect(html).toContain("lg:block");
    expect(html).toContain("lg:hidden");
  });

  it("coordina barra sticky PDP, WhatsApp flotante y banner de cookies sin colores en duro", () => {
    const stickySource = readFileSync(
      resolve(root, "apps/web/components/catalog/product-sticky-bar.tsx"),
      "utf8",
    );
    const whatsappSource = readFileSync(
      resolve(root, "apps/web/components/layout/whatsapp-floating-widget.tsx"),
      "utf8",
    );
    const globalStyles = readFileSync(resolve(root, "apps/web/app/globals.css"), "utf8");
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
