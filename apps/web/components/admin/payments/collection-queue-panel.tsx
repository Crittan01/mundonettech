"use client";

import { Banknote, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  BankTransferConfirmationForm,
  CodRemittanceForm,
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
  type SerializedBankAttempt,
  type SerializedCodAttempt,
} from "./payments-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

type CollectionDrawerState =
  | { readonly mode: "bank"; readonly attempt: SerializedBankAttempt }
  | { readonly mode: "cod"; readonly attempt: SerializedCodAttempt }
  | null;

export function CollectionQueuePanel({
  showBank,
  showCod,
  bankAttempts,
  codAttempts,
  bankTotal,
  codTotal,
  canWrite,
  canReadOrders,
  query,
}: {
  readonly showBank: boolean;
  readonly showCod: boolean;
  readonly bankAttempts: readonly SerializedBankAttempt[];
  readonly codAttempts: readonly SerializedCodAttempt[];
  readonly bankTotal: number;
  readonly codTotal: number;
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
  readonly query: PaymentsQueryContext;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<CollectionDrawerState>(null);

  return (
    <div className="space-y-6">
      {!showBank && !showCod ? (
        <AdminCard
          headingId="recaudo-filtered"
          title="Recaudo y remesas"
          description="Esta pestaña está oculta por el filtro de cola seleccionado."
        >
          <AdminEmptyState
            title="Filtro activo en otra cola"
            description="Limpia el filtro para consultar transferencias pendientes y remesas COD."
            action={
              <Button asChild variant="outline" size="sm">
                <Link
                  href={paymentsHref({
                    tab: "recaudo",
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

      {showBank ? (
        <AdminCard
          id="transferencias"
          headingId="bank-transfers"
          title="Transferencias por confirmar"
          badge={<AdminStatusBadge label={numberFormatter.format(bankTotal)} tone="neutral" />}
          description={
            bankTotal > 0 && bankAttempts.length < bankTotal
              ? `Mostrando ${numberFormatter.format(bankAttempts.length)} de ${numberFormatter.format(bankTotal)}`
              : undefined
          }
        >
          {bankAttempts.length === 0 ? (
            <AdminEmptyState
              title="Sin transferencias pendientes"
              description={
                bankTotal > 0
                  ? `No hay más transferencias en la página ${query.page} (${numberFormatter.format(bankTotal)} en total).`
                  : "No hay transferencias pendientes."
              }
            />
          ) : (
            <ul className="space-y-3">
              {bankAttempts.map((attempt) => (
                <li
                  key={attempt.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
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
                        )}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {attempt.maskedEmail} ·{" "}
                        <span className="font-mono text-xs break-all">
                          {attempt.maskedReference}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-mono text-sm font-semibold tabular-nums">
                        {formatCopCurrency(BigInt(attempt.amountCents))}
                      </p>
                      {canWrite ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated}
                          onClick={() => setDrawer({ mode: "bank", attempt })}
                        >
                          <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                          Confirmar transferencia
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

      {showCod ? (
        <AdminCard
          id="cod"
          headingId="cod-remittances"
          title="Recaudo y remesas COD"
          badge={<AdminStatusBadge label={numberFormatter.format(codTotal)} tone="neutral" />}
          description={
            codTotal > 0 && codAttempts.length < codTotal
              ? `Mostrando ${numberFormatter.format(codAttempts.length)} de ${numberFormatter.format(codTotal)}`
              : undefined
          }
        >
          {codAttempts.length === 0 ? (
            <AdminEmptyState
              title="Sin remesas COD pendientes"
              description={
                codTotal > 0
                  ? `No hay más remesas COD en la página ${query.page} (${numberFormatter.format(codTotal)} en total).`
                  : "No hay pagos contraentrega pendientes de conciliación."
              }
            />
          ) : (
            <ul className="space-y-3">
              {codAttempts.map((attempt) => (
                <li
                  key={attempt.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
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
                          )}
                        </h3>
                        <AdminStatusBadge
                          status={attempt.codStatus}
                          label={attempt.codLabel}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{attempt.maskedEmail}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-mono text-sm font-semibold tabular-nums">
                        {formatCopCurrency(BigInt(attempt.amountCents))}
                      </p>
                      {canWrite && attempt.hasReconciliation ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated}
                          onClick={() => setDrawer({ mode: "cod", attempt })}
                        >
                          <Banknote className="mr-1.5 size-3.5" aria-hidden="true" />
                          Conciliar remesa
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

      <PaymentsPagination query={query} tab="recaudo" />

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow={drawer?.mode === "bank" ? "Transferencia bancaria" : "Recaudo contraentrega · COD"}
        title={
          drawer?.mode === "bank"
            ? `Confirmar transferencia · ${drawer.attempt.orderNumber}`
            : drawer?.mode === "cod"
              ? `Conciliar remesa COD · ${drawer.attempt.orderNumber}`
              : ""
        }
        subtitle={
          drawer
            ? `Valor esperado: ${formatCopCurrency(BigInt(drawer.attempt.amountCents))} · ${drawer.attempt.maskedEmail}`
            : undefined
        }
        testId={
          drawer?.mode === "bank"
            ? "payment-drawer-bank"
            : drawer?.mode === "cod"
              ? "payment-drawer-cod"
              : undefined
        }
      >
        {drawer?.mode === "bank" ? (
          <BankTransferConfirmationForm
            key={`bank-${drawer.attempt.id}`}
            paymentAttemptId={drawer.attempt.id}
          />
        ) : drawer?.mode === "cod" ? (
          <CodRemittanceForm
            key={`cod-${drawer.attempt.id}`}
            paymentAttemptId={drawer.attempt.id}
            expectedCents={drawer.attempt.amountCents}
          />
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
