import { randomUUID } from "node:crypto";

import { hasAdminPermission, maskEmail, maskIdentifier } from "@mundonettech/core";
import {
  assertAdminActorInTransaction,
  inInventoryTransaction,
  type Prisma,
} from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  BankTransferConfirmationForm,
  BlockIdentityForm,
  CodRemittanceForm,
  CompensationForm,
  RefundExecutionForm,
  StoreCreditAdjustmentForm,
  UnblockIdentityForm,
  VoidPaymentForm,
} from "@/components/admin/payment-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { formatCopCurrency } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  paymentAttemptStatusLabels,
  paymentProviderLabels,
  paymentTransactionKindLabels,
  paymentTransactionStatusLabels,
  refundReasonLabels,
  refundStatusLabels,
} from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { blockedIdentityService } from "@/lib/integrations";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Operación de pagos" };

const codStatusLabels: Record<string, string> = {
  PENDING_COLLECTION: "Pendiente de recaudo",
  COLLECTED: "Recaudado",
  REMITTED: "Remitido",
  DISCREPANCY: "Con discrepancia",
  RECONCILED: "Conciliado",
  CANCELLED: "Cancelado",
};

const identityKindLabels: Record<string, string> = {
  EMAIL: "Correo",
  PHONE: "Teléfono",
  DOCUMENT: "Documento",
};

const bogotaDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedSectionFilters = [
  "ALL",
  "BANK_TRANSFER",
  "COD",
  "REFUNDS",
  "COMPENSATIONS",
  "VOIDS",
] as const;
type SectionFilter = (typeof allowedSectionFilters)[number];

const allowedBlockedFilters = ["ALL", "ACTIVE"] as const;
type BlockedFilter = (typeof allowedBlockedFilters)[number];

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (
    (map as Record<string, string | undefined>)[value] ??
    (value === "PROCESSING" ? "En proceso" : value)
  );
}

function paymentsHref(options: {
  q: string;
  estado: SectionFilter;
  page: number;
  bloqueosEstado: BlockedFilter;
  bloqueosPagina: number;
}): string {
  const params = new URLSearchParams();
  if (options.q) params.set("q", options.q);
  if (options.estado !== "ALL") params.set("estado", options.estado);
  if (options.page > 1) params.set("page", String(options.page));
  if (options.bloqueosEstado !== "ALL") params.set("bloqueosEstado", options.bloqueosEstado);
  if (options.bloqueosPagina > 1) params.set("bloqueosPagina", String(options.bloqueosPagina));
  const qs = params.toString();
  return qs ? `/admin/pagos?${qs}` : "/admin/pagos";
}

function OrderNumberHeading({
  orderId,
  orderNumber,
  canReadOrders,
  suffix,
}: {
  orderId: string;
  orderNumber: string;
  canReadOrders: boolean;
  suffix?: string;
}) {
  return (
    <h3 className="font-semibold text-foreground">
      {canReadOrders ? (
        <Link
          href={`/admin/pedidos/${orderId}`}
          className="text-primary underline-offset-4 hover:underline"
        >
          {orderNumber}
        </Link>
      ) : (
        orderNumber
      )}
      {suffix ? ` · ${suffix}` : ""}
    </h3>
  );
}

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/pagos">) {
  const session = await requireAdminPage("payments:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);
  const rawEstado = single(raw.estado) ?? "ALL";
  const estado: SectionFilter = allowedSectionFilters.includes(rawEstado as SectionFilter)
    ? (rawEstado as SectionFilter)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.page));
  const rawBlockedFilter = single(raw.bloqueosEstado) ?? "ALL";
  const bloqueosEstado: BlockedFilter = allowedBlockedFilters.includes(
    rawBlockedFilter as BlockedFilter,
  )
    ? (rawBlockedFilter as BlockedFilter)
    : "ALL";
  const requestedBlockedPage = parsePositivePage(single(raw.bloqueosPagina));
  const pageSize = 20;

  const showBank = estado === "ALL" || estado === "BANK_TRANSFER";
  const showCod = estado === "ALL" || estado === "COD";
  const showRefunds = estado === "ALL" || estado === "REFUNDS";
  const showCompensations = estado === "ALL" || estado === "COMPENSATIONS";
  const showVoids = estado === "ALL" || estado === "VOIDS";

  const bankWhere: Prisma.PaymentAttemptWhereInput = {
    provider: "BANK_TRANSFER",
    status: { in: ["PENDING", "PROCESSING", "REQUIRES_ACTION"] },
    ...(q
      ? {
          OR: [
            { order: { orderNumber: { contains: q, mode: "insensitive" } } },
            { reference: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const codWhere: Prisma.PaymentAttemptWhereInput = {
    provider: "COD",
    status: { in: ["PENDING", "PROCESSING", "REQUIRES_ACTION"] },
    ...(q
      ? {
          OR: [
            { order: { orderNumber: { contains: q, mode: "insensitive" } } },
            { reference: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const refundsWhere: Prisma.OrderRefundWhereInput = {
    status: { in: ["REQUESTED", "APPROVED", "PROCESSING", "FAILED"] },
    ...(q ? { order: { orderNumber: { contains: q, mode: "insensitive" } } } : {}),
  };
  const compensationsWhere: Prisma.PaymentTransactionWhereInput = {
    kind: { in: ["REFUND", "VOID"] },
    status: { in: ["PENDING", "PROCESSING"] },
    provider: { not: "STORE_CREDIT" },
    ...(q
      ? {
          attempt: {
            order: { orderNumber: { contains: q, mode: "insensitive" } },
          },
        }
      : {}),
  };
  const voidsWhere: Prisma.PaymentAttemptWhereInput = {
    status: "SUCCEEDED",
    provider: { not: "STORE_CREDIT" },
    ...(q
      ? {
          OR: [
            { order: { orderNumber: { contains: q, mode: "insensitive" } } },
            { reference: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    AND: [
      {
        transactions: {
          none: {
            kind: "REFUND",
            status: { not: "CANCELLED" },
          },
        },
      },
      {
        transactions: {
          none: {
            kind: "VOID",
            status: { in: ["PENDING", "PROCESSING", "SUCCEEDED"] },
          },
        },
      },
    ],
  };

  const db = getDatabase();
  const [queueData, blockedPage] = await Promise.all([
    inInventoryTransaction(db, async (tx) => {
      await assertAdminActorInTransaction(tx, session.profile.id, "payments:read");
      const [bankTotal, codTotal, refundsTotal, compensationsTotal, voidsTotal] = await Promise.all(
        [
          showBank ? tx.paymentAttempt.count({ where: bankWhere }) : Promise.resolve(0),
          showCod ? tx.paymentAttempt.count({ where: codWhere }) : Promise.resolve(0),
          showRefunds ? tx.orderRefund.count({ where: refundsWhere }) : Promise.resolve(0),
          showCompensations
            ? tx.paymentTransaction.count({ where: compensationsWhere })
            : Promise.resolve(0),
          showVoids ? tx.paymentAttempt.count({ where: voidsWhere }) : Promise.resolve(0),
        ],
      );
      const maxQueueTotal = Math.max(
        bankTotal,
        codTotal,
        refundsTotal,
        compensationsTotal,
        voidsTotal,
      );
      const totalPages = Math.max(1, Math.ceil(maxQueueTotal / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const skip = (page - 1) * pageSize;
      const [bankAttempts, codAttempts, refunds, compensations, successfulAttempts] =
        await Promise.all([
          showBank && bankTotal > 0
            ? tx.paymentAttempt.findMany({
                where: bankWhere,
                select: {
                  id: true,
                  amountCents: true,
                  reference: true,
                  order: { select: { id: true, orderNumber: true, emailSnapshot: true } },
                },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                skip,
                take: pageSize,
              })
            : Promise.resolve([]),
          showCod && codTotal > 0
            ? tx.paymentAttempt.findMany({
                where: codWhere,
                select: {
                  id: true,
                  amountCents: true,
                  order: { select: { id: true, orderNumber: true, emailSnapshot: true } },
                  codReconciliation: { select: { status: true } },
                },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                skip,
                take: pageSize,
              })
            : Promise.resolve([]),
          showRefunds && refundsTotal > 0
            ? tx.orderRefund.findMany({
                where: refundsWhere,
                select: {
                  id: true,
                  reason: true,
                  status: true,
                  totalCents: true,
                  order: { select: { id: true, orderNumber: true, emailSnapshot: true } },
                },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                skip,
                take: pageSize,
              })
            : Promise.resolve([]),
          showCompensations && compensationsTotal > 0
            ? tx.paymentTransaction.findMany({
                where: compensationsWhere,
                select: {
                  id: true,
                  kind: true,
                  provider: true,
                  amountCents: true,
                  status: true,
                  attempt: { select: { order: { select: { id: true, orderNumber: true } } } },
                },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                skip,
                take: pageSize,
              })
            : Promise.resolve([]),
          showVoids && voidsTotal > 0
            ? tx.paymentAttempt.findMany({
                where: voidsWhere,
                select: {
                  id: true,
                  provider: true,
                  reference: true,
                  amountCents: true,
                  order: { select: { id: true, orderNumber: true } },
                },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                skip,
                take: pageSize,
              })
            : Promise.resolve([]),
        ]);
      return {
        bankAttempts,
        codAttempts,
        refunds,
        compensations,
        successfulAttempts,
        totals: {
          bank: bankTotal,
          cod: codTotal,
          refunds: refundsTotal,
          compensations: compensationsTotal,
          voids: voidsTotal,
        },
        maxQueueTotal,
        page,
        totalPages,
      };
    }),
    blockedIdentityService().listPage(session.profile.id, {
      activeOnly: bloqueosEstado === "ACTIVE",
      page: requestedBlockedPage,
      pageSize: 20,
    }),
  ]);

  const {
    bankAttempts,
    codAttempts,
    refunds,
    compensations,
    successfulAttempts,
    totals,
    maxQueueTotal,
    page,
    totalPages,
  } = queueData;
  const canWrite = hasAdminPermission(session.profile.role, "payments:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const creditOperationKey = `admin-credit:${randomUUID()}`;
  const hasFilters = Boolean(q || estado !== "ALL");
  const hasBlockedFilters = bloqueosEstado !== "ALL";
  const queueTabId = ["REFUNDS", "COMPENSATIONS", "VOIDS"].includes(estado)
    ? "compensaciones"
    : "recaudo";
  const secondaryTabId = hasBlockedFilters || blockedPage.page > 1 ? "bloqueos" : "credito";

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Tesorería y recaudo"
        title="Operación de pagos"
        description="Confirmaciones, conciliaciones y compensaciones con importes exactos en pesos colombianos, trazabilidad transaccional y MFA reciente. Ninguna acción manual acredita fondos sin referencia verificable."
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      <section
        aria-label="Resumen de colas de pago"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <AdminKpiCard
          label="Transferencias"
          value={numberFormatter.format(totals.bank)}
          tone={totals.bank > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Remesas COD"
          value={numberFormatter.format(totals.cod)}
          tone={totals.cod > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Reembolsos"
          value={numberFormatter.format(totals.refunds)}
          tone={totals.refunds > 0 ? "info" : "neutral"}
        />
        <AdminKpiCard
          label="Compensaciones"
          value={numberFormatter.format(totals.compensations)}
          tone={totals.compensations > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Bloqueos COD"
          value={numberFormatter.format(blockedPage.total)}
          tone={blockedPage.total > 0 ? "destructive" : "neutral"}
        />
      </section>

      <AdminFilterBar
        action="/admin/pagos"
        formKey={`${q}|${estado}|${bloqueosEstado}|${blockedPage.page}`}
        clearHref={
          hasFilters
            ? paymentsHref({
                q: "",
                estado: "ALL",
                page: 1,
                bloqueosEstado,
                bloqueosPagina: blockedPage.page,
              })
            : undefined
        }
        clearLabel="Limpiar"
      >
        {bloqueosEstado !== "ALL" ? (
          <input type="hidden" name="bloqueosEstado" value={bloqueosEstado} />
        ) : null}
        {blockedPage.page > 1 ? (
          <input type="hidden" name="bloqueosPagina" value={String(blockedPage.page)} />
        ) : null}
        <label htmlFor="payments-q" className="sr-only">
          Buscar pagos por pedido o referencia
        </label>
        <Input
          id="payments-q"
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder="Número de pedido o referencia"
          className="w-full min-w-0 basis-full sm:w-auto sm:min-w-60 sm:flex-1 sm:basis-auto"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar cola operativa"
          fullWidth={false}
        >
          <option value="ALL">Todas las colas</option>
          <option value="BANK_TRANSFER">Transferencias pendientes</option>
          <option value="COD">Remesas COD pendientes</option>
          <option value="REFUNDS">Reembolsos activos</option>
          <option value="COMPENSATIONS">Compensaciones por conciliar</option>
          <option value="VOIDS">Capturas anulables</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      <AdminTabs
        key={queueTabId}
        ariaLabel="Colas de operación financiera"
        defaultTabId={queueTabId}
        tabs={[
          {
            id: "recaudo",
            label: "Recaudo y remesas",
            badge: (
              <AdminStatusBadge
                label={numberFormatter.format(totals.bank + totals.cod)}
                tone="neutral"
                className="tabular-nums"
              />
            ),
            content: (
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
                              q,
                              estado: "ALL",
                              page: 1,
                              bloqueosEstado,
                              bloqueosPagina: blockedPage.page,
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
                    badge={
                      <AdminStatusBadge
                        label={numberFormatter.format(totals.bank)}
                        tone="neutral"
                      />
                    }
                    description={
                      totals.bank > 0 && bankAttempts.length < totals.bank
                        ? `Mostrando ${numberFormatter.format(bankAttempts.length)} de ${numberFormatter.format(totals.bank)}`
                        : undefined
                    }
                  >
                    {bankAttempts.length === 0 ? (
                      <AdminEmptyState
                        title="Sin transferencias pendientes"
                        description={
                          totals.bank > 0
                            ? `No hay más transferencias en la página ${page} (${numberFormatter.format(totals.bank)} en total).`
                            : "No hay transferencias pendientes."
                        }
                      />
                    ) : (
                      <ul className="space-y-3">
                        {bankAttempts.map((attempt) => (
                          <li
                            key={attempt.id}
                            className="rounded-xl border border-border bg-secondary/20 p-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <OrderNumberHeading
                                  orderId={attempt.order.id}
                                  orderNumber={attempt.order.orderNumber}
                                  canReadOrders={canReadOrders}
                                />
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {attempt.order.emailSnapshot
                                    ? maskEmail(attempt.order.emailSnapshot)
                                    : "Sin correo"}
                                </p>
                              </div>
                              <p className="font-mono font-semibold tabular-nums">
                                {formatCopCurrency(attempt.amountCents)}
                              </p>
                            </div>
                            <p className="mt-2 font-mono text-xs break-all text-muted-foreground">
                              {maskIdentifier(attempt.reference)}
                            </p>
                            {canWrite ? (
                              <BankTransferConfirmationForm paymentAttemptId={attempt.id} />
                            ) : null}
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
                    badge={
                      <AdminStatusBadge label={numberFormatter.format(totals.cod)} tone="neutral" />
                    }
                    description={
                      totals.cod > 0 && codAttempts.length < totals.cod
                        ? `Mostrando ${numberFormatter.format(codAttempts.length)} de ${numberFormatter.format(totals.cod)}`
                        : undefined
                    }
                  >
                    {codAttempts.length === 0 ? (
                      <AdminEmptyState
                        title="Sin remesas COD pendientes"
                        description={
                          totals.cod > 0
                            ? `No hay más remesas COD en la página ${page} (${numberFormatter.format(totals.cod)} en total).`
                            : "No hay pagos contraentrega pendientes de conciliación."
                        }
                      />
                    ) : (
                      <ul className="space-y-3">
                        {codAttempts.map((attempt) => {
                          const codStatus =
                            attempt.codReconciliation?.status ?? "PENDING_COLLECTION";
                          const codLabel =
                            codStatusLabels[codStatus] ??
                            attempt.codReconciliation?.status ??
                            paymentAttemptStatusLabels.PENDING;
                          return (
                            <li
                              key={attempt.id}
                              className="rounded-xl border border-border bg-secondary/20 p-5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <OrderNumberHeading
                                      orderId={attempt.order.id}
                                      orderNumber={attempt.order.orderNumber}
                                      canReadOrders={canReadOrders}
                                    />
                                    <AdminStatusBadge status={codStatus} label={codLabel} dot />
                                  </div>
                                  <p className="text-sm text-muted-foreground">
                                    {attempt.order.emailSnapshot
                                      ? maskEmail(attempt.order.emailSnapshot)
                                      : "Sin correo"}
                                  </p>
                                </div>
                                <p className="font-mono font-semibold tabular-nums">
                                  {formatCopCurrency(attempt.amountCents)}
                                </p>
                              </div>
                              {canWrite && attempt.codReconciliation ? (
                                <CodRemittanceForm
                                  paymentAttemptId={attempt.id}
                                  expectedCents={attempt.amountCents.toString()}
                                />
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </AdminCard>
                ) : null}
              </div>
            ),
          },
          {
            id: "compensaciones",
            label: "Reembolsos y anulaciones",
            badge: (
              <AdminStatusBadge
                label={numberFormatter.format(totals.refunds + totals.compensations + totals.voids)}
                tone="neutral"
                className="tabular-nums"
              />
            ),
            content: (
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
                              q,
                              estado: "ALL",
                              page: 1,
                              bloqueosEstado,
                              bloqueosPagina: blockedPage.page,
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
                    badge={
                      <AdminStatusBadge
                        label={numberFormatter.format(totals.refunds)}
                        tone="neutral"
                      />
                    }
                    description={
                      totals.refunds > 0 && refunds.length < totals.refunds
                        ? `Mostrando ${numberFormatter.format(refunds.length)} de ${numberFormatter.format(totals.refunds)}`
                        : undefined
                    }
                  >
                    {refunds.length === 0 ? (
                      <AdminEmptyState
                        title="Sin reembolsos activos"
                        description={
                          totals.refunds > 0
                            ? `No hay más reembolsos en la página ${page} (${numberFormatter.format(totals.refunds)} en total).`
                            : "No hay reembolsos por ejecutar o conciliar."
                        }
                      />
                    ) : (
                      <ul className="space-y-3">
                        {refunds.map((refund) => (
                          <li
                            key={refund.id}
                            className="rounded-xl border border-border bg-secondary/20 p-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <OrderNumberHeading
                                    orderId={refund.order.id}
                                    orderNumber={refund.order.orderNumber}
                                    canReadOrders={canReadOrders}
                                    suffix={labelFor(refundReasonLabels, refund.reason)}
                                  />
                                  <AdminStatusBadge
                                    status={refund.status}
                                    label={labelFor(refundStatusLabels, refund.status)}
                                    dot
                                  />
                                </div>
                                <p className="text-sm text-muted-foreground">
                                  {refund.order.emailSnapshot
                                    ? maskEmail(refund.order.emailSnapshot)
                                    : "Sin correo"}
                                </p>
                              </div>
                              <p className="font-mono font-semibold tabular-nums">
                                {formatCopCurrency(refund.totalCents)}
                              </p>
                            </div>
                            {canWrite &&
                            ["REQUESTED", "APPROVED", "FAILED"].includes(refund.status) ? (
                              <RefundExecutionForm
                                refundId={refund.id}
                                requiresApproval={refund.status === "REQUESTED"}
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
                      <AdminStatusBadge
                        label={numberFormatter.format(totals.compensations)}
                        tone="neutral"
                      />
                    }
                    description={
                      totals.compensations > 0 && compensations.length < totals.compensations
                        ? `Mostrando ${numberFormatter.format(compensations.length)} de ${numberFormatter.format(totals.compensations)}`
                        : undefined
                    }
                  >
                    {compensations.length === 0 ? (
                      <AdminEmptyState
                        title="Sin compensaciones pendientes"
                        description={
                          totals.compensations > 0
                            ? `No hay más compensaciones en la página ${page} (${numberFormatter.format(totals.compensations)} en total).`
                            : "No hay reembolsos o anulaciones con resultado pendiente."
                        }
                      />
                    ) : (
                      <ul className="space-y-3">
                        {compensations.map((transaction) => (
                          <li
                            key={transaction.id}
                            className="rounded-xl border border-border bg-secondary/20 p-5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <OrderNumberHeading
                                    orderId={transaction.attempt.order.id}
                                    orderNumber={transaction.attempt.order.orderNumber}
                                    canReadOrders={canReadOrders}
                                    suffix={labelFor(
                                      paymentTransactionKindLabels,
                                      transaction.kind,
                                    )}
                                  />
                                  <AdminStatusBadge
                                    status={transaction.status}
                                    label={labelFor(
                                      paymentTransactionStatusLabels,
                                      transaction.status,
                                    )}
                                    dot
                                  />
                                </div>
                                <p className="text-sm text-muted-foreground">
                                  {labelFor(paymentProviderLabels, transaction.provider)}
                                </p>
                              </div>
                              <p className="font-mono font-semibold tabular-nums">
                                {formatCopCurrency(transaction.amountCents)}
                              </p>
                            </div>
                            {canWrite ? <CompensationForm transactionId={transaction.id} /> : null}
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
                    badge={
                      <AdminStatusBadge
                        label={numberFormatter.format(totals.voids)}
                        tone="neutral"
                      />
                    }
                    description={
                      totals.voids > 0 && successfulAttempts.length < totals.voids
                        ? `Mostrando ${numberFormatter.format(successfulAttempts.length)} de ${numberFormatter.format(totals.voids)}`
                        : undefined
                    }
                  >
                    {successfulAttempts.length === 0 ? (
                      <AdminEmptyState
                        title="Sin capturas anulables"
                        description={
                          totals.voids > 0
                            ? `No hay más capturas anulables en la página ${page} (${numberFormatter.format(totals.voids)} en total).`
                            : "No hay capturas disponibles para anular."
                        }
                      />
                    ) : (
                      <ul className="grid gap-3 md:grid-cols-2">
                        {successfulAttempts.map((attempt) => (
                          <li
                            key={attempt.id}
                            className="min-w-0 rounded-xl border border-border bg-secondary/20 p-5"
                          >
                            <OrderNumberHeading
                              orderId={attempt.order.id}
                              orderNumber={attempt.order.orderNumber}
                              canReadOrders={canReadOrders}
                              suffix={labelFor(paymentProviderLabels, attempt.provider)}
                            />
                            <p className="mt-1 font-mono text-sm break-all text-muted-foreground tabular-nums">
                              {formatCopCurrency(attempt.amountCents)} ·{" "}
                              {maskIdentifier(attempt.reference)}
                            </p>
                            {canWrite ? <VoidPaymentForm paymentAttemptId={attempt.id} /> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </AdminCard>
                ) : null}
              </div>
            ),
          },
        ]}
      />

      {maxQueueTotal > 0 ? (
        <nav
          aria-label="Paginación de pagos"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground tabular-nums">
            Página {page} de {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={paymentsHref({
                    q,
                    estado,
                    page: page - 1,
                    bloqueosEstado,
                    bloqueosPagina: blockedPage.page,
                  })}
                >
                  Anterior
                </Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={paymentsHref({
                    q,
                    estado,
                    page: page + 1,
                    bloqueosEstado,
                    bloqueosPagina: blockedPage.page,
                  })}
                >
                  Siguiente
                </Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}

      <AdminTabs
        key={secondaryTabId}
        ariaLabel="Crédito de tienda y seguridad COD"
        defaultTabId={secondaryTabId}
        tabs={[
          {
            id: "credito",
            label: "Crédito de tienda",
            content: canWrite ? (
              <AdminCard
                id="credito-tienda"
                headingId="credit-adjustment"
                title="Ajuste de crédito de tienda"
                description="Abonos y retiros con libro consecutivo, bloqueos por cliente e idempotencia persistente."
              >
                <StoreCreditAdjustmentForm operationKey={creditOperationKey} />
              </AdminCard>
            ) : (
              <AdminCard headingId="credit-readonly" title="Crédito de tienda">
                <p className="text-sm text-muted-foreground">
                  Tu rol permite consultar pagos, pero no ajustar saldos de clientes.
                </p>
              </AdminCard>
            ),
          },
          {
            id: "bloqueos",
            label: "Bloqueos COD",
            badge: (
              <AdminStatusBadge label={numberFormatter.format(blockedPage.total)} tone="neutral" />
            ),
            content: (
              <AdminCard
                id="identidades-bloqueadas"
                headingId="blocked-identities"
                title="Identidades bloqueadas para COD"
                badge={
                  <AdminStatusBadge
                    label={numberFormatter.format(blockedPage.total)}
                    tone="neutral"
                  />
                }
              >
                <div className="space-y-4">
                  {canWrite ? (
                    <div className="rounded-xl border border-border bg-secondary/20 p-5">
                      <BlockIdentityForm />
                    </div>
                  ) : null}

                  <AdminFilterBar
                    action="/admin/pagos"
                    formKey={`blocked|${q}|${estado}|${page}|${bloqueosEstado}`}
                    clearHref={
                      hasBlockedFilters
                        ? paymentsHref({
                            q,
                            estado,
                            page,
                            bloqueosEstado: "ALL",
                            bloqueosPagina: 1,
                          })
                        : undefined
                    }
                    clearLabel="Limpiar"
                  >
                    {q ? <input type="hidden" name="q" value={q} /> : null}
                    {estado !== "ALL" ? <input type="hidden" name="estado" value={estado} /> : null}
                    {page > 1 ? <input type="hidden" name="page" value={String(page)} /> : null}
                    <Select
                      name="bloqueosEstado"
                      defaultValue={bloqueosEstado}
                      aria-label="Filtrar identidades bloqueadas"
                      fullWidth={false}
                    >
                      <option value="ALL">Todos los bloqueos</option>
                      <option value="ACTIVE">Solo bloqueos activos</option>
                    </Select>
                    <Button type="submit" variant="outline">
                      Filtrar
                    </Button>
                  </AdminFilterBar>

                  {blockedPage.items.length === 0 ? (
                    <AdminEmptyState
                      title="Sin identidades bloqueadas"
                      description={
                        hasBlockedFilters
                          ? "No hay identidades con bloqueos activos."
                          : "No hay identidades bloqueadas."
                      }
                    />
                  ) : (
                    <ul className="space-y-3">
                      {blockedPage.items.map((identity) => (
                        <li
                          key={identity.id}
                          className="rounded-xl border border-border bg-secondary/20 p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-semibold text-foreground">
                                  {identityKindLabels[identity.kind] ?? identity.kind}
                                </h3>
                                <AdminStatusBadge
                                  status={identity.active ? "BLOCKED" : "ARCHIVED"}
                                  label={identity.active ? "Bloqueo activo" : "Bloqueo histórico"}
                                  dot
                                />
                              </div>
                              <p className="text-sm break-words text-muted-foreground">
                                {identity.reason}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {identity.expiresAt
                                  ? `Expira ${bogotaDateFormatter.format(identity.expiresAt)}`
                                  : "Sin expiración"}{" "}
                                · El hash no se muestra.
                              </p>
                            </div>
                            {canWrite && identity.active ? (
                              <UnblockIdentityForm blockedIdentityId={identity.id} />
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {blockedPage.total > 0 ? (
                    <nav
                      aria-label="Paginación de identidades bloqueadas"
                      className="flex flex-wrap items-center justify-between gap-3 pt-2"
                    >
                      <span className="text-sm text-muted-foreground">
                        Página {blockedPage.page} de {blockedPage.totalPages} ·{" "}
                        {numberFormatter.format(blockedPage.total)}{" "}
                        {blockedPage.total === 1 ? "identidad bloqueada" : "identidades bloqueadas"}
                      </span>
                      <div className="flex gap-2">
                        {blockedPage.page > 1 ? (
                          <Button asChild variant="outline" size="sm">
                            <Link
                              href={paymentsHref({
                                q,
                                estado,
                                page,
                                bloqueosEstado,
                                bloqueosPagina: blockedPage.page - 1,
                              })}
                            >
                              Anterior
                            </Link>
                          </Button>
                        ) : null}
                        {blockedPage.page < blockedPage.totalPages ? (
                          <Button asChild variant="outline" size="sm">
                            <Link
                              href={paymentsHref({
                                q,
                                estado,
                                page,
                                bloqueosEstado,
                                bloqueosPagina: blockedPage.page + 1,
                              })}
                            >
                              Siguiente
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </nav>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
