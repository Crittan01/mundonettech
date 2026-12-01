export const MAX_INT8 = 9_223_372_036_854_775_807n;
const MAX_PERCENTAGE_BPS = 10_000n;
const MAX_TIME_OF_DAY_MINUTES = 1_439;
export const DEFAULT_DURATION_MIN_MINUTES = 5;
export const DEFAULT_DURATION_MAX_MINUTES = 10_080;

export type NumericErrorCode = "required" | "invalid" | "range" | "overflow" | "divisibility";

export interface NumericParseSuccess {
  readonly ok: true;
  readonly serializedValue: string;
}

export interface NumericParseFailure {
  readonly ok: false;
  readonly serializedValue: "";
  readonly code: NumericErrorCode;
  readonly error: string;
}

export interface EmptyValueOptions {
  readonly optional?: boolean | undefined;
}

export type CopCurrencyParseResult =
  (NumericParseSuccess & { readonly cents: bigint | null }) | NumericParseFailure;

export type PercentageBpsParseResult =
  (NumericParseSuccess & { readonly bps: bigint | null }) | NumericParseFailure;

export type TimeOfDayParseResult =
  (NumericParseSuccess & { readonly minutes: number | null }) | NumericParseFailure;

export type DurationParseResult =
  | (NumericParseSuccess & {
      readonly minutes: bigint | null;
      readonly preview: string;
    })
  | NumericParseFailure;

export type StrictIntegerParseResult =
  (NumericParseSuccess & { readonly integer: number | null }) | NumericParseFailure;

export type DurationUnit = "minutes" | "hours" | "days";

export interface DurationParseOptions extends EmptyValueOptions {
  readonly minMinutes?: number | undefined;
  readonly maxMinutes?: number | undefined;
}

export interface StrictIntegerParseOptions extends EmptyValueOptions {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly allowNegative?: boolean | undefined;
}

const durationUnitFactors: Readonly<Record<DurationUnit, bigint>> = {
  minutes: 1n,
  hours: 60n,
  days: 1_440n,
};

function failure(code: NumericErrorCode, error: string): NumericParseFailure {
  return { ok: false, serializedValue: "", code, error };
}

function requiredError(message: string, optional: boolean): NumericParseFailure | null {
  return optional ? null : failure("required", message);
}

function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatInteger(value: number): string {
  const serialized = String(value);
  if (serialized.startsWith("-")) {
    return `-${groupDigits(serialized.slice(1))}`;
  }
  return groupDigits(serialized);
}

function assertSafeIntegerBounds(min: number, max: number): void {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
    throw new RangeError("Numeric bounds must be safe integers with min <= max.");
  }
}

function parseSerializedNonNegativeInteger(
  value: string,
): { readonly ok: true; readonly value: bigint } | NumericParseFailure {
  if (value.startsWith("-")) {
    return failure("range", "El valor no puede ser negativo.");
  }
  if (!/^\d+$/.test(value)) {
    return failure("invalid", "El valor serializado debe ser un número entero no negativo.");
  }
  return { ok: true, value: BigInt(value) };
}

export function sanitizeCopCurrencyInput(value: string): string {
  const characters = value.replace(/[^0-9.,]/g, "");
  const commaIndex = characters.indexOf(",");
  const wholeWithGrouping = commaIndex === -1 ? characters : characters.slice(0, commaIndex);
  const validWhole =
    /^\d*$/.test(wholeWithGrouping) || /^\d{1,3}(?:\.\d{3})+$/.test(wholeWithGrouping);
  const whole = validWhole ? wholeWithGrouping.replace(/\./g, "") : wholeWithGrouping;
  if (commaIndex === -1) return whole;
  const fraction = characters
    .slice(commaIndex + 1)
    .replace(/[.,]/g, "")
    .slice(0, 2);
  return `${whole},${fraction}`;
}

export function parseCopCurrency(
  input: string,
  options: EmptyValueOptions = {},
): CopCurrencyParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    const required = requiredError(
      "Ingresa un valor en pesos colombianos.",
      options.optional === true,
    );
    return required ?? { ok: true, serializedValue: "", cents: null };
  }

  if (trimmed.startsWith("-")) {
    return failure("range", "El valor en pesos colombianos no puede ser negativo.");
  }

  const withoutSymbol = trimmed.startsWith("$") ? trimmed.slice(1).trim() : trimmed;
  if (withoutSymbol.includes("$")) {
    return failure("invalid", "Ingresa un valor válido en pesos colombianos.");
  }

  const parts = withoutSymbol.split(",");
  if (parts.length > 2) {
    return failure("invalid", "Usa una sola coma y máximo 2 decimales.");
  }

  const whole = parts[0] ?? "";
  const fraction = parts[1] ?? "";
  const validWhole = /^\d*$/.test(whole) || /^\d{1,3}(?:\.\d{3})+$/.test(whole);
  if (!validWhole || !/^\d{0,2}$/.test(fraction) || (!/\d/.test(whole) && !/\d/.test(fraction))) {
    return failure(
      "invalid",
      "Ingresa un valor válido en pesos colombianos, con máximo 2 decimales.",
    );
  }

  const wholeDigits = whole.replace(/\./g, "") || "0";
  const fractionDigits = fraction.padEnd(2, "0") || "00";
  const cents = BigInt(wholeDigits) * 100n + BigInt(fractionDigits);
  if (cents > MAX_INT8) {
    return failure("overflow", "El valor supera el máximo permitido.");
  }
  return { ok: true, serializedValue: cents.toString(), cents };
}

export function parseCopCurrencyDefaultValue(
  defaultValue: string | null | undefined,
  options: EmptyValueOptions = {},
): CopCurrencyParseResult {
  const serialized = defaultValue?.trim() ?? "";
  if (!serialized) {
    const required = requiredError(
      "Ingresa un valor en pesos colombianos.",
      options.optional === true,
    );
    return required ?? { ok: true, serializedValue: "", cents: null };
  }
  const parsed = parseSerializedNonNegativeInteger(serialized);
  if (!parsed.ok) {
    return failure(
      parsed.code,
      "El valor inicial no es válido. Ingresa un valor en pesos colombianos.",
    );
  }
  if (parsed.value > MAX_INT8) {
    return failure("overflow", "El valor inicial supera el máximo permitido.");
  }
  return {
    ok: true,
    serializedValue: parsed.value.toString(),
    cents: parsed.value,
  };
}

export function formatCopCurrency(cents: bigint, includeSymbol = true): string {
  if (cents < 0n || cents > MAX_INT8) {
    throw new RangeError("COP cents must be between 0 and the signed INT8 maximum.");
  }
  const whole = groupDigits((cents / 100n).toString());
  const fraction = (cents % 100n).toString().padStart(2, "0");
  const value = fraction === "00" ? whole : `${whole},${fraction}`;
  return includeSymbol ? `$ ${value}` : value;
}

export function isCopCurrencyPasteValid(value: string): boolean {
  return parseCopCurrency(value, { optional: true }).ok;
}

export function sanitizePercentageInput(value: string): string {
  const characters = value.replace(/[^0-9,]/g, "");
  const commaIndex = characters.indexOf(",");
  if (commaIndex === -1) return characters;
  const whole = characters.slice(0, commaIndex);
  const fraction = characters
    .slice(commaIndex + 1)
    .replace(/,/g, "")
    .slice(0, 2);
  return `${whole},${fraction}`;
}

export function parsePercentageBps(
  input: string,
  options: EmptyValueOptions = {},
): PercentageBpsParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    const required = requiredError("Ingresa un porcentaje.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", bps: null };
  }
  if (trimmed.startsWith("-")) {
    return failure("range", "Ingresa un porcentaje entre 0 y 100.");
  }

  const withoutSymbol = trimmed.endsWith("%") ? trimmed.slice(0, -1).trim() : trimmed;
  const parts = withoutSymbol.split(",");
  const whole = parts[0] ?? "";
  const fraction = parts[1] ?? "";
  if (
    parts.length > 2 ||
    !/^\d*$/.test(whole) ||
    !/^\d{0,2}$/.test(fraction) ||
    (!/\d/.test(whole) && !/\d/.test(fraction)) ||
    withoutSymbol.includes("%")
  ) {
    return failure("invalid", "Ingresa un porcentaje válido con máximo 2 decimales.");
  }

  const bps = BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0") || "00");
  if (bps > MAX_PERCENTAGE_BPS) {
    return failure("range", "Ingresa un porcentaje entre 0 y 100.");
  }
  return { ok: true, serializedValue: bps.toString(), bps };
}

export function parsePercentageBpsDefaultValue(
  defaultValue: string | null | undefined,
  options: EmptyValueOptions = {},
): PercentageBpsParseResult {
  const serialized = defaultValue?.trim() ?? "";
  if (!serialized) {
    const required = requiredError("Ingresa un porcentaje.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", bps: null };
  }
  const parsed = parseSerializedNonNegativeInteger(serialized);
  if (!parsed.ok) {
    return failure(parsed.code, "El porcentaje inicial no es válido.");
  }
  if (parsed.value > MAX_PERCENTAGE_BPS) {
    return failure("range", "Ingresa un porcentaje entre 0 y 100.");
  }
  return { ok: true, serializedValue: parsed.value.toString(), bps: parsed.value };
}

export function formatPercentageBps(bps: bigint, includeSymbol = true): string {
  if (bps < 0n || bps > MAX_PERCENTAGE_BPS) {
    throw new RangeError("Percentage basis points must be between 0 and 10000.");
  }
  const whole = (bps / 100n).toString();
  const fraction = (bps % 100n).toString().padStart(2, "0");
  const value = fraction === "00" ? whole : `${whole},${fraction.replace(/0$/, "")}`;
  return includeSymbol ? `${value} %` : value;
}

export function isPercentagePasteValid(value: string): boolean {
  return parsePercentageBps(value, { optional: true }).ok;
}

export function sanitizeTimeOfDayInput(value: string): string {
  const characters = value.replace(/[^0-9:]/g, "");
  const colonIndex = characters.indexOf(":");
  if (colonIndex === -1) return characters;
  return `${characters.slice(0, colonIndex)}:${characters.slice(colonIndex + 1).replace(/:/g, "")}`;
}

export function normalizeTimeOfDayInput(value: string): string {
  const sanitized = sanitizeTimeOfDayInput(value.trim());
  if (/^\d{3,4}$/.test(sanitized)) {
    return `${sanitized.slice(0, -2).padStart(2, "0")}:${sanitized.slice(-2)}`;
  }
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(sanitized);
  if (match) {
    return `${(match[1] ?? "").padStart(2, "0")}:${(match[2] ?? "").padStart(2, "0")}`;
  }
  return sanitized;
}

export function parseTimeOfDayMinutes(
  input: string,
  options: EmptyValueOptions = {},
): TimeOfDayParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    const required = requiredError("Ingresa una hora.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", minutes: null };
  }
  const match = /^(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) {
    return failure("invalid", "Ingresa una hora válida en formato HH:MM de 24 horas.");
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return failure("range", "Ingresa una hora entre 00:00 y 23:59.");
  }
  const totalMinutes = hours * 60 + minutes;
  return { ok: true, serializedValue: String(totalMinutes), minutes: totalMinutes };
}

export function parseTimeOfDayDefaultValue(
  defaultValue: string | null | undefined,
  options: EmptyValueOptions = {},
): TimeOfDayParseResult {
  const serialized = defaultValue?.trim() ?? "";
  if (!serialized) {
    const required = requiredError("Ingresa una hora.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", minutes: null };
  }
  if (!/^\d+$/.test(serialized)) {
    return failure("invalid", "La hora inicial no es válida. Usa el formato HH:MM.");
  }
  const minutes = Number(serialized);
  if (!Number.isSafeInteger(minutes) || minutes > MAX_TIME_OF_DAY_MINUTES) {
    return failure("range", "La hora inicial debe estar entre 00:00 y 23:59.");
  }
  return { ok: true, serializedValue: String(minutes), minutes };
}

export function formatTimeOfDayMinutes(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_TIME_OF_DAY_MINUTES) {
    throw new RangeError("Time of day must be an integer between 0 and 1439.");
  }
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function durationBounds(options: DurationParseOptions): {
  readonly min: number;
  readonly max: number;
} {
  const min = options.minMinutes ?? DEFAULT_DURATION_MIN_MINUTES;
  const max = options.maxMinutes ?? DEFAULT_DURATION_MAX_MINUTES;
  assertSafeIntegerBounds(min, max);
  if (min < 0) {
    throw new RangeError("Duration bounds must not be negative.");
  }
  return { min, max };
}

function durationUnitLabel(unit: DurationUnit, quantity: bigint): string {
  if (unit === "minutes") return quantity === 1n ? "minuto" : "minutos";
  if (unit === "hours") return quantity === 1n ? "hora" : "horas";
  return quantity === 1n ? "día" : "días";
}

function joinSpanish(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} y ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
}

export function formatDurationPreview(minutes: bigint): string {
  if (minutes < 0n) {
    throw new RangeError("Duration minutes must not be negative.");
  }
  const days = minutes / 1_440n;
  const afterDays = minutes % 1_440n;
  const hours = afterDays / 60n;
  const remainingMinutes = afterDays % 60n;
  const parts: string[] = [];
  if (days > 0n) parts.push(`${groupDigits(days.toString())} ${durationUnitLabel("days", days)}`);
  if (hours > 0n) parts.push(`${hours.toString()} ${durationUnitLabel("hours", hours)}`);
  if (remainingMinutes > 0n || parts.length === 0) {
    parts.push(`${remainingMinutes.toString()} ${durationUnitLabel("minutes", remainingMinutes)}`);
  }
  return `Equivale a ${joinSpanish(parts)}.`;
}

function formatDurationLimit(minutes: number): string {
  const value = BigInt(minutes);
  const unit = durationUnitForMinutes(value);
  const quantity = value / durationUnitFactors[unit];
  return `${groupDigits(quantity.toString())} ${durationUnitLabel(unit, quantity)}`;
}

export function durationUnitForMinutes(minutes: bigint): DurationUnit {
  if (minutes < 0n) {
    throw new RangeError("Duration minutes must not be negative.");
  }
  if (minutes > 0n && minutes % 1_440n === 0n) return "days";
  if (minutes > 0n && minutes % 60n === 0n) return "hours";
  return "minutes";
}

export function durationQuantityInUnit(minutes: bigint, unit: DurationUnit): string | null {
  if (minutes < 0n) {
    throw new RangeError("Duration minutes must not be negative.");
  }
  const factor = durationUnitFactors[unit];
  return minutes % factor === 0n ? (minutes / factor).toString() : null;
}

export function parseDuration(
  quantityInput: string,
  unit: DurationUnit,
  options: DurationParseOptions = {},
): DurationParseResult {
  const bounds = durationBounds(options);
  const quantity = quantityInput.trim();
  if (!quantity) {
    const required = requiredError("Ingresa una duración.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", minutes: null, preview: "" };
  }
  if (!/^\d+$/.test(quantity)) {
    return failure("invalid", "Ingresa una cantidad entera válida para la duración.");
  }
  const totalMinutes = BigInt(quantity) * durationUnitFactors[unit];
  if (totalMinutes < BigInt(bounds.min) || totalMinutes > BigInt(bounds.max)) {
    return failure(
      "range",
      `Ingresa una duración entre ${formatDurationLimit(bounds.min)} y ${formatDurationLimit(bounds.max)}.`,
    );
  }
  return {
    ok: true,
    serializedValue: totalMinutes.toString(),
    minutes: totalMinutes,
    preview: formatDurationPreview(totalMinutes),
  };
}

export function parseDurationDefaultValue(
  defaultValue: string | null | undefined,
  options: DurationParseOptions = {},
): DurationParseResult {
  const bounds = durationBounds(options);
  const serialized = defaultValue?.trim() ?? "";
  if (!serialized) {
    const required = requiredError("Ingresa una duración.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", minutes: null, preview: "" };
  }
  if (!/^\d+$/.test(serialized)) {
    return failure("invalid", "La duración inicial no es válida.");
  }
  const minutes = BigInt(serialized);
  if (minutes < BigInt(bounds.min) || minutes > BigInt(bounds.max)) {
    return failure(
      "range",
      `Ingresa una duración entre ${formatDurationLimit(bounds.min)} y ${formatDurationLimit(bounds.max)}.`,
    );
  }
  return {
    ok: true,
    serializedValue: minutes.toString(),
    minutes,
    preview: formatDurationPreview(minutes),
  };
}

export function sanitizeStrictIntegerInput(value: string, allowNegative = false): string {
  const trimmed = value.trim();
  const hasNegativeSign = allowNegative && trimmed.startsWith("-");
  const unsigned = hasNegativeSign ? trimmed.slice(1) : trimmed;
  return `${hasNegativeSign ? "-" : ""}${unsigned.replace(/\D/g, "")}`;
}

export function parseStrictInteger(
  input: string,
  options: StrictIntegerParseOptions = {},
): StrictIntegerParseResult {
  const min = options.min ?? 0;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  assertSafeIntegerBounds(min, max);
  const value = input.trim();
  if (!value) {
    const required = requiredError("Ingresa un número entero.", options.optional === true);
    return required ?? { ok: true, serializedValue: "", integer: null };
  }
  const pattern = options.allowNegative === true ? /^-?\d+$/ : /^\d+$/;
  if (!pattern.test(value)) {
    return failure("invalid", "Ingresa solo números enteros, sin puntos ni otros símbolos.");
  }
  const numericValue = Number(value);
  const integer = numericValue === 0 ? 0 : numericValue;
  if (!Number.isSafeInteger(integer)) {
    return failure("range", "Ingresa un número entero dentro del rango permitido.");
  }
  if (integer < min || integer > max) {
    return failure(
      "range",
      `Ingresa un número entre ${formatInteger(min)} y ${formatInteger(max)}.`,
    );
  }
  return { ok: true, serializedValue: String(integer), integer };
}

export function normalizeStrictIntegerInput(
  value: string,
  options: StrictIntegerParseOptions = {},
): string {
  const parsed = parseStrictInteger(value, { ...options, optional: true });
  return parsed.ok
    ? parsed.serializedValue
    : sanitizeStrictIntegerInput(value, options.allowNegative);
}

export function isStrictIntegerPasteValid(
  value: string,
  options: StrictIntegerParseOptions = {},
): boolean {
  return parseStrictInteger(value, { ...options, optional: true }).ok;
}
