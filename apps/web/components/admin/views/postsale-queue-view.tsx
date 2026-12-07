import { randomUUID } from "node:crypto";

import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { PostSaleAdminService } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ReturnModerationForm,
  SupportAdminForm,
  WarrantyModerationForm,
} from "@/components/admin/postsale-moderation-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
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
  const canReadReviews = hasAdminPermission(session.profile.role, "reviews:read");
  const nowMs = dbNow.getTime();
  const hasFilters = Boolean(q || estado !== "ALL");
  const shownCount =
    kind === "RETURNS"
      ? queue.returns.length
      : kind === "WARRANTIES"
        ? queue.warranties.length
        : queue.tickets.length;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Servicio al cliente"
        title={meta.title}
        description={meta.description}
        links={
          <>
            {kind !== "TICKETS" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/soporte">Soporte y PQR</Link>
              </Button>
            ) : null}
            {kind !== "RETURNS" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/retractos">Retractos y cambios</Link>
              </Button>
            ) : null}
            {kind !== "WARRANTIES" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/garantias">Garantías por serial</Link>
              </Button>
            ) : null}
            {canReadReviews ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/resenas">Reseñas</Link>
              </Button>
            ) : null}
          </>
        }
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <section aria-label="Resumen de servicio al cliente" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Soporte y PQR"
          value={numberFormatter.format(queue.totals.tickets)}
          tone={kind === "TICKETS" ? "primary" : queue.totals.tickets > 0 ? "info" : "neutral"}
          hint={kind === "TICKETS" ? "Cola activa" : "Peticiones, quejas y reclamos"}
        />
        <AdminKpiCard
          label="Retractos y cambios"
          value={numberFormatter.format(queue.totals.returns)}
          tone={kind === "RETURNS" ? "primary" : queue.totals.returns > 0 ? "warning" : "neutral"}
          hint={kind === "RETURNS" ? "Cola activa" : "Ley 1480 y cambios por variante"}
        />
        <AdminKpiCard
          label="Garantías por serial"
          value={numberFormatter.format(queue.totals.warranties)}
          tone={
            kind === "WARRANTIES" ? "primary" : queue.totals.warranties > 0 ? "info" : "neutral"
          }
          hint={kind === "WARRANTIES" ? "Cola activa" : "Revisión por serial e IMEI"}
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
            ? `Mostrando ${numberFormatter.format(shownCount)} de ${numberFormatter.format(activeTotal)}`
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
          <div className="space-y-4">
            {queue.returns.map((request) => {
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
                      : [];
              const refundOverdue =
                Boolean(request.retractRefundDueAt) &&
                ["REQUESTED", "AWAITING_RETURN", "RECEIVED"].includes(request.status) &&
                request.refund?.status !== "COMPLETED" &&
                request.retractRefundDueAt!.getTime() < nowMs;
              const returnBlockedHint =
                request.status === "RECEIVED" &&
                request.kind === "REFUND" &&
                request.refund?.status !== "COMPLETED"
                  ? "Completa primero el reembolso vinculado desde el pedido para poder cerrar este retracto."
                  : !canRefund && request.kind === "REFUND" && request.status === "REQUESTED"
                    ? "La aprobación con reembolso requiere un rol con permiso de pagos."
                    : undefined;
              return (
                <article
                  key={request.id}
                  aria-labelledby={`return-heading-${request.id}`}
                  className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        id={`return-heading-${request.id}`}
                        className="font-semibold text-foreground"
                      >
                        {canReadOrders ? (
                          <Link
                            href={`/admin/pedidos/${request.order.id}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {request.order.orderNumber}
                          </Link>
                        ) : (
                          request.order.orderNumber
                        )}
                      </h3>
                      <AdminStatusBadge
                        label={returnKindLabels[request.kind] ?? request.kind}
                        tone="neutral"
                      />
                      <AdminStatusBadge
                        status={request.status}
                        label={returnStatusLabels[request.status] ?? request.status}
                        dot
                      />
                      {refundOverdue ? (
                        <AdminStatusBadge
                          tone="destructive"
                          label="Plazo de reembolso vencido"
                          dot
                        />
                      ) : null}
                    </div>
                    <p className="text-sm break-words text-muted-foreground">
                      <span className="break-all">{request.order.emailSnapshot}</span> ·{" "}
                      {dateFormatter.format(request.createdAt)} · Versión {request.version}
                      {request.retractRefundDueAt
                        ? ` · Límite de reembolso ${dateFormatter.format(request.retractRefundDueAt)}`
                        : ""}
                    </p>
                  </div>
                  <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                    {request.reason}
                  </p>
                  {request.resolutionNote ? (
                    <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                      <strong className="text-foreground">Nota previa:</strong>{" "}
                      {request.resolutionNote}
                    </p>
                  ) : null}
                  <ul className="grid gap-2 text-sm sm:grid-cols-2">
                    {request.items.map((item) => (
                      <li
                        key={item.id}
                        className="min-w-0 rounded-lg border border-border bg-card p-3 break-words"
                      >
                        {item.orderItem.titleSnapshot} · {item.quantity}{" "}
                        {item.quantity === 1 ? "unidad" : "unidades"} · entrega{" "}
                        {dateFormatter.format(item.deliveredAt)}
                        {item.replacementVariant ? (
                          <span className="block text-xs font-medium text-foreground">
                            Reemplazo solicitado: {item.replacementVariant.sku}
                          </span>
                        ) : null}
                        {item.orderItem.variant.product.retractPolicy ===
                        "LEGAL_EXCEPTION_REVIEW" ? (
                          <span className="block text-xs font-medium text-destructive">
                            Revisar excepción legal de retracto (Ley 1480 art. 47)
                          </span>
                        ) : null}
                        {item.units.length ? (
                          <span className="block font-mono text-xs break-all text-muted-foreground">
                            {item.units
                              .map((unit) =>
                                unit.serializedUnit.imei
                                  ? `${unit.serializedUnit.serial} (IMEI ${unit.serializedUnit.imei})`
                                  : unit.serializedUnit.serial,
                              )
                              .join(", ")}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  {request.refund ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Reembolso:</span>
                      <AdminStatusBadge
                        status={request.refund.status}
                        label={refundStatusLabels[request.refund.status] ?? request.refund.status}
                        dot
                      />
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCopCents(request.refund.totalCents)}
                      </span>
                    </div>
                  ) : null}
                  {canWrite ? (
                    <ReturnModerationForm
                      id={request.id}
                      version={request.version}
                      kind={request.kind}
                      hasLinkedRefund={Boolean(request.refund)}
                      canRefund={canRefund}
                      transitions={transitions}
                      blockedHint={returnBlockedHint}
                      orderHref={canReadOrders ? `/admin/pedidos/${request.order.id}` : undefined}
                    />
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : kind === "WARRANTIES" ? (
          <div className="space-y-4">
            {queue.warranties.map((claim) => {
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
                      : [];
              const warrantyBlockedHint =
                claim.status === "APPROVED" &&
                claim.remedy === "REFUND" &&
                claim.refund?.status !== "COMPLETED"
                  ? "Completa primero el reembolso vinculado desde el pedido para poder resolver esta garantía."
                  : !canRefund &&
                      claim.remedy === "REFUND" &&
                      ["REQUESTED", "UNDER_REVIEW"].includes(claim.status)
                    ? "La aprobación con reembolso requiere un rol con permiso de pagos."
                    : undefined;
              return (
                <article
                  key={claim.id}
                  aria-labelledby={`warranty-heading-${claim.id}`}
                  className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        id={`warranty-heading-${claim.id}`}
                        className="font-semibold text-foreground"
                      >
                        {canReadOrders ? (
                          <Link
                            href={`/admin/pedidos/${claim.order.id}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {claim.order.orderNumber}
                          </Link>
                        ) : (
                          claim.order.orderNumber
                        )}
                      </h3>
                      <AdminStatusBadge
                        label={warrantyRemedyLabels[claim.remedy] ?? claim.remedy}
                        tone="neutral"
                      />
                      <AdminStatusBadge
                        status={claim.status}
                        label={warrantyStatusLabels[claim.status] ?? claim.status}
                        dot
                      />
                    </div>
                    <p className="text-sm break-words text-muted-foreground">
                      {claim.orderItem.titleSnapshot} · Serial{" "}
                      <span className="font-mono break-all">{claim.serializedUnit.serial}</span>
                      {claim.serializedUnit.imei ? (
                        <>
                          {" "}
                          · IMEI{" "}
                          <span className="font-mono break-all">{claim.serializedUnit.imei}</span>
                        </>
                      ) : null}{" "}
                      · vigencia {dateFormatter.format(claim.warrantyDueAt)}
                    </p>
                  </div>
                  <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                    {claim.issueDescription}
                  </p>
                  {claim.resolutionNote ? (
                    <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                      <strong className="text-foreground">Nota previa:</strong>{" "}
                      {claim.resolutionNote}
                    </p>
                  ) : null}
                  {claim.refund ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Reembolso:</span>
                      <AdminStatusBadge
                        status={claim.refund.status}
                        label={refundStatusLabels[claim.refund.status] ?? claim.refund.status}
                        dot
                      />
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCopCents(claim.refund.totalCents)}
                      </span>
                    </div>
                  ) : null}
                  {canWrite ? (
                    <WarrantyModerationForm
                      id={claim.id}
                      version={claim.version}
                      remedy={claim.remedy}
                      hasLinkedRefund={Boolean(claim.refund)}
                      canRefund={canRefund}
                      transitions={transitions}
                      blockedHint={warrantyBlockedHint}
                      orderHref={canReadOrders ? `/admin/pedidos/${claim.order.id}` : undefined}
                    />
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {queue.tickets.map((ticket) => {
              const slaOverdue =
                !["RESOLVED", "CLOSED"].includes(ticket.status) &&
                ticket.slaDueAt.getTime() < nowMs;
              return (
                <article
                  key={ticket.id}
                  aria-labelledby={`ticket-heading-${ticket.id}`}
                  className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        id={`ticket-heading-${ticket.id}`}
                        className="min-w-0 font-mono text-sm font-semibold break-all text-foreground sm:text-base"
                      >
                        {ticket.ticketNumber}
                      </h3>
                      <AdminStatusBadge
                        label={supportTicketKindLabels[ticket.kind] ?? ticket.kind}
                        tone="neutral"
                      />
                      <AdminStatusBadge
                        status={ticket.status}
                        label={supportTicketStatusLabels[ticket.status] ?? ticket.status}
                        dot
                      />
                      {slaOverdue ? (
                        <AdminStatusBadge tone="destructive" label="SLA vencido" dot />
                      ) : null}
                      {ticket.order ? (
                        <span className="text-sm font-medium text-muted-foreground">
                          {canReadOrders ? (
                            <Link
                              href={`/admin/pedidos/${ticket.order.id}`}
                              className="text-primary underline-offset-4 hover:underline"
                            >
                              {ticket.order.orderNumber}
                            </Link>
                          ) : (
                            ticket.order.orderNumber
                          )}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm break-words text-muted-foreground">
                      {ticket.subject} ·{" "}
                      <span className="break-all">{ticket.contactEmailSnapshot}</span> · SLA{" "}
                      {dateFormatter.format(ticket.slaDueAt)} ·{" "}
                      {ticket.assignedTo
                        ? `Asignada a ${ticket.assignedTo.displayName}`
                        : "Sin asignar"}
                    </p>
                  </div>
                  <ol className="space-y-2">
                    {ticket.messages.map((message) => (
                      <li
                        key={message.id}
                        className="rounded-lg border border-border bg-card p-3 text-sm"
                      >
                        <p className="mb-1 text-xs text-muted-foreground tabular-nums">
                          <strong className="text-foreground">
                            {message.authorType === "ADMIN" ? "Soporte" : "Cliente"}
                          </strong>{" "}
                          · {dateFormatter.format(message.createdAt)}
                        </p>
                        <p className="break-words whitespace-pre-wrap">{message.body}</p>
                      </li>
                    ))}
                  </ol>
                  {canWrite && ticket.status !== "CLOSED" ? (
                    <SupportAdminForm
                      id={ticket.id}
                      version={ticket.version}
                      idempotencyKey={randomUUID()}
                      canReply={ticket.status !== "RESOLVED"}
                      canClose={ticket.status === "RESOLVED"}
                    />
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </AdminCard>

      {activeTotal > 0 ? (
        <nav
          aria-label={meta.paginationLabel}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground tabular-nums">
            Página {page} de {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={resourceHref(meta.basePath, q, estado, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={resourceHref(meta.basePath, q, estado, page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
