export const codStatusLabels: Record<string, string> = {
  PENDING_COLLECTION: "Pendiente de recaudo",
  COLLECTED: "Recaudado",
  REMITTED: "Remitido",
  DISCREPANCY: "Con discrepancia",
  RECONCILED: "Conciliado",
  CANCELLED: "Cancelado",
};

export const identityKindLabels: Record<string, string> = {
  EMAIL: "Correo",
  PHONE: "Teléfono",
  DOCUMENT: "Documento",
};

export const allowedSectionFilters = [
  "ALL",
  "BANK_TRANSFER",
  "COD",
  "REFUNDS",
  "COMPENSATIONS",
  "VOIDS",
] as const;
export type SectionFilter = (typeof allowedSectionFilters)[number];

export const allowedBlockedFilters = ["ALL", "ACTIVE"] as const;
export type BlockedFilter = (typeof allowedBlockedFilters)[number];

export type PaymentTab = "recaudo" | "compensaciones" | "credito" | "bloqueos";

export function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

export function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (
    (map as Record<string, string | undefined>)[value] ??
    (value === "PROCESSING" ? "En proceso" : value)
  );
}

export function paymentsHref(options: {
  q: string;
  estado: SectionFilter;
  page: number;
  bloqueosEstado: BlockedFilter;
  bloqueosPagina: number;
  tab?: PaymentTab | undefined;
}): string {
  const params = new URLSearchParams();
  if (options.tab) params.set("tab", options.tab);
  if (options.q) params.set("q", options.q);
  if (options.estado !== "ALL") params.set("estado", options.estado);
  if (options.page > 1) params.set("page", String(options.page));
  if (options.bloqueosEstado !== "ALL") params.set("bloqueosEstado", options.bloqueosEstado);
  if (options.bloqueosPagina > 1) params.set("bloqueosPagina", String(options.bloqueosPagina));
  const qs = params.toString();
  return qs ? `/admin/pagos?${qs}` : "/admin/pagos";
}

export interface SerializedBankAttempt {
  readonly id: string;
  readonly amountCents: string;
  readonly maskedReference: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly maskedEmail: string;
}

export interface SerializedCodAttempt {
  readonly id: string;
  readonly amountCents: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly maskedEmail: string;
  readonly codStatus: string;
  readonly codLabel: string;
  readonly hasReconciliation: boolean;
}

export interface SerializedRefundItem {
  readonly id: string;
  readonly reasonLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly totalCents: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly maskedEmail: string;
  readonly canExecute: boolean;
  readonly requiresApproval: boolean;
}

export interface SerializedCompensationItem {
  readonly id: string;
  readonly kindLabel: string;
  readonly providerLabel: string;
  readonly amountCents: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly orderId: string;
  readonly orderNumber: string;
}

export interface SerializedVoidAttempt {
  readonly id: string;
  readonly providerLabel: string;
  readonly maskedReference: string;
  readonly amountCents: string;
  readonly orderId: string;
  readonly orderNumber: string;
}

export interface SerializedBlockedIdentity {
  readonly id: string;
  readonly kindLabel: string;
  readonly active: boolean;
  readonly reason: string;
  readonly expiresAtLabel: string;
}

export interface PaymentsQueryContext {
  readonly q: string;
  readonly estado: SectionFilter;
  readonly page: number;
  readonly totalPages: number;
  readonly maxQueueTotal: number;
  readonly bloqueosEstado: BlockedFilter;
  readonly bloqueosPagina: number;
}
