import type {
  FulfillmentStatus,
  OrderFulfillmentMethod,
  OrderStatus,
  PaymentStatus,
  ShipmentStatus,
} from "@mundonettech/db";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MapPin,
  PackageCheck,
  PackageOpen,
  Truck,
  XCircle,
} from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

export interface OrderTimelinePackage {
  readonly id: string;
  readonly packageNumber: number;
  readonly trackingCode: string | null;
  readonly status?: string;
}

export interface OrderTimelineShipment {
  readonly id: string;
  readonly status: ShipmentStatus;
  readonly carrier: string | null;
  readonly trackingCode: string | null;
  readonly promisedAt: Date;
  readonly readyAt: Date | null;
  readonly shippedAt: Date | null;
  readonly deliveredAt: Date | null;
  readonly packages?: readonly OrderTimelinePackage[];
}

export interface OrderTimelineStatusEvent {
  readonly id: string;
  readonly orderStatus: OrderStatus;
  readonly paymentStatus: PaymentStatus;
  readonly fulfillmentStatus: FulfillmentStatus;
  readonly reason: string | null;
  readonly occurredAt: Date;
}

export interface OrderTimelineOrder {
  readonly orderStatus: OrderStatus;
  readonly paymentStatus: PaymentStatus;
  readonly fulfillmentStatus: FulfillmentStatus;
  readonly fulfillmentMethod?: OrderFulfillmentMethod | null;
  readonly createdAt: Date;
  readonly confirmedAt?: Date | null;
  readonly cancelledAt?: Date | null;
  readonly completedAt?: Date | null;
  readonly deliveryPromiseAt?: Date | null;
  readonly shipments?: readonly OrderTimelineShipment[];
  readonly statusEvents?: readonly OrderTimelineStatusEvent[];
}

const bogotaDateTimeFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const bogotaDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});

const fulfillmentMethodLabels: Record<OrderFulfillmentMethod, string> = {
  HOME_DELIVERY: "Envío nacional a domicilio",
  LOCAL_DELIVERY: "Entrega propia en Bogotá",
  CLICK_COLLECT: "Recogida en sede",
};

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  COMPLETED: "Completado",
};

const paymentStatusLabels: Record<PaymentStatus, string> = {
  UNPAID: "Pago pendiente",
  PARTIALLY_PAID: "Pago parcial",
  PAID: "Pagado",
  PARTIALLY_REFUNDED: "Reembolso parcial",
  REFUNDED: "Reembolsado",
  FAILED: "Pago fallido",
};

const fulfillmentStatusLabels: Record<FulfillmentStatus, string> = {
  UNFULFILLED: "Sin despachar",
  PARTIALLY_FULFILLED: "Despacho parcial",
  FULFILLED: "Despachado",
  CANCELLED: "Cancelado",
};

const shipmentStatusLabels: Record<ShipmentStatus, string> = {
  PENDING: "Pendiente",
  READY: "Listo para despacho",
  SHIPPED: "En camino",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

type StageState = "completed" | "active" | "pending" | "cancelled" | "failed";

interface TimelineStage {
  readonly key: string;
  readonly label: string;
  readonly compactLabel: string;
  readonly state: StageState;
  readonly date: Date | null;
  readonly detail: string;
}

function earliestDate(dates: readonly (Date | null | undefined)[]): Date | null {
  let min: Date | null = null;
  for (const date of dates) {
    if (!date) continue;
    if (!min || date.getTime() < min.getTime()) {
      min = date;
    }
  }
  return min;
}

function latestDate(dates: readonly (Date | null | undefined)[]): Date | null {
  let max: Date | null = null;
  for (const date of dates) {
    if (!date) continue;
    if (!max || date.getTime() > max.getTime()) {
      max = date;
    }
  }
  return max;
}

function extractShipmentCodes(shipment: OrderTimelineShipment): string[] {
  const seen = new Set<string>();
  const codes: string[] = [];
  if (shipment.trackingCode?.trim()) {
    const trimmed = shipment.trackingCode.trim();
    seen.add(trimmed);
    codes.push(trimmed);
  }
  for (const pkg of shipment.packages ?? []) {
    const pkgCode = pkg.trackingCode?.trim();
    if (pkgCode && !seen.has(pkgCode)) {
      seen.add(pkgCode);
      codes.push(pkgCode);
    }
  }
  return codes;
}

const statusEventReasonLabels: Readonly<Record<string, string>> = {
  CHECKOUT_CONFIRMED: "Pedido registrado al finalizar compra",
  B2B_PROPOSAL_ACCEPTED: "Propuesta empresarial B2B aceptada",
  PAYMENT_LEDGER_UPDATED: "Estado financiero actualizado",
  RESERVATION_EXPIRED: "Reserva vencida por falta de pago",
  ORDER_CANCELLED: "Pedido cancelado",
  REFUND_COMPLETED: "Reembolso completado",
  "Carrier or Flex dispatch confirmed": "Despacho confirmado por transportador o entrega propia",
  "Delivery confirmed": "Entrega confirmada en destino",
};

export function formatStatusEventReason(reason: string | null): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) return null;
  const mapped = statusEventReasonLabels[trimmed];
  if (mapped) return mapped;
  return "Actualización operativa";
}

export function computeTimelineData(order: OrderTimelineOrder) {
  const events = order.statusEvents ?? [];
  const shipments = order.shipments ?? [];
  const activeShipments = shipments.filter((shipment) => shipment.status !== "CANCELLED");
  const relevantShipments = activeShipments.length > 0 ? activeShipments : shipments;
  const deliveredShipments = activeShipments.filter((shipment) => shipment.status === "DELIVERED");
  const hasReadyShipment = activeShipments.some((shipment) => shipment.status === "READY");

  const isCancelled = order.orderStatus === "CANCELLED" || order.fulfillmentStatus === "CANCELLED";
  const isRefunded =
    order.paymentStatus === "REFUNDED" || order.paymentStatus === "PARTIALLY_REFUNDED";
  const isPaymentFailed = order.paymentStatus === "FAILED";
  const isPartiallyPaid = order.paymentStatus === "PARTIALLY_PAID";

  const paymentConfirmed =
    order.paymentStatus === "PAID" ||
    order.paymentStatus === "PARTIALLY_REFUNDED" ||
    order.paymentStatus === "REFUNDED";

  const dispatched =
    order.fulfillmentStatus === "FULFILLED" ||
    order.fulfillmentStatus === "PARTIALLY_FULFILLED" ||
    activeShipments.some(
      (shipment) => shipment.status === "SHIPPED" || shipment.status === "DELIVERED",
    );

  const delivered =
    order.orderStatus === "COMPLETED" ||
    (order.fulfillmentStatus === "FULFILLED" &&
      activeShipments.length > 0 &&
      deliveredShipments.length === activeShipments.length);

  const paymentDate = paymentConfirmed
    ? (events.find((event) => event.paymentStatus === "PAID")?.occurredAt ??
      events.find(
        (event) =>
          event.paymentStatus === "PARTIALLY_REFUNDED" || event.paymentStatus === "REFUNDED",
      )?.occurredAt ??
      null)
    : null;

  const dispatchDate =
    earliestDate(activeShipments.map((shipment) => shipment.shippedAt)) ??
    earliestDate(activeShipments.map((shipment) => shipment.readyAt)) ??
    events.find(
      (event) =>
        event.fulfillmentStatus === "FULFILLED" ||
        event.fulfillmentStatus === "PARTIALLY_FULFILLED",
    )?.occurredAt ??
    null;

  const deliveredDate =
    latestDate(deliveredShipments.map((shipment) => shipment.deliveredAt)) ??
    (delivered ? (order.completedAt ?? null) : null);

  const stages: TimelineStage[] = [
    {
      key: "registered",
      label: "Pedido registrado",
      compactLabel: "Registrado",
      state: "completed",
      date: order.createdAt,
      detail: "Orden creada y verificada",
    },
    {
      key: "payment",
      label: "Pago confirmado",
      compactLabel: "Pago",
      state: paymentConfirmed
        ? "completed"
        : isCancelled
          ? "cancelled"
          : isPaymentFailed
            ? "failed"
            : "active",
      date: paymentDate,
      detail: paymentConfirmed
        ? paymentStatusLabels[order.paymentStatus]
        : isPaymentFailed
          ? "Pago rechazado o fallido"
          : isCancelled
            ? "Sin confirmación de pago"
            : isPartiallyPaid
              ? "Pago parcial · saldo pendiente"
              : "Esperando confirmación",
    },
    {
      key: "dispatch",
      label: "Alistamiento y despacho",
      compactLabel: "Despacho",
      state: dispatched
        ? "completed"
        : isCancelled
          ? "cancelled"
          : paymentConfirmed || hasReadyShipment
            ? "active"
            : "pending",
      date: dispatchDate,
      detail: dispatched
        ? fulfillmentStatusLabels[order.fulfillmentStatus]
        : (paymentConfirmed || hasReadyShipment) && !isCancelled
          ? hasReadyShipment
            ? "Listo para entrega al transportador"
            : "En preparación logística"
          : isCancelled
            ? "Despacho cancelado"
            : "Pendiente de pago",
    },
    {
      key: "delivered",
      label: "Entregado",
      compactLabel: "Entregado",
      state: delivered
        ? "completed"
        : isCancelled
          ? "cancelled"
          : dispatched
            ? "active"
            : "pending",
      date: deliveredDate,
      detail: delivered
        ? "Entrega completada"
        : dispatched && !isCancelled
          ? deliveredShipments.length > 0
            ? "Entrega parcial · envíos pendientes en tránsito"
            : "En tránsito hacia destino"
          : isCancelled
            ? "Entrega cancelada"
            : "Por entregar",
    },
  ];

  const completedStages = stages.filter((stage) => stage.state === "completed").length;
  const shipmentEntries = relevantShipments.map((shipment) => ({
    id: shipment.id,
    status: shipment.status,
    carrier: shipment.carrier?.trim() || null,
    codes: extractShipmentCodes(shipment),
    promisedAt: shipment.promisedAt,
    shippedAt: shipment.shippedAt,
    deliveredAt: shipment.deliveredAt,
  }));

  const deliveryPromiseAt =
    order.deliveryPromiseAt ?? earliestDate(activeShipments.map((s) => s.promisedAt));

  return {
    stages,
    completedStages,
    isCancelled,
    isRefunded,
    isPaymentFailed,
    shipmentEntries,
    deliveryPromiseAt,
    events,
  };
}

function StageIcon({ state, index }: { readonly state: StageState; readonly index: number }) {
  if (state === "completed") {
    return <CheckCircle2 className="size-4 text-success-foreground" aria-hidden="true" />;
  }
  if (state === "cancelled") {
    return <XCircle className="size-4 text-destructive-foreground" aria-hidden="true" />;
  }
  if (state === "failed") {
    return <AlertCircle className="size-4 text-destructive-foreground" aria-hidden="true" />;
  }
  if (state === "active") {
    if (index === 2)
      return <PackageOpen className="size-4 text-primary-foreground" aria-hidden="true" />;
    if (index === 3) return <Truck className="size-4 text-primary-foreground" aria-hidden="true" />;
    return <Clock className="size-4 text-primary-foreground" aria-hidden="true" />;
  }
  return <Clock className="size-4 text-muted-foreground" aria-hidden="true" />;
}

export function OrderTimeline({
  order,
  compact = false,
  className,
}: {
  readonly order: OrderTimelineOrder;
  readonly compact?: boolean;
  readonly className?: string;
}) {
  const headingId = useId();
  const {
    stages,
    completedStages,
    isCancelled,
    isRefunded,
    isPaymentFailed,
    shipmentEntries,
    deliveryPromiseAt,
    events,
  } = computeTimelineData(order);

  const carriersWithCodes = shipmentEntries.filter(
    (entry) => entry.carrier !== null || entry.codes.length > 0,
  );

  if (compact) {
    return (
      <div
        data-testid="order-timeline-compact"
        className={cn(
          "space-y-3 rounded-2xl border border-border/80 bg-studio-canvas p-4",
          className,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {isCancelled ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-destructive-foreground">
                <XCircle className="size-3.5" aria-hidden="true" />
                <span>Cancelado</span>
              </span>
            ) : null}
            {isRefunded ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning px-2.5 py-0.5 text-xs font-semibold text-warning-foreground">
                <AlertCircle className="size-3.5" aria-hidden="true" />
                <span>
                  {order.paymentStatus === "PARTIALLY_REFUNDED"
                    ? "Reembolso parcial"
                    : "Reembolsado"}
                </span>
              </span>
            ) : null}
            {!isCancelled && isPaymentFailed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-destructive-foreground">
                <AlertCircle className="size-3.5" aria-hidden="true" />
                <span>Pago fallido</span>
              </span>
            ) : null}
            {!isCancelled && !isRefunded && !isPaymentFailed ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <PackageCheck className="size-3.5 text-primary" aria-hidden="true" />
                <span>
                  Paso {completedStages} de {stages.length}
                </span>
              </span>
            ) : null}
          </div>

          {deliveryPromiseAt && !isCancelled ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              Promesa: {bogotaDateFormatter.format(deliveryPromiseAt)}
            </span>
          ) : null}
        </div>

        <div
          role="progressbar"
          aria-label="Progreso del pedido"
          aria-valuemin={0}
          aria-valuemax={stages.length}
          aria-valuenow={completedStages}
          aria-valuetext={`Paso ${completedStages} de ${stages.length}`}
          className="grid grid-cols-4 gap-1.5"
        >
          {stages.map((stage) => (
            <div
              key={stage.key}
              className={cn(
                "h-1.5 w-full rounded-full transition-colors",
                stage.state === "completed" && "bg-success",
                stage.state === "active" && "bg-primary",
                stage.state === "cancelled" && "bg-destructive/55",
                stage.state === "failed" && "bg-destructive",
                stage.state === "pending" && "bg-border",
              )}
            />
          ))}
        </div>

        <ol aria-label="Etapas del pedido" className="grid grid-cols-4 gap-1.5">
          {stages.map((stage) => (
            <li
              key={stage.key}
              className={cn(
                "min-w-0 truncate text-[11px] leading-tight",
                stage.state === "completed" || stage.state === "active"
                  ? "font-medium text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {stage.compactLabel}
            </li>
          ))}
        </ol>

        {carriersWithCodes.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 pt-2 text-xs text-muted-foreground">
            {carriersWithCodes.map((entry) => (
              <span key={entry.id} className="inline-flex flex-wrap items-center gap-1.5">
                <Truck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                {entry.carrier ? (
                  <span className="font-medium text-foreground">{entry.carrier}</span>
                ) : null}
                {entry.codes.length > 0 ? (
                  <span className="font-mono break-all text-foreground tabular-nums">
                    {entry.codes.join(", ")}
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <section
      data-testid="order-timeline"
      aria-labelledby={headingId}
      className={cn(
        "mnt-store-surface space-y-6 rounded-[24px] border border-border/80 p-5 sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1">
          <h2 id={headingId} className="text-xl font-semibold sm:text-2xl">
            Línea de tiempo y envío
          </h2>
          <p className="text-sm text-muted-foreground">
            Seguimiento verificado en zona horaria América/Bogotá.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {order.fulfillmentMethod ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
              <MapPin className="size-3.5 text-primary" aria-hidden="true" />
              <span>{fulfillmentMethodLabels[order.fulfillmentMethod]}</span>
            </span>
          ) : null}
          {deliveryPromiseAt && !isCancelled ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground tabular-nums">
              <Clock className="size-3.5" aria-hidden="true" />
              <span>Entrega estimada: {bogotaDateFormatter.format(deliveryPromiseAt)}</span>
            </span>
          ) : null}
          {isCancelled ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-3 py-1 text-xs font-semibold text-destructive-foreground">
              <XCircle className="size-3.5" aria-hidden="true" />
              <span>
                Cancelado
                {order.cancelledAt ? ` · ${bogotaDateFormatter.format(order.cancelledAt)}` : ""}
              </span>
            </span>
          ) : null}
          {isRefunded ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-warning px-3 py-1 text-xs font-semibold text-warning-foreground">
              <AlertCircle className="size-3.5" aria-hidden="true" />
              <span>
                {order.paymentStatus === "PARTIALLY_REFUNDED" ? "Reembolso parcial" : "Reembolsado"}
              </span>
            </span>
          ) : null}
        </div>
      </div>

      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stages.map((stage, index) => (
          <li
            key={stage.key}
            className={cn(
              "relative flex flex-col justify-between rounded-xl border p-4",
              stage.state === "completed" && "border-success/40 bg-secondary/40",
              stage.state === "active" && "border-primary/50 bg-accent/40",
              stage.state === "cancelled" && "border-destructive/40 bg-secondary/30",
              stage.state === "failed" && "border-destructive bg-secondary/30",
              stage.state === "pending" && "border-border bg-background",
            )}
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
                  stage.state === "completed" && "bg-success",
                  stage.state === "active" && "bg-primary",
                  (stage.state === "cancelled" || stage.state === "failed") && "bg-destructive",
                  stage.state === "pending" && "border border-border bg-secondary",
                )}
              >
                <StageIcon state={stage.state} index={index} />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-foreground">{stage.label}</p>
                <p className="text-xs text-muted-foreground">{stage.detail}</p>
              </div>
            </div>
            <p className="mt-3 border-t border-border/60 pt-2.5 text-xs text-muted-foreground tabular-nums">
              {stage.date ? bogotaDateTimeFormatter.format(stage.date) : "Pendiente"}
            </p>
          </li>
        ))}
      </ol>

      {shipmentEntries.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            Despachos y guías de rastreo
          </h3>
          <ul className="grid gap-3 md:grid-cols-2">
            {shipmentEntries.map((shipment) => (
              <li
                key={shipment.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/35 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                    <Truck className="size-4 text-primary" aria-hidden="true" />
                    <span>{shipment.carrier ?? "Logística asignada"}</span>
                  </span>
                  <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground">
                    {shipmentStatusLabels[shipment.status]}
                  </span>
                </div>
                {shipment.codes.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Guía(s):{" "}
                    <span className="font-mono font-semibold break-all text-foreground tabular-nums">
                      {shipment.codes.join(" · ")}
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Número de guía pendiente de emisión.
                  </p>
                )}
                <p className="text-xs text-muted-foreground tabular-nums">
                  {shipment.deliveredAt
                    ? `Entregado el ${bogotaDateTimeFormatter.format(shipment.deliveredAt)}`
                    : shipment.shippedAt
                      ? `Despachado el ${bogotaDateTimeFormatter.format(shipment.shippedAt)}`
                      : `Promesa de entrega: ${bogotaDateFormatter.format(shipment.promisedAt)}`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {events.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            Bitácora cronológica de estados
          </h3>
          <ol className="space-y-2 border-l-2 border-border pl-4">
            {events.map((event) => (
              <li key={event.id} className="relative text-sm">
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border border-card bg-primary"
                />
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="font-medium text-foreground">
                    {orderStatusLabels[event.orderStatus]} ·{" "}
                    {paymentStatusLabels[event.paymentStatus]} ·{" "}
                    {fulfillmentStatusLabels[event.fulfillmentStatus]}
                  </p>
                  <time
                    dateTime={event.occurredAt.toISOString()}
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {bogotaDateTimeFormatter.format(event.occurredAt)}
                  </time>
                </div>
                {(() => {
                  const formattedReason = formatStatusEventReason(event.reason);
                  return formattedReason ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{formattedReason}</p>
                  ) : null;
                })()}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
