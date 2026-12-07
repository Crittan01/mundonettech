export const growthTemplateContexts = ["subject", "html", "text"] as const;

export type GrowthTemplateContext = (typeof growthTemplateContexts)[number];
export type GrowthTemplateTokenName =
  "accountUrl" | "customerFirstName" | "storeName" | "unsubscribeUrl";

export interface GrowthTemplateToken {
  readonly name: GrowthTemplateTokenName;
  readonly label: string;
  readonly description: string;
  readonly guidance: Readonly<Record<GrowthTemplateContext, string>>;
}

export const growthTemplateTokenCatalog: readonly GrowthTemplateToken[] = [
  {
    name: "customerFirstName",
    label: "Nombre del cliente",
    description: "Usa el nombre ya registrado en la cuenta, sin añadir datos personales al diseño.",
    guidance: {
      subject: "Personaliza el asunto sin escribir nombres manualmente.",
      html: "Insértalo dentro de un párrafo o saludo.",
      text: "Insértalo en el saludo de la versión de texto.",
    },
  },
  {
    name: "storeName",
    label: "Nombre de la tienda",
    description: "Se reemplaza con la identidad configurada de la tienda.",
    guidance: {
      subject: "Identifica al remitente en el asunto.",
      html: "Úsalo como texto visible, no como una URL.",
      text: "Identifica a la tienda en la versión de texto.",
    },
  },
  {
    name: "accountUrl",
    label: "Enlace a Mi cuenta",
    description: "Genera el enlace canónico y seguro de la cuenta del destinatario.",
    guidance: {
      subject: "Evita URLs en el asunto; es más útil en el contenido.",
      html: "Coloca el cursor dentro de las comillas de href para crear el enlace.",
      text: "Se reemplaza por la URL completa al enviar.",
    },
  },
  {
    name: "unsubscribeUrl",
    label: "Baja de comunicaciones",
    description:
      "Genera la baja firmada y duradera; es obligatoria en el cuerpo HTML o de texto de cada paso.",
    guidance: {
      subject: "La baja debe estar en el contenido, no solo en el asunto.",
      html: "Coloca el cursor dentro de las comillas de href para conservar un enlace accionable.",
      text: "Incluye la URL de baja también como alternativa legible.",
    },
  },
] as const;

const tokenNames = new Set<string>(growthTemplateTokenCatalog.map((token) => token.name));
const validTokenPattern = /\{\{[a-zA-Z][a-zA-Z0-9]{0,59}\}\}/g;
const tokenPattern = /\{\{([a-zA-Z][a-zA-Z0-9]{0,59})\}\}/g;

function isGrowthTemplateTokenName(value: string): value is GrowthTemplateTokenName {
  return tokenNames.has(value);
}

export function insertGrowthTemplateToken(input: {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly token: string;
}): { readonly value: string; readonly caretPosition: number } {
  if (!isGrowthTemplateTokenName(input.token)) {
    throw new RangeError("Unsupported lifecycle template token.");
  }
  if (
    !Number.isInteger(input.selectionStart) ||
    !Number.isInteger(input.selectionEnd) ||
    input.selectionStart < 0 ||
    input.selectionEnd < 0
  ) {
    throw new RangeError("Template selection must use non-negative integer offsets.");
  }
  const first = Math.min(input.selectionStart, input.selectionEnd, input.value.length);
  const last = Math.min(Math.max(input.selectionStart, input.selectionEnd), input.value.length);
  const syntax = `{{${input.token}}}`;
  return {
    value: `${input.value.slice(0, first)}${syntax}${input.value.slice(last)}`,
    caretPosition: first + syntax.length,
  };
}

export function growthTemplateVariables(step: {
  readonly subject: string;
  readonly htmlBody: string;
  readonly textBody: string;
}): string[] {
  return [
    ...new Set(
      [step.subject, step.htmlBody, step.textBody].flatMap((body) =>
        [...body.matchAll(tokenPattern)].map((match) => match[1]!),
      ),
    ),
  ].sort();
}

export function growthTemplateBodyVariables(step: {
  readonly htmlBody: string;
  readonly textBody: string;
}): string[] {
  return [
    ...new Set(
      [step.htmlBody, step.textBody].flatMap((body) =>
        [...body.matchAll(tokenPattern)].map((match) => match[1]!),
      ),
    ),
  ].sort();
}

export function growthTemplateTokenError(value: string): string | undefined {
  if (/\{\{|\}\}/.test(value.replaceAll(validTokenPattern, ""))) {
    return "Hay un token incompleto o mal formado. Usa el asistente para insertarlo.";
  }
  const unsupported = [...value.matchAll(tokenPattern)]
    .map((match) => match[1]!)
    .find((name) => !isGrowthTemplateTokenName(name));
  return unsupported
    ? `El token {{${unsupported}}} no está admitido. Selecciona uno del catálogo guiado.`
    : undefined;
}
