export const DEFAULT_PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const OTP_LENGTH = 6;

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

export function normalizeOrderCodeInput(value: string): string {
  const sanitized = sanitizeOrderCodeInput(value);
  if (!sanitized || "MNT".startsWith(sanitized)) return sanitized;
  if (!sanitized.startsWith("MNT")) return sanitized;

  const remainder = sanitized.slice(3);
  if (/[^0-9-]/.test(remainder)) return sanitized;
  const digits = remainder.replace(/-/g, "");
  if (!digits) return remainder.includes("-") ? "MNT-" : "MNT";

  const year = digits.slice(0, 4);
  const sequence = digits.slice(4);
  if (sequence) return `MNT-${year}-${sequence}`;
  if (digits.length === 4 && remainder.endsWith("-")) return `MNT-${year}-`;
  return `MNT-${year}`;
}

export function isPartialOrderCodeInput(value: string): boolean {
  const normalized = normalizeOrderCodeInput(value);
  if (!normalized || "MNT".startsWith(normalized)) return true;
  return /^MNT-(?:\d{0,4}|\d{4}-\d{0,4})$/.test(normalized);
}

export function isOrderCodeTextAllowed(value: string): boolean {
  return /^[A-Za-z0-9\s-]*$/.test(value);
}

export function isValidOrderCode(value: string): boolean {
  return /^MNT-\d{4}-\d{4}$/.test(normalizeOrderCodeInput(value));
}

export function validateOrderCode(
  value: string,
  options: OptionalAccessOptions = {},
): AccessValidationResult {
  const normalized = normalizeOrderCodeInput(value);
  if (!normalized) {
    return options.optional
      ? { ok: true, serializedValue: "" }
      : failure("required", "Ingresa el código del pedido.");
  }
  if (!isValidOrderCode(normalized)) {
    return failure(
      "invalid",
      "Usa el formato MNT-YYYY-NNNN, con 4 dígitos de año y 4 de consecutivo.",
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
