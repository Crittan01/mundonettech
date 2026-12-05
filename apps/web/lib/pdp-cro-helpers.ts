import type { ResolvedPaymentMethodsConfig } from "@mundonettech/cms";
import type { CatalogAttributeValue, CatalogVariant } from "@mundonettech/db";

import type { PublicShippingEstimateConfig } from "@/lib/storefront";

export interface GlobalFreeShippingHint {
  readonly minimumThresholdCents: string;
  readonly qualifiesWithSingleUnit: boolean;
  readonly remainingCents: string;
  readonly zoneNames: readonly string[];
}

export interface LocalShippingEstimateResult {
  readonly kind: "local";
  readonly feeCents: string;
  readonly maxFeeCents: string;
  readonly freeShippingThresholdCents: string | null;
  readonly qualifiesFreeShipping: boolean;
  readonly remainingForFreeShippingCents: string | null;
  readonly promiseLabel: string;
  readonly zoneNames: readonly string[];
  readonly clickAndCollectEnabled: boolean;
}

export interface NationalShippingEstimateResult {
  readonly kind: "national";
  readonly feeCents: string;
  readonly isFreeStandard: boolean;
  readonly deliveryPromiseDays: number;
  readonly promiseLabel: string;
  readonly clickAndCollectEnabled: boolean;
}

export type ShippingEstimateResult = LocalShippingEstimateResult | NationalShippingEstimateResult;

export type ProductDescriptionBlock =
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

const daneCodePattern = /^[0-9]{5}$/;

function parseNonNegativeBigInt(raw: string | bigint): bigint {
  if (typeof raw === "bigint") return raw >= 0n ? raw : 0n;
  if (!/^[0-9]+$/.test(raw.trim())) return 0n;
  return BigInt(raw.trim());
}

function formatMinutesAsColombiaTime(minutesFromMidnight: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.trunc(minutesFromMidnight)));
  const hours24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const suffix = hours24 >= 12 ? "p. m." : "a. m.";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, "0")} ${suffix}`;
}

function formatDeliveryWindowLabel(cutoffMinutes: number, deliveryPromiseMinutes: number): string {
  const cutoffText = formatMinutesAsColombiaTime(cutoffMinutes);
  if (deliveryPromiseMinutes <= 720) {
    const hours = Math.max(1, Math.round(deliveryPromiseMinutes / 60));
    return `Entrega propia estimada en ~${hours} ${hours === 1 ? "hora" : "horas"} (corte ${cutoffText}, hora Colombia)`;
  }
  const days = Math.max(1, Math.round(deliveryPromiseMinutes / 1440));
  return `Entrega propia en ${days} ${days === 1 ? "día hábil" : "días hábiles"} según hora de corte (${cutoffText})`;
}

export function getGlobalFreeShippingHint(
  config: PublicShippingEstimateConfig,
  itemPriceCents: string | bigint,
): GlobalFreeShippingHint | null {
  if (!config.localDeliveryEnabled) return null;
  const price = parseNonNegativeBigInt(itemPriceCents);
  const zonesWithThreshold = config.localZones.filter(
    (zone) => zone.freeShippingThresholdCents !== null,
  );
  if (zonesWithThreshold.length === 0) return null;

  let minThreshold = parseNonNegativeBigInt(zonesWithThreshold[0]!.freeShippingThresholdCents!);
  for (const zone of zonesWithThreshold) {
    const candidate = parseNonNegativeBigInt(zone.freeShippingThresholdCents!);
    if (candidate < minThreshold) minThreshold = candidate;
  }

  const qualifiesWithSingleUnit = price >= minThreshold;
  const remaining = qualifiesWithSingleUnit ? 0n : minThreshold - price;
  return {
    minimumThresholdCents: minThreshold.toString(),
    qualifiesWithSingleUnit,
    remainingCents: remaining.toString(),
    zoneNames: zonesWithThreshold.map((zone) => zone.name),
  };
}

export function estimateShippingForMunicipality(
  config: PublicShippingEstimateConfig,
  municipalityCode: string | null | undefined,
  itemPriceCents: string | bigint,
): ShippingEstimateResult | null {
  const normalizedCode = municipalityCode?.trim() ?? "";
  if (!daneCodePattern.test(normalizedCode)) return null;

  const price = parseNonNegativeBigInt(itemPriceCents);

  if (config.localDeliveryEnabled) {
    const matchingZones = config.localZones.filter((zone) =>
      zone.municipalityCodes.includes(normalizedCode),
    );
    if (matchingZones.length > 0) {
      let minFee = parseNonNegativeBigInt(matchingZones[0]!.baseFeeCents);
      let maxFee = minFee;
      let minThreshold: bigint | null = null;
      let fastestZone = matchingZones[0]!;

      for (const zone of matchingZones) {
        const fee = parseNonNegativeBigInt(zone.baseFeeCents);
        if (fee < minFee) minFee = fee;
        if (fee > maxFee) maxFee = fee;
        if (zone.freeShippingThresholdCents !== null) {
          const threshold = parseNonNegativeBigInt(zone.freeShippingThresholdCents);
          if (minThreshold === null || threshold < minThreshold) {
            minThreshold = threshold;
          }
        }
        if (zone.deliveryPromiseMinutes < fastestZone.deliveryPromiseMinutes) {
          fastestZone = zone;
        }
      }

      const qualifiesFreeShipping = minThreshold !== null && price >= minThreshold;
      const remainingForFreeShippingCents =
        minThreshold === null
          ? null
          : qualifiesFreeShipping
            ? "0"
            : (minThreshold - price).toString();

      return {
        kind: "local",
        feeCents: qualifiesFreeShipping ? "0" : minFee.toString(),
        maxFeeCents: maxFee.toString(),
        freeShippingThresholdCents: minThreshold?.toString() ?? null,
        qualifiesFreeShipping,
        remainingForFreeShippingCents,
        promiseLabel: formatDeliveryWindowLabel(
          fastestZone.cutoffMinutes,
          fastestZone.deliveryPromiseMinutes,
        ),
        zoneNames: matchingZones.map((zone) => zone.name),
        clickAndCollectEnabled: config.clickAndCollectEnabled,
      };
    }
  }

  const standardFee = parseNonNegativeBigInt(config.standardShippingCents);
  return {
    kind: "national",
    feeCents: standardFee.toString(),
    isFreeStandard: standardFee === 0n,
    deliveryPromiseDays: config.deliveryPromiseDays,
    promiseLabel: config.deliveryPromiseText,
    clickAndCollectEnabled: config.clickAndCollectEnabled,
  };
}

export function isOptionChoiceAvailable(
  variants: readonly CatalogVariant[],
  selectedOptions: ReadonlyMap<string, string>,
  axisKey: string,
  optionValue: string,
): boolean {
  const desired = new Map(selectedOptions);
  desired.set(axisKey, optionValue);

  const exactMatches = variants.filter((candidate) =>
    [...desired.entries()].every(([key, value]) =>
      candidate.options.some((opt) => opt.key === key && opt.value === value),
    ),
  );
  if (exactMatches.length > 0) {
    return exactMatches.some((candidate) => candidate.available > 0);
  }
  return variants.some(
    (candidate) =>
      candidate.available > 0 &&
      candidate.options.some((opt) => opt.key === axisKey && opt.value === optionValue),
  );
}

export function findAlternativeAvailableVariants(
  variants: readonly CatalogVariant[],
  selectedId: string,
  limit = 3,
): readonly CatalogVariant[] {
  return variants
    .filter((variant) => variant.id !== selectedId && variant.available > 0)
    .slice(0, Math.max(1, limit));
}

export function formatVariantShortLabel(variant: CatalogVariant): string {
  if (variant.options.length > 0) {
    return variant.options.map((option) => option.label).join(" · ");
  }
  return variant.sku;
}

export function parseProductDescriptionBlocks(
  description: string | null | undefined,
): readonly ProductDescriptionBlock[] {
  const normalized = description?.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const blocks: ProductDescriptionBlock[] = [];
  const rawChunks = normalized.split(/\n{2,}/);

  for (const chunk of rawChunks) {
    const lines = chunk
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    let currentParagraph: string[] = [];
    let currentList: string[] = [];

    const flushParagraph = () => {
      if (currentParagraph.length > 0) {
        blocks.push({ kind: "paragraph", text: currentParagraph.join(" ") });
        currentParagraph = [];
      }
    };
    const flushList = () => {
      if (currentList.length > 0) {
        blocks.push({ kind: "list", items: [...currentList] });
        currentList = [];
      }
    };

    for (const line of lines) {
      const bulletMatch = /^(?:[-•*])\s+(.+)$/.exec(line);
      if (bulletMatch?.[1]) {
        flushParagraph();
        currentList.push(bulletMatch[1].trim());
      } else {
        flushList();
        currentParagraph.push(line);
      }
    }

    flushParagraph();
    flushList();
  }

  return blocks;
}

export function buildProductHighlights(
  attributes: readonly CatalogAttributeValue[],
  limit = 4,
): readonly string[] {
  const highlights: string[] = [];
  for (const attribute of attributes) {
    if (highlights.length >= limit) break;
    if (attribute.valueType === "URL" || attribute.valueType === "JSON") continue;
    const rawValue = attribute.value.trim();
    if (!rawValue || rawValue.length > 90) continue;
    const formattedValue = attribute.unit ? `${rawValue} ${attribute.unit}` : rawValue;
    highlights.push(`${attribute.name}: ${formattedValue}`);
  }
  return highlights;
}

export function buildProductKeySpecLine(
  attributes: readonly CatalogAttributeValue[],
  limit = 3,
): string | null {
  const specs: string[] = [];
  for (const attribute of attributes) {
    if (specs.length >= limit) break;
    if (attribute.valueType === "URL" || attribute.valueType === "JSON") continue;
    const rawValue = attribute.value.trim();
    if (!rawValue || rawValue.length > 36) continue;
    const formattedValue = attribute.unit ? `${rawValue} ${attribute.unit}` : rawValue;
    specs.push(`${attribute.name}: ${formattedValue}`);
  }
  return specs.length > 0 ? specs.join(" · ") : null;
}

export function formatActivePaymentSummary(
  methods: ResolvedPaymentMethodsConfig,
  codEnabled: boolean,
): string {
  const labels: string[] = [];
  if (methods.wompi) labels.push("Wompi");
  if (methods.pse) labels.push("PSE");
  if (methods.nequi) labels.push("Nequi");
  if (methods.visa || methods.mastercard) labels.push("Tarjetas");
  if (methods.bancolombia) labels.push("Bancolombia");
  if (methods.daviplata) labels.push("Daviplata");
  if (codEnabled) labels.push("Contraentrega");
  return labels.slice(0, 4).join(", ");
}
