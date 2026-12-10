import type {
  CodRiskStatus,
  OrderFulfillmentStatus,
  PaymentStatus,
  ShipmentStatus,
  ShippingProviderCode,
} from "@mundonettech/db";

import {
  shipmentPackageStatusLabels,
  shipmentStatusLabels,
  shippingProviderLabels,
} from "@/lib/admin-presenters";

export const shipmentKindLabels: Record<string, string> = {
  DELIVERY: "Envío a domicilio",
  CLICK_COLLECT: "Recogida en sede",
};

export const packageOperationalLabels: Record<string, string> = {
  SEALED: shipmentPackageStatusLabels.SEALED,
  CLAIMED: shipmentPackageStatusLabels.CLAIMED,
  LABELLED: "Con guía",
  RECONCILING: "Por conciliar",
  RECONCILE_REQUIRED: "Por conciliar",
  SHIPPED: shipmentStatusLabels.SHIPPED,
  DELIVERED: shipmentStatusLabels.DELIVERED,
  CANCELLED: shipmentPackageStatusLabels.CANCELLED,
};

export const logisticsProviderLabels = {
  ...shippingProviderLabels,
  FLEX: "Entrega propia en Bogotá",
} as const;

export const allowedFulfillmentStates = [
  "PENDING",
  "PICKING",
  "PACKED",
  "RECONCILING",
  "LABELLED",
  "SHIPPED",
  "DELIVERED",
] as const;

export type ActiveFulfillmentState = (typeof allowedFulfillmentStates)[number];

export const allowedProviders = ["AVEONLINE", "FLEX", "PICKUP"] as const;

export function logisticsHref(q: string, estado: string, proveedor: string, page: number): string {
  const params = new URLSearchParams({ tab: "despachos" });
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (proveedor) params.set("proveedor", proveedor);
  if (page > 1) params.set("page", String(page));
  return `/admin/logistica?${params.toString()}`;
}

export function formatCutoff(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function formatPromise(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} ${days === 1 ? "día" : "días"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hora" : "horas"}`);
  if (remainder || parts.length === 0) {
    parts.push(`${remainder} ${remainder === 1 ? "minuto" : "minutos"}`);
  }
  return parts.join(" ");
}

export interface OriginLocationSummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly departmentCode: string | null;
  readonly municipalityCode: string | null;
  readonly addressLine1: string | null;
  readonly phoneE164: string | null;
}

export interface LogisticsShipmentPackage {
  readonly id: string;
  readonly packageNumber: number;
  readonly weightGrams: number;
  readonly declaredValueCents: bigint;
  readonly status: string;
  readonly trackingCode: string | null;
  readonly lastError: string | null;
  readonly labelUrl: string | null;
}

export interface LogisticsShipmentItem {
  readonly id: string;
  readonly quantity: number;
  readonly orderItem: {
    readonly titleSnapshot: string;
    readonly variantId: string;
    readonly variant: { readonly product: { readonly trackSerial: boolean } };
  };
}

export interface LogisticsShipmentRecord {
  readonly id: string;
  readonly kind: string;
  readonly status: ShipmentStatus;
  readonly originLocationId: string;
  readonly shippingCents: bigint;
  readonly localDriverName: string | null;
  readonly localDriverPhoneE164: string | null;
  readonly order: {
    readonly id: string;
    readonly orderNumber: string;
    readonly emailSnapshot: string | null;
    readonly paymentStatus: PaymentStatus;
    readonly codRiskStatus: CodRiskStatus | null;
  };
  readonly fulfillment: {
    readonly status: OrderFulfillmentStatus;
    readonly provider: ShippingProviderCode;
  } | null;
  readonly items: readonly LogisticsShipmentItem[];
  readonly packages: readonly LogisticsShipmentPackage[];
  readonly localDeliveryZone: { readonly code: string } | null;
}

export interface LogisticsSerialUnit {
  readonly id: string;
  readonly serial: string;
  readonly imei: string | null;
  readonly variantId: string;
  readonly locationId: string;
  readonly orderId: string | null;
  readonly shipmentId: string | null;
}
