import { formatCopCurrency, MAX_INT8 } from "../forms/numeric-utils";

const MAX_ANNUAL_REVENUE_ALERT_UVT = 2_147_483_647n;

export function normalizeOrderNumberPrefix(value: string): string {
  return value
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 12);
}

export function buildOrderNumberPreview(
  prefix: string,
  uvtYear: string,
  padding: string,
): string | null {
  const normalizedPrefix = normalizeOrderNumberPrefix(prefix);
  if (!/^[A-Z][A-Z0-9-]{0,11}$/.test(normalizedPrefix)) return null;
  if (!/^\d{4}$/.test(uvtYear)) return null;
  const year = Number(uvtYear);
  if (!Number.isInteger(year) || year < 2000 || year > 9999) return null;
  if (!/^(?:[1-9]|1[0-2])$/.test(padding)) return null;
  return `${normalizedPrefix}-${uvtYear}-${"1".padStart(Number(padding), "0")}`;
}

export function calculateAnnualRevenueEquivalence(
  thresholdInput: string,
  uvtValueCentsInput: string,
): { readonly totalCents: bigint; readonly formattedCop: string } | null {
  if (!/^[1-9]\d{0,9}$/.test(thresholdInput)) return null;
  const threshold = BigInt(thresholdInput);
  if (threshold > MAX_ANNUAL_REVENUE_ALERT_UVT || !/^\d{1,20}$/.test(uvtValueCentsInput)) {
    return null;
  }
  const uvtValueCents = BigInt(uvtValueCentsInput);
  if (uvtValueCents <= 0n || uvtValueCents > MAX_INT8) return null;
  const totalCents = threshold * uvtValueCents;
  if (totalCents > MAX_INT8) return null;
  return { totalCents, formattedCop: `${formatCopCurrency(totalCents)} COP` };
}

export function hasUnsafeHtmlTag(value: string): boolean {
  return /<(?:[a-zA-Z!/])/.test(value);
}

export function isSafeStorefrontHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return false;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function buildUvtYearOptions(
  selectedYear: number,
  referenceYear: number,
): readonly number[] {
  if (!Number.isInteger(referenceYear) || referenceYear < 2000 || referenceYear > 9999) {
    throw new RangeError("The UVT reference year must be between 2000 and 9999.");
  }
  const years = new Set<number>();
  for (let year = referenceYear - 2; year <= referenceYear + 2; year += 1) {
    if (year >= 2000 && year <= 9999) years.add(year);
  }
  if (Number.isInteger(selectedYear) && selectedYear >= 2000 && selectedYear <= 9999) {
    years.add(selectedYear);
  }
  return Array.from(years).sort((left, right) => left - right);
}
