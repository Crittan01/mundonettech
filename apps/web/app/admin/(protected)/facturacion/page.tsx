import { hasAdminPermission, maskEmail, maskIdentifier } from "@mundonettech/core";
import type { FiscalDocumentStatus, Prisma } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { FiscalDocumentsPanel } from "@/components/admin/invoicing/fiscal-documents-panel";
import {
  allowedFiscalStates,
  allowedQueues,
  fiscalHref,
  queueLabels,
  type FiscalQueue,
  type PendingCreditNoteRefundItem,
  type PendingInvoiceOrderItem,
  type SerializedFiscalDocument,
} from "@/components/admin/invoicing/invoicing-presenters";
import {
  PendingCreditNoteRefundsCard,
  PendingInvoiceOrdersCard,
} from "@/components/admin/invoicing/pending-queues-panel";
import {
  AdminFilterBar,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { fiscalDocStatusLabels, refundReasonLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Facturación electrónica DIAN" };

const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function InvoicesPage({ searchParams }: PageProps<"/admin/facturacion">) {
  const session = await requireAdminPage("invoices:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);
  const rawEstado = single(raw.estado) ?? "";
  const estado = allowedFiscalStates.includes(rawEstado as FiscalDocumentStatus)
    ? (rawEstado as FiscalDocumentStatus)
    : "";
  const rawCola = single(raw.cola) ?? "";
  const cola: FiscalQueue = (allowedQueues as readonly string[]).includes(rawCola)
    ? (rawCola as FiscalQueue)
    : "ALL";
  const rawPage = single(raw.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(10_000, Number.isSafeInteger(parsedPage) ? parsedPage : 1),
  );
  const pageSize = 20;

  const pendingOrdersWhere: Prisma.OrderWhereInput = {
    taxRegime: "RESPONSABLE_IVA",
    paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED"] },
    taxInvoice: null,
    ...(q ? { orderNumber: { contains: q, mode: "insensitive" } } : {}),
  };
  const invoicesWhere: Prisma.TaxInvoiceWhereInput = {
    ...(estado ? { status: estado } : {}),
    ...(q
      ? {
          OR: [
            { fullNumber: { contains: q, mode: "insensitive" } },
            { cufe: { contains: q, mode: "insensitive" } },
            { order: { orderNumber: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const pendingRefundsWhere: Prisma.OrderRefundWhereInput = {
    status: "COMPLETED",
    creditNote: null,
    order: {
      taxInvoice: { status: "ACCEPTED" },
      ...(q ? { orderNumber: { contains: q, mode: "insensitive" } } : {}),
    },
  };
  const creditNotesWhere: Prisma.CreditNoteWhereInput = {
    ...(estado ? { status: estado } : {}),
    ...(q
      ? {
          OR: [
            { fullNumber: { contains: q, mode: "insensitive" } },
            { cude: { contains: q, mode: "insensitive" } },
            { invoice: { order: { orderNumber: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };

  const db = getDatabase();
  const [now, pendingOrdersTotal, invoicesTotal, pendingRefundsTotal, creditNotesTotal] =
    await Promise.all([
      getDatabaseClock(db),
      db.order.count({ where: pendingOrdersWhere }),
      db.taxInvoice.count({ where: invoicesWhere }),
      db.orderRefund.count({ where: pendingRefundsWhere }),
      db.creditNote.count({ where: creditNotesWhere }),
    ]);

  const pendingOrdersTotalPages = Math.max(1, Math.ceil(pendingOrdersTotal / pageSize));
  const invoicesTotalPages = Math.max(1, Math.ceil(invoicesTotal / pageSize));
  const pendingRefundsTotalPages = Math.max(1, Math.ceil(pendingRefundsTotal / pageSize));
  const creditNotesTotalPages = Math.max(1, Math.ceil(creditNotesTotal / pageSize));

  const activeTotalPages =
    cola === "PENDING_ORDERS"
      ? pendingOrdersTotalPages
      : cola === "INVOICES"
        ? invoicesTotalPages
        : cola === "PENDING_REFUNDS"
          ? pendingRefundsTotalPages
          : cola === "CREDIT_NOTES"
            ? creditNotesTotalPages
            : Math.max(
                pendingOrdersTotalPages,
                invoicesTotalPages,
                pendingRefundsTotalPages,
                creditNotesTotalPages,
              );
  const page = Math.min(requestedPage, activeTotalPages);
  const skip = (page - 1) * pageSize;

  const showPendingOrders = cola === "ALL" || cola === "PENDING_ORDERS";
  const showInvoices = cola === "ALL" || cola === "INVOICES";
  const showPendingRefunds = cola === "ALL" || cola === "PENDING_REFUNDS";
  const showCreditNotes = cola === "ALL" || cola === "CREDIT_NOTES";

  const [pendingOrders, invoices, pendingRefunds, creditNotes] = await Promise.all([
    showPendingOrders && pendingOrdersTotal > skip
      ? db.order.findMany({
          where: pendingOrdersWhere,
          select: {
            id: true,
            orderNumber: true,
            totalCents: true,
            emailSnapshot: true,
            buyerDocumentNumberSnapshot: true,
          },
          orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
          skip,
          take: pageSize,
        })
      : Promise.resolve([]),
    showInvoices && invoicesTotal > skip
      ? db.taxInvoice.findMany({
          where: invoicesWhere,
          select: {
            id: true,
            fullNumber: true,
            status: true,
            totalCents: true,
            failureCode: true,
            cufe: true,
            order: {
              select: {
                id: true,
                orderNumber: true,
                emailSnapshot: true,
                buyerDocumentNumberSnapshot: true,
              },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: pageSize,
        })
      : Promise.resolve([]),
    showPendingRefunds && pendingRefundsTotal > skip
      ? db.orderRefund.findMany({
          where: pendingRefundsWhere,
          select: {
            id: true,
            totalCents: true,
            reason: true,
            order: { select: { id: true, orderNumber: true } },
          },
          orderBy: [{ processedAt: "asc" }, { id: "asc" }],
          skip,
          take: pageSize,
        })
      : Promise.resolve([]),
    showCreditNotes && creditNotesTotal > skip
      ? db.creditNote.findMany({
          where: creditNotesWhere,
          select: {
            id: true,
            fullNumber: true,
            status: true,
            totalCents: true,
            failureCode: true,
            cude: true,
            invoice: { select: { order: { select: { id: true, orderNumber: true } } } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: pageSize,
        })
      : Promise.resolve([]),
  ]);

  const mfaAgeMs = session.lastMfaAt ? now.getTime() - session.lastMfaAt.getTime() : null;
  const recentMfa = mfaAgeMs !== null && mfaAgeMs >= -30_000 && mfaAgeMs <= 600_000;
  const canWrite = hasAdminPermission(session.profile.role, "invoices:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const hasFilters = Boolean(q || estado || cola !== "ALL");

  const serializedPendingOrders: PendingInvoiceOrderItem[] = pendingOrders.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    totalCents: order.totalCents.toString(),
    maskedEmail: order.emailSnapshot ? maskEmail(order.emailSnapshot) : "Sin correo",
    maskedDocument: order.buyerDocumentNumberSnapshot
      ? maskIdentifier(order.buyerDocumentNumberSnapshot)
      : "Documento incompleto",
  }));

  const serializedPendingRefunds: PendingCreditNoteRefundItem[] = pendingRefunds.map((refund) => ({
    id: refund.id,
    orderId: refund.order.id,
    orderNumber: refund.order.orderNumber,
    totalCents: refund.totalCents.toString(),
    reasonLabel: refundReasonLabels[refund.reason] ?? refund.reason,
  }));

  const serializedInvoices: SerializedFiscalDocument[] = invoices.map((invoice) => ({
    kind: "invoice",
    id: invoice.id,
    fullNumber: invoice.fullNumber,
    status: invoice.status,
    statusLabel: fiscalDocStatusLabels[invoice.status] ?? invoice.status,
    totalCents: invoice.totalCents.toString(),
    failureCode: invoice.failureCode,
    hash: invoice.cufe,
    hashLabel: "CUFE",
    orderId: invoice.order.id,
    orderNumber: invoice.order.orderNumber,
    maskedEmail: invoice.order.emailSnapshot ? maskEmail(invoice.order.emailSnapshot) : null,
    maskedDocument: invoice.order.buyerDocumentNumberSnapshot
      ? maskIdentifier(invoice.order.buyerDocumentNumberSnapshot)
      : null,
    downloadHref: `/admin/facturacion/documentos/invoice/${invoice.id}`,
  }));

  const serializedCreditNotes: SerializedFiscalDocument[] = creditNotes.map((note) => ({
    kind: "credit-note",
    id: note.id,
    fullNumber: note.fullNumber,
    status: note.status,
    statusLabel: fiscalDocStatusLabels[note.status] ?? note.status,
    totalCents: note.totalCents.toString(),
    failureCode: note.failureCode,
    hash: note.cude,
    hashLabel: "CUDE",
    orderId: note.invoice.order.id,
    orderNumber: note.invoice.order.orderNumber,
    maskedEmail: null,
    maskedDocument: null,
    downloadHref: `/admin/facturacion/documentos/credit-note/${note.id}`,
  }));

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Cumplimiento tributario"
        title="Facturación electrónica DIAN"
        description="UBL 2.1, CUFE/CUDE SHA-384, consecutivos serializados y XML firmado por el proveedor autorizado. Los resultados inciertos se concilian antes de retransmitir."
      />

      <CmsStepUp session={session} />

      <section aria-label="Resumen fiscal" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminKpiCard
          label="Órdenes por facturar"
          value={numberFormatter.format(pendingOrdersTotal)}
          tone={pendingOrdersTotal > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Facturas"
          value={numberFormatter.format(invoicesTotal)}
          tone={invoicesTotal > 0 ? "info" : "neutral"}
        />
        <AdminKpiCard
          label="Reembolsos por nota crédito"
          value={numberFormatter.format(pendingRefundsTotal)}
          tone={pendingRefundsTotal > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Notas crédito"
          value={numberFormatter.format(creditNotesTotal)}
          tone={creditNotesTotal > 0 ? "primary" : "neutral"}
        />
      </section>

      <AdminFilterBar
        action="/admin/facturacion"
        formKey={`${q}|${estado}|${cola}`}
        clearHref={hasFilters ? "/admin/facturacion" : undefined}
        clearLabel="Limpiar"
      >
        <label htmlFor="fiscal-q" className="sr-only">
          Buscar documentos fiscales
        </label>
        <Input
          id="fiscal-q"
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder="Pedido, consecutivo, CUFE o CUDE"
          className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-60"
        />
        <Select
          name="cola"
          defaultValue={cola}
          aria-label="Filtrar por cola de facturación"
          fullWidth={false}
        >
          {allowedQueues.map((item) => (
            <option key={item} value={item}>
              {queueLabels[item]}
            </option>
          ))}
        </Select>
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado DIAN"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          {allowedFiscalStates.map((st) => (
            <option key={st} value={st}>
              {fiscalDocStatusLabels[st]}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      <AdminLinkTabs
        ariaLabel="Secciones de facturación electrónica"
        items={[
          ...(showPendingOrders
            ? [
                {
                  href: "#ordenes-por-facturar",
                  label: "Por facturar",
                  badge: (
                    <AdminStatusBadge
                      label={numberFormatter.format(pendingOrdersTotal)}
                      tone="neutral"
                    />
                  ),
                },
              ]
            : []),
          ...(showInvoices
            ? [
                {
                  href: "#facturas",
                  label: "Facturas",
                  badge: (
                    <AdminStatusBadge
                      label={numberFormatter.format(invoicesTotal)}
                      tone="neutral"
                    />
                  ),
                },
              ]
            : []),
          ...(showPendingRefunds
            ? [
                {
                  href: "#reembolsos-nota-credito",
                  label: "Notas por preparar",
                  badge: (
                    <AdminStatusBadge
                      label={numberFormatter.format(pendingRefundsTotal)}
                      tone="neutral"
                    />
                  ),
                },
              ]
            : []),
          ...(showCreditNotes
            ? [
                {
                  href: "#notas-credito",
                  label: "Notas crédito",
                  badge: (
                    <AdminStatusBadge
                      label={numberFormatter.format(creditNotesTotal)}
                      tone="neutral"
                    />
                  ),
                },
              ]
            : []),
        ]}
      />

      {showPendingOrders ? (
        <PendingInvoiceOrdersCard
          orders={serializedPendingOrders}
          total={pendingOrdersTotal}
          page={page}
          canWrite={canWrite}
          canReadOrders={canReadOrders}
        />
      ) : null}

      <FiscalDocumentsPanel
        showInvoices={showInvoices}
        showCreditNotes={showCreditNotes}
        invoices={serializedInvoices}
        invoicesTotal={invoicesTotal}
        creditNotes={serializedCreditNotes}
        creditNotesTotal={creditNotesTotal}
        page={page}
        hasFilters={hasFilters}
        canWrite={canWrite}
        canReadOrders={canReadOrders}
        recentMfa={recentMfa}
        betweenSectionsSlot={
          showPendingRefunds ? (
            <PendingCreditNoteRefundsCard
              refunds={serializedPendingRefunds}
              total={pendingRefundsTotal}
              page={page}
              canWrite={canWrite}
              canReadOrders={canReadOrders}
            />
          ) : null
        }
      />

      {activeTotalPages > 1 ? (
        <nav
          aria-label="Paginación de facturación"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-sm text-muted-foreground tabular-nums">
            Página {page} de {activeTotalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={fiscalHref(q, estado, cola, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < activeTotalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={fiscalHref(q, estado, cola, page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
