const e164Pattern = /^\+[1-9][0-9]{7,14}$/;

export function buildClientWhatsAppUrl(
  whatsappE164: string | null | undefined,
  message: string,
): string | null {
  const trimmed = whatsappE164?.trim() ?? "";
  if (!e164Pattern.test(trimmed)) return null;
  const digits = trimmed.slice(1);
  const cleanMessage = message
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 500);
  if (!cleanMessage) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(cleanMessage)}`;
}

export function formatClientProductWhatsAppMessage(template: string, productName: string): string {
  const safeName = productName
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 140);
  if (template.includes("{{productName}}")) {
    return template.replaceAll("{{productName}}", safeName);
  }
  return safeName ? `${template} (${safeName})` : template;
}
