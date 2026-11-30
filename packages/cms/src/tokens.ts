import { interpolateCmsText, type CmsTokens } from "./blocks.js";

export const canonicalStoreTokenNames = [
  "whatsapp",
  "correo",
  "correo_privacidad",
  "horario",
  "garantia",
  "promesa_entrega",
  "plazo_entrega_dias",
  "cobertura_dane",
  "razon_social",
  "dominio",
  "sitio_url",
  "version_privacidad",
  "store.name",
  "store.domain",
  "store.currency",
  "store.locale",
  "store.timeZone",
] as const;

export interface CanonicalStoreTokensInput {
  readonly storeName: string;
  readonly domain: string;
  readonly siteUrl: string;
  readonly currency: string;
  readonly locale: string;
  readonly timeZone: string;
  readonly supportEmail: string;
  readonly privacyEmail: string;
  readonly whatsappE164?: string | null;
  readonly businessHours: string;
  readonly warrantySummary: string;
  readonly deliveryPromiseText: string;
  readonly deliveryPromiseDays: number;
  readonly daneCoverageText: string;
  readonly privacyPolicyVersion: string;
}

const anyTokenPattern = /\{\{|\}\}/;

function stripUnsafeTokenChars(value: string): string {
  let current = value.replace(/[\u0000-\u001f\u007f]/g, " ");
  let previous: string;
  do {
    previous = current;
    current = current.replace(/\{\{|\}\}/g, "").replace(/<(?:[a-zA-Z!/])/g, "");
  } while (current !== previous);
  return current.trim();
}

function cleanTokenValue(value: string, fallback: string): string {
  const cleaned = stripUnsafeTokenChars(value);
  return cleaned.length > 0 ? cleaned : stripUnsafeTokenChars(fallback);
}

export function buildCanonicalStoreTokens(input: CanonicalStoreTokensInput): CmsTokens {
  const domain = cleanTokenValue(input.domain, "localhost");
  const supportEmail = cleanTokenValue(input.supportEmail, `contacto@${domain}`);
  const privacyEmail = cleanTokenValue(input.privacyEmail, supportEmail);
  const whatsapp = cleanTokenValue(
    input.whatsappE164?.trim() || "Canal no habilitado",
    "Canal no habilitado",
  );
  const days =
    Number.isInteger(input.deliveryPromiseDays) && input.deliveryPromiseDays > 0
      ? String(input.deliveryPromiseDays)
      : "30";

  return {
    whatsapp,
    correo: supportEmail,
    correo_privacidad: privacyEmail,
    horario: cleanTokenValue(input.businessHours, "Horario hábil en Colombia"),
    garantia: cleanTokenValue(
      input.warrantySummary,
      "Garantía legal y del fabricante en Colombia.",
    ),
    promesa_entrega: cleanTokenValue(
      input.deliveryPromiseText,
      `Entrega en Colombia dentro de ${days} días calendario.`,
    ),
    plazo_entrega_dias: days,
    cobertura_dane: cleanTokenValue(input.daneCoverageText, "Cobertura nacional DANE en Colombia"),
    razon_social: cleanTokenValue(input.storeName, domain),
    dominio: domain,
    sitio_url: cleanTokenValue(input.siteUrl, `https://${domain}`),
    version_privacidad: cleanTokenValue(input.privacyPolicyVersion, "1.0.0"),
    "store.name": cleanTokenValue(input.storeName, domain),
    "store.domain": domain,
    "store.currency": cleanTokenValue(input.currency, "COP"),
    "store.locale": cleanTokenValue(input.locale, "es-CO"),
    "store.timeZone": cleanTokenValue(input.timeZone, "America/Bogota"),
  };
}

export function hasUnresolvedTokens(text: string): boolean {
  return anyTokenPattern.test(text);
}

export function assertNoUnresolvedTokens(text: string, context = "CMS text"): void {
  if (hasUnresolvedTokens(text)) {
    throw new Error(`${context} contains unresolved token markers.`);
  }
}

export function interpolateOptionalCmsText(input: string | null, tokens: CmsTokens): string | null {
  if (input === null) return null;
  if (Object.keys(tokens).length === 0) {
    assertNoUnresolvedTokens(input, "CMS text");
    return input;
  }
  return interpolateCmsText(input, tokens);
}
