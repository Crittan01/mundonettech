import { formatCopCents, maskEmail, maskName, maskPhone } from "@mundonettech/core";
import Link from "next/link";

import {
  DeliverShipmentForm,
  DispatchShipmentForm,
  LabelOperationForm,
  PackShipmentForm,
  StartPickingForm,
} from "@/components/admin/logistics-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  orderFulfillmentStatusLabels,
  paymentStatusLabels,
  shipmentStatusLabels,
} from "@/lib/admin-presenters";

import {
  allowedFulfillmentStates,
  allowedProviders,
  logisticsHref,
  logisticsProviderLabels,
  packageOperationalLabels,
  shipmentKindLabels,
  type LogisticsSerialUnit,
  type LogisticsShipmentRecord,
} from "./logistics-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function ShipmentsQueuePanel({
  shipments,
  serialUnits,
  total,
  page,
  totalPages,
  q,
  estado,
  proveedor,
  canWrite,
  canReadOrders,
}: {
  readonly shipments: readonly LogisticsShipmentRecord[];
  readonly serialUnits: readonly LogisticsSerialUnit[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
  readonly q: string;
  readonly estado: string;
  readonly proveedor: string;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
}) {
  const hasFilters = Boolean(q || estado || proveedor);

  return (
    <div className="min-w-0 space-y-6">
      <AdminFilterBar
        action="/admin/logistica"
        formKey={`${q}|${estado}|${proveedor}`}
        clearHref={hasFilters ? "/admin/logistica?tab=despachos" : undefined}
        clearLabel="Limpiar"
      >
        <input type="hidden" name="tab" value="despachos" />
        <label htmlFor="logistics-q" className="sr-only">
          Buscar por pedido o guía
        </label>
        <Input
          id="logistics-q"
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder="Número de pedido o guía"
          className="w-full min-w-0 basis-full sm:w-auto sm:min-w-56 sm:flex-1 sm:basis-auto"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por etapa logística"
          fullWidth={false}
        >
          <option value="">Activos (no entregados)</option>
          {allowedFulfillmentStates.map((st) => (
            <option key={st} value={st}>
              {orderFulfillmentStatusLabels[st]}
            </option>
          ))}
        </Select>
        <Select
          name="proveedor"
          defaultValue={proveedor}
          aria-label="Filtrar por proveedor"
          fullWidth={false}
        >
          <option value="">Todos los proveedores</option>
          {allowedProviders.map((prov) => (
            <option key={prov} value={prov}>
              {logisticsProviderLabels[prov]}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      <AdminCard
        id="cola-logistica"
        headingId="fulfillment-queue"
        title="Cola de alistamiento y despacho"
        badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
      >
        <div className="space-y-4">
          {shipments.length === 0 ? (
            <AdminEmptyState
              title="Sin envíos en esta vista"
              description={
                hasFilters
                  ? "No hay envíos que coincidan con estos filtros."
                  : "No hay envíos pendientes de operación."
              }
            />
          ) : (
            <ul className="space-y-4">
              {shipments.map((shipment) => {
                const providerLabel = shipment.fulfillment?.provider
                  ? logisticsProviderLabels[shipment.fulfillment.provider]
                  : null;
                const shipmentStageStatus = shipment.fulfillment?.status ?? shipment.status;
                const shipmentStageLabel = shipment.fulfillment
                  ? (orderFulfillmentStatusLabels[shipment.fulfillment.status] ??
                    shipment.fulfillment.status)
                  : (shipmentStatusLabels[shipment.status] ?? shipment.status);
                const codRiskBlocked =
                  ["UNPAID", "PARTIALLY_PAID"].includes(shipment.order.paymentStatus) &&
                  ["PENDING_REVIEW", "REJECTED"].includes(shipment.order.codRiskStatus ?? "");
                const canOperate = canWrite && !codRiskBlocked;
                return (
                  <li
                    key={shipment.id}
                    className="min-w-0 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold break-words text-foreground">
                            {canReadOrders ? (
                              <Link
                                href={`/admin/pedidos/${shipment.order.id}`}
                                className="text-primary underline-offset-4 hover:underline"
                              >
                                {shipment.order.orderNumber}
                              </Link>
                            ) : (
                              shipment.order.orderNumber
                            )}{" "}
                            ·{" "}
                            {shipment.localDeliveryZone?.code ??
                              providerLabel ??
                              shipmentKindLabels[shipment.kind] ??
                              shipment.kind}
                          </h3>
                          <AdminStatusBadge
                            status={shipmentStageStatus}
                            label={shipmentStageLabel}
                            dot
                          />
                          <AdminStatusBadge
                            status={shipment.order.paymentStatus}
                            label={
                              paymentStatusLabels[shipment.order.paymentStatus] ??
                              shipment.order.paymentStatus
                            }
                          />
                        </div>
                        <p className="text-sm break-all text-muted-foreground">
                          {shipment.order.emailSnapshot
                            ? maskEmail(shipment.order.emailSnapshot)
                            : "Sin correo"}
                        </p>
                      </div>
                      <p className="font-mono font-semibold tabular-nums">
                        {formatCopCents(shipment.shippingCents)}
                      </p>
                    </div>
                    <p className="mt-2 text-sm break-words text-muted-foreground">
                      {shipment.items
                        .map((item) => `${item.quantity} × ${item.orderItem.titleSnapshot}`)
                        .join(" · ")}
                    </p>
                    {shipment.localDriverName ? (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Conductor: {maskName(shipment.localDriverName)}
                        {shipment.localDriverPhoneE164
                          ? ` · ${maskPhone(shipment.localDriverPhoneE164)}`
                          : ""}
                      </p>
                    ) : null}
                    {codRiskBlocked ? (
                      <p
                        role="status"
                        className="mt-3 rounded-lg border border-warning bg-warning/10 p-3 text-sm"
                      >
                        {shipment.order.codRiskStatus === "PENDING_REVIEW"
                          ? "Revisión de riesgo COD pendiente. Aprueba el riesgo desde el detalle del pedido antes de alistar o generar guías."
                          : "El pago contraentrega no tiene una evaluación de riesgo aprobada. Revisa el detalle del pedido."}
                      </p>
                    ) : null}
                    {canOperate &&
                    (!shipment.fulfillment || shipment.fulfillment.status === "PENDING") ? (
                      <StartPickingForm shipmentId={shipment.id} />
                    ) : null}
                    {canOperate && shipment.fulfillment?.status === "PICKING" ? (
                      <PackShipmentForm
                        shipmentId={shipment.id}
                        items={shipment.items.map((item) => ({
                          id: item.id,
                          title: item.orderItem.titleSnapshot,
                          quantity: item.quantity,
                        }))}
                      />
                    ) : null}
                    {shipment.packages.length ? (
                      <ul className="mt-4 space-y-3 border-t border-border pt-4">
                        {shipment.packages.map((record) => (
                          <li
                            key={record.id}
                            className="min-w-0 rounded-xl border border-border bg-card p-3.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="break-words tabular-nums">
                                Bulto {record.packageNumber} ·{" "}
                                {numberFormatter.format(record.weightGrams)} g ·{" "}
                                {formatCopCents(record.declaredValueCents)}
                              </span>
                              <AdminStatusBadge
                                status={record.status}
                                label={packageOperationalLabels[record.status] ?? record.status}
                                dot
                              />
                            </div>
                            <p className="mt-1 font-mono text-xs wrap-break-word text-muted-foreground">
                              {record.trackingCode ?? "Sin guía"}
                              {record.lastError ? (
                                <span className="break-all text-destructive">
                                  {" "}
                                  · {record.lastError}
                                </span>
                              ) : null}
                            </p>
                            {record.labelUrl ? (
                              <a
                                href={record.labelUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-block text-sm font-medium text-primary underline underline-offset-4"
                              >
                                Abrir rótulo
                              </a>
                            ) : null}
                            {canOperate &&
                            record.status === "SEALED" &&
                            shipment.fulfillment?.provider === "AVEONLINE" ? (
                              <LabelOperationForm packageId={record.id} />
                            ) : null}
                            {canOperate && record.status === "RECONCILING" ? (
                              <LabelOperationForm packageId={record.id} reconcile />
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {canOperate && shipment.fulfillment?.status === "LABELLED" ? (
                      <DispatchShipmentForm
                        shipmentId={shipment.id}
                        flex={shipment.fulfillment.provider === "FLEX"}
                        items={shipment.items.map((item) => ({
                          variantId: item.orderItem.variantId,
                          title: item.orderItem.titleSnapshot,
                          quantity: item.quantity,
                          trackSerial: item.orderItem.variant.product.trackSerial,
                        }))}
                        serialUnits={serialUnits.filter(
                          (unit) =>
                            unit.orderId === shipment.order.id &&
                            unit.locationId === shipment.originLocationId &&
                            (unit.shipmentId === null || unit.shipmentId === shipment.id),
                        )}
                      />
                    ) : null}
                    {canOperate && shipment.fulfillment?.status === "SHIPPED" ? (
                      <DeliverShipmentForm shipmentId={shipment.id} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {total > 0 ? (
            <nav
              aria-label="Paginación logística"
              className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="text-sm text-muted-foreground tabular-nums">
                Página {page} de {totalPages} · {total} {total === 1 ? "envío" : "envíos"}
              </span>
              <div className="flex flex-wrap gap-2">
                {page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={logisticsHref(q, estado, proveedor, page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                {page < totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={logisticsHref(q, estado, proveedor, page + 1)}>Siguiente</Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>
    </div>
  );
}
