import { storeConfig } from "@mundonettech/config/store";

export const DEFAULT_PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const OTP_LENGTH = 6;
export const DEFAULT_ORDER_CODE_PREFIX = storeConfig.orderNumber.prefix;
export const DEFAULT_ORDER_CODE_SEQUENCE_LENGTH = 4;

export type AccessErrorCode = "required" | "invalid" | "incomplete";

export interface AccessValidationSuccess {
  readonly ok: true;
  readonly serializedValue: string;
}

export interface AccessValidationFailure {
  readonly ok: false;
  readonly serializedValue: "";
  readonly code: AccessErrorCode;
  readonly error: string;
}

export type AccessValidationResult = AccessValidationSuccess | AccessValidationFailure;

export interface OptionalAccessOptions {
  readonly optional?: boolean | undefined;
}

export interface OrderCodeOptions extends OptionalAccessOptions {
  readonly prefix?: string | undefined;
  readonly sequenceLength?: number | undefined;
}

export type PasswordCriterionKey = "length" | "uppercase" | "lowercase" | "number" | "symbol";

export interface PasswordCriterion {
  readonly key: PasswordCriterionKey;
  readonly label: string;
  readonly met: boolean;
}

export interface PasswordStrength {
  readonly criteria: readonly PasswordCriterion[];
  readonly isStrong: boolean;
}

export type OtpDigits = readonly [string, string, string, string, string, string];

export interface OtpDistribution {
  readonly digits: OtpDigits;
  readonly focusIndex: number;
  readonly serializedValue: string;
}

export interface OtpNavigationResult {
  readonly digits: OtpDigits;
  readonly focusIndex: number;
  readonly handled: boolean;
  readonly changed: boolean;
}

function failure(code: AccessErrorCode, error: string): AccessValidationFailure {
  return { ok: false, serializedValue: "", code, error };
}

function assertPasswordMinLength(minLength: number): void {
  if (!Number.isSafeInteger(minLength) || minLength < 1 || minLength > PASSWORD_MAX_LENGTH) {
    throw new RangeError("Password minimum length must be an integer between 1 and 128.");
  }
}

function resolveOrderCodeConfig(options: OrderCodeOptions = {}): {
  readonly prefix: string;
  readonly sequenceLength: number;
} {
  const prefix = (options.prefix ?? DEFAULT_ORDER_CODE_PREFIX).trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9-]{0,11}$/.test(prefix)) {
    throw new RangeError("Order code prefix must start with a letter and have at most 12 chars.");
  }
  const sequenceLength = options.sequenceLength ?? DEFAULT_ORDER_CODE_SEQUENCE_LENGTH;
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength < 1 || sequenceLength > 12) {
    throw new RangeError("Order code sequence length must be an integer between 1 and 12.");
  }
  return { prefix, sequenceLength };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildOrderCodePattern(options: OrderCodeOptions = {}): string {
  const { prefix, sequenceLength } = resolveOrderCodeConfig(options);
  return `${prefix.replace(/-/g, "\\-")}-[0-9]{4}-[0-9]{${sequenceLength}}`;
}

export function evaluatePasswordStrength(
  password: string,
  minLength = DEFAULT_PASSWORD_MIN_LENGTH,
): PasswordStrength {
  assertPasswordMinLength(minLength);
  const criteria: readonly PasswordCriterion[] = [
    { key: "length", label: `Al menos ${minLength} caracteres`, met: password.length >= minLength },
    { key: "uppercase", label: "Una letra mayúscula", met: /\p{Lu}/u.test(password) },
    { key: "lowercase", label: "Una letra minúscula", met: /\p{Ll}/u.test(password) },
    { key: "number", label: "Un número", met: /\p{Nd}/u.test(password) },
    { key: "symbol", label: "Un símbolo", met: /[\p{P}\p{S}]/u.test(password) },
  ];
  return { criteria, isStrong: criteria.every((criterion) => criterion.met) };
}

export function validatePassword(
  password: string,
  options: OptionalAccessOptions & { readonly minLength?: number | undefined } = {},
): AccessValidationResult {
  const minLength = options.minLength ?? DEFAULT_PASSWORD_MIN_LENGTH;
  const strength = evaluatePasswordStrength(password, minLength);
  if (!password) {
    return options.optional
      ? { ok: true, serializedValue: "" }
      : failure("required", "Ingresa una contraseña.");
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return failure("invalid", `Usa máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
  }
  if (/[\u0000-\u001f\u007f]/.test(password)) {
    return failure("invalid", "No uses caracteres de control.");
  }
  if (!strength.isStrong) {
    return failure("incomplete", "Completa todos los criterios de seguridad de la contraseña.");
  }
  return { ok: true, serializedValue: password };
}

export function sanitizeOrderCodeInput(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9-]/g, "");
}

export function normalizeOrderCodeInput(value: string, options: OrderCodeOptions = {}): string {
  const { prefix } = resolveOrderCodeConfig(options);
  const sanitized = sanitizeOrderCodeInput(value);
  if (!sanitized || prefix.startsWith(sanitized)) return sanitized;
  if (!sanitized.startsWith(prefix)) return sanitized;

  const remainder = sanitized.slice(prefix.length);
  if (/[^0-9-]/.test(remainder)) return sanitized;
  const afterPrefix = remainder.replace(/^-+/, "");
  if (!afterPrefix) return remainder.includes("-") ? `${prefix}-` : prefix;

  if (afterPrefix.includes("-")) {
    const parts = afterPrefix.split(/-+/);
    if (parts.length === 2 && parts[1] === "") {
      return `${prefix}-${parts[0]}-`;
    }
    return `${prefix}-${parts.join("-")}`;
  }

  const year = afterPrefix.slice(0, 4);
  const sequence = afterPrefix.slice(4);
  if (sequence) return `${prefix}-${year}-${sequence}`;
  return `${prefix}-${year}`;
}

export function isPartialOrderCodeInput(value: string, options: OrderCodeOptions = {}): boolean {
  const { prefix, sequenceLength } = resolveOrderCodeConfig(options);
  const normalized = normalizeOrderCodeInput(value, options);
  if (!normalized || prefix.startsWith(normalized)) return true;
  const partialRegex = new RegExp(
    `^${escapeRegExp(prefix)}-(?:\\d{0,4}|\\d{4}-\\d{0,${sequenceLength}})$`,
  );
  return partialRegex.test(normalized);
}

export function isOrderCodeTextAllowed(value: string): boolean {
  return /^[A-Za-z0-9\s-]*$/.test(value);
}

export function isValidOrderCode(value: string, options: OrderCodeOptions = {}): boolean {
  const { prefix, sequenceLength } = resolveOrderCodeConfig(options);
  const exactRegex = new RegExp(`^${escapeRegExp(prefix)}-\\d{4}-\\d{${sequenceLength}}$`);
  return exactRegex.test(normalizeOrderCodeInput(value, options));
}

export function validateOrderCode(
  value: string,
  options: OrderCodeOptions = {},
): AccessValidationResult {
  const { prefix, sequenceLength } = resolveOrderCodeConfig(options);
  const normalized = normalizeOrderCodeInput(value, options);
  if (!normalized) {
    return options.optional
      ? { ok: true, serializedValue: "" }
      : failure("required", "Ingresa el código del pedido.");
  }
  if (!isValidOrderCode(normalized, options)) {
    const sequencePlaceholder = "N".repeat(sequenceLength);
    return failure(
      "invalid",
      `Usa el formato ${prefix}-YYYY-${sequencePlaceholder}, con 4 dígitos de año y ${sequenceLength} de consecutivo.`,
    );
  }
  return { ok: true, serializedValue: normalized };
}

export function sanitizeOtpInput(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export function emptyOtpDigits(): OtpDigits {
  return ["", "", "", "", "", ""];
}

function cloneOtpDigits(digits: OtpDigits): [string, string, string, string, string, string] {
  return [digits[0], digits[1], digits[2], digits[3], digits[4], digits[5]];
}

export function serializeOtpDigits(digits: OtpDigits): string {
  return digits.every((digit) => /^[0-9]$/.test(digit)) ? digits.join("") : "";
}

export function distributeOtpDigits(
  currentDigits: OtpDigits,
  input: string,
  startIndex = 0,
): OtpDistribution {
  if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex >= OTP_LENGTH) {
    throw new RangeError("OTP start index must be between 0 and 5.");
  }
  const sanitized = sanitizeOtpDigitsForDistribution(input);
  const effectiveStart = sanitized.length >= OTP_LENGTH ? 0 : startIndex;
  const available = OTP_LENGTH - effectiveStart;
  const inserted = sanitized.slice(0, available);
  const digits = cloneOtpDigits(currentDigits);
  for (const [offset, digit] of [...inserted].entries()) {
    digits[effectiveStart + offset] = digit;
  }
  const focusIndex = inserted
    ? Math.min(effectiveStart + inserted.length, OTP_LENGTH - 1)
    : startIndex;
  return { digits, focusIndex, serializedValue: serializeOtpDigits(digits) };
}

function sanitizeOtpDigitsForDistribution(input: string): string {
  return sanitizeOtpInput(input).slice(0, OTP_LENGTH);
}

export function validateOtpCode(
  value: string,
  options: OptionalAccessOptions = {},
): AccessValidationResult {
  if (!value) {
    return options.optional
      ? { ok: true, serializedValue: "" }
      : failure("required", "Ingresa el código de 6 dígitos.");
  }
  if (!/^[0-9]{6}$/.test(value)) {
    return failure("invalid", "El código debe tener exactamente 6 dígitos numéricos.");
  }
  return { ok: true, serializedValue: value };
}

export function validateOtpDigits(
  digits: OtpDigits,
  options: OptionalAccessOptions = {},
): AccessValidationResult {
  const serializedValue = serializeOtpDigits(digits);
  if (serializedValue) return { ok: true, serializedValue };
  if (digits.some((digit) => digit !== "")) {
    return failure("incomplete", "Completa los 6 dígitos del código.");
  }
  return options.optional
    ? { ok: true, serializedValue: "" }
    : failure("required", "Ingresa el código de 6 dígitos.");
}

export function navigateOtp(
  currentDigits: OtpDigits,
  key: string,
  index: number,
): OtpNavigationResult {
  if (!Number.isInteger(index) || index < 0 || index >= OTP_LENGTH) {
    throw new RangeError("OTP index must be between 0 and 5.");
  }
  const digits = cloneOtpDigits(currentDigits);
  const unchanged = { digits, focusIndex: index, changed: false } as const;

  if (key === "Backspace") {
    if (digits[index]) {
      digits[index] = "";
      return { ...unchanged, handled: true, changed: true };
    }
    if (index > 0) {
      digits[index - 1] = "";
      return { digits, focusIndex: index - 1, handled: true, changed: true };
    }
    return { ...unchanged, handled: true };
  }
  if (key === "Delete") {
    if (digits[index]) {
      digits[index] = "";
      return { ...unchanged, handled: true, changed: true };
    }
    return { ...unchanged, handled: true };
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return { ...unchanged, focusIndex: Math.max(0, index - 1), handled: true };
  }
  if (key === "ArrowRight" || key === "ArrowDown") {
    return { ...unchanged, focusIndex: Math.min(OTP_LENGTH - 1, index + 1), handled: true };
  }
  if (key === "Home") return { ...unchanged, focusIndex: 0, handled: true };
  if (key === "End") return { ...unchanged, focusIndex: OTP_LENGTH - 1, handled: true };
  return { ...unchanged, handled: false };
}
