import { calculateNitVerificationDigit, validateEmail } from "../forms/identity-utils";
import type { OperationalProvider } from "./integration-provider-guides";

type WompiCredentialField =
  "accountName" | "publicKey" | "privateKey" | "integritySecret" | "eventsSecret";

export type CredentialFieldErrors = Record<string, string>;

function validateAccountName(
  values: Readonly<Record<string, string>>,
  errors: CredentialFieldErrors,
): void {
  const accountName = values.accountName ?? "";
  if (
    !accountName.trim() ||
    accountName.trim().length > 120 ||
    /[\u0000-\u001f\u007f]/.test(accountName)
  ) {
    errors.accountName = "Ingresa un nombre operativo de 1 a 120 caracteres, sin controles.";
  }
}

function validateOptionalEmailField(
  values: Readonly<Record<string, string>>,
  field: string,
  errors: CredentialFieldErrors,
): void {
  const value = values[field];
  if (!value) return;
  const emailError = validateEmail(value, false);
  if (emailError) errors[field] = emailError;
}

function validateKey(
  values: Readonly<Record<string, string>>,
  field: Exclude<WompiCredentialField, "accountName">,
  pattern: RegExp,
  mode: "test" | "prod",
  modePattern: RegExp,
  label: string,
  errors: CredentialFieldErrors,
): void {
  const value = values[field] ?? "";
  if (value.length < 20 || value.length > 255 || !pattern.test(value)) {
    errors[field] = `${label} no tiene el formato esperado.`;
    return;
  }
  if (!modePattern.test(value)) {
    errors[field] =
      `${label} debe pertenecer al modo ${mode === "prod" ? "productivo" : "de pruebas"} de este ambiente.`;
  }
}

export function validateWompiCredentialValues(
  values: Readonly<Record<string, string>>,
  environment: string,
  requireAccount = true,
): CredentialFieldErrors {
  const errors: CredentialFieldErrors = {};
  if (requireAccount) {
    validateAccountName(values, errors);
  }
  const mode = environment === "PRD" ? "prod" : "test";
  validateKey(
    values,
    "publicKey",
    /^pub_(test|prod)_[A-Za-z0-9]+$/,
    mode,
    new RegExp(`^pub_${mode}_[A-Za-z0-9]+$`),
    "La llave pública",
    errors,
  );
  validateKey(
    values,
    "privateKey",
    /^prv_(test|prod)_[A-Za-z0-9]+$/,
    mode,
    new RegExp(`^prv_${mode}_[A-Za-z0-9]+$`),
    "La llave privada",
    errors,
  );
  validateKey(
    values,
    "integritySecret",
    /^(test|prod)_integrity_[A-Za-z0-9]+$/,
    mode,
    new RegExp(`^${mode}_integrity_[A-Za-z0-9]+$`),
    "El secreto de integridad",
    errors,
  );
  validateKey(
    values,
    "eventsSecret",
    /^(test|prod)_events_[A-Za-z0-9]+$/,
    mode,
    new RegExp(`^${mode}_events_[A-Za-z0-9]+$`),
    "El secreto de eventos",
    errors,
  );
  return errors;
}

function decodedBase64Length(raw: string): number | null {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(raw)) return null;
  const normalized = raw.replaceAll("-", "+").replaceAll("_", "/");
  const remainder = normalized.length % 4;
  if (remainder === 1) return null;
  const padded = remainder === 0 ? normalized : `${normalized}${"=".repeat(4 - remainder)}`;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(padded)) {
    return null;
  }
  const paddingChars = padded.endsWith("==") ? 2 : padded.endsWith("=") ? 1 : 0;
  return (padded.length / 4) * 3 - paddingChars;
}

export function validateOperationalCredentialValues(
  provider: OperationalProvider,
  values: Readonly<Record<string, string>>,
  environment: string,
  requireAccount = false,
): CredentialFieldErrors {
  const errors: CredentialFieldErrors = {};
  if (requireAccount || Object.hasOwn(values, "accountName")) {
    validateAccountName(values, errors);
  }
  if (provider === "aveonline") {
    validateOptionalEmailField(values, "originEmail", errors);
    if (!(values.lookupUrl ?? "").includes("{requestKey}")) {
      errors.lookupUrl = "Conserva el marcador {requestKey} en la URL de conciliación.";
    }
  }
  if (provider === "resend") {
    validateOptionalEmailField(values, "fromEmail", errors);
    validateOptionalEmailField(values, "replyTo", errors);
    const svixSecret = (values.svixSecret ?? "").trim();
    if (svixSecret) {
      const svixLen = svixSecret.startsWith("whsec_")
        ? decodedBase64Length(svixSecret.slice(6))
        : null;
      if (svixLen === null || svixLen < 16 || svixLen > 128) {
        errors.svixSecret =
          "Debe comenzar con whsec_ y decodificar entre 16 y 128 bytes base64 válidos.";
      }
    }
    const unsubscribeSecret = (values.unsubscribeSecret ?? "").trim();
    if (unsubscribeSecret) {
      const unsubLen = decodedBase64Length(unsubscribeSecret);
      if (unsubLen === null || unsubLen < 32) {
        errors.unsubscribeSecret =
          "Debe ser base64 o base64url válido de al menos 32 bytes decodificados (≥ 43 caracteres).";
      }
    }
  }
  if (
    provider === "gemini" &&
    values.apiUrl !== "https://generativelanguage.googleapis.com/v1beta/models"
  ) {
    errors.apiUrl = "Usa exactamente la base oficial de modelos de Gemini.";
  }
  if (provider === "meta" && environment === "PRD" && values.testEventCode) {
    errors.testEventCode = "El código de eventos de prueba está prohibido en PRD.";
  }
  if (provider === "dian") {
    validateOptionalEmailField(values, "issuerEmail", errors);
    const issuerNit = (values.issuerNit ?? "").trim();
    const issuerDv = (values.issuerDv ?? "").trim();
    const expectedDv = calculateNitVerificationDigit(issuerNit);
    if (expectedDv !== null && issuerDv && issuerDv !== expectedDv) {
      errors.issuerDv = `El dígito de verificación no coincide con el NIT (esperado: ${expectedDv}).`;
    }
    const start = Number(values.invoiceResolutionStart);
    const end = Number(values.invoiceResolutionEnd);
    if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && end < start) {
      errors.invoiceResolutionEnd = "El final del rango no puede ser menor que el inicio.";
    }
    const resolutionDate = values.invoiceResolutionDate ?? "";
    const validFrom = values.invoiceResolutionValidFrom ?? "";
    const validTo = values.invoiceResolutionValidTo ?? "";
    if (validFrom && validTo && validTo < validFrom) {
      errors.invoiceResolutionValidTo = "La vigencia final no puede ser anterior al inicio.";
    }
    if (resolutionDate && validTo && resolutionDate > validTo) {
      errors.invoiceResolutionValidTo = "La vigencia debe incluir la fecha de la resolución.";
    }
  }
  return errors;
}

const forbiddenFormKeys = new Set(["__proto__", "constructor", "prototype"]);

export function credentialFormValues(formData: FormData): Record<string, string> {
  const values = Object.create(null) as Record<string, string>;
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !forbiddenFormKeys.has(key)) values[key] = value;
  }
  return values;
}
