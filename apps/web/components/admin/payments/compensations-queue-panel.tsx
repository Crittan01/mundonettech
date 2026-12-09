"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  CompensationForm,
  RefundExecutionForm,
  VoidPaymentForm,
} from "@/components/admin/payment-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { formatCopCurrency } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import { PaymentsPagination } from "./payments-pagination";
import {
  paymentsHref,
  type PaymentsQueryContext,
  type SerializedCompensationItem,
  type SerializedRefundItem,
  type SerializedVoidAttempt,
} from "./payments-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function CompensationsQueuePanel({
  showRefunds,
  showCompensations,
  showVoids,
  refunds,
  compensations,
  successfulAttempts,
  refundsTotal,
  compensationsTotal,
  voidsTotal,
  canWrite,
  canReadOrders,
  query,
}: {
  readonly showRefunds: boolean;
  readonly showCompensations: boolean;
  readonly showVoids: boolean;
  readonly refunds: readonly SerializedRefundItem[];
  readonly compensations: readonly SerializedCompensationItem[];
  readonly successfulAttempts: readonly SerializedVoidAttempt[];
  readonly refundsTotal: number;
  readonly compensationsTotal: number;
  readonly voidsTotal: number;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
  readonly query: PaymentsQueryContext;
}) {
  const hydrated = useHydrated();
  const [selectedCompensation, setSelectedCompensation] =
    useState<SerializedCompensationItem | null>(null);

  return (
    <div className="space-y-6">
      {!showRefunds && !showCompensations && !showVoids ? (
        <AdminCard
          headingId="compensaciones-filtered"
          title="Reembolsos y anulaciones"
          description="Esta pestaña está oculta por el filtro de cola seleccionado."
        >
          <AdminEmptyState
            title="Filtro activo en otra cola"
            description="Limpia el filtro para consultar reembolsos, compensaciones y capturas anulables."
            action={
              <Button asChild variant="outline" size="sm">
                <Link
                  href={paymentsHref({
                    tab: "compensaciones",
                    q: query.q,
                    estado: "ALL",
                    page: 1,
                    bloqueosEstado: query.bloqueosEstado,
                    bloqueosPagina: query.bloqueosPagina,
                  })}
                >
                  Ver todas las colas
                </Link>
              </Button>
            }
          />
        </AdminCard>
      ) : null}

      {showRefunds ? (
        <AdminCard
          id="refunds"
          headingId="refunds-title"
          title="Reembolsos"
          badge={<AdminStatusBadge label={numberFormatter.format(refundsTotal)} tone="neutral" />}
          description={
            refundsTotal > 0 && refunds.length < refundsTotal
              ? `Mostrando ${numberFormatter.format(refunds.length)} de ${numberFormatter.format(refundsTotal)}`
              : undefined
          }
        >
          {refunds.length === 0 ? (
            <AdminEmptyState
              title="Sin reembolsos activos"
              description={
                refundsTotal > 0
                  ? `No hay más reembolsos en la página ${query.page} (${numberFormatter.format(refundsTotal)} en total).`
                  : "No hay reembolsos por ejecutar o conciliar."
              }
            />
          ) : (
            <ul className="space-y-3">
              {refunds.map((refund) => (
                <li
                  key={refund.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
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
                          )}{" "}
                          · {refund.reasonLabel}
                        </h3>
                        <AdminStatusBadge
                          status={refund.status}
                          label={refund.statusLabel}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{refund.maskedEmail}</p>
                    </div>
                    <p className="font-mono font-semibold tabular-nums">
                      {formatCopCurrency(BigInt(refund.totalCents))}
                    </p>
                  </div>
                  {canWrite && refund.canExecute ? (
                    <RefundExecutionForm
                      refundId={refund.id}
                      requiresApproval={refund.requiresApproval}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </AdminCard>
      ) : null}

      {showCompensations ? (
        <AdminCard
          id="compensaciones"
          headingId="compensations"
          title="Compensaciones por conciliar"
          badge={
            <AdminStatusBadge label={numberFormatter.format(compensationsTotal)} tone="neutral" />
          }
          description={
            compensationsTotal > 0 && compensations.length < compensationsTotal
              ? `Mostrando ${numberFormatter.format(compensations.length)} de ${numberFormatter.format(compensationsTotal)}`
              : undefined
          }
        >
          {compensations.length === 0 ? (
            <AdminEmptyState
              title="Sin compensaciones pendientes"
              description={
                compensationsTotal > 0
                  ? `No hay más compensaciones en la página ${query.page} (${numberFormatter.format(compensationsTotal)} en total).`
                  : "No hay reembolsos o anulaciones con resultado pendiente."
              }
            />
          ) : (
            <ul className="space-y-3">
              {compensations.map((transaction) => (
                <li
                  key={transaction.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-foreground">
                          {canReadOrders ? (
                            <Link
                              href={`/admin/pedidos/${transaction.orderId}`}
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              {transaction.orderNumber}
                            </Link>
                          ) : (
                            transaction.orderNumber
                          )}{" "}
                          · {transaction.kindLabel}
                        </h3>
                        <AdminStatusBadge
                          status={transaction.status}
                          label={transaction.statusLabel}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{transaction.providerLabel}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-mono text-sm font-semibold tabular-nums">
                        {formatCopCurrency(BigInt(transaction.amountCents))}
                      </p>
                      {canWrite ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated}
                          onClick={() => setSelectedCompensation(transaction)}
                        >
                          <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                          Conciliar compensación
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </AdminCard>
      ) : null}

      {showVoids ? (
        <AdminCard
          id="anulaciones"
          headingId="voids"
          title="Anulaciones de pagos"
          badge={<AdminStatusBadge label={numberFormatter.format(voidsTotal)} tone="neutral" />}
          description={
            voidsTotal > 0 && successfulAttempts.length < voidsTotal
              ? `Mostrando ${numberFormatter.format(successfulAttempts.length)} de ${numberFormatter.format(voidsTotal)}`
              : undefined
          }
        >
          {successfulAttempts.length === 0 ? (
            <AdminEmptyState
              title="Sin capturas anulables"
              description={
                voidsTotal > 0
                  ? `No hay más capturas anulables en la página ${query.page} (${numberFormatter.format(voidsTotal)} en total).`
                  : "No hay capturas disponibles para anular."
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {successfulAttempts.map((attempt) => (
                <li
                  key={attempt.id}
                  className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <h3 className="font-semibold text-foreground">
                    {canReadOrders ? (
                      <Link
                        href={`/admin/pedidos/${attempt.orderId}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {attempt.orderNumber}
                      </Link>
                    ) : (
                      attempt.orderNumber
                    )}{" "}
                    · {attempt.providerLabel}
                  </h3>
                  <p className="mt-1 font-mono text-sm break-all text-muted-foreground tabular-nums">
                    {formatCopCurrency(BigInt(attempt.amountCents))} · {attempt.maskedReference}
                  </p>
                  {canWrite ? <VoidPaymentForm paymentAttemptId={attempt.id} /> : null}
                </li>
              ))}
            </ul>
          )}
        </AdminCard>
      ) : null}

      <PaymentsPagination query={query} tab="compensaciones" />

      <AdminSlideOver
        open={selectedCompensation !== null}
        onClose={() => setSelectedCompensation(null)}
        width="md"
        eyebrow="Compensaciones · Tesorería"
        title={
          selectedCompensation
            ? `Conciliar ${selectedCompensation.kindLabel} · ${selectedCompensation.orderNumber}`
            : "Conciliar compensación"
        }
        subtitle={
          selectedCompensation
            ? `${selectedCompensation.providerLabel} · ${formatCopCurrency(BigInt(selectedCompensation.amountCents))}`
            : undefined
        }
        testId="payment-drawer-compensation"
      >
        {selectedCompensation ? (
          <CompensationForm
            key={`compensation-${selectedCompensation.id}`}
            transactionId={selectedCompensation.id}
          />
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
