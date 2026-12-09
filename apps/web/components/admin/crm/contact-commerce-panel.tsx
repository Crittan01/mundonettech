import { formatCopCents, opportunityStatusLabels } from "@mundonettech/core";
import type { FulfillmentStatus, OrderStatus, PaymentStatus } from "@mundonettech/db";
import Link from "next/link";

import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import {
  fulfillmentStatusLabels,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/lib/admin-presenters";

import { crmDateFormatter, customerStatusLabels } from "./crm-presenters";

interface ContactOpportunityItem {
  readonly id: string;
  readonly currentVersion: number;
  readonly createdAt: Date;
  readonly status: keyof typeof opportunityStatusLabels;
}

interface ContactLinkedCustomer {
  readonly id: string;
  readonly status: string;
  readonly returnRequests: readonly unknown[];
  readonly warrantyClaims: readonly unknown[];
  readonly supportTickets: readonly unknown[];
  readonly orders: ReadonlyArray<{
    readonly id: string;
    readonly orderNumber: string;
    readonly totalCents: bigint;
    readonly createdAt: Date;
    readonly orderStatus: OrderStatus;
    readonly paymentStatus: PaymentStatus;
    readonly fulfillmentStatus: FulfillmentStatus;
  }>;
}

export function CrmContactCommercePanel({
  opportunities,
  customer,
  canReadB2b,
  canReadOrders,
}: {
  readonly opportunities: readonly ContactOpportunityItem[];
  readonly customer: ContactLinkedCustomer | null;
  readonly canReadB2b: boolean;
  readonly canReadOrders: boolean;
}) {
  return (
    <AdminCard id="comercial" headingId="contact-commerce" title="Visión comercial y posventa">
      <div className="space-y-5">
        {opportunities.length > 0 ? (
          <div className="space-y-2.5">
            <h3 className="text-base font-semibold">Oportunidades B2B ({opportunities.length})</h3>
            <ul className="space-y-2">
              {opportunities.map((opportunity) => (
                <li
                  key={opportunity.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/25 p-3.5 text-sm"
                >
                  <div>
                    {canReadB2b ? (
                      <Link
                        className="font-medium text-primary underline underline-offset-4"
                        href={`/admin/b2b/${opportunity.id}`}
                      >
                        Oportunidad B2B
                      </Link>
                    ) : (
                      <span className="font-medium">Oportunidad B2B</span>
                    )}{" "}
                    · versión comercial {opportunity.currentVersion} ·{" "}
                    {crmDateFormatter.format(opportunity.createdAt)}
                  </div>
                  <AdminStatusBadge
                    status={opportunity.status}
                    label={opportunityStatusLabels[opportunity.status]}
                    className="shrink-0 whitespace-nowrap"
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!customer ? (
          <AdminEmptyState
            title="Sin cuenta de comprador"
            description="Contacto sin cuenta de comprador vinculada."
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>
                Comprador <span className="font-mono break-all">{customer.id}</span>
              </span>
              <AdminStatusBadge
                status={customer.status}
                label={customerStatusLabels[customer.status] ?? customer.status}
                className="shrink-0 whitespace-nowrap"
              />
              <span className="text-muted-foreground">
                {customer.orders.length} pedidos recientes · {customer.returnRequests.length}{" "}
                devoluciones · {customer.warrantyClaims.length} garantías ·{" "}
                {customer.supportTickets.length} PQR
              </span>
            </div>
            {customer.orders.length === 0 ? (
              <AdminEmptyState
                title="Sin pedidos vinculados"
                description="No hay pedidos vinculados a esta cuenta de comprador."
              />
            ) : (
              <ul className="space-y-2">
                {customer.orders.map((order) => (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/25 p-3.5 text-sm"
                  >
                    <div>
                      {canReadOrders ? (
                        <Link
                          className="font-mono font-medium text-primary underline underline-offset-4"
                          href={`/admin/pedidos/${order.id}`}
                        >
                          {order.orderNumber}
                        </Link>
                      ) : (
                        <span className="font-mono font-medium">{order.orderNumber}</span>
                      )}{" "}
                      ·{" "}
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCopCents(order.totalCents)}
                      </span>{" "}
                      ·{" "}
                      <span className="text-muted-foreground">
                        {crmDateFormatter.format(order.createdAt)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AdminStatusBadge
                        status={order.orderStatus}
                        label={orderStatusLabels[order.orderStatus] ?? order.orderStatus}
                        className="shrink-0 whitespace-nowrap"
                      />
                      <AdminStatusBadge
                        status={order.paymentStatus}
                        label={paymentStatusLabels[order.paymentStatus] ?? order.paymentStatus}
                        className="shrink-0 whitespace-nowrap"
                      />
                      <AdminStatusBadge
                        status={order.fulfillmentStatus}
                        label={
                          fulfillmentStatusLabels[order.fulfillmentStatus] ??
                          order.fulfillmentStatus
                        }
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </AdminCard>
  );
}
