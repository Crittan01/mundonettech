import { isValidEan, isValidGs1, roundMulDiv } from "@mundonettech/core";

const maxSignedInt8 = 9_223_372_036_854_775_807n;
const maxDimensionMillimeters = 2_147_483_647n;

export const MAX_CATALOG_DIMENSION_CENTIMETERS = 214_748_364;

export interface CatalogCommercialMetrics {
  readonly priceCents: bigint | null;
  readonly costCents: bigint | null;
  readonly grossProfitCents: bigint | null;
  readonly grossMarginBps: bigint | null;
}

function parseSerializedCents(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const cents = BigInt(trimmed);
  return cents <= maxSignedInt8 ? cents : null;
}

export function calculateCatalogCommercialMetrics(
  priceValue: string,
  costValue: string,
): CatalogCommercialMetrics {
  const priceCents = parseSerializedCents(priceValue);
  const costCents = parseSerializedCents(costValue);
  if (priceCents === null || costCents === null) {
    return {
      priceCents,
      costCents,
      grossProfitCents: null,
      grossMarginBps: null,
    };
  }
  const grossProfitCents = priceCents - costCents;
  return {
    priceCents,
    costCents,
    grossProfitCents,
    grossMarginBps: priceCents === 0n ? null : roundMulDiv(grossProfitCents, 10_000n, priceCents),
  };
}

function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatCatalogCopCents(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = groupDigits((absolute / 100n).toString());
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$ ${whole}${fraction === "00" ? "" : `,${fraction}`}`;
}

export function formatCatalogMarginPercentage(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = (absolute / 100n).toString();
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  const decimal = fraction === "00" ? "" : `,${fraction.replace(/0$/, "")}`;
  return `${negative ? "-" : ""}${whole}${decimal} %`;
}

export type CatalogGs1Kind = "gtin" | "ean";

export function normalizeCatalogGs1Input(value: string): string {
  return value.replace(/[\s-]/g, "").slice(0, 32);
}

export function catalogGs1Error(value: string, kind: CatalogGs1Kind): string | undefined {
  const normalized = value.trim().replace(/[\s-]/g, "");
  if (!normalized) return undefined;
  if (!/^[0-9]+$/.test(normalized)) return "Usa únicamente dígitos, espacios o guiones.";
  const validLengths =
    kind === "ean"
      ? [8, 13].includes(normalized.length)
      : [8, 12, 13, 14, 18].includes(normalized.length);
  if (!validLengths) {
    return kind === "ean"
      ? "El EAN debe tener 8 o 13 dígitos."
      : "El GTIN debe tener 8, 12, 13, 14 o 18 dígitos.";
  }
  if (/^0+$/.test(normalized)) return "El código no puede estar compuesto solo por ceros.";
  const valid = kind === "ean" ? isValidEan(normalized) : isValidGs1(normalized);
  return valid ? undefined : "El dígito de control GS1 no coincide. Revisa el código ingresado.";
}

export function centimetersToMillimeters(value: string): string | null {
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const millimeters = BigInt(trimmed) * 10n;
  return millimeters <= maxDimensionMillimeters ? millimeters.toString() : null;
}

export interface CatalogDimensionParts {
  readonly centimeters: string;
  readonly millimeterRemainder: string;
}

export function millimetersToDimensionParts(value: string): CatalogDimensionParts | null {
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const millimeters = BigInt(trimmed);
  if (millimeters > maxDimensionMillimeters) return null;
  return {
    centimeters: (millimeters / 10n).toString(),
    millimeterRemainder: (millimeters % 10n).toString(),
  };
}

export function dimensionPartsToMillimeters(
  centimeters: string,
  millimeterRemainder: string,
): string | null {
  if (!/^\d$/.test(millimeterRemainder.trim())) return null;
  const wholeMillimeters = centimetersToMillimeters(centimeters);
  if (wholeMillimeters === null) return null;
  const millimeters = BigInt(wholeMillimeters) + BigInt(millimeterRemainder.trim());
  return millimeters > 0n && millimeters <= maxDimensionMillimeters ? millimeters.toString() : null;
}
