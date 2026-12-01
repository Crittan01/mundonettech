import { hasUnsafeEmailHtml } from "@mundonettech/core";

import type { EditorBlockOption, EditorTokenOption } from "./editor-insertion";

export type EmailTemplateField = "subject" | "htmlBody" | "textBody" | "variables";

export interface EmailDraftInput {
  readonly subject: string;
  readonly htmlBody: string;
  readonly textBody: string;
}

export interface EmailDraftValidation {
  readonly variables: readonly string[];
  readonly errors: Readonly<Partial<Record<EmailTemplateField, string>>>;
  readonly valid: boolean;
}

export interface EmailPreview {
  readonly subject: string;
  readonly htmlBody: string;
  readonly textBody: string;
}

const emailVariableLabels: Readonly<Record<string, string>> = {
  accessUrl: "Enlace de posventa",
  accountUrl: "Enlace de la cuenta",
  cartUrl: "Enlace del carrito",
  caseId: "Identificador de la solicitud",
  caseKind: "Tipo de solicitud",
  customerFirstName: "Nombre del cliente",
  documentNumber: "Número del documento",
  documentUrl: "Enlace del documento",
  itemCount: "Cantidad de unidades",
  orderNumber: "Número de pedido",
  receiptUrl: "Enlace del recibo",
  statusLabel: "Estado de la solicitud",
  storeName: "Nombre de la tienda",
  supportUrl: "Enlace de soporte",
  ticketNumber: "Número de PQR",
  totalCop: "Total en pesos colombianos",
  trackingCode: "Referencia de envío",
  unsubscribeUrl: "Enlace de baja",
};

const tokenPattern = /\{\{([a-zA-Z][a-zA-Z0-9]{0,59})\}\}/g;

export function extractEmailVariables(...bodies: readonly string[]): readonly string[] {
  return [
    ...new Set(
      bodies.flatMap((body) => [...body.matchAll(tokenPattern)].map((match) => match[1]!)),
    ),
  ].sort();
}

export function emailTokenOptions(
  allowedVariables: readonly string[],
): readonly EditorTokenOption[] {
  return [...allowedVariables].sort().map((name) => ({
    name,
    token: `{{${name}}}`,
    label: emailVariableLabels[name] ?? name,
    description: `Inserta ${(emailVariableLabels[name] ?? name).toLowerCase()} en el punto elegido.`,
    previewValue: null,
  }));
}

function block(
  id: string,
  label: string,
  htmlBody: string,
  textBody: string,
): {
  readonly id: string;
  readonly label: string;
  readonly htmlBody: string;
  readonly textBody: string;
} {
  return { id, label, htmlBody, textBody };
}

const emailBlocks = [
  block(
    "store",
    "Presentación de la tienda",
    "<p><strong>{{storeName}}</strong></p>",
    "Tienda: {{storeName}}.",
  ),
  block(
    "order",
    "Resumen de pedido",
    "<p>Pedido <strong>{{orderNumber}}</strong> por {{totalCop}}.</p>",
    "Pedido {{orderNumber}} por {{totalCop}}.",
  ),
  block(
    "receipt",
    "Enlace al recibo",
    '<p><a href="{{receiptUrl}}">Consultar recibo</a></p>',
    "Consulta tu recibo: {{receiptUrl}}",
  ),
  block(
    "document",
    "Enlace al documento",
    '<p><a href="{{documentUrl}}">Consultar documento</a></p>',
    "Consulta tu documento: {{documentUrl}}",
  ),
  block(
    "support",
    "Enlace de soporte",
    '<p><a href="{{supportUrl}}">Consultar soporte</a></p>',
    "Consulta soporte: {{supportUrl}}",
  ),
  block(
    "unsubscribe",
    "Baja de comunicaciones",
    '<p><a href="{{unsubscribeUrl}}">Dejar de recibir estos avisos</a></p>',
    "Dejar de recibir estos avisos: {{unsubscribeUrl}}",
  ),
] as const;

export function emailQuickBlocks(
  allowedVariables: readonly string[],
  format: "html" | "text",
): readonly EditorBlockOption[] {
  const allowed = new Set(allowedVariables);
  return emailBlocks
    .filter((candidate) => {
      const text = format === "html" ? candidate.htmlBody : candidate.textBody;
      return extractEmailVariables(text).every((variable) => allowed.has(variable));
    })
    .map((candidate) => ({
      id: candidate.id,
      label: candidate.label,
      text: format === "html" ? candidate.htmlBody : candidate.textBody,
    }));
}

const bodyControlCharPattern = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const subjectControlCharPattern = /[\u0000-\u001f\u007f]/;

function malformedTokens(value: string): boolean {
  const withoutValidTokens = value.replaceAll(tokenPattern, "");
  return withoutValidTokens.includes("{{") || withoutValidTokens.includes("}}");
}

export function validateEmailFieldInsertion(
  field: Exclude<EmailTemplateField, "variables">,
  value: string,
  allowedVariables: readonly string[],
): string | undefined {
  if (field === "subject") {
    if (value.length > 200) return "El asunto admite máximo 200 caracteres.";
    if (subjectControlCharPattern.test(value)) {
      return "El asunto no admite saltos de línea ni caracteres de control.";
    }
    if (malformedTokens(value)) return "Revisa las llaves de los tokens del asunto.";
  } else if (field === "htmlBody") {
    if (value.length > 200_000) {
      return "La versión HTML supera el límite de 200.000 caracteres.";
    }
    if (hasUnsafeEmailHtml(value)) {
      return "El HTML contiene scripts, formularios, estilos activos o enlaces inseguros.";
    }
    if (bodyControlCharPattern.test(value)) {
      return "La versión HTML incluye caracteres de control no permitidos.";
    }
    if (malformedTokens(value)) return "Revisa las llaves de los tokens en la versión HTML.";
  } else {
    if (value.length > 100_000) {
      return "La versión de texto supera el límite de 100.000 caracteres.";
    }
    if (bodyControlCharPattern.test(value)) {
      return "La versión de texto incluye caracteres de control no permitidos.";
    }
    if (malformedTokens(value)) return "Revisa las llaves de los tokens en la versión de texto.";
  }

  const allowed = new Set(allowedVariables);
  const unknown = extractEmailVariables(value).filter((variable) => !allowed.has(variable));
  if (unknown.length > 0) {
    return `Estas variables no pertenecen a esta comunicación: ${unknown.join(", ")}. Usa el asistente para insertar solo opciones permitidas.`;
  }
  return undefined;
}

export function validateEmailDraft(
  draft: EmailDraftInput,
  allowedVariables: readonly string[],
): EmailDraftValidation {
  const errors: Partial<Record<EmailTemplateField, string>> = {};
  const variables = extractEmailVariables(draft.subject, draft.htmlBody, draft.textBody);
  const allowed = new Set(allowedVariables);

  if (!draft.subject.trim()) errors.subject = "Escribe el asunto de la comunicación.";
  else if (draft.subject.trim() !== draft.subject) {
    errors.subject = "Elimina los espacios al inicio y al final del asunto.";
  } else if (draft.subject.length > 200) errors.subject = "El asunto admite máximo 200 caracteres.";
  else if (subjectControlCharPattern.test(draft.subject)) {
    errors.subject = "El asunto no admite saltos de línea ni caracteres de control.";
  }

  if (!draft.htmlBody.trim()) errors.htmlBody = "Escribe la versión HTML de la comunicación.";
  else if (draft.htmlBody.length > 200_000) {
    errors.htmlBody = "La versión HTML supera el límite de 200.000 caracteres.";
  } else if (hasUnsafeEmailHtml(draft.htmlBody)) {
    errors.htmlBody = "El HTML contiene scripts, formularios, estilos activos o enlaces inseguros.";
  }

  if (!draft.textBody.trim()) errors.textBody = "Escribe la versión de texto de la comunicación.";
  else if (draft.textBody.length > 100_000) {
    errors.textBody = "La versión de texto supera el límite de 100.000 caracteres.";
  }

  if (bodyControlCharPattern.test(draft.htmlBody)) {
    errors.htmlBody ??= "La versión HTML incluye caracteres de control no permitidos.";
  }
  if (bodyControlCharPattern.test(draft.textBody)) {
    errors.textBody ??= "La versión de texto incluye caracteres de control no permitidos.";
  }
  if (malformedTokens(draft.subject))
    errors.subject ??= "Revisa las llaves de los tokens del asunto.";
  if (malformedTokens(draft.htmlBody)) {
    errors.htmlBody ??= "Revisa las llaves de los tokens en la versión HTML.";
  }
  if (malformedTokens(draft.textBody)) {
    errors.textBody ??= "Revisa las llaves de los tokens en la versión de texto.";
  }

  const unknown = variables.filter((variable) => !allowed.has(variable));
  if (unknown.length > 0) {
    errors.variables = `Estas variables no pertenecen a esta comunicación: ${unknown.join(", ")}. Usa el asistente para insertar solo opciones permitidas.`;
  }
  if (!variables.includes("unsubscribeUrl")) {
    errors.variables = [
      errors.variables,
      "Incluye {{unsubscribeUrl}} para ofrecer la baja de comunicaciones.",
    ]
      .filter(Boolean)
      .join(" ");
  }

  return { variables, errors, valid: Object.keys(errors).length === 0 };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildEmailPreview(
  draft: EmailDraftInput,
  variables: readonly string[],
  realValues: Readonly<Record<string, string>> = {},
): EmailPreview {
  const interpolate = (body: string, html: boolean) =>
    body.replaceAll(tokenPattern, (_match, variable: string) => {
      const value = realValues[variable] ?? `[${emailVariableLabels[variable] ?? variable}]`;
      return html ? escapeHtml(value) : value;
    });
  const expected = [...variables].sort();
  const used = extractEmailVariables(draft.subject, draft.htmlBody, draft.textBody);
  if (JSON.stringify(expected) !== JSON.stringify(used)) {
    throw new Error("Preview variables must match the tokens used by the template.");
  }
  return {
    subject: interpolate(draft.subject, false),
    htmlBody: interpolate(draft.htmlBody, true),
    textBody: interpolate(draft.textBody, false),
  };
}
