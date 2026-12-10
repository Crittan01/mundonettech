import { randomUUID } from "node:crypto";

import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { PostSaleAdminService } from "@mundonettech/db";
import { Headphones, RotateCcw, ShieldCheck } from "lucide-react";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ReturnsQueueTable,
  SupportTicketsQueueTable,
  WarrantiesQueueTable,
  type SerializedReturnRow,
  type SerializedSupportTicketRow,
  type SerializedWarrantyRow,
} from "@/components/admin/postsale/postsale-queue-table";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  refundStatusLabels,
  returnKindLabels,
  returnStatusLabels,
  supportTicketStatusLabels,
  warrantyRemedyLabels,
  warrantyStatusLabels,
} from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const supportTicketKindLabels: Record<string, string> = {
  QUERY: "Petición / consulta (10 días hábiles)",
  COMPLAINT: "Queja (15 días hábiles)",
  CLAIM: "Reclamo (15 días hábiles)",
  APPEAL: "Recurso (15 días hábiles)",
  SUGGESTION: "Sugerencia (15 días hábiles)",
};

const allowedStates = ["ALL", "OPEN", "CLOSED"] as const;
type QueueState = (typeof allowedStates)[number];

export type PostSaleResourceKind = "TICKETS" | "RETURNS" | "WARRANTIES";

interface ResourceMeta {
  readonly basePath: "/admin/soporte" | "/admin/retractos" | "/admin/garantias";
  readonly title: string;
  readonly description: string;
  readonly searchPlaceholder: string;
  readonly cardId: string;
  readonly headingId: string;
  readonly cardTitle: string;
  readonly emptyTitle: string;
  readonly emptyNoun: string;
  readonly paginationLabel: string;
}

const resourceMeta: Record<PostSaleResourceKind, ResourceMeta> = {
  TICKETS: {
    basePath: "/admin/soporte",
    title: "Soporte y PQR",
    description:
      "Atiende peticiones, quejas y reclamos con SLA legal, respuestas trazables, PII enmascarada y MFA reciente.",
    searchPlaceholder: "Radicado PQR, pedido o asunto",
    cardId: "pqr",
    headingId: "admin-support",
    cardTitle: "Tickets PQR y seguimiento SLA",
    emptyTitle: "Sin tickets PQR",
    emptyNoun: "tickets PQR",
    paginationLabel: "Paginación de soporte y PQR",
  },
  RETURNS: {
    basePath: "/admin/retractos",
    title: "Retractos y cambios",
    description:
      "Modera solicitudes de retracto Ley 1480, devoluciones y cambios con control de versiones, reembolso vinculado y MFA reciente.",
    searchPlaceholder: "Pedido, producto, serial o motivo",
    cardId: "devoluciones",
    headingId: "admin-returns",
    cardTitle: "Solicitudes de retracto y cambio",
    emptyTitle: "Sin retractos ni cambios",
    emptyNoun: "retractos o cambios",
    paginationLabel: "Paginación de retractos y cambios",
  },
  WARRANTIES: {
    basePath: "/admin/garantias",
    title: "Garantías por serial",
    description:
      "Gestiona reclamaciones de garantía trazadas por serial o IMEI, reparación, reposición o reembolso con MFA reciente.",
    searchPlaceholder: "Pedido, serial, IMEI, producto o falla",
    cardId: "garantias",
    headingId: "admin-warranties",
    cardTitle: "Reclamaciones de garantía técnica",
    emptyTitle: "Sin garantías",
    emptyNoun: "garantías",
    paginationLabel: "Paginación de garantías por serial",
  },
};

const pageSize = 20;
const maxPage = Math.floor(100_000 / pageSize) + 1;

function parsePositivePage(value: string | undefined): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function resourceHref(
  basePath: ResourceMeta["basePath"],
  q: string,
  estado: QueueState,
  pagina: number,
): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado !== "ALL") params.set("estado", estado);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export async function PostSaleQueueView({
  kind,
  searchParams,
}: {
  readonly kind: PostSaleResourceKind;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage("postsale:read");
  const meta = resourceMeta[kind];
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  const rawEstado = (single(raw.estado) ?? "ALL").trim().toUpperCase();
  const estado: QueueState = allowedStates.includes(rawEstado as QueueState)
    ? (rawEstado as QueueState)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));

  const db = getDatabase();
  const service = new PostSaleAdminService(db);
  const [firstQueue, dbNow] = await Promise.all([
    service.queue(session.profile.id, {
      ...(q ? { q } : {}),
      status: estado,
      kind,
      skip: (requestedPage - 1) * pageSize,
      take: pageSize,
    }),
    getDatabaseClock(db),
  ]);
  const activeTotal =
    kind === "RETURNS"
      ? firstQueue.totals.returns
      : kind === "WARRANTIES"
        ? firstQueue.totals.warranties
        : firstQueue.totals.tickets;
  const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(activeTotal / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const queue =
    page !== requestedPage
      ? await service.queue(session.profile.id, {
          ...(q ? { q } : {}),
          status: estado,
          kind,
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : firstQueue;

  const canWrite = hasAdminPermission(session.profile.role, "postsale:write");
  const canRefund = hasAdminPermission(session.profile.role, "payments:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const nowMs = dbNow.getTime();
  const hasFilters = Boolean(q || estado !== "ALL");
  const shownCount =
    kind === "RETURNS"
      ? queue.returns.length
      : kind === "WARRANTIES"
        ? queue.warranties.length
        : queue.tickets.length;

  const serializedReturns: SerializedReturnRow[] =
    kind === "RETURNS"
      ? queue.returns.map((request) => {
          const canCancelLinked =
            !request.refund || !["PROCESSING", "COMPLETED"].includes(request.refund.status);
          const transitions =
            request.status === "REQUESTED"
              ? (["APPROVE", "REJECT", "CANCEL"] as const)
              : request.status === "AWAITING_RETURN"
                ? canCancelLinked
                  ? (["RECEIVE", "CANCEL"] as const)
                  : (["RECEIVE"] as const)
                : request.status === "RECEIVED" &&
                    (request.kind === "EXCHANGE" || request.refund?.status === "COMPLETED")
                  ? (["COMPLETE"] as const)
                  : ([] as const);
          const refundOverdue =
            Boolean(request.retractRefundDueAt) &&
            ["REQUESTED", "AWAITING_RETURN", "RECEIVED"].includes(request.status) &&
            request.refund?.status !== "COMPLETED" &&
            request.retractRefundDueAt!.getTime() < nowMs;
          const blockedHint =
            request.status === "RECEIVED" &&
            request.kind === "REFUND" &&
            request.refund?.status !== "COMPLETED"
              ? "Completa primero el reembolso vinculado desde el pedido para poder cerrar este retracto."
              : !canRefund && request.kind === "REFUND" && request.status === "REQUESTED"
                ? "La aprobación con reembolso requiere un rol con permiso de pagos."
                : undefined;
          return {
            id: request.id,
            version: request.version,
            kind: request.kind,
            kindLabel: returnKindLabels[request.kind] ?? request.kind,
            status: request.status,
            statusLabel: returnStatusLabels[request.status] ?? request.status,
            orderId: request.order.id,
            orderNumber: request.order.orderNumber,
            customerEmail: request.order.emailSnapshot,
            createdAtLabel: dateFormatter.format(request.createdAt),
            createdAtMs: request.createdAt.getTime(),
            retractRefundDueLabel: request.retractRefundDueAt
              ? dateFormatter.format(request.retractRefundDueAt)
              : null,
            refundOverdue,
            reason: request.reason,
            resolutionNote: request.resolutionNote,
            items: request.items.map((item) => ({
              id: item.id,
              title: item.orderItem.titleSnapshot,
              quantity: item.quantity,
              deliveredAtLabel: dateFormatter.format(item.deliveredAt),
              replacementSku: item.replacementVariant?.sku ?? null,
              legalExceptionReview:
                item.orderItem.variant.product.retractPolicy === "LEGAL_EXCEPTION_REVIEW",
              unitsSummary: item.units.length
                ? item.units
                    .map((unit) =>
                      unit.serializedUnit.imei
                        ? `${unit.serializedUnit.serial} (IMEI ${unit.serializedUnit.imei})`
                        : unit.serializedUnit.serial,
                    )
                    .join(", ")
                : null,
            })),
            refund: request.refund
              ? {
                  status: request.refund.status,
                  statusLabel: refundStatusLabels[request.refund.status] ?? request.refund.status,
                  totalFormatted: formatCopCents(request.refund.totalCents),
                }
              : null,
            transitions,
            blockedHint,
          };
        })
      : [];

  const serializedWarranties: SerializedWarrantyRow[] =
    kind === "WARRANTIES"
      ? queue.warranties.map((claim) => {
          const canCancelLinked =
            !claim.refund || !["PROCESSING", "COMPLETED"].includes(claim.refund.status);
          const transitions =
            claim.status === "REQUESTED"
              ? (["UNDER_REVIEW", "APPROVE", "REJECT", "CANCEL"] as const)
              : claim.status === "UNDER_REVIEW"
                ? (["APPROVE", "REJECT", "CANCEL"] as const)
                : claim.status === "APPROVED"
                  ? [
                      ...(claim.remedy !== "REFUND" || claim.refund?.status === "COMPLETED"
                        ? (["RESOLVE"] as const)
                        : []),
                      ...(canCancelLinked ? (["CANCEL"] as const) : []),
                    ]
                  : ([] as const);
          const blockedHint =
            claim.status === "APPROVED" &&
            claim.remedy === "REFUND" &&
            claim.refund?.status !== "COMPLETED"
              ? "Completa primero el reembolso vinculado desde el pedido para poder resolver esta garantía."
              : !canRefund &&
                  claim.remedy === "REFUND" &&
                  ["REQUESTED", "UNDER_REVIEW"].includes(claim.status)
                ? "La aprobación con reembolso requiere un rol con permiso de pagos."
                : undefined;
          return {
            id: claim.id,
            version: claim.version,
            remedy: claim.remedy,
            remedyLabel: warrantyRemedyLabels[claim.remedy] ?? claim.remedy,
            status: claim.status,
            statusLabel: warrantyStatusLabels[claim.status] ?? claim.status,
            orderId: claim.order.id,
            orderNumber: claim.order.orderNumber,
            productTitle: claim.orderItem.titleSnapshot,
            serial: claim.serializedUnit.serial,
            imei: claim.serializedUnit.imei,
            warrantyDueLabel: dateFormatter.format(claim.warrantyDueAt),
            warrantyDueMs: claim.warrantyDueAt.getTime(),
            issueDescription: claim.issueDescription,
            resolutionNote: claim.resolutionNote,
            refund: claim.refund
              ? {
                  status: claim.refund.status,
                  statusLabel: refundStatusLabels[claim.refund.status] ?? claim.refund.status,
                  totalFormatted: formatCopCents(claim.refund.totalCents),
                }
              : null,
            transitions,
            blockedHint,
          };
        })
      : [];

  const serializedTickets: SerializedSupportTicketRow[] =
    kind === "TICKETS"
      ? queue.tickets.map((ticket) => {
          const slaOverdue =
            !["RESOLVED", "CLOSED"].includes(ticket.status) && ticket.slaDueAt.getTime() < nowMs;
          return {
            id: ticket.id,
            version: ticket.version,
            ticketNumber: ticket.ticketNumber,
            kindLabel: supportTicketKindLabels[ticket.kind] ?? ticket.kind,
            status: ticket.status,
            statusLabel: supportTicketStatusLabels[ticket.status] ?? ticket.status,
            slaOverdue,
            slaDueLabel: dateFormatter.format(ticket.slaDueAt),
            slaDueMs: ticket.slaDueAt.getTime(),
            subject: ticket.subject,
            contactEmail: ticket.contactEmailSnapshot,
            assignedToName: ticket.assignedTo?.displayName ?? null,
            orderId: ticket.order?.id ?? null,
            orderNumber: ticket.order?.orderNumber ?? null,
            idempotencyKey: randomUUID(),
            canReply: ticket.status !== "RESOLVED",
            canClose: ticket.status === "RESOLVED",
            messages: ticket.messages.map((message) => ({
              id: message.id,
              authorLabel: message.authorType === "ADMIN" ? "Soporte" : "Cliente",
              createdAtLabel: dateFormatter.format(message.createdAt),
              body: message.body,
            })),
          };
        })
      : [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Servicio al cliente"
        title={meta.title}
        description={meta.description}
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura para tu rol actual.
        </AdminNoticeBanner>
      )}

      <section aria-label="Resumen de servicio al cliente" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant={kind === "TICKETS" ? "hero" : "default"}
          label="Soporte y PQR"
          value={numberFormatter.format(queue.totals.tickets)}
          tone={kind === "TICKETS" ? "primary" : queue.totals.tickets > 0 ? "info" : "neutral"}
          hint={kind === "TICKETS" ? "Cola activa" : "Peticiones, quejas y reclamos"}
          icon={<Headphones className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          variant={kind === "RETURNS" ? "hero" : "default"}
          label="Retractos y cambios"
          value={numberFormatter.format(queue.totals.returns)}
          tone={kind === "RETURNS" ? "primary" : queue.totals.returns > 0 ? "warning" : "neutral"}
          hint={kind === "RETURNS" ? "Cola activa" : "Ley 1480 y cambios por variante"}
          icon={<RotateCcw className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          variant={kind === "WARRANTIES" ? "hero" : "default"}
          label="Garantías por serial"
          value={numberFormatter.format(queue.totals.warranties)}
          tone={
            kind === "WARRANTIES" ? "primary" : queue.totals.warranties > 0 ? "info" : "neutral"
          }
          hint={kind === "WARRANTIES" ? "Cola activa" : "Revisión por serial e IMEI"}
          icon={<ShieldCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <AdminFilterBar
        action={meta.basePath}
        formKey={`${kind}|${q}|${estado}`}
        clearHref={hasFilters ? meta.basePath : undefined}
        clearLabel="Limpiar"
      >
        <label htmlFor="postsale-q" className="sr-only">
          Buscar en {meta.title.toLowerCase()}
        </label>
        <Input
          id="postsale-q"
          name="q"
          defaultValue={q}
          maxLength={120}
          placeholder={meta.searchPlaceholder}
          className="w-full min-w-0 basis-full sm:w-auto sm:min-w-60 sm:flex-1 sm:basis-auto"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado"
          fullWidth={false}
        >
          <option value="ALL">Todos los casos (abiertos primero)</option>
          <option value="OPEN">Abiertos</option>
          <option value="CLOSED">Cerrados</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      <AdminCard
        id={meta.cardId}
        headingId={meta.headingId}
        title={meta.cardTitle}
        badge={
          <AdminStatusBadge
            label={numberFormatter.format(activeTotal)}
            tone="neutral"
            className="tabular-nums"
          />
        }
        description={
          activeTotal > 0
            ? `Mostrando ${numberFormatter.format(shownCount)} de ${numberFormatter.format(activeTotal)}. Abre cualquier registro en panel lateral para moderar o responder.`
            : undefined
        }
      >
        {shownCount === 0 ? (
          <AdminEmptyState
            title={meta.emptyTitle}
            description={
              activeTotal > 0
                ? `No hay más ${meta.emptyNoun} en la página ${page} (${numberFormatter.format(activeTotal)} en total).`
                : hasFilters
                  ? `No hay ${meta.emptyNoun} con estos criterios.`
                  : `No hay ${meta.emptyNoun} registrados.`
            }
          />
        ) : kind === "RETURNS" ? (
          <ReturnsQueueTable
            items={serializedReturns}
            canWrite={canWrite}
            canRefund={canRefund}
            canReadOrders={canReadOrders}
          />
        ) : kind === "WARRANTIES" ? (
          <WarrantiesQueueTable
            items={serializedWarranties}
            canWrite={canWrite}
            canRefund={canRefund}
            canReadOrders={canReadOrders}
          />
        ) : (
          <SupportTicketsQueueTable
            items={serializedTickets}
            canWrite={canWrite}
            canReadOrders={canReadOrders}
          />
        )}
      </AdminCard>

      {activeTotal > 0 ? (
        <AdminPagination
          ariaLabel={meta.paginationLabel}
          page={page}
          totalPages={totalPages}
          previousHref={page > 1 ? resourceHref(meta.basePath, q, estado, page - 1) : undefined}
          nextHref={
            page < totalPages ? resourceHref(meta.basePath, q, estado, page + 1) : undefined
          }
        />
      ) : null}
    </div>
  );
}
