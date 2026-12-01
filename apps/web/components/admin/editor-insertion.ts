import {
  canonicalStoreTokenNames,
  interpolateCmsText,
  parseCmsBlock,
  renderCmsBlock,
  type CmsBlockType,
  type CmsTokens,
} from "@mundonettech/cms";

export interface EditorTokenOption {
  readonly name: string;
  readonly token: string;
  readonly label: string;
  readonly description: string;
  readonly previewValue: string | null;
}

export interface EditorBlockOption {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export type EditorInsertionResult =
  | { readonly ok: true; readonly value: string; readonly cursor: number }
  | { readonly ok: false; readonly error: string };

const cmsTokenLabels: Record<(typeof canonicalStoreTokenNames)[number], string> = {
  whatsapp: "WhatsApp de atención",
  correo: "Correo de atención",
  correo_privacidad: "Correo de privacidad",
  correo_empresas: "Correo para empresas",
  correo_pedidos: "Correo de pedidos",
  horario: "Horario de atención",
  garantia: "Resumen de garantía",
  promesa_entrega: "Promesa de entrega",
  plazo_entrega_dias: "Días de entrega",
  cobertura_dane: "Cobertura de entrega",
  razon_social: "Nombre comercial",
  titular_legal: "Titular legal",
  tipo_persona: "Tipo de persona",
  nit: "NIT o RUT",
  direccion_notificacion: "Dirección de notificación",
  ciudad_domicilio: "Ciudad de domicilio",
  regimen_tributario: "Régimen tributario",
  dominio: "Dominio de la tienda",
  sitio_url: "URL pública de la tienda",
  version_privacidad: "Versión de privacidad",
  "store.name": "Nombre de la tienda",
  "store.domain": "Dominio (alias)",
  "store.currency": "Moneda de la tienda",
  "store.locale": "Idioma y región",
  "store.timeZone": "Zona horaria",
};

const cmsTextBlocks: readonly EditorBlockOption[] = [
  {
    id: "contact",
    label: "Bloque de canales de atención",
    text: "Escríbenos a {{correo}} o por WhatsApp: {{whatsapp}}.",
  },
  {
    id: "delivery",
    label: "Bloque de entrega y cobertura",
    text: "{{promesa_entrega}} Cobertura: {{cobertura_dane}}.",
  },
  {
    id: "warranty",
    label: "Bloque de garantía",
    text: "Garantía: {{garantia}}",
  },
  {
    id: "legal",
    label: "Bloque de identidad legal",
    text: "{{titular_legal}} · {{nit}} · {{ciudad_domicilio}}.",
  },
] as const;

export function cmsTokenOptions(tokens: CmsTokens): readonly EditorTokenOption[] {
  return canonicalStoreTokenNames.map((name) => ({
    name,
    token: `{{${name}}}`,
    label: cmsTokenLabels[name],
    description: `Inserta el valor vigente de ${cmsTokenLabels[name].toLowerCase()}.`,
    previewValue: tokens[name] ?? null,
  }));
}

export function cmsQuickBlocks(): readonly EditorBlockOption[] {
  return cmsTextBlocks;
}

function selectionError(): EditorInsertionResult {
  return { ok: false, error: "La selección del editor no es válida." };
}

export function insertTextAtSelection(
  value: string,
  insertion: string,
  selectionStart: number,
  selectionEnd: number,
): EditorInsertionResult {
  if (
    !Number.isSafeInteger(selectionStart) ||
    !Number.isSafeInteger(selectionEnd) ||
    selectionStart < 0 ||
    selectionEnd < selectionStart ||
    selectionEnd > value.length
  ) {
    return selectionError();
  }
  const cursor = selectionStart + insertion.length;
  return {
    ok: true,
    value: value.slice(0, selectionStart) + insertion + value.slice(selectionEnd),
    cursor,
  };
}

interface JsonStringRange {
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly isKey: boolean;
}

function jsonStringRanges(source: string): readonly JsonStringRange[] {
  const ranges: JsonStringRange[] = [];
  let openingQuote = -1;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    if (openingQuote < 0) {
      if (character === '"') openingQuote = index;
      continue;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      ranges.push({
        contentStart: openingQuote + 1,
        contentEnd: index,
        isKey: /^\s*:/.test(source.slice(index + 1)),
      });
      openingQuote = -1;
    }
  }
  return ranges;
}

export function insertTextIntoJsonString(
  source: string,
  insertion: string,
  selectionStart: number,
  selectionEnd: number,
): EditorInsertionResult {
  if (
    !Number.isSafeInteger(selectionStart) ||
    !Number.isSafeInteger(selectionEnd) ||
    selectionStart < 0 ||
    selectionEnd < selectionStart ||
    selectionEnd > source.length
  ) {
    return selectionError();
  }
  const range = jsonStringRanges(source).find(
    (candidate) =>
      selectionStart >= candidate.contentStart &&
      selectionStart <= candidate.contentEnd &&
      selectionEnd >= candidate.contentStart &&
      selectionEnd <= candidate.contentEnd,
  );
  if (!range) {
    return {
      ok: false,
      error: "Ubica el cursor o la selección dentro de un solo valor de texto entre comillas.",
    };
  }
  if (range.isKey) {
    return {
      ok: false,
      error: "Los tokens y bloques solo se insertan en valores de texto, no en nombres de campos.",
    };
  }
  const splitsEscape = (position: number) => {
    let backslashes = 0;
    for (let index = position - 1; index >= range.contentStart; index -= 1) {
      if (source[index] !== "\\") break;
      backslashes += 1;
    }
    return backslashes % 2 === 1;
  };
  if (splitsEscape(selectionStart) || splitsEscape(selectionEnd)) {
    return {
      ok: false,
      error:
        "Esa selección divide una secuencia escapada. Selecciona texto completo e inténtalo de nuevo.",
    };
  }
  const escapedInsertion = JSON.stringify(insertion).slice(1, -1);
  const result = insertTextAtSelection(source, escapedInsertion, selectionStart, selectionEnd);
  if (!result.ok) return result;
  try {
    JSON.parse(result.value);
  } catch {
    return {
      ok: false,
      error:
        "Esa selección cruza una secuencia escapada. Selecciona texto completo e inténtalo de nuevo.",
    };
  }
  return { ...result, cursor: selectionStart + escapedInsertion.length };
}

export const cmsBlockTypeLabels: Record<CmsBlockType, string> = {
  HERO: "Portada principal",
  RICH_TEXT: "Texto editorial",
  IMAGE: "Imagen destacada",
  CTA: "Llamado a la acción",
  PRODUCT_GRID: "Grilla de productos",
  FAQ: "Preguntas frecuentes",
};

function cmsValidationMessage(error: unknown, blockType: CmsBlockType): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("Unknown CMS token")) {
    return "El contenido usa un token desconocido. Inserta una opción del asistente.";
  }
  if (message.includes("Malformed CMS token")) {
    return "Hay un token incompleto o mal formado. Usa llaves dobles de apertura y cierre.";
  }
  if (message.includes("Arbitrary HTML") || message.includes("Control characters")) {
    return "El contenido admite texto plano, sin HTML ni caracteres de control.";
  }
  if (message.includes("Only safe local paths") || message.includes("Invalid url")) {
    return "Uno de los enlaces no es una ruta local segura o una URL HTTPS sin credenciales.";
  }
  if (message.includes("Too big") || message.includes("Too small")) {
    return "Un campo supera el límite de longitud o no cumple el mínimo requerido.";
  }
  return `La estructura no coincide con el bloque «${cmsBlockTypeLabels[blockType]}». Revisa los campos obligatorios, tipos y valores.`;
}

function validateCmsJsonStrings(node: unknown, tokens: CmsTokens): void {
  if (typeof node === "string") {
    if (Object.keys(tokens).length > 0) {
      interpolateCmsText(node, tokens);
    } else {
      if (
        /<(?:[a-zA-Z!/])/.test(node) ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(node)
      ) {
        throw new Error("Arbitrary HTML or control characters are not allowed.");
      }
      const remainder = node.replaceAll(/(?<!\{)\{\{\s*([a-z][a-z0-9_.]{0,63})\s*\}\}(?!\})/g, "");
      if (remainder.includes("{{") || remainder.includes("}}")) {
        throw new Error("Malformed CMS token expression.");
      }
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const entry of node) validateCmsJsonStrings(entry, tokens);
    return;
  }
  if (typeof node === "object" && node !== null) {
    for (const entry of Object.values(node)) validateCmsJsonStrings(entry, tokens);
  }
}

export function cmsBlockInsertionError(source: string, tokens: CmsTokens): string | undefined {
  if (!source.trim()) return "El contenido JSON es obligatorio.";
  if (source.length > 250_000) return "El contenido supera el límite de 250.000 caracteres.";
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return "El JSON no es válido. Revisa comas, comillas, corchetes y llaves.";
  }
  try {
    validateCmsJsonStrings(parsed, tokens);
    return undefined;
  } catch (error) {
    return cmsValidationMessage(error, "RICH_TEXT");
  }
}

export function cmsBlockContentError(
  blockType: CmsBlockType,
  source: string,
  tokens: CmsTokens,
): string | undefined {
  if (!source.trim()) return "El contenido JSON es obligatorio.";
  if (source.length > 250_000) return "El contenido supera el límite de 250.000 caracteres.";
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return "El JSON no es válido. Revisa comas, comillas, corchetes y llaves.";
  }
  try {
    if (Object.keys(tokens).length > 0) renderCmsBlock(blockType, parsed, tokens);
    else parseCmsBlock(blockType, parsed);
    return undefined;
  } catch (error) {
    return cmsValidationMessage(error, blockType);
  }
}

export function cmsPageFieldError(
  field: "slug" | "title" | "seoTitle" | "seoDescription",
  value: string,
  tokens: CmsTokens,
): string | undefined {
  const maximum =
    field === "seoDescription" ? 300 : field === "title" || field === "seoTitle" ? 200 : 160;
  const required = field === "slug" || field === "title";
  if (!value.trim()) return required ? "Este campo es obligatorio." : undefined;
  if (value.length > maximum) return `Usa máximo ${maximum} caracteres.`;
  if (value.trim() !== value) return "Elimina los espacios al inicio y al final.";
  if (field === "slug") {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
      ? undefined
      : "Usa minúsculas, números y guiones simples, sin espacios, tildes ni barras.";
  }
  try {
    let resolved = value;
    if (Object.keys(tokens).length > 0) resolved = interpolateCmsText(value, tokens);
    else {
      const remainder = value.replaceAll(/\{\{\s*[a-z][a-z0-9_.]{0,63}\s*\}\}/g, "");
      if (remainder.includes("{{") || remainder.includes("}}")) {
        throw new Error("Malformed CMS token expression.");
      }
      if (/<(?:[a-zA-Z!/])/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
        throw new Error("Arbitrary HTML or control characters are not allowed.");
      }
    }
    if (resolved.length > maximum) {
      return `Con los valores vigentes, el texto supera ${maximum} caracteres. Acórtalo o usa otro token.`;
    }
    return undefined;
  } catch (error) {
    return cmsValidationMessage(error, "RICH_TEXT");
  }
}

export function mediaAltTextError(value: string): string | undefined {
  if (!value.trim()) return "Describe la imagen con texto alternativo.";
  if (value.trim() !== value) return "Elimina los espacios al inicio y al final.";
  if (value.length > 250) return "Usa máximo 250 caracteres.";
  if (/[\u0000-\u001f\u007f]/.test(value) || /<(?:[a-zA-Z!/])/.test(value)) {
    return "Usa texto plano, sin HTML ni caracteres de control.";
  }
  return undefined;
}

const bogotaMinuteFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function futureBogotaDateTimeError(
  value: string,
  now: Date = new Date(),
): string | undefined {
  if (!value) return "Selecciona la fecha y hora de publicación.";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return "Usa una fecha y hora válidas de Colombia.";
  }
  const date = new Date(`${value}:00-05:00`);
  if (Number.isNaN(date.getTime())) return "Usa una fecha y hora válidas de Colombia.";
  const parts = bogotaMinuteFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const roundTrip = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  if (roundTrip !== value) return "Usa una fecha y hora válidas de Colombia.";
  if (date <= now) return "La publicación debe ser posterior a la fecha y hora actual.";
  return undefined;
}
