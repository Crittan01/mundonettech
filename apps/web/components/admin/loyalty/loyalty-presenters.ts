import type { referralStatusLabels } from "@mundonettech/core";

import type { AdminDataTableColumn, AdminStatusTone } from "@/components/admin/ui";

export const loyaltyDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

export const loyaltyNumberFormatter = new Intl.NumberFormat("es-CO");

export const allowedLoyaltySections = ["ALL", "LOYALTY", "REFERRALS"] as const;
export type LoyaltySection = (typeof allowedLoyaltySections)[number];

export const loyaltyColumns: readonly AdminDataTableColumn[] = [
  { key: "createdAt", header: "Fecha", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "orderNumber", header: "Pedido", mono: true },
  { key: "type", header: "Movimiento", hideOnMobile: true },
  { key: "points", header: "Puntos", align: "right", mono: true, sortable: true },
  { key: "balanceAfter", header: "Saldo", align: "right", mono: true, sortable: true },
];

export const referralColumns: readonly AdminDataTableColumn[] = [
  { key: "code", header: "Código", mono: true, hideOnMobile: true },
  { key: "referrerEmail", header: "Referidor" },
  { key: "referredEmail", header: "Referido" },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "orderNumber", header: "Pedido", mono: true },
  { key: "createdAt", header: "Atribución", sortable: true },
];

type ReferralStatusKey = keyof typeof referralStatusLabels;

export function referralTone(status: ReferralStatusKey): AdminStatusTone {
  switch (status) {
    case "QUALIFIED":
      return "success";
    case "REJECTED":
      return "destructive";
    case "REVERSED":
      return "warning";
    case "ATTRIBUTED":
      return "info";
  }
}

export function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

export function loyaltyHref(seccion: LoyaltySection, pagina: number): string {
  const params = new URLSearchParams();
  if (seccion !== "ALL") params.set("seccion", seccion);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `/admin/fidelizacion?${qs}` : "/admin/fidelizacion";
}
