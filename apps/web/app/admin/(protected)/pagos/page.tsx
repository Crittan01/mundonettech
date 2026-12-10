import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { hasAdminPermission, maskEmail, maskIdentifier } from "@mundonettech/core";
import {
  assertAdminActorInTransaction,
  inInventoryTransaction,
  type Prisma,
} from "@mundonettech/db";
import { Banknote, Ban, Landmark, RefreshCw, RotateCcw } from "lucide-react";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { StoreCreditAdjustmentForm } from "@/components/admin/payment-operations-forms";
import { BlockedIdentitiesPanel } from "@/components/admin/payments/blocked-identities-panel";
import { CodToggleCard } from "@/components/admin/payments/cod-toggle-card";
import { CollectionQueuePanel } from "@/components/admin/payments/collection-queue-panel";
import { CompensationsQueuePanel } from "@/components/admin/payments/compensations-queue-panel";
import {
  allowedBlockedFilters,
  allowedSectionFilters,
  codStatusLabels,
  identityKindLabels,
  labelFor,
  parsePositivePage,
  paymentsHref,
  type BlockedFilter,
  type PaymentTab,
  type SectionFilter,
  type SerializedBankAttempt,
  type SerializedBlockedIdentity,
  type SerializedCodAttempt,
  type SerializedCompensationItem,
  type SerializedRefundItem,
  type SerializedVoidAttempt,
} from "@/components/admin/payments/payments-presenters";
import {
  AdminCard,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminTabs,
} from "@/components/admin/ui";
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

const bogotaDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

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
  const rawTab = single(raw.tab)?.trim().toLowerCase();
  const requestedTab: PaymentTab | undefined =
    rawTab === "recaudo" ||
    rawTab === "compensaciones" ||
    rawTab === "credito" ||
    rawTab === "bloqueos"
      ? rawTab
      : undefined;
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
      { transactions: { none: { kind: "REFUND", status: { not: "CANCELLED" } } } },
      {
        transactions: {
          none: { kind: "VOID", status: { in: ["PENDING", "PROCESSING", "SUCCEEDED"] } },
        },
      },
    ],
  };

  const db = getDatabase();
  const [queueData, blockedPage] = await Promise.all([
    inInventoryTransaction(db, async (tx) => {
      await assertAdminActorInTransaction(tx, session.profile.id, "payments:read");
      const bankTotal = showBank ? await tx.paymentAttempt.count({ where: bankWhere }) : 0;
      const codTotal = showCod ? await tx.paymentAttempt.count({ where: codWhere }) : 0;
      const refundsTotal = showRefunds ? await tx.orderRefund.count({ where: refundsWhere }) : 0;
      const compensationsTotal = showCompensations
        ? await tx.paymentTransaction.count({ where: compensationsWhere })
        : 0;
      const voidsTotal = showVoids ? await tx.paymentAttempt.count({ where: voidsWhere }) : 0;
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
      const bankAttempts =
        showBank && bankTotal > 0
          ? await tx.paymentAttempt.findMany({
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
          : [];
      const codAttempts =
        showCod && codTotal > 0
          ? await tx.paymentAttempt.findMany({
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
          : [];
      const refunds =
        showRefunds && refundsTotal > 0
          ? await tx.orderRefund.findMany({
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
          : [];
      const compensations =
        showCompensations && compensationsTotal > 0
          ? await tx.paymentTransaction.findMany({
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
          : [];
      const successfulAttempts =
        showVoids && voidsTotal > 0
          ? await tx.paymentAttempt.findMany({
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
          : [];
      const storeSettings = await tx.storeSettings.findUnique({
        where: { key: "default" },
        select: { codEnabled: true },
      });
      return {
        codEnabled: storeSettings?.codEnabled ?? storeConfig.storefront.codEnabled,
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

  const { totals, maxQueueTotal, page, totalPages } = queueData;
  const canWrite = hasAdminPermission(session.profile.role, "payments:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const creditOperationKey = `admin-credit:${randomUUID()}`;
  const hasFilters = Boolean(q || estado !== "ALL");
  const hasBlockedFilters = bloqueosEstado !== "ALL";
  const defaultTab: PaymentTab =
    requestedTab ??
    (["REFUNDS", "COMPENSATIONS", "VOIDS"].includes(estado)
      ? "compensaciones"
      : hasBlockedFilters || blockedPage.page > 1
        ? "bloqueos"
        : "recaudo");

  const serializedBank: SerializedBankAttempt[] = queueData.bankAttempts.map((attempt) => ({
    id: attempt.id,
    amountCents: attempt.amountCents.toString(),
    maskedReference: maskIdentifier(attempt.reference),
    orderId: attempt.order.id,
    orderNumber: attempt.order.orderNumber,
    maskedEmail: attempt.order.emailSnapshot
      ? maskEmail(attempt.order.emailSnapshot)
      : "Sin correo",
  }));
  const serializedCod: SerializedCodAttempt[] = queueData.codAttempts.map((attempt) => {
    const codStatus = attempt.codReconciliation?.status ?? "PENDING_COLLECTION";
    return {
      id: attempt.id,
      amountCents: attempt.amountCents.toString(),
      orderId: attempt.order.id,
      orderNumber: attempt.order.orderNumber,
      maskedEmail: attempt.order.emailSnapshot
        ? maskEmail(attempt.order.emailSnapshot)
        : "Sin correo",
      codStatus,
      codLabel:
        codStatusLabels[codStatus] ??
        attempt.codReconciliation?.status ??
        paymentAttemptStatusLabels.PENDING,
      hasReconciliation: Boolean(attempt.codReconciliation),
    };
  });
  const serializedRefunds: SerializedRefundItem[] = queueData.refunds.map((refund) => ({
    id: refund.id,
    reasonLabel: labelFor(refundReasonLabels, refund.reason),
    status: refund.status,
    statusLabel: labelFor(refundStatusLabels, refund.status),
    totalCents: refund.totalCents.toString(),
    orderId: refund.order.id,
    orderNumber: refund.order.orderNumber,
    maskedEmail: refund.order.emailSnapshot ? maskEmail(refund.order.emailSnapshot) : "Sin correo",
    canExecute: ["REQUESTED", "APPROVED", "FAILED"].includes(refund.status),
    requiresApproval: refund.status === "REQUESTED",
  }));
  const serializedCompensations: SerializedCompensationItem[] = queueData.compensations.map(
    (transaction) => ({
      id: transaction.id,
      kindLabel: labelFor(paymentTransactionKindLabels, transaction.kind),
      providerLabel: labelFor(paymentProviderLabels, transaction.provider),
      amountCents: transaction.amountCents.toString(),
      status: transaction.status,
      statusLabel: labelFor(paymentTransactionStatusLabels, transaction.status),
      orderId: transaction.attempt.order.id,
      orderNumber: transaction.attempt.order.orderNumber,
    }),
  );
  const serializedVoids: SerializedVoidAttempt[] = queueData.successfulAttempts.map((attempt) => ({
    id: attempt.id,
    providerLabel: labelFor(paymentProviderLabels, attempt.provider),
    maskedReference: maskIdentifier(attempt.reference),
    amountCents: attempt.amountCents.toString(),
    orderId: attempt.order.id,
    orderNumber: attempt.order.orderNumber,
  }));
  const serializedBlocked: SerializedBlockedIdentity[] = blockedPage.items.map((identity) => ({
    id: identity.id,
    kindLabel: identityKindLabels[identity.kind] ?? identity.kind,
    active: identity.active,
    reason: identity.reason,
    expiresAtLabel: identity.expiresAt
      ? `Expira ${bogotaDateFormatter.format(identity.expiresAt)}`
      : "Sin expiración",
  }));
  const queryContext = {
    q,
    estado,
    page,
    totalPages,
    maxQueueTotal,
    bloqueosEstado,
    bloqueosPagina: blockedPage.page,
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Tesorería y recaudo"
        title="Operación de pagos"
        description="Confirmaciones, conciliaciones y compensaciones con importes exactos en pesos colombianos, trazabilidad transaccional y MFA reciente. Ninguna acción manual acredita fondos sin referencia verificable."
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      <CodToggleCard codEnabled={queueData.codEnabled} canWrite={canWrite} />

      <section
        aria-label="Resumen de colas de pago"
        className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
      >
        <AdminKpiCard
          variant="hero"
          label="Transferencias"
          value={numberFormatter.format(totals.bank)}
          hint="Por verificar en banco"
          icon={<Landmark className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Remesas COD"
          value={numberFormatter.format(totals.cod)}
          tone={totals.cod > 0 ? "warning" : "neutral"}
          icon={<Banknote className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Reembolsos"
          value={numberFormatter.format(totals.refunds)}
          tone={totals.refunds > 0 ? "info" : "neutral"}
          icon={<RotateCcw className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Compensaciones"
          value={numberFormatter.format(totals.compensations)}
          tone={totals.compensations > 0 ? "warning" : "neutral"}
          icon={<RefreshCw className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Bloqueos COD"
          value={numberFormatter.format(blockedPage.total)}
          tone={blockedPage.total > 0 ? "destructive" : "neutral"}
          icon={<Ban className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          className="sm:col-span-2 lg:col-span-1"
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
        key={defaultTab}
        ariaLabel="Áreas de operación de pagos"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "recaudo",
            label: "Recaudo y remesas",
            badge: numberFormatter.format(totals.bank + totals.cod),
            content: (
              <CollectionQueuePanel
                showBank={showBank}
                showCod={showCod}
                bankAttempts={serializedBank}
                codAttempts={serializedCod}
                bankTotal={totals.bank}
                codTotal={totals.cod}
                canWrite={canWrite}
                canReadOrders={canReadOrders}
                query={queryContext}
              />
            ),
          },
          {
            id: "compensaciones",
            label: "Reembolsos y anulaciones",
            badge: numberFormatter.format(totals.refunds + totals.compensations + totals.voids),
            content: (
              <CompensationsQueuePanel
                showRefunds={showRefunds}
                showCompensations={showCompensations}
                showVoids={showVoids}
                refunds={serializedRefunds}
                compensations={serializedCompensations}
                successfulAttempts={serializedVoids}
                refundsTotal={totals.refunds}
                compensationsTotal={totals.compensations}
                voidsTotal={totals.voids}
                canWrite={canWrite}
                canReadOrders={canReadOrders}
                query={queryContext}
              />
            ),
          },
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
            badge: numberFormatter.format(blockedPage.total),
            content: (
              <BlockedIdentitiesPanel
                items={serializedBlocked}
                total={blockedPage.total}
                page={blockedPage.page}
                totalPages={blockedPage.totalPages}
                canWrite={canWrite}
                query={queryContext}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
