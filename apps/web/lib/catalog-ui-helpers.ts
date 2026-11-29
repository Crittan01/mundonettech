import { formatCopCents, parseWholeCopToCents } from "@mundonettech/core";
import type {
  CatalogComparison,
  CatalogProductDetail,
  CatalogSearchResult,
} from "@mundonettech/db";

export interface CatalogSavings {
  readonly savingsCents: string;
  readonly discountPercent: number;
}

export interface ActiveFilterChip {
  readonly key: string;
  readonly label: string;
  readonly removeHref: string;
}

export interface CompareRowWithDiff {
  readonly key: string;
  readonly name: string;
  readonly unit: string | null;
  readonly values: readonly (string | null)[];
  readonly hasDifference: boolean;
}

export interface CompareHighlights {
  readonly bestPriceProductIds: readonly string[];
  readonly bestAvailabilityProductIds: readonly string[];
  readonly longestWarrantyProductIds: readonly string[];
  readonly rows: readonly CompareRowWithDiff[];
  readonly builtInDifferences: {
    readonly brand: boolean;
    readonly category: boolean;
    readonly price: boolean;
    readonly available: boolean;
    readonly authenticity: boolean;
    readonly warranty: boolean;
    readonly retract: boolean;
  };
}

function toNonNegativeBigInt(raw: string | bigint | null | undefined): bigint | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "bigint") return raw >= 0n ? raw : null;
  if (!/^\d+$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

export function computeCatalogSavings(
  priceCents: string | bigint | null | undefined,
  compareAtPriceCents: string | bigint | null | undefined,
): CatalogSavings | null {
  const price = toNonNegativeBigInt(priceCents);
  const compareAt = toNonNegativeBigInt(compareAtPriceCents);
  if (price === null || compareAt === null || compareAt <= price || compareAt <= 0n) {
    return null;
  }
  const savings = compareAt - price;
  const discountPercent = Number((savings * 100n + compareAt / 2n) / compareAt);
  if (!Number.isSafeInteger(discountPercent) || discountPercent < 1 || discountPercent > 99) {
    return null;
  }
  return {
    savingsCents: savings.toString(),
    discountPercent,
  };
}

export function buildCatalogHref(
  basePath: string,
  params: Readonly<Record<string, string>>,
  overrides: Readonly<Record<string, string | null>> = {},
): string {
  const query = new URLSearchParams(params);
  if (!Object.hasOwn(overrides, "page")) {
    query.delete("page");
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null || value === "") {
      query.delete(key);
    } else {
      query.set(key, value);
    }
  }
  const serialized = query.toString();
  return serialized ? `${basePath}?${serialized}` : basePath;
}

function formatWholeCopParam(raw: string): string {
  try {
    return formatCopCents(parseWholeCopToCents(raw));
  } catch {
    return raw;
  }
}

export function buildActiveFilterChips({
  basePath,
  params,
  result,
  fixedFilter,
  compareSlugs = [],
}: {
  readonly basePath: string;
  readonly params: Readonly<Record<string, string>>;
  readonly result: CatalogSearchResult;
  readonly fixedFilter?: { readonly kind: "categoria" | "marca"; readonly value: string };
  readonly compareSlugs?: readonly string[];
}): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  const baseParams: Record<string, string> = { ...params };
  if (compareSlugs.length > 0 && !baseParams.comparar) {
    baseParams.comparar = compareSlugs.join(",");
  }

  if (baseParams.q) {
    chips.push({
      key: "q",
      label: `Búsqueda: «${baseParams.q}»`,
      removeHref: buildCatalogHref(basePath, baseParams, { q: null }),
    });
  }

  if (baseParams.categoria && fixedFilter?.kind !== "categoria") {
    const match = result.facets.categories.find((entry) => entry.slug === baseParams.categoria);
    chips.push({
      key: "categoria",
      label: `Categoría: ${match?.name ?? baseParams.categoria}`,
      removeHref: buildCatalogHref(basePath, baseParams, { categoria: null }),
    });
  }

  if (baseParams.marca && fixedFilter?.kind !== "marca") {
    const match = result.facets.brands.find((entry) => entry.slug === baseParams.marca);
    chips.push({
      key: "marca",
      label: `Marca: ${match?.name ?? baseParams.marca}`,
      removeHref: buildCatalogHref(basePath, baseParams, { marca: null }),
    });
  }

  if (baseParams.precioMin) {
    chips.push({
      key: "precioMin",
      label: `Desde ${formatWholeCopParam(baseParams.precioMin)}`,
      removeHref: buildCatalogHref(basePath, baseParams, { precioMin: null }),
    });
  }

  if (baseParams.precioMax) {
    chips.push({
      key: "precioMax",
      label: `Hasta ${formatWholeCopParam(baseParams.precioMax)}`,
      removeHref: buildCatalogHref(basePath, baseParams, { precioMax: null }),
    });
  }

  if (baseParams.stock === "1") {
    chips.push({
      key: "stock",
      label: "Solo disponibles",
      removeHref: buildCatalogHref(basePath, baseParams, { stock: null }),
    });
  }

  const facetByKey = new Map(result.facets.attributes.map((facet) => [facet.key, facet]));
  for (const [key, rawValue] of Object.entries(baseParams)) {
    if (!key.startsWith("attr_") || !rawValue) continue;
    const attrKey = key.slice(5);
    const facet = facetByKey.get(attrKey);
    const values = rawValue
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const formattedValues = values.map((val) => {
      if (facet?.valueType === "BOOLEAN") {
        return val === "true" ? "Sí" : "No";
      }
      const opt = facet?.values.find((entry) => entry.value === val);
      const display = opt?.label ?? val;
      return facet?.unit ? `${display} ${facet.unit}` : display;
    });
    chips.push({
      key,
      label: `${facet?.name ?? attrKey}: ${formattedValues.join(", ")}`,
      removeHref: buildCatalogHref(basePath, baseParams, { [key]: null }),
    });
  }

  return chips;
}

export function countActiveCatalogFilters(
  params: Readonly<Record<string, string>>,
  fixedFilter?: { readonly kind: "categoria" | "marca"; readonly value: string },
): number {
  let count = 0;
  if (params.q) count += 1;
  if (params.categoria && fixedFilter?.kind !== "categoria") count += 1;
  if (params.marca && fixedFilter?.kind !== "marca") count += 1;
  if (params.precioMin) count += 1;
  if (params.precioMax) count += 1;
  if (params.stock === "1") count += 1;
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith("attr_") && value) count += 1;
  }
  return count;
}

function hasDistinctValues(values: readonly string[]): boolean {
  return new Set(values).size > 1;
}

export function buildCompareHighlights(
  products: readonly CatalogProductDetail[],
  rows: CatalogComparison["rows"],
): CompareHighlights {
  const prices = products
    .map((product) => ({ id: product.id, price: toNonNegativeBigInt(product.priceCents) }))
    .filter((entry): entry is { id: string; price: bigint } => entry.price !== null);
  let bestPriceProductIds: string[] = [];
  if (prices.length >= 2) {
    let minPrice = prices[0]!.price;
    let maxPrice = prices[0]!.price;
    for (const entry of prices) {
      if (entry.price < minPrice) minPrice = entry.price;
      if (entry.price > maxPrice) maxPrice = entry.price;
    }
    if (minPrice < maxPrice) {
      bestPriceProductIds = prices
        .filter((entry) => entry.price === minPrice)
        .map((entry) => entry.id);
    }
  }

  let bestAvailabilityProductIds: string[] = [];
  if (products.length >= 2) {
    const availabilities = products.map((product) => product.available);
    const maxAvail = Math.max(...availabilities);
    const minAvail = Math.min(...availabilities);
    if (maxAvail > 0 && maxAvail > minAvail) {
      bestAvailabilityProductIds = products
        .filter((product) => product.available === maxAvail)
        .map((product) => product.id);
    }
  }

  let longestWarrantyProductIds: string[] = [];
  if (products.length >= 2) {
    const warranties = products.map((product) => product.warrantyMonths);
    const maxWarranty = Math.max(...warranties);
    const minWarranty = Math.min(...warranties);
    if (maxWarranty > 0 && maxWarranty > minWarranty) {
      longestWarrantyProductIds = products
        .filter((product) => product.warrantyMonths === maxWarranty)
        .map((product) => product.id);
    }
  }

  const rowsWithDiff: CompareRowWithDiff[] = rows.map((row) => ({
    ...row,
    hasDifference: new Set(row.values.map((value) => value ?? "__NONE__")).size > 1,
  }));

  return {
    bestPriceProductIds,
    bestAvailabilityProductIds,
    longestWarrantyProductIds,
    rows: rowsWithDiff,
    builtInDifferences: {
      brand: hasDistinctValues(products.map((product) => product.brand.name)),
      category: hasDistinctValues(products.map((product) => product.category.name)),
      price: hasDistinctValues(products.map((product) => product.priceCents)),
      available: hasDistinctValues(products.map((product) => String(product.available))),
      authenticity: hasDistinctValues(products.map((product) => product.authenticity)),
      warranty: hasDistinctValues(products.map((product) => String(product.warrantyMonths))),
      retract: hasDistinctValues(products.map((product) => product.retractPolicy)),
    },
  };
}
