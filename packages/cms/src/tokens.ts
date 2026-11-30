import { interpolateCmsText, type CmsTokens } from "./blocks.js";

export const canonicalStoreTokenNames = [
  "whatsapp",
  "correo",
  "correo_privacidad",
  "correo_empresas",
  "correo_pedidos",
  "horario",
  "garantia",
  "promesa_entrega",
  "plazo_entrega_dias",
  "cobertura_dane",
  "razon_social",
  "titular_legal",
  "tipo_persona",
  "nit",
  "direccion_notificacion",
  "ciudad_domicilio",
  "regimen_tributario",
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
  readonly b2bEmail?: string | null;
  readonly ordersEmail?: string | null;
  readonly whatsappE164?: string | null;
  readonly businessHours: string;
  readonly warrantySummary: string;
  readonly deliveryPromiseText: string;
  readonly deliveryPromiseDays: number;
  readonly daneCoverageText: string;
  readonly privacyPolicyVersion: string;
  readonly taxRegime?: "NO_RESPONSABLE_IVA" | "RESPONSABLE_IVA";
  readonly legalEntityType?: "NATURAL_PERSON" | "LEGAL_ENTITY";
  readonly legalHolderName?: string | null;
  readonly legalTaxId?: string | null;
  readonly legalNotificationAddress?: string | null;
  readonly legalCity?: string | null;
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
  const storeName = cleanTokenValue(input.storeName, domain);
  const supportEmail = cleanTokenValue(input.supportEmail, `contacto@${domain}`);
  const privacyEmail = cleanTokenValue(input.privacyEmail, supportEmail);
  const b2bEmail = cleanTokenValue(input.b2bEmail?.trim() || `empresas@${domain}`, supportEmail);
  const ordersEmail = cleanTokenValue(
    input.ordersEmail?.trim() || `pedidos@${domain}`,
    supportEmail,
  );
  const whatsapp = cleanTokenValue(
    input.whatsappE164?.trim() || "Canal no habilitado",
    "Canal no habilitado",
  );
  const days =
    Number.isInteger(input.deliveryPromiseDays) && input.deliveryPromiseDays > 0
      ? String(input.deliveryPromiseDays)
      : "30";
  const city = cleanTokenValue(input.legalCity?.trim() || "Bogotá D.C.", "Bogotá D.C.");
  const rawHolder = input.legalHolderName?.trim()
    ? stripUnsafeTokenChars(input.legalHolderName)
    : "";
  const legalHolder =
    rawHolder.length > 0 && rawHolder.toLowerCase() !== storeName.toLowerCase()
      ? `${rawHolder} (nombre comercial ${storeName})`
      : rawHolder || storeName;
  const rawTaxId = input.legalTaxId?.trim() ? stripUnsafeTokenChars(input.legalTaxId) : "";
  const nit =
    rawTaxId.length > 0
      ? `NIT ${rawTaxId}`
      : "NIT / RUT disponible previa solicitud por el canal de atención (en actualización operativa)";
  const rawAddress = input.legalNotificationAddress?.trim()
    ? stripUnsafeTokenChars(input.legalNotificationAddress)
    : "";
  const notificationAddress =
    rawAddress.length > 0
      ? `${rawAddress}, ${city}, Colombia`
      : `${city}, Colombia (dirección física de notificación disponible por el canal de atención mientras se completa su configuración operativa)`;
  const entityTypeLabel =
    input.legalEntityType === "LEGAL_ENTITY" ? "Persona jurídica" : "Persona natural comerciante";
  const taxRegimeLabel =
    input.taxRegime === "RESPONSABLE_IVA"
      ? "Responsable de IVA"
      : "No responsable de IVA (Art. 437 parágrafo 3 del Estatuto Tributario)";

  return {
    whatsapp,
    correo: supportEmail,
    correo_privacidad: privacyEmail,
    correo_empresas: b2bEmail,
    correo_pedidos: ordersEmail,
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
    razon_social: storeName,
    titular_legal: cleanTokenValue(legalHolder, storeName),
    tipo_persona: entityTypeLabel,
    nit: cleanTokenValue(nit, "NIT / RUT disponible por el canal de atención"),
    direccion_notificacion: cleanTokenValue(notificationAddress, `${city}, Colombia`),
    ciudad_domicilio: city,
    regimen_tributario: taxRegimeLabel,
    dominio: domain,
    sitio_url: cleanTokenValue(input.siteUrl, `https://${domain}`),
    version_privacidad: cleanTokenValue(input.privacyPolicyVersion, "1.0.0"),
    "store.name": storeName,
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
