import type { FiscalDocumentStatus } from "@mundonettech/db";

export const allowedFiscalStates: readonly FiscalDocumentStatus[] = [
  "DRAFT",
  "TRANSMITTING",
  "ACCEPTED",
  "REJECTED",
  "UNCERTAIN",
  "CANCELLED",
];

export const allowedQueues = [
  "ALL",
  "PENDING_ORDERS",
  "INVOICES",
  "PENDING_REFUNDS",
  "CREDIT_NOTES",
] as const;

export type FiscalQueue = (typeof allowedQueues)[number];

export const queueLabels: Record<FiscalQueue, string> = {
  ALL: "Todas las colas",
  PENDING_ORDERS: "Órdenes por facturar",
  INVOICES: "Facturas",
  PENDING_REFUNDS: "Reembolsos por nota crédito",
  CREDIT_NOTES: "Notas crédito",
};

export interface PendingInvoiceOrderItem {
  readonly id: string;
  readonly orderNumber: string;
  readonly totalCents: string;
  readonly maskedEmail: string;
  readonly maskedDocument: string;
}

export interface PendingCreditNoteRefundItem {
  readonly id: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly totalCents: string;
  readonly reasonLabel: string;
}

export interface SerializedFiscalDocument {
  readonly kind: "invoice" | "credit-note";
  readonly id: string;
  readonly fullNumber: string;
  readonly status: FiscalDocumentStatus;
  readonly statusLabel: string;
  readonly totalCents: string;
  readonly failureCode: string | null;
  readonly hash: string;
  readonly hashLabel: "CUFE" | "CUDE";
  readonly orderId: string;
  readonly orderNumber: string;
  readonly maskedEmail: string | null;
  readonly maskedDocument: string | null;
  readonly downloadHref: string;
}

export function fiscalHref(q: string, estado: string, cola: FiscalQueue, page: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (cola !== "ALL") params.set("cola", cola);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/admin/facturacion?${qs}` : "/admin/facturacion";
}

export function queueSummary(shown: number, total: number, page: number): string {
  if (total === 0) return "0 registros";
  if (shown === 0) {
    return `Mostrando 0 de ${total} en la página ${page} (los registros están en páginas anteriores)`;
  }
  return `Mostrando ${shown} de ${total}`;
}

export function shortFiscalHash(hash: string): string {
  if (hash.length <= 24) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-10)}`;
}

const fiscalFailureMessages: Readonly<Record<string, string>> = {
  PROVIDER_UNCERTAIN:
    "El proveedor DIAN no confirmó a tiempo. Concilia el estado antes de retransmitir.",
  PROVIDER_REJECTED:
    "El proveedor DIAN rechazó el documento. Revisa los datos fiscales del pedido y del emisor.",
  PROVIDER_UNAVAILABLE:
    "El proveedor DIAN no estuvo disponible temporalmente. Reintenta o concilia en unos minutos.",
  CREDENTIALS_MISSING:
    "No hay credenciales DIAN activas en la bóveda para este ambiente. Conéctalas en Integraciones.",
  TIMEOUT: "Se agotó el tiempo de espera con el proveedor DIAN. Concilia antes de reintentar.",
  VALIDATION_ERROR: "El documento no superó la validación tributaria previa a la transmisión.",
  CANCELLED: "El documento fue anulado antes de completar la transmisión.",
};

export function formatFiscalFailureMessage(code: string | null): string | null {
  if (!code) return null;
  const normalized = code.trim().toUpperCase();
  if (Object.hasOwn(fiscalFailureMessages, normalized)) {
    return fiscalFailureMessages[normalized]!;
  }
  if (/^[A-Z0-9_:-]+$/.test(normalized)) {
    return "El proveedor DIAN reportó una novedad técnica. Concilia el documento o revisa auditoría.";
  }
  return code;
}
