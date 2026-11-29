import { describe, expect, it } from "vitest";
import type { CatalogProductDetail, CatalogSearchResult } from "../../packages/db/dist/index.js";

import {
  buildActiveFilterChips,
  buildCatalogHref,
  buildCompareHighlights,
  computeCatalogSavings,
  countActiveCatalogFilters,
} from "../../apps/web/lib/catalog-ui-helpers";

function makeSearchResult(overrides: Partial<CatalogSearchResult> = {}): CatalogSearchResult {
  return {
    items: [],
    total: 5,
    page: 1,
    pageSize: 12,
    totalPages: 1,
    facets: {
      brands: [{ slug: "sony", name: "Sony", count: 3 }],
      categories: [{ slug: "audio", name: "Audio", count: 4 }],
      attributes: [
        {
          key: "wireless",
          name: "Inalámbrico",
          unit: null,
          valueType: "BOOLEAN",
          values: [{ value: "true", label: "true", count: 3 }],
        },
        {
          key: "battery_hours",
          name: "Batería",
          unit: "h",
          valueType: "INTEGER",
          values: [{ value: "30", label: "30", count: 2 }],
        },
      ],
    },
    ...overrides,
  };
}

function makeCompareProduct(
  id: string,
  slug: string,
  overrides: Partial<CatalogProductDetail> = {},
): CatalogProductDetail {
  return {
    id,
    slug,
    name: `Producto ${slug}`,
    shortDescription: null,
    description: null,
    seoTitle: null,
    seoDescription: null,
    brand: { slug: "sony", name: "Sony" },
    category: { slug: "audio", name: "Audio" },
    categoryBreadcrumbs: [{ slug: "audio", name: "Audio" }],
    priceCents: "10000000",
    maxPriceCents: "10000000",
    compareAtPriceCents: null,
    available: 4,
    variantCount: 1,
    defaultVariantId: `${id}-var`,
    reviewCount: 0,
    averageRating: null,
    media: [],
    authenticity: "ORIGINAL",
    retractPolicy: "STANDARD",
    warrantyMonths: 12,
    trackSerial: false,
    variants: [],
    attributes: [],
    compatibility: [],
    bundles: [],
    ...overrides,
  };
}

describe("P3 catalog UI helpers", () => {
  it("computes BigInt COP savings and percentage rounding safely", () => {
    expect(computeCatalogSavings("85000000", "100000000")).toEqual({
      savingsCents: "15000000",
      discountPercent: 15,
    });
    expect(computeCatalogSavings(85_000_000n, 100_000_000n)).toEqual({
      savingsCents: "15000000",
      discountPercent: 15,
    });
    expect(computeCatalogSavings("9007199254740993", "18014398509481986")).toEqual({
      savingsCents: "9007199254740993",
      discountPercent: 50,
    });
    expect(computeCatalogSavings("100000000", "100000000")).toBeNull();
    expect(computeCatalogSavings("120000000", "100000000")).toBeNull();
    expect(computeCatalogSavings("-1", "100000000")).toBeNull();
    expect(computeCatalogSavings("abc", "100000000")).toBeNull();
    expect(computeCatalogSavings("9999", "10000")).toBeNull();
    expect(computeCatalogSavings("0", "10000")).toBeNull();
    expect(computeCatalogSavings(null, "100000000")).toBeNull();
  });

  it("builds catalog URLs dropping page on filter edits, preserving explicit page, and omitting empty query", () => {
    const href = buildCatalogHref(
      "/productos",
      { q: "sony", page: "3", stock: "1", comparar: "a,b" },
      { stock: null },
    );
    expect(href).toBe("/productos?q=sony&comparar=a%2Cb");
    expect(buildCatalogHref("/productos", { q: "sony" }, { page: "2" })).toBe(
      "/productos?q=sony&page=2",
    );
    expect(buildCatalogHref("/productos", { stock: "1" }, { stock: null })).toBe("/productos");
  });

  it("builds removable active filter chips with COP formatting and respects fixedFilter", () => {
    const params = {
      q: "audifonos",
      categoria: "audio",
      marca: "sony",
      precioMin: "200000",
      precioMax: "1500000",
      stock: "1",
      attr_wireless: "true",
      attr_battery_hours: "30",
      comparar: "sony-wh-1000xm5",
      page: "2",
    };
    const result = makeSearchResult();

    const fullChips = buildActiveFilterChips({
      basePath: "/productos",
      params,
      result,
    });
    expect(fullChips.map((chip) => chip.key)).toEqual([
      "q",
      "categoria",
      "marca",
      "precioMin",
      "precioMax",
      "stock",
      "attr_wireless",
      "attr_battery_hours",
    ]);
    expect(fullChips.find((chip) => chip.key === "attr_wireless")?.label).toBe("Inalámbrico: Sí");
    expect(fullChips.find((chip) => chip.key === "attr_battery_hours")?.label).toBe(
      "Batería: 30 h",
    );
    expect(fullChips.find((chip) => chip.key === "precioMin")?.label).toContain("200.000");
    expect(fullChips.find((chip) => chip.key === "q")?.removeHref).not.toContain("q=");
    expect(fullChips.find((chip) => chip.key === "q")?.removeHref).not.toContain("page=");
    expect(fullChips.find((chip) => chip.key === "q")?.removeHref).toContain(
      "comparar=sony-wh-1000xm5",
    );
    expect(countActiveCatalogFilters(params)).toBe(8);

    const fixedCategoryChips = buildActiveFilterChips({
      basePath: "/categoria/audio",
      params,
      result,
      fixedFilter: { kind: "categoria", value: "audio" },
    });
    expect(fixedCategoryChips.some((chip) => chip.key === "categoria")).toBe(false);
    expect(countActiveCatalogFilters(params, { kind: "categoria", value: "audio" })).toBe(7);

    const fixedBrandAndEdges = buildActiveFilterChips({
      basePath: "/marca/sony",
      params: {
        marca: "sony",
        precioMin: "invalid",
        attr_wireless: "false,custom",
        attr_unknown: "v1,v2",
      },
      result,
      fixedFilter: { kind: "marca", value: "sony" },
      compareSlugs: ["prod-a"],
    });
    expect(fixedBrandAndEdges.some((chip) => chip.key === "marca")).toBe(false);
    expect(fixedBrandAndEdges.find((chip) => chip.key === "precioMin")?.label).toBe(
      "Desde invalid",
    );
    expect(fixedBrandAndEdges.find((chip) => chip.key === "attr_wireless")?.label).toBe(
      "Inalámbrico: No, custom",
    );
    expect(fixedBrandAndEdges.find((chip) => chip.key === "attr_unknown")?.label).toBe(
      "unknown: v1, v2",
    );
    expect(fixedBrandAndEdges[0]?.removeHref).toContain("comparar=prod-a");
  });

  it("computes comparator highlights, multi-way ties, zero-stock, and difference flags accurately", () => {
    const p1 = makeCompareProduct("1", "prod-1", {
      priceCents: "80000000",
      available: 2,
      warrantyMonths: 12,
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
    });
    const p2 = makeCompareProduct("2", "prod-2", {
      priceCents: "120000000",
      available: 9,
      warrantyMonths: 24,
      brand: { slug: "jbl", name: "JBL" },
      authenticity: "OEM",
      retractPolicy: "LEGAL_EXCEPTION_REVIEW",
    });
    const p3 = makeCompareProduct("3", "prod-3", {
      priceCents: "80000000",
      available: 9,
      warrantyMonths: 24,
    });

    const highlights = buildCompareHighlights(
      [p1, p2, p3],
      [
        { key: "bluetooth", name: "Bluetooth", unit: null, values: ["5.3", "5.3", "5.3"] },
        { key: "weight", name: "Peso", unit: "g", values: ["250 g", null, "250 g"] },
        { key: "sentinel", name: "Etiqueta", unit: null, values: ["__NONE__", null, null] },
      ],
    );

    expect(highlights.bestPriceProductIds).toEqual(["1", "3"]);
    expect(highlights.bestAvailabilityProductIds).toEqual(["2", "3"]);
    expect(highlights.longestWarrantyProductIds).toEqual(["2", "3"]);
    expect(highlights.builtInDifferences).toEqual({
      brand: true,
      category: false,
      price: true,
      available: true,
      authenticity: true,
      warranty: true,
      retract: true,
    });
    expect(highlights.rows.find((row) => row.key === "bluetooth")?.hasDifference).toBe(false);
    expect(highlights.rows.find((row) => row.key === "weight")?.hasDifference).toBe(true);
    expect(highlights.rows.find((row) => row.key === "sentinel")?.hasDifference).toBe(true);

    const zeroStock = buildCompareHighlights(
      [
        makeCompareProduct("a", "a", { available: 0 }),
        makeCompareProduct("b", "b", { available: 0 }),
      ],
      [],
    );
    expect(zeroStock.bestPriceProductIds).toEqual([]);
    expect(zeroStock.bestAvailabilityProductIds).toEqual([]);
    expect(zeroStock.longestWarrantyProductIds).toEqual([]);
  });
});
