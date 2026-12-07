"use client";

import { formatCopCents } from "@mundonettech/core";
import type { AdminOrderListItem } from "@mundonettech/db";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  MapPin,
  Package,
  Truck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import {
  fulfillmentMethodLabels,
  fulfillmentStatusLabels,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/lib/admin-presenters";

const dayFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "short",
});
const timeFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  timeStyle: "short",
});
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (map as Record<string, string | undefined>)[value] ?? value;
}

function initialsFromMasked(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/g, "")[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("");
  return (letters || "CL").toUpperCase();
}

const orderColumns: readonly AdminDataTableColumn[] = [
  { key: "orderNumber", header: "Pedido", sortable: true },
  { key: "customer", header: "Cliente", sortable: true, hideOnMobile: true },
  { key: "createdAt", header: "Creado", sortable: true },
  { key: "orderStatus", header: "Comercial", sortable: true },
  { key: "paymentStatus", header: "Pago", sortable: true },
  { key: "fulfillmentStatus", header: "Logística", sortable: true },
  { key: "total", header: "Total", align: "right", sortable: true, mono: true },
  { key: "quickView", header: "Inspección", align: "right", hideOnMobile: true },
];

export function OrdersInteractiveTable({
  orders,
}: {
  readonly orders: readonly AdminOrderListItem[];
}) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? (orders.find((item) => item.id === selectedOrderId) ?? null) : null),
    [orders, selectedOrderId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      orders.map((order) => {
        const orderStatusLabel = labelFor(orderStatusLabels, order.orderStatus);
        const paymentStatusLabel = labelFor(paymentStatusLabels, order.paymentStatus);
        const fulfillmentStatusLabel = labelFor(fulfillmentStatusLabels, order.fulfillmentStatus);
        const createdDate = new Date(order.createdAt);
        const createdTimestamp = createdDate.getTime();
        const formattedDay = dayFormatter.format(createdDate);
        const formattedTime = timeFormatter.format(createdDate);

        return {
          id: order.id,
          testId: `order-row-${order.id}`,
          cells: {
            orderNumber: (
              <div>
                <Link
                  href={`/admin/pedidos/${order.id}`}
                  className="font-mono font-semibold whitespace-nowrap text-primary underline-offset-4 hover-fine:underline"
                >
                  {order.orderNumber}
                </Link>
                <span className="block text-xs font-normal whitespace-nowrap text-muted-foreground">
                  {numberFormatter.format(order.itemCount)}{" "}
                  {order.itemCount === 1 ? "línea" : "líneas"}
                  {order.municipalityName ? ` · ${order.municipalityName}` : ""}
                </span>
              </div>
            ),
            customer: (
              <div>
                <span className="font-medium text-foreground">{order.recipientName}</span>
                <span className="block text-xs text-muted-foreground">{order.email}</span>
              </div>
            ),
            createdAt: (
              <div className="text-xs leading-tight whitespace-nowrap text-muted-foreground tabular-nums">
                <span className="block">{formattedDay}</span>
                <span className="block text-[11px]">{formattedTime}</span>
              </div>
            ),
            orderStatus: (
              <AdminStatusBadge status={order.orderStatus} label={orderStatusLabel} dot />
            ),
            paymentStatus: (
              <AdminStatusBadge status={order.paymentStatus} label={paymentStatusLabel} dot />
            ),
            fulfillmentStatus: (
              <AdminStatusBadge
                status={order.fulfillmentStatus}
                label={fulfillmentStatusLabel}
                dot
              />
            ),
            total: (
              <span className="font-semibold whitespace-nowrap tabular-nums">
                {formatCopCents(order.totalCents)}
              </span>
            ),
            quickView: (
              <button
                type="button"
                onClick={() => setSelectedOrderId(order.id)}
                data-testid={`order-quick-view-${order.id}`}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-border/80 bg-secondary/75 px-2.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] hover-fine:border-primary/60 hover-fine:bg-accent hover-fine:text-accent-foreground"
              >
                <Eye className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Vista rápida</span>
              </button>
            ),
          },
          sortValues: {
            orderNumber: order.orderNumber,
            customer: order.recipientName,
            createdAt: createdTimestamp,
            orderStatus: orderStatusLabel,
            paymentStatus: paymentStatusLabel,
            fulfillmentStatus: fulfillmentStatusLabel,
            total: BigInt(order.totalCents),
          },
          mobileTitle: (
            <Link
              href={`/admin/pedidos/${order.id}`}
              className="font-mono text-primary underline-offset-4 hover:underline"
            >
              {order.orderNumber}
            </Link>
          ),
          mobileSubtitle: `${order.recipientName} · ${order.email} · ${numberFormatter.format(order.itemCount)} ${order.itemCount === 1 ? "línea" : "líneas"}`,
          mobileBadge: <AdminStatusBadge status={order.orderStatus} label={orderStatusLabel} dot />,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedOrderId(order.id)}
                data-testid={`order-quick-view-mobile-${order.id}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-secondary/75 px-3.5 text-xs font-semibold whitespace-nowrap text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 hover-fine:border-primary hover-fine:bg-accent hover-fine:text-accent-foreground"
              >
                <Eye className="size-3.5 text-primary" aria-hidden="true" />
                <span>Vista rápida</span>
              </button>
              <Link
                href={`/admin/pedidos/${order.id}`}
                className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold whitespace-nowrap text-primary underline-offset-4 sm:min-h-9 hover-fine:underline"
              >
                <span>Vista 360°</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ),
        };
      }),
    [orders],
  );

  const selectedMethodLabel = selectedOrder?.fulfillmentMethod
    ? (fulfillmentMethodLabels[
        selectedOrder.fulfillmentMethod as keyof typeof fulfillmentMethodLabels
      ] ?? selectedOrder.fulfillmentMethod)
    : null;

  const isCancelled = selectedOrder?.orderStatus === "CANCELLED";
  const isPaid =
    selectedOrder?.paymentStatus === "PAID" ||
    selectedOrder?.paymentStatus === "PARTIALLY_REFUNDED";
  const isPaymentNegative =
    selectedOrder?.paymentStatus === "FAILED" || selectedOrder?.paymentStatus === "REFUNDED";
  const isFulfilled = selectedOrder?.fulfillmentStatus === "FULFILLED";
  const isFulfillmentCancelled = selectedOrder?.fulfillmentStatus === "CANCELLED";
  const previewItems = selectedOrder?.previewItems ?? [];
  const hiddenItemCount = selectedOrder
    ? Math.max(0, selectedOrder.itemCount - previewItems.length)
    : 0;

  return (
    <>
      <AdminDataTable
        ariaLabel="Tabla de pedidos encontrados"
        caption="Pedidos encontrados, ordenados del más reciente al más antiguo"
        columns={orderColumns}
        rows={rows}
        minWidthClass="min-w-[980px]"
      />

      <AdminSlideOver
        open={selectedOrder !== null}
        onClose={() => setSelectedOrderId(null)}
        testId="order-quick-view-drawer"
        eyebrow="Inspección rápida de orden"
        title={selectedOrder ? <span className="font-mono">{selectedOrder.orderNumber}</span> : ""}
        badge={
          selectedOrder ? (
            <AdminStatusBadge
              status={selectedOrder.orderStatus}
              label={labelFor(orderStatusLabels, selectedOrder.orderStatus)}
              dot
            />
          ) : undefined
        }
        subtitle={
          selectedOrder
            ? `${dateFormatter.format(new Date(selectedOrder.createdAt))}${selectedOrder.municipalityName ? ` · ${selectedOrder.municipalityName}` : ""}`
            : undefined
        }
        closeLabel="Cerrar inspección rápida del pedido"
        footer={
          selectedOrder ? (
            <>
              <Button asChild size="sm" className="flex-1">
                <Link href={`/admin/pedidos/${selectedOrder.id}`}>
                  <span>Abrir vista 360° completa</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedOrderId(null)}
              >
                Cerrar
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedOrder ? (
          <div className="space-y-6">
            {/* Masked Customer Snapshot Card */}
            <div className="flex items-center gap-3.5 rounded-2xl border border-border/75 bg-secondary/50 p-4">
              <span
                aria-hidden="true"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground"
              >
                {initialsFromMasked(selectedOrder.recipientName)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">
                  {selectedOrder.recipientName}
                </p>
                <p className="truncate text-xs text-muted-foreground">{selectedOrder.email}</p>
                {selectedMethodLabel || selectedOrder.municipalityName ? (
                  <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    {selectedMethodLabel ? (
                      <span className="inline-flex items-center gap-1">
                        <Truck className="size-3 text-primary" aria-hidden="true" />
                        <span>{selectedMethodLabel}</span>
                      </span>
                    ) : null}
                    {selectedOrder.municipalityName ? (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3 text-primary" aria-hidden="true" />
                        <span>{selectedOrder.municipalityName}</span>
                      </span>
                    ) : null}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Operational Status Pills */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-border/75 bg-card p-3">
                <p className="text-[11px] font-medium text-muted-foreground">Estado de pago</p>
                <div className="mt-1.5">
                  <AdminStatusBadge
                    status={selectedOrder.paymentStatus}
                    label={labelFor(paymentStatusLabels, selectedOrder.paymentStatus)}
                    dot
                  />
                </div>
              </div>
              <div className="rounded-2xl border border-border/75 bg-card p-3">
                <p className="text-[11px] font-medium text-muted-foreground">Estado logístico</p>
                <div className="mt-1.5">
                  <AdminStatusBadge
                    status={selectedOrder.fulfillmentStatus}
                    label={labelFor(fulfillmentStatusLabels, selectedOrder.fulfillmentStatus)}
                    dot
                  />
                </div>
              </div>
            </div>

            {/* 3-Step Visual Progress Timeline */}
            <section aria-label="Línea de estado del pedido" className="space-y-2.5">
              <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Línea de estado
              </h3>
              <ol className="space-y-3 border-l-2 border-primary/30 pl-4 text-xs">
                <li className="relative">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    {isCancelled ? (
                      <XCircle className="size-3.5 text-destructive" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                    )}
                    <span>
                      Orden {labelFor(orderStatusLabels, selectedOrder.orderStatus).toLowerCase()}
                    </span>
                  </span>
                  <p className="mt-0.5 text-muted-foreground">
                    Registrada el {dateFormatter.format(new Date(selectedOrder.createdAt))}
                  </p>
                </li>
                <li className="relative">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    {isPaid ? (
                      <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                    ) : isPaymentNegative ? (
                      <XCircle className="size-3.5 text-destructive" aria-hidden="true" />
                    ) : (
                      <Clock className="size-3.5 text-warning" aria-hidden="true" />
                    )}
                    <span>
                      Recaudo: {labelFor(paymentStatusLabels, selectedOrder.paymentStatus)}
                    </span>
                  </span>
                  <p className="mt-0.5 text-muted-foreground">
                    {isPaid
                      ? "Pago acreditado en ledger operativo."
                      : selectedOrder.paymentStatus === "REFUNDED"
                        ? "Pago reembolsado en su totalidad."
                        : selectedOrder.paymentStatus === "FAILED"
                          ? "El intento de pago fue rechazado o falló."
                          : "Pendiente de validación o captura definitiva."}
                  </p>
                </li>
                <li className="relative">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    {isFulfilled ? (
                      <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                    ) : isFulfillmentCancelled ? (
                      <XCircle className="size-3.5 text-destructive" aria-hidden="true" />
                    ) : (
                      <Truck className="size-3.5 text-info" aria-hidden="true" />
                    )}
                    <span>
                      Despacho: {labelFor(fulfillmentStatusLabels, selectedOrder.fulfillmentStatus)}
                    </span>
                  </span>
                  <p className="mt-0.5 text-muted-foreground">
                    {isFulfilled
                      ? "Despacho completado y cerrado."
                      : isFulfillmentCancelled
                        ? "Alistamiento y despacho cancelados."
                        : "Gestiona guías, bultos y seriales desde la vista 360°."}
                  </p>
                </li>
              </ol>
            </section>

            {/* Line Items Summary */}
            <section aria-label="Artículos del pedido" className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Artículos ({numberFormatter.format(selectedOrder.itemCount)})
                </h3>
              </div>
              {previewItems.length > 0 ? (
                <ul className="space-y-2">
                  {previewItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-border/75 bg-secondary/40 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-card text-primary">
                          <Package className="size-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{item.title}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {item.sku} · {numberFormatter.format(item.quantity)}{" "}
                            {item.quantity === 1 ? "ud" : "uds"}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono font-semibold text-foreground tabular-nums">
                        {formatCopCents(item.lineTotalCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-2xl border border-dashed border-border bg-secondary/35 p-3 text-xs text-muted-foreground">
                  Abre la vista 360° para inspeccionar el desglose completo de artículos y seriales.
                </p>
              )}
              {hiddenItemCount > 0 ? (
                <p className="text-xs text-muted-foreground">
                  + {numberFormatter.format(hiddenItemCount)}{" "}
                  {hiddenItemCount === 1 ? "línea adicional" : "líneas adicionales"} en la vista
                  360°.
                </p>
              ) : null}
            </section>

            {/* Exact BigInt COP Totals */}
            <dl className="space-y-2 border-t border-border/75 pt-4 text-xs">
              {selectedOrder.subtotalCents ? (
                <div className="flex items-center justify-between text-muted-foreground">
                  <dt>Subtotal</dt>
                  <dd className="font-mono tabular-nums">
                    {formatCopCents(selectedOrder.subtotalCents)}
                  </dd>
                </div>
              ) : null}
              {selectedOrder.discountCents && BigInt(selectedOrder.discountCents) > 0n ? (
                <div className="flex items-center justify-between text-success">
                  <dt>Descuentos</dt>
                  <dd className="font-mono tabular-nums">
                    − {formatCopCents(selectedOrder.discountCents)}
                  </dd>
                </div>
              ) : null}
              {selectedOrder.taxCents && BigInt(selectedOrder.taxCents) > 0n ? (
                <div className="flex items-center justify-between text-muted-foreground">
                  <dt>Impuestos (IVA)</dt>
                  <dd className="font-mono tabular-nums">
                    {formatCopCents(selectedOrder.taxCents)}
                  </dd>
                </div>
              ) : null}
              {selectedOrder.shippingCents ? (
                <div className="flex items-center justify-between text-muted-foreground">
                  <dt>Envío</dt>
                  <dd className="font-mono tabular-nums">
                    {BigInt(selectedOrder.shippingCents) === 0n
                      ? "$0 (Incluido)"
                      : formatCopCents(selectedOrder.shippingCents)}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-sm font-bold text-foreground">
                <dt>Total COP</dt>
                <dd className="font-mono text-base tabular-nums">
                  {formatCopCents(selectedOrder.totalCents)}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
