import {
  validateColombianPhone,
  validateEmail,
  validateNit,
} from "../components/forms/identity-utils";
import { formatPercentageBps, MAX_INT8 } from "../components/forms/numeric-utils";

export { formatPercentageBps };

const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const localDateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const crmDocumentPattern = /^[A-Z0-9.-]{5,30}$/;

export interface TextValidationOptions {
  readonly label: string;
  readonly required?: boolean | undefined;
  readonly minLength?: number | undefined;
  readonly maxLength: number;
  readonly multiline?: boolean | undefined;
}

export function textFieldError(
  value: string,
  {
    label,
    required = false,
    minLength = required ? 1 : 0,
    maxLength,
    multiline = false,
  }: TextValidationOptions,
): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return required ? `Ingresa ${label}.` : undefined;
  if (controlCharacters.test(value) || (!multiline && /[\r\n]/.test(value))) {
    return "El texto contiene caracteres no permitidos.";
  }
  if (trimmed.length < minLength || trimmed.length > maxLength) {
    return minLength > 0
      ? `Debe tener entre ${minLength} y ${maxLength} caracteres, sin contar espacios al inicio o al final.`
      : `Puede tener máximo ${maxLength} caracteres, sin contar espacios al inicio o al final.`;
  }
  return undefined;
}

export function priceListCodeError(value: string): string | undefined {
  if (!value.trim()) return "Ingresa el código de la lista.";
  return /^[A-Z][A-Z0-9_-]{2,39}$/.test(value.trim().toUpperCase())
    ? undefined
    : "Usa de 3 a 40 caracteres: inicia con una letra y continúa con letras, números, guiones o guiones bajos.";
}

export function skuFieldError(value: string): string | undefined {
  if (!value.trim()) return "Ingresa el SKU.";
  return /^[A-Z0-9][A-Z0-9._-]{1,63}$/.test(value.trim().toUpperCase())
    ? undefined
    : "Usa de 2 a 64 letras, números, puntos, guiones o guiones bajos, sin espacios.";
}

export function bundleSlugFieldError(value: string): string | undefined {
  if (!value.trim()) return "Ingresa el identificador del paquete.";
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.trim()) && value.trim().length <= 160
    ? undefined
    : "Usa minúsculas, números y guiones simples, sin espacios ni guiones al inicio o al final.";
}

export function couponCodeFieldError(value: string): string | undefined {
  if (!value.trim()) return "Ingresa el código del cupón.";
  return /^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(value.trim().toUpperCase())
    ? undefined
    : "Usa de 2 a 64 letras, números, guiones o guiones bajos, sin espacios.";
}

export function contactChannelsError(email: string, phoneE164: string): string | undefined {
  if (!email.trim() && !phoneE164.trim()) {
    return "Ingresa el correo o el teléfono del contacto.";
  }
  return validateEmail(email, false) ?? validateColombianPhone(phoneE164, false) ?? undefined;
}

export function optionalNitError(value: string): string | undefined {
  return validateNit(value, false);
}

export function localDateTimeError(
  value: string,
  label: string,
  required = true,
): string | undefined {
  if (!value) return required ? `Selecciona ${label}.` : undefined;
  if (!localDateTimePattern.test(value)) return `Selecciona ${label} con fecha y hora válidas.`;
  const calendar = new Date(`${value}:00Z`);
  if (Number.isNaN(calendar.getTime()) || calendar.toISOString().slice(0, 16) !== value) {
    return `Selecciona ${label} con fecha y hora válidas.`;
  }
  return undefined;
}

export function dateRangeError(validFrom: string, validTo: string): string | undefined {
  if (
    localDateTimeError(validFrom, "la fecha de inicio", false) ||
    localDateTimeError(validTo, "la fecha de fin", false)
  ) {
    return "Revisa las fechas de vigencia.";
  }
  if (validFrom && validTo && validTo <= validFrom) {
    return "La fecha y hora de fin deben ser posteriores a la fecha y hora de inicio.";
  }
  return undefined;
}

export function bogotaDateTimeToDate(value: string): Date | null {
  if (localDateTimeError(value, "la fecha y hora")) return null;
  return new Date(`${value}:00-05:00`);
}

export function proposalExpiryError(value: string, now = new Date()): string | undefined {
  const formatError = localDateTimeError(value, "la vigencia de la propuesta");
  if (formatError) return formatError;
  const expiry = bogotaDateTimeToDate(value);
  if (!expiry || Number.isNaN(now.getTime())) return "Selecciona una vigencia válida.";
  if (expiry.getTime() <= now.getTime() + 3_600_000) {
    return "La vigencia debe ser más de una hora posterior al momento actual.";
  }
  if (expiry.getTime() > now.getTime() + 30 * 86_400_000) {
    return "La vigencia no puede superar 30 días desde el momento actual.";
  }
  return undefined;
}

export function sanitizeCrmDocumentInput(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9.-]/g, "")
    .slice(0, 30);
}

export function crmDocumentFieldError(value: string, required = true): string | undefined {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return required ? "Ingresa el documento revisado." : undefined;
  return crmDocumentPattern.test(trimmed)
    ? undefined
    : "Usa de 5 a 30 caracteres: letras, números, puntos o guiones, sin espacios.";
}

export function assertClosedForm(
  formData: FormData,
  allowedFields: readonly string[],
  repeatableFields: readonly string[] = [],
): void {
  const allowed = new Set(allowedFields);
  const repeatable = new Set(repeatableFields);
  const seen = new Set<string>();
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    if (typeof value !== "string") {
      throw new TypeError("Form fields must be strings.");
    }
    if (key === "__proto__" || key === "constructor" || key === "prototype" || !allowed.has(key)) {
      throw new TypeError(`Unexpected form field: ${key}.`);
    }
    if (!repeatable.has(key) && seen.has(key)) {
      throw new TypeError(`Duplicate form field: ${key}.`);
    }
    seen.add(key);
  }
}

export function parseSerializedCopCents(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^[0-9]{1,20}$/.test(trimmed)) return null;
  const cents = BigInt(trimmed);
  return cents <= MAX_INT8 ? cents : null;
}
