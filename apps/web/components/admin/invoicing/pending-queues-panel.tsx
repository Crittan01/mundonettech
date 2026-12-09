import Link from "next/link";

import { FiscalOperationForm } from "@/components/admin/fiscal-operation-forms";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { formatCopCurrency } from "@/components/forms/numeric-utils";

import {
  queueSummary,
  type PendingCreditNoteRefundItem,
  type PendingInvoiceOrderItem,
} from "./invoicing-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function PendingInvoiceOrdersCard({
  orders,
  total,
  page,
  canWrite,
  canReadOrders,
}: {
  readonly orders: readonly PendingInvoiceOrderItem[];
  readonly total: number;
  readonly page: number;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
}) {
  return (
    <AdminCard
      id="ordenes-por-facturar"
      headingId="invoice-preparation"
      title="Órdenes listas para facturar"
      badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
      description={queueSummary(orders.length, total, page)}
    >
      {orders.length === 0 ? (
        <AdminEmptyState
          title="Sin órdenes pendientes"
          description={
            total > 0
              ? `No hay más órdenes por facturar en la página ${page}; revisa las páginas anteriores o filtra por esta cola.`
              : "No hay órdenes responsables de IVA pendientes de factura."
          }
        />
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li
              key={order.id}
              className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold text-foreground">
                    {canReadOrders ? (
                      <Link
                        href={`/admin/pedidos/${order.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                    ) : (
                      order.orderNumber
                    )}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {order.maskedEmail} · {order.maskedDocument}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-semibold tabular-nums">
                    {formatCopCurrency(BigInt(order.totalCents))}
                  </span>
                  {canWrite ? (
                    <FiscalOperationForm
                      kind="prepare-invoice"
                      id={order.id}
                      label="Preparar factura"
                    />
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}

export function PendingCreditNoteRefundsCard({
  refunds,
  total,
  page,
  canWrite,
  canReadOrders,
}: {
  readonly refunds: readonly PendingCreditNoteRefundItem[];
  readonly total: number;
  readonly page: number;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
}) {
  return (
    <AdminCard
      id="reembolsos-nota-credito"
      headingId="credit-note-preparation"
      title="Reembolsos listos para nota crédito"
      badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
      description={queueSummary(refunds.length, total, page)}
    >
      {refunds.length === 0 ? (
        <AdminEmptyState
          title="Sin reembolsos pendientes"
          description={
            total > 0
              ? `No hay más reembolsos pendientes en la página ${page}; revisa las páginas anteriores o filtra por esta cola.`
              : "No hay reembolsos pendientes de nota crédito."
          }
        />
      ) : (
        <ul className="space-y-3">
          {refunds.map((refund) => (
            <li
              key={refund.id}
              className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold text-foreground">
                    {canReadOrders ? (
                      <Link
                        href={`/admin/pedidos/${refund.orderId}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {refund.orderNumber}
                      </Link>
                    ) : (
                      refund.orderNumber
                    )}
                  </h3>
                  <p className="text-sm text-muted-foreground">{refund.reasonLabel}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-semibold tabular-nums">
                    {formatCopCurrency(BigInt(refund.totalCents))}
                  </span>
                  {canWrite ? (
                    <FiscalOperationForm
                      kind="prepare-credit-note"
                      id={refund.id}
                      label="Preparar nota crédito"
                    />
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
