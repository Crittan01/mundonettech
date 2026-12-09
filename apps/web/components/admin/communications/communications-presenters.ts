import type { EmailEventStatus } from "@mundonettech/db";

import type { AdminDataTableColumn, AdminStatusTone } from "@/components/admin/ui";
import { emailTopicLabels } from "@/lib/admin-presenters";

export const commNumberFormatter = new Intl.NumberFormat("es-CO");

export const emailEventStatusLabels: Record<EmailEventStatus, string> = {
  QUEUED: "En cola",
  SENDING: "Enviando",
  SENT: "Enviado",
  DELIVERY_DELAYED: "Demorado",
  DELIVERED: "Entregado",
  BOUNCED: "Rebotado",
  COMPLAINED: "Reportado como spam",
  SUPPRESSED: "Suprimido",
  CANCELLED: "Cancelado",
  FAILED: "Fallido",
};

export const allowedEventStates = Object.keys(emailEventStatusLabels) as EmailEventStatus[];
export const allowedTopics = Object.keys(emailTopicLabels);

export const templateStatusLabels: Record<string, string> = {
  DRAFT: "Borrador",
  PUBLISHED: "Publicada",
  ARCHIVED: "Archivada",
};

export const emailErrorLabels: Record<string, string> = {
  EMAIL_SEND_DISABLED: "Envío externo deshabilitado en este ambiente",
  SUPPRESSED: "Destinatario dado de baja o suprimido",
  NO_CONSENT: "Sin consentimiento vigente (Ley 1581)",
  BOUNCED: "Rebotado por el servidor de destino",
  COMPLAINED: "Reportado como spam por el destinatario",
  NETWORK_UNCERTAIN: "Error de red o respuesta incierta del proveedor",
  HTTP_ERROR: "Rechazo HTTP del proveedor de correo",
  RATE_LIMITED: "Límite de envíos alcanzado en el proveedor",
  CREDENTIAL_MISSING: "Credencial de correo no configurada",
};

export const emailEventColumns: readonly AdminDataTableColumn[] = [
  { key: "template", header: "Plantilla / Tema", hideOnMobile: true },
  { key: "recipient", header: "Destinatario" },
  { key: "order", header: "Pedido", mono: true },
  { key: "attempts", header: "Intentos", align: "right", mono: true },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "error", header: "Detalle" },
];

export function emailStatusTone(status: EmailEventStatus): AdminStatusTone {
  if (status === "DELIVERED" || status === "SENT") return "success";
  if (
    status === "BOUNCED" ||
    status === "COMPLAINED" ||
    status === "FAILED" ||
    status === "SUPPRESSED" ||
    status === "CANCELLED"
  ) {
    return "destructive";
  }
  if (status === "DELIVERY_DELAYED") return "warning";
  return "info";
}

export function communicationsHref(q: string, estado: string, tema: string, page: number): string {
  const params = new URLSearchParams({ tab: "eventos" });
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (tema) params.set("tema", tema);
  if (page > 1) params.set("page", String(page));
  return `/admin/comunicaciones?${params.toString()}`;
}
