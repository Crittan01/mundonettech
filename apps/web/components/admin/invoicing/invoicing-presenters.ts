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
