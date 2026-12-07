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
  readonly allZonesQualifyFreeShipping: boolean;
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
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

export interface ProductColorDisplay {
  readonly label: string;
  readonly swatchColor: string | null;
}

export type PaymentIconKey =
  "visa" | "mastercard" | "pse" | "nequi" | "wompi" | "cod" | "bancolombia" | "daviplata";

const daneCodePattern = /^[0-9]{5}$/;
const hexColorPattern = /^#[0-9A-Fa-f]{6}$/;

const namedColorSwatches: ReadonlyArray<readonly [string, string]> = [
  ["negro espacial", "darkslategray"],
  ["space black", "darkslategray"],
  ["medianoche", "midnightblue"],
  ["midnight", "midnightblue"],
  ["negro", "black"],
  ["black", "black"],
  ["carbon", "darkslategray"],
  ["grafito", "dimgray"],
  ["graphite", "dimgray"],
  ["gris espacial", "gray"],
  ["space gray", "gray"],
  ["titanio", "darkgray"],
  ["titanium", "darkgray"],
  ["gris", "gray"],
  ["gray", "gray"],
  ["grey", "gray"],
  ["plata", "silver"],
  ["plateado", "silver"],
  ["silver", "silver"],
  ["blanco", "whitesmoke"],
  ["estelar", "linen"],
  ["starlight", "linen"],
  ["white", "whitesmoke"],
  ["azul marino", "navy"],
  ["navy", "navy"],
  ["azul", "steelblue"],
  ["blue", "steelblue"],
  ["rojo", "crimson"],
  ["red", "crimson"],
  ["verde", "seagreen"],
  ["green", "seagreen"],
  ["dorado", "goldenrod"],
  ["oro", "goldenrod"],
  ["gold", "goldenrod"],
  ["morado", "rebeccapurple"],
  ["violeta", "rebeccapurple"],
  ["purple", "rebeccapurple"],
  ["rosa", "rosybrown"],
  ["rosado", "rosybrown"],
  ["pink", "rosybrown"],
  ["naranja", "darkorange"],
  ["orange", "darkorange"],
  ["amarillo", "gold"],
  ["yellow", "gold"],
  ["cafe", "saddlebrown"],
  ["marron", "saddlebrown"],
  ["brown", "saddlebrown"],
  ["beige", "wheat"],
  ["arena", "wheat"],
  ["crema", "wheat"],
];

const redundantWeightAttributeKeys = new Set(["weight_grams", "weight", "peso", "peso_gramos"]);

function normalizeColorToken(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function parseNonNegativeBigInt(raw: string | bigint): bigint {
  if (typeof raw === "bigint") return raw >= 0n ? raw : 0n;
  const trimmed = raw.trim();
  if (!/^[0-9]{1,20}$/.test(trimmed)) return 0n;
  return BigInt(trimmed);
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
      const allZonesQualifyFreeShipping =
        qualifiesFreeShipping &&
        matchingZones.every(
          (zone) =>
            zone.freeShippingThresholdCents !== null &&
            price >= parseNonNegativeBigInt(zone.freeShippingThresholdCents),
        );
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
        allZonesQualifyFreeShipping,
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
      candidate.options.some((opt) => opt.key === key && opt.value === valOrEmpty(value)),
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

function valOrEmpty(value: string): string {
  return value;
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
      const headingMatch = /^#{2,4}\s+(.+)$/.exec(line);
      if (headingMatch?.[1]) {
        flushParagraph();
        flushList();
        blocks.push({ kind: "heading", text: headingMatch[1].trim() });
        continue;
      }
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

export function resolveColorSwatchColor(label: string, hexColor?: string | null): string | null {
  const trimmedHex = hexColor?.trim() ?? "";
  if (hexColorPattern.test(trimmedHex)) return trimmedHex;

  const normalized = normalizeColorToken(label);
  if (!normalized) return null;

  for (const [token, cssColor] of namedColorSwatches) {
    if (normalized === token) return cssColor;
  }
  for (const [token, cssColor] of namedColorSwatches) {
    if (normalized.includes(token)) return cssColor;
  }
  return null;
}

export function extractProductColorAttribute(
  attributes: readonly CatalogAttributeValue[],
): ProductColorDisplay | null {
  const colorAttr = attributes.find(
    (attr) => attr.key.trim().toLowerCase() === "color" && attr.value.trim().length > 0,
  );
  if (!colorAttr) return null;
  const label = colorAttr.value.trim();
  return {
    label,
    swatchColor: resolveColorSwatchColor(label),
  };
}

export function filterNonRedundantSpecAttributes(
  attributes: readonly CatalogAttributeValue[],
  excludedKeys: ReadonlySet<string> = new Set(),
): readonly CatalogAttributeValue[] {
  const normalizedExcluded = new Set([...excludedKeys].map((key) => key.trim().toLowerCase()));
  return attributes.filter((attribute) => {
    const key = attribute.key.trim().toLowerCase();
    if (redundantWeightAttributeKeys.has(key)) return false;
    if (normalizedExcluded.has(key)) return false;
    return true;
  });
}

export function buildShippingCoverageLine(deliveryPromiseText: string | null | undefined): string {
  const cleaned = (deliveryPromiseText ?? "")
    .replace(/\s*\(?\bDANE\b\)?\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  if (cleaned) return cleaned;
  return "Envíos a toda Colombia desde Bogotá D.C.";
}

export function buildBuyBoxKeyFacts({
  shortDescription,
  specAttributes,
  compatibility,
  authenticityLabel,
  warrantyMonths,
  trackSerial,
  limit = 5,
}: {
  readonly shortDescription?: string | null | undefined;
  readonly specAttributes: readonly CatalogAttributeValue[];
  readonly compatibility?: ReadonlyArray<{
    readonly brand: string;
    readonly model: string;
    readonly fit: "EXACT" | "ADAPTER" | "NOT_COMPATIBLE";
  }>;
  readonly authenticityLabel: string;
  readonly warrantyMonths: number;
  readonly trackSerial: boolean;
  readonly limit?: number;
}): readonly string[] {
  const facts: string[] = [];
  const pushUnique = (fact: string) => {
    const trimmed = fact.trim();
    if (!trimmed || facts.length >= limit) return;
    if (!facts.includes(trimmed)) facts.push(trimmed);
  };

  if (shortDescription?.trim()) {
    pushUnique(shortDescription.trim());
  }

  for (const attribute of specAttributes) {
    if (facts.length >= Math.max(1, limit - 1)) break;
    if (attribute.valueType === "URL" || attribute.valueType === "JSON") continue;
    const rawValue = attribute.value.trim();
    if (!rawValue || rawValue.length > 72) continue;
    const formattedValue = attribute.unit ? `${rawValue} ${attribute.unit}` : rawValue;
    pushUnique(`${attribute.name}: ${formattedValue}`);
  }

  const exactDevices = (compatibility ?? []).filter((device) => device.fit === "EXACT").slice(0, 2);
  if (exactDevices.length > 0 && facts.length < limit - 1) {
    const labels = exactDevices.map((device) => `${device.brand} ${device.model}`);
    pushUnique(`Compatible con ${labels.join(" y ")}`);
  }

  const warrantyUnit = warrantyMonths === 1 ? "mes" : "meses";
  pushUnique(
    trackSerial
      ? `${authenticityLabel} · Garantía de ${warrantyMonths} ${warrantyUnit} con trazabilidad por serial/IMEI`
      : `${authenticityLabel} · Garantía de ${warrantyMonths} ${warrantyUnit}`,
  );

  return facts;
}

export function resolveActivePaymentIcons(
  methods: ResolvedPaymentMethodsConfig,
  codEnabled: boolean,
  maxIcons = 6,
): readonly PaymentIconKey[] {
  const ordered: PaymentIconKey[] = [];
  if (methods.visa) ordered.push("visa");
  if (methods.mastercard) ordered.push("mastercard");
  if (methods.pse) ordered.push("pse");
  if (methods.nequi) ordered.push("nequi");
  if (methods.wompi) ordered.push("wompi");
  if (codEnabled) ordered.push("cod");
  if (methods.bancolombia) ordered.push("bancolombia");
  if (methods.daviplata) ordered.push("daviplata");
  return ordered.slice(0, Math.max(1, maxIcons));
}
