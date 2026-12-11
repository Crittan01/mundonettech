import { randomUUID } from "node:crypto";

import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { AdminOrderService } from "@mundonettech/db";
import { CreditCard, Receipt, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { DeliverShipmentForm } from "@/components/admin/logistics-operations-forms";
import {
  OrderCompensationForm as CompensationForm,
  OrderDispatchShipmentForm as DispatchShipmentForm,
  RefundTransitionForm,
  RequestRefundForm,
} from "@/components/admin/order-operations-forms";
import {
  BankTransferConfirmationForm,
  CodRiskReviewForm,
  RefundExecutionForm,
  VoidPaymentForm,
} from "@/components/admin/payment-operations-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminStatusBadge,
  resolveAdminStatusTone,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminLinkTabItem,
} from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import {
  formatOrderEventReason,
  fulfillmentMethodLabels,
  fulfillmentStatusLabels,
  orderFulfillmentStatusLabels,
  orderStatusLabels,
  paymentAttemptStatusLabels,
  paymentProviderLabels,
  paymentStatusLabels,
  paymentTransactionKindLabels,
  paymentTransactionStatusLabels,
  refundReasonLabels,
  refundStatusLabels,
  serializedUnitStatusLabels,
  shipmentPackageStatusLabels,
  shipmentStatusLabels,
  shippingProviderLabels,
  taxRuleLabels,
} from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Vista 360° del pedido" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const extraPackageStatusLabels: Record<string, string> = {
  RECONCILING: "Requiere conciliación",
  RECONCILE_REQUIRED: "Requiere conciliación",
  SHIPPED: "Despachado",
  DELIVERED: "Entregado",
};

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (
    (map as Record<string, string | undefined>)[value] ??
    (value === "PROCESSING" ? "En proceso" : value)
  );
}

function formatPackageStatus(status: string): string {
  return (
    (shipmentPackageStatusLabels as Record<string, string | undefined>)[status] ??
    extraPackageStatusLabels[status] ??
    status
  );
}

export default async function OrderDetailPage({ params }: PageProps<"/admin/pedidos/[id]">) {
  const [{ id }, session] = await Promise.all([params, requireAdminPage("orders:read")]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const order = await new AdminOrderService(getDatabase(), session.profile.id).detail(id);
  if (!order) notFound();
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const canReadPayments = hasAdminPermission(session.profile.role, "payments:read");
  const canReadFulfillment = hasAdminPermission(session.profile.role, "fulfillment:read");
  const canReadInvoices = hasAdminPermission(session.profile.role, "invoices:read");
  const canReadPostSale = hasAdminPermission(session.profile.role, "postsale:read");
  const canDispatch = hasAdminPermission(session.profile.role, "fulfillment:write");
  const canRefund = canReadPayments && hasAdminPermission(session.profile.role, "payments:write");
  const refundable =
    ["PARTIALLY_PAID", "PAID", "PARTIALLY_REFUNDED"].includes(order.paymentStatus) &&
    !["PENDING", "CANCELLED"].includes(order.orderStatus);
  const hasRemainingItems = order.items.some((item) => item.refundedQuantity < item.quantity);
  const encodedOrderNumber = encodeURIComponent(order.orderNumber);

  const orderStatusLabel = labelFor(orderStatusLabels, order.orderStatus);
  const paymentStatusLabel = labelFor(paymentStatusLabels, order.paymentStatus);
  const fulfillmentStatusLabel = labelFor(fulfillmentStatusLabels, order.fulfillmentStatus);

  const itemColumns: AdminDataTableColumn[] = [
    { key: "product", header: "Producto", sortable: true },
    { key: "quantity", header: "Cantidad", align: "right", sortable: true, mono: true },
    { key: "unitPrice", header: "Precio", align: "right", sortable: true, mono: true },
    { key: "discount", header: "Descuento", align: "right", sortable: true, mono: true },
    { key: "tax", header: "IVA", align: "right", sortable: true, mono: true },
    ...(canReadFinance
      ? [
          {
            key: "wac",
            header: "WAC unitario",
            align: "right" as const,
            sortable: true,
            mono: true,
          },
        ]
      : []),
    { key: "lineTotal", header: "Total", align: "right", sortable: true, mono: true },
  ];

  const itemRows: AdminDataTableRow[] = order.items.map((item) => ({
    id: item.id,
    cells: {
      product: (
        <div>
          <p className="font-semibold text-foreground">{item.title}</p>
          <span className="block font-mono text-xs text-muted-foreground">{item.sku}</span>
          <span className="mt-1 block text-xs text-muted-foreground">
            {item.trackSerial ? "Requiere Serial/IMEI" : "Sin serial"} · Reembolsadas{" "}
            {item.refundedQuantity}
          </span>
          {item.taxes.map((tax) => (
            <span
              key={`${tax.code}-${tax.rule}`}
              className="block text-xs text-muted-foreground tabular-nums"
            >
              {tax.code.replace(/^IVA_(\d+)$/, "IVA $1 %").replaceAll("_", " ")} ·{" "}
              {taxRuleLabels[tax.rule] ?? tax.rule} · {formatPercentageBps(BigInt(tax.rateBps))}
            </span>
          ))}
        </div>
      ),
      quantity: item.quantity,
      unitPrice: formatCopCents(item.unitPriceCents),
      discount: formatCopCents(item.discountCents),
      tax: formatCopCents(item.taxCents),
      ...(canReadFinance
        ? {
            wac:
              canReadFinance && item.unitCostWacCents !== undefined
                ? formatCopCents(item.unitCostWacCents)
                : "—",
          }
        : {}),
      lineTotal: <span className="font-semibold">{formatCopCents(item.lineTotalCents)}</span>,
    },
    sortValues: {
      product: item.title,
      quantity: item.quantity,
      unitPrice: BigInt(item.unitPriceCents),
      discount: BigInt(item.discountCents),
      tax: BigInt(item.taxCents),
      ...(canReadFinance && item.unitCostWacCents !== undefined
        ? { wac: BigInt(item.unitCostWacCents) }
        : {}),
      lineTotal: BigInt(item.lineTotalCents),
    },
    mobileTitle: item.title,
    mobileSubtitle: `${item.sku} · ${item.trackSerial ? "Requiere Serial/IMEI" : "Sin serial"} · Reembolsadas ${item.refundedQuantity}`,
  }));

  const serialColumns: readonly AdminDataTableColumn[] = [
    { key: "serial", header: "Serial", sortable: true, mono: true },
    { key: "imei", header: "IMEI", mono: true },
    { key: "status", header: "Estado", sortable: true },
    { key: "shipment", header: "Envío", mono: true },
  ];

  const serialRows: AdminDataTableRow[] = order.serialUnits.map((unit) => {
    const unitStatusLabel = labelFor(serializedUnitStatusLabels, unit.status);
    return {
      id: unit.id,
      cells: {
        serial: unit.serial,
        imei: unit.imei ?? "No aplica",
        status: <AdminStatusBadge status={unit.status} label={unitStatusLabel} dot />,
        shipment: <span className="text-xs">{unit.shipmentId ?? "Pendiente de asignación"}</span>,
      },
      sortValues: {
        serial: unit.serial,
        status: unitStatusLabel,
      },
      mobileTitle: <span className="font-mono">{unit.serial}</span>,
      mobileSubtitle: unit.imei ? `IMEI ${unit.imei}` : "Sin IMEI",
      mobileBadge: <AdminStatusBadge status={unit.status} label={unitStatusLabel} dot />,
    };
  });

  const sectionTabs: AdminLinkTabItem[] = [
    {
      href: "#lineas",
      label: canReadFinance ? "Líneas y WAC" : "Líneas",
      badge: order.items.length,
    },
    {
      href: "#envios",
      label: "Envíos",
      badge: order.shipments.length,
    },
    {
      href: "#seriales",
      label: "Seriales",
      badge: order.serialUnits.length,
    },
    ...(canReadPayments && order.payments !== undefined
      ? [
          {
            href: "#pagos",
            label: "Pagos",
            badge: order.payments.length,
          },
        ]
      : []),
    ...(canReadPayments && order.refunds !== undefined
      ? [
          {
            href: "#reembolsos",
            label: "Reembolsos",
            badge: order.refunds.length,
          },
        ]
      : []),
    {
      href: "#linea-tiempo",
      label: "Línea de tiempo",
      badge: order.timeline.length,
    },
  ];

  const hasRelatedLinks =
    canReadFulfillment || canReadPayments || canReadInvoices || canReadPostSale;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Vista 360° del pedido"
        backHref="/admin/pedidos"
        backLabel="Volver a pedidos"
        title={order.orderNumber}
        badge={
          <>
            <AdminStatusBadge status={order.orderStatus} label={orderStatusLabel} dot />
            <AdminStatusBadge status={order.paymentStatus} label={paymentStatusLabel} dot />
            <AdminStatusBadge status={order.fulfillmentStatus} label={fulfillmentStatusLabel} dot />
          </>
        }
        description={`Vista 360° creada el ${dateFormatter.format(new Date(order.createdAt)).replace(/\.+$/, "")}. Los datos personales, bancarios y de contacto permanecen enmascarados.`}
        links={
          hasRelatedLinks ? (
            <>
              {canReadFulfillment ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/logistica?tab=despachos&q=${encodedOrderNumber}`}>
                    Operación logística
                  </Link>
                </Button>
              ) : null}
              {canReadPayments ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/pagos?q=${encodedOrderNumber}`}>Operación de pagos</Link>
                </Button>
              ) : null}
              {canReadInvoices ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/facturacion?q=${encodedOrderNumber}`}>Facturación DIAN</Link>
                </Button>
              ) : null}
              {canReadPostSale ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/retractos?q=${encodedOrderNumber}`}>Retractos y cambios</Link>
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />

      {canDispatch || canRefund ? <CmsStepUp session={session} /> : null}

      <AdminLinkTabs ariaLabel="Secciones de la vista 360° del pedido" items={sectionTabs} sticky />

      <section aria-label="Estado y totales" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="Total"
          value={formatCopCents(order.totalCents)}
          hint={`${order.items.length} ${order.items.length === 1 ? "línea" : "líneas"}`}
          icon={<Receipt className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Estado comercial"
          value={orderStatusLabel}
          tone={resolveAdminStatusTone(order.orderStatus)}
          icon={<ShoppingBag className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Estado de pago"
          value={paymentStatusLabel}
          tone={resolveAdminStatusTone(order.paymentStatus)}
          icon={<CreditCard className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Estado logístico"
          value={fulfillmentStatusLabel}
          tone={resolveAdminStatusTone(order.fulfillmentStatus)}
          icon={<Truck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <AdminCard id="cliente" headingId="order-customer" title="Cliente y destino">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries({
            "Persona que recibe": order.contact.recipientName,
            Correo: order.contact.email,
            Teléfono: order.contact.phone,
            Documento: order.contact.document,
            Dirección: order.contact.address,
            "Método de entrega": order.fulfillmentMethod
              ? labelFor(fulfillmentMethodLabels, order.fulfillmentMethod)
              : "No disponible",
            ...(order.shippingCarrierName ? { Transportadora: order.shippingCarrierName } : {}),
          }).map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-1">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="font-medium break-words text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </AdminCard>

      {order.codRisk ? (
        <AdminCard
          id="riesgo-cod"
          headingId="order-cod-risk"
          title="Riesgo de pago contraentrega"
          badge={
            <AdminStatusBadge
              status={order.codRisk.status}
              label={
                order.codRisk.status === "APPROVED"
                  ? "Aprobado"
                  : order.codRisk.status === "PENDING_REVIEW"
                    ? "Revisión pendiente"
                    : "Rechazado"
              }
              tone={resolveAdminStatusTone(order.codRisk.status)}
            />
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {order.codRisk.reason === "HIGH_VALUE"
                ? "El importe supera el umbral automático para el historial de esta identidad."
                : order.codRisk.reason === "NEGATIVE_HISTORY"
                  ? "La identidad tiene antecedentes COD que exigen revisión."
                  : order.codRisk.reason === "LEGACY"
                    ? "Evaluación de continuidad para un pedido anterior a este control."
                    : "La evaluación automática no encontró señales que impidan continuar."}
            </p>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Abiertas al evaluar</dt>
                <dd className="font-semibold tabular-nums">{order.codRisk.openOrderCount}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Entregas reconciliadas</dt>
                <dd className="font-semibold tabular-nums">{order.codRisk.successfulOrderCount}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Antecedentes negativos</dt>
                <dd className="font-semibold tabular-nums">{order.codRisk.negativeOrderCount}</dd>
              </div>
            </dl>
            {order.codRisk.status === "PENDING_REVIEW" && canRefund ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <CodRiskReviewForm
                  orderId={order.id}
                  operationId={randomUUID()}
                  decision="APPROVED"
                />
                <CodRiskReviewForm
                  orderId={order.id}
                  operationId={randomUUID()}
                  decision="REJECTED"
                />
              </div>
            ) : null}
          </div>
        </AdminCard>
      ) : null}

      <AdminCard
        id="lineas"
        headingId="order-items"
        title={canReadFinance ? "Líneas, impuestos y WAC" : "Líneas e impuestos"}
        badge={<AdminStatusBadge label={order.items.length} tone="neutral" />}
      >
        <div className="space-y-4">
          <AdminDataTable
            ariaLabel="Tabla de líneas e impuestos del pedido"
            caption="Instantáneas de las líneas del pedido y cantidades reembolsadas"
            columns={itemColumns}
            rows={itemRows}
            minWidthClass="min-w-[920px]"
          />
          <dl className="grid gap-3 rounded-xl border border-border bg-secondary/40 p-4 text-sm sm:grid-cols-4">
            {[
              ["Subtotal", order.subtotalCents],
              ["Descuentos", order.discountCents],
              ["Impuestos", order.taxCents],
              ["Flete", order.shippingCents],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-mono font-semibold tabular-nums">
                  {formatCopCents(value as string)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </AdminCard>

      <AdminCard
        id="envios"
        headingId="order-shipments"
        title="Envíos y asignación Serial/IMEI"
        badge={<AdminStatusBadge label={order.shipments.length} tone="neutral" />}
      >
        {order.shipments.length === 0 ? (
          <AdminEmptyState title="Sin envíos" description="No hay envíos asociados al pedido." />
        ) : (
          <ul className="space-y-4">
            {order.shipments.map((shipment) => {
              const serialUnits = order.serialUnits.filter(
                (unit) =>
                  unit.status === "SOLD" &&
                  unit.locationId === shipment.originLocationId &&
                  (unit.shipmentId === null || unit.shipmentId === shipment.id),
              );
              const shipmentStatusLabel = labelFor(shipmentStatusLabels, shipment.status);
              const fulfillmentStageLabel = shipment.fulfillmentStatus
                ? labelFor(orderFulfillmentStatusLabels, shipment.fulfillmentStatus)
                : "Sin alistamiento";

              return (
                <li
                  key={shipment.id}
                  className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-foreground">
                          {shipment.provider
                            ? labelFor(shippingProviderLabels, shipment.provider)
                            : "Envío"}
                        </h3>
                        <AdminStatusBadge
                          status={shipment.status}
                          label={shipmentStatusLabel}
                          dot
                        />
                        <AdminStatusBadge
                          status={shipment.fulfillmentStatus ?? "PENDING"}
                          label={fulfillmentStageLabel}
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Promesa {dateFormatter.format(new Date(shipment.promisedAt))}
                      </p>
                    </div>
                    <p className="font-mono text-sm break-all text-muted-foreground">
                      {shipment.trackingCode ?? "Sin guía"}
                    </p>
                  </div>
                  <ul className="space-y-1 text-sm text-foreground">
                    {shipment.items.map((item) => (
                      <li key={item.id}>
                        {item.quantity} × {item.title}
                        {item.trackSerial ? " · Serializado" : ""}
                      </li>
                    ))}
                  </ul>
                  {shipment.packages.length ? (
                    <ul className="flex flex-wrap gap-2 text-xs">
                      {shipment.packages.map((record) => (
                        <li
                          key={record.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-muted-foreground"
                        >
                          <span className="font-medium text-foreground">
                            Bulto {record.packageNumber}:
                          </span>
                          <AdminStatusBadge
                            status={record.status}
                            label={formatPackageStatus(record.status)}
                          />
                          {record.trackingCode ? (
                            <span className="font-mono break-all">{record.trackingCode}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {canDispatch && shipment.fulfillmentStatus === "LABELLED" ? (
                    <DispatchShipmentForm
                      shipmentId={shipment.id}
                      flex={shipment.provider === "FLEX"}
                      items={shipment.items}
                      serialUnits={serialUnits}
                    />
                  ) : null}
                  {canDispatch && shipment.fulfillmentStatus === "SHIPPED" ? (
                    <div className="border-t border-border pt-3">
                      <DeliverShipmentForm shipmentId={shipment.id} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </AdminCard>

      <AdminCard
        id="seriales"
        headingId="order-serials"
        title="Unidades serializadas del pedido"
        badge={<AdminStatusBadge label={order.serialUnits.length} tone="neutral" />}
      >
        {order.serialUnits.length === 0 ? (
          <AdminEmptyState
            title="Sin unidades serializadas"
            description="El pedido no tiene unidades serializadas asociadas."
          />
        ) : (
          <AdminDataTable
            ariaLabel="Tabla de unidades serializadas del pedido"
            caption="Serial, IMEI, estado y envío de cada unidad vendida"
            columns={serialColumns}
            rows={serialRows}
            minWidthClass="min-w-[680px]"
          />
        )}
      </AdminCard>

      {canReadPayments && order.payments !== undefined ? (
        <AdminCard
          id="pagos"
          headingId="order-payments"
          title="Libro de pagos"
          badge={<AdminStatusBadge label={order.payments.length} tone="neutral" />}
        >
          {order.payments.length === 0 ? (
            <AdminEmptyState
              title="Sin pagos registrados"
              description="No hay intentos de pago registrados."
            />
          ) : (
            <ul className="space-y-3">
              {order.payments.map((attempt) => {
                const canVoidAttempt =
                  canRefund &&
                  attempt.status === "SUCCEEDED" &&
                  attempt.provider !== "STORE_CREDIT" &&
                  !attempt.transactions.some(
                    (tx) =>
                      (tx.kind === "REFUND" && tx.status !== "CANCELLED") ||
                      (tx.kind === "VOID" &&
                        ["PENDING", "PROCESSING", "SUCCEEDED"].includes(tx.status)),
                  );
                const attemptStatusLabel = labelFor(paymentAttemptStatusLabels, attempt.status);
                return (
                  <li
                    key={attempt.id}
                    className="space-y-2.5 rounded-xl border border-border bg-secondary/25 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-foreground">
                            {labelFor(paymentProviderLabels, attempt.provider)}
                          </h3>
                          <AdminStatusBadge
                            status={attempt.status}
                            label={attemptStatusLabel}
                            dot
                          />
                        </div>
                        <p className="text-sm text-muted-foreground">
                          <span className="font-mono break-all">{attempt.reference}</span> ·{" "}
                          {dateFormatter.format(new Date(attempt.createdAt))}
                        </p>
                      </div>
                      <p className="font-mono font-semibold tabular-nums">
                        {formatCopCents(attempt.amountCents)}
                      </p>
                    </div>
                    {attempt.transactions.length ? (
                      <ul className="space-y-1.5 border-t border-border/75 pt-2.5 text-sm">
                        {attempt.transactions.map((transaction) => (
                          <li
                            key={transaction.id}
                            className="flex flex-wrap items-center gap-2 text-muted-foreground"
                          >
                            <span className="font-medium text-foreground">
                              {labelFor(paymentTransactionKindLabels, transaction.kind)}
                            </span>
                            <AdminStatusBadge
                              status={transaction.status}
                              label={labelFor(paymentTransactionStatusLabels, transaction.status)}
                            />
                            <span className="font-mono tabular-nums">
                              {formatCopCents(transaction.amountCents)}
                            </span>
                            <span className="font-mono text-xs break-all">
                              {transaction.externalId ?? "Sin ID externo"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {canRefund &&
                    attempt.provider === "BANK_TRANSFER" &&
                    ["PENDING", "PROCESSING", "REQUIRES_ACTION"].includes(attempt.status) ? (
                      <BankTransferConfirmationForm paymentAttemptId={attempt.id} />
                    ) : null}
                    {canVoidAttempt ? <VoidPaymentForm paymentAttemptId={attempt.id} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </AdminCard>
      ) : null}

      {canReadPayments && order.refunds !== undefined ? (
        <AdminCard
          id="reembolsos"
          headingId="order-refunds"
          title="Reembolsos"
          badge={<AdminStatusBadge label={order.refunds.length} tone="neutral" />}
        >
          <div className="space-y-4">
            {order.refunds.length === 0 ? (
              <AdminEmptyState
                title="Sin reembolsos"
                description="No hay reembolsos solicitados para este pedido."
              />
            ) : (
              <ul className="space-y-4">
                {order.refunds.map((refund) => (
                  <li
                    key={refund.id}
                    className="space-y-2.5 rounded-xl border border-border bg-secondary/25 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-foreground">
                            {labelFor(refundReasonLabels, refund.reason)}
                          </h3>
                          <AdminStatusBadge
                            status={refund.status}
                            label={labelFor(refundStatusLabels, refund.status)}
                            dot
                          />
                        </div>
                        <p className="text-sm text-muted-foreground tabular-nums">
                          {refund.items
                            .map(
                              (item) =>
                                `${item.quantity} ${item.quantity === 1 ? "unidad" : "unidades"}`,
                            )
                            .join(" · ")}{" "}
                          · {dateFormatter.format(new Date(refund.createdAt))}
                        </p>
                      </div>
                      <p className="font-mono font-semibold tabular-nums">
                        {formatCopCents(refund.totalCents)}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Subtotal {formatCopCents(refund.subtotalCents)} · IVA{" "}
                      {formatCopCents(refund.taxCents)} · Flete{" "}
                      {formatCopCents(refund.shippingCents)}
                    </p>
                    {refund.note ? (
                      <p className="text-sm break-words text-foreground">{refund.note}</p>
                    ) : null}
                    {canRefund && ["REQUESTED", "APPROVED", "FAILED"].includes(refund.status) ? (
                      <RefundExecutionForm
                        refundId={refund.id}
                        requiresApproval={refund.status === "REQUESTED"}
                      />
                    ) : null}
                    {canRefund
                      ? refund.transactions
                          .filter(
                            (transaction) =>
                              ["PENDING", "PROCESSING"].includes(transaction.status) &&
                              transaction.provider !== "STORE_CREDIT",
                          )
                          .map((transaction) => (
                            <CompensationForm key={transaction.id} transactionId={transaction.id} />
                          ))
                      : null}
                    {canRefund && !refund.hasPostSaleLink && refund.status === "REQUESTED" ? (
                      <div className="grid gap-3 pt-1 sm:grid-cols-2">
                        <RefundTransitionForm
                          orderId={order.id}
                          refundId={refund.id}
                          transition="reject"
                        />
                        <RefundTransitionForm
                          orderId={order.id}
                          refundId={refund.id}
                          transition="cancel"
                        />
                      </div>
                    ) : null}
                    {canRefund &&
                    !refund.hasPostSaleLink &&
                    ["APPROVED", "FAILED"].includes(refund.status) ? (
                      <div className="pt-1">
                        <RefundTransitionForm
                          orderId={order.id}
                          refundId={refund.id}
                          transition="cancel"
                        />
                      </div>
                    ) : null}
                    {refund.hasPostSaleLink &&
                    ["REQUESTED", "APPROVED", "FAILED"].includes(refund.status) ? (
                      <p className="text-xs text-muted-foreground">
                        Reembolso vinculado a posventa: gestiona su cancelación desde{" "}
                        <Link
                          href={`/admin/retractos?q=${encodedOrderNumber}`}
                          className="underline"
                        >
                          Retractos y cambios
                        </Link>{" "}
                        o{" "}
                        <Link
                          href={`/admin/garantias?q=${encodedOrderNumber}`}
                          className="underline"
                        >
                          Garantías por serial
                        </Link>
                        .
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canRefund && refundable && hasRemainingItems ? (
              <RequestRefundForm
                key={order.refunds.length}
                orderId={order.id}
                idempotencyKey={`admin-refund:${randomUUID()}`}
                items={order.items.map(({ id, title, quantity, refundedQuantity }) => ({
                  id,
                  title,
                  quantity,
                  refundedQuantity,
                }))}
              />
            ) : null}
          </div>
        </AdminCard>
      ) : null}

      <AdminCard
        id="linea-tiempo"
        headingId="order-timeline"
        title="Línea de tiempo"
        badge={<AdminStatusBadge label={order.timeline.length} tone="neutral" />}
      >
        {order.timeline.length === 0 ? (
          <AdminEmptyState title="Sin eventos" description="No hay eventos de estado." />
        ) : (
          <ol className="space-y-3">
            {order.timeline.map((event) => (
              <li
                key={event.id}
                className="space-y-2 rounded-xl border border-border bg-secondary/25 p-4 text-sm"
              >
                <time className="block text-xs text-muted-foreground" dateTime={event.occurredAt}>
                  {dateFormatter.format(new Date(event.occurredAt))}
                </time>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminStatusBadge
                    status={event.orderStatus}
                    label={labelFor(orderStatusLabels, event.orderStatus)}
                    dot
                  />
                  <AdminStatusBadge
                    status={event.paymentStatus}
                    label={labelFor(paymentStatusLabels, event.paymentStatus)}
                    dot
                  />
                  <AdminStatusBadge
                    status={event.fulfillmentStatus}
                    label={labelFor(fulfillmentStatusLabels, event.fulfillmentStatus)}
                    dot
                  />
                </div>
                {event.reason ? (
                  <p className="text-muted-foreground">{formatOrderEventReason(event.reason)}</p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </AdminCard>
    </div>
  );
}
