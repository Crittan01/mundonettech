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
  AdminTabs,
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
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Moderación de posventa" };
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedStates = ["ALL", "OPEN", "CLOSED"] as const;
type QueueState = (typeof allowedStates)[number];

const allowedKinds = ["ALL", "RETURNS", "WARRANTIES", "TICKETS"] as const;
type QueueKind = (typeof allowedKinds)[number];

const pageSize = 20;
const maxPage = Math.floor(100_000 / pageSize) + 1;

function parsePositivePage(value: string | undefined): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function postSaleHref(q: string, estado: QueueState, tipo: QueueKind, pagina: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado !== "ALL") params.set("estado", estado);
  if (tipo !== "ALL") params.set("tipo", tipo);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `/admin/posventa?${qs}` : "/admin/posventa";
}

const allowedTabs = ["retractos", "garantias", "pqr"] as const;
type PostSaleTab = (typeof allowedTabs)[number];

export default async function PostSaleAdminPage({ searchParams }: PageProps<"/admin/posventa">) {
  const session = await requireAdminPage("postsale:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  const rawEstado = single(raw.estado) ?? "ALL";
  const estado: QueueState = allowedStates.includes(rawEstado as QueueState)
    ? (rawEstado as QueueState)
    : "ALL";
  const rawTipo = single(raw.tipo) ?? "ALL";
  const tipo: QueueKind = allowedKinds.includes(rawTipo as QueueKind)
    ? (rawTipo as QueueKind)
    : "ALL";
  const rawTab = single(raw.tab) ?? "";
  const defaultTab: PostSaleTab =
    tipo === "RETURNS"
      ? "retractos"
      : tipo === "WARRANTIES"
        ? "garantias"
        : tipo === "TICKETS"
          ? "pqr"
          : allowedTabs.includes(rawTab as PostSaleTab)
            ? (rawTab as PostSaleTab)
            : "retractos";
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));

  const service = new PostSaleAdminService(getDatabase());
  const firstQueue = await service.queue(session.profile.id, {
    ...(q ? { q } : {}),
    status: estado,
    kind: tipo,
    skip: (requestedPage - 1) * pageSize,
    take: pageSize,
  });
  const activeTotal =
    tipo === "RETURNS"
      ? firstQueue.totals.returns
      : tipo === "WARRANTIES"
        ? firstQueue.totals.warranties
        : tipo === "TICKETS"
          ? firstQueue.totals.tickets
          : Math.max(
              firstQueue.totals.returns,
              firstQueue.totals.warranties,
              firstQueue.totals.tickets,
            );
  const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(activeTotal / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const queue =
    page !== requestedPage
      ? await service.queue(session.profile.id, {
          ...(q ? { q } : {}),
          status: estado,
          kind: tipo,
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : firstQueue;

  const showReturns = tipo === "ALL" || tipo === "RETURNS";
  const showWarranties = tipo === "ALL" || tipo === "WARRANTIES";
  const showTickets = tipo === "ALL" || tipo === "TICKETS";

  const canWrite = hasAdminPermission(session.profile.role, "postsale:write");
  const canRefund = hasAdminPermission(session.profile.role, "payments:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const hasFilters = Boolean(q || estado !== "ALL" || tipo !== "ALL");

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Atención y garantías"
        title="Posventa, RMA y PQR"
        description="Modera devoluciones, cambios, garantías y solicitudes de clientes con control de versiones, PII enmascarada y MFA reciente."
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <section aria-label="Resumen de posventa" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Devoluciones y cambios"
          value={numberFormatter.format(queue.totals.returns)}
          tone={queue.totals.returns > 0 ? "warning" : "neutral"}
        />
        <AdminKpiCard
          label="Garantías por serial"
          value={numberFormatter.format(queue.totals.warranties)}
          tone={queue.totals.warranties > 0 ? "info" : "neutral"}
        />
        <AdminKpiCard
          label="PQR y SLA"
          value={numberFormatter.format(queue.totals.tickets)}
          tone={queue.totals.tickets > 0 ? "primary" : "neutral"}
        />
      </section>

      <AdminFilterBar
        action="/admin/posventa"
        formKey={`${q}|${estado}|${tipo}`}
        clearHref={hasFilters ? "/admin/posventa" : undefined}
        clearLabel="Limpiar"
      >
        <label htmlFor="postsale-q" className="sr-only">
          Buscar casos de posventa
        </label>
        <Input
          id="postsale-q"
          name="q"
          defaultValue={q}
          maxLength={120}
          placeholder="Pedido, radicado PQR, serial, producto o motivo"
          className="w-full min-w-0 basis-full sm:w-auto sm:min-w-60 sm:flex-1 sm:basis-auto"
        />
        <Select
          name="tipo"
          defaultValue={tipo}
          aria-label="Filtrar por tipo de caso"
          fullWidth={false}
        >
          <option value="ALL">Todos los tipos</option>
          <option value="RETURNS">Devoluciones y cambios</option>
          <option value="WARRANTIES">Garantías por serial</option>
          <option value="TICKETS">PQR y SLA</option>
        </Select>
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

      <AdminTabs
        key={defaultTab}
        ariaLabel="Colas de posventa"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "retractos",
            label: "Retractos",
            badge: (
              <AdminStatusBadge
                label={numberFormatter.format(queue.totals.returns)}
                tone="neutral"
                className="tabular-nums"
              />
            ),
            content: showReturns ? (
              <AdminCard
                id="devoluciones"
                headingId="admin-returns"
                title="Devoluciones y cambios"
                badge={
                  <AdminStatusBadge
                    label={numberFormatter.format(queue.totals.returns)}
                    tone="neutral"
                    className="tabular-nums"
                  />
                }
                description={
                  queue.totals.returns > 0
                    ? `Mostrando ${numberFormatter.format(queue.returns.length)} de ${numberFormatter.format(queue.totals.returns)}`
                    : undefined
                }
              >
                {queue.returns.length === 0 ? (
                  <AdminEmptyState
                    title="Sin devoluciones"
                    description={
                      queue.totals.returns > 0
                        ? `No hay más devoluciones en la página ${page} (${numberFormatter.format(queue.totals.returns)} en total).`
                        : hasFilters
                          ? "No hay devoluciones con estos criterios."
                          : "No hay devoluciones registradas."
                    }
                  />
                ) : (
                  <div className="space-y-4">
                    {queue.returns.map((request) => {
                      const canCancelLinked =
                        !request.refund ||
                        !["PROCESSING", "COMPLETED"].includes(request.refund.status);
                      const transitions =
                        request.status === "REQUESTED"
                          ? (["APPROVE", "REJECT", "CANCEL"] as const)
                          : request.status === "AWAITING_RETURN"
                            ? canCancelLinked
                              ? (["RECEIVE", "CANCEL"] as const)
                              : (["RECEIVE"] as const)
                            : request.status === "RECEIVED" &&
                                (request.kind === "EXCHANGE" ||
                                  request.refund?.status === "COMPLETED")
                              ? (["COMPLETE"] as const)
                              : [];
                      return (
                        <article
                          key={request.id}
                          className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold text-foreground">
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
                                      .map((unit) => unit.serializedUnit.serial)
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
                                label={
                                  refundStatusLabels[request.refund.status] ?? request.refund.status
                                }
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
                            />
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            ) : (
              <AdminCard
                id="devoluciones"
                headingId="admin-returns"
                title="Devoluciones y cambios"
                description="Esta cola está oculta por el filtro de tipo seleccionado."
              >
                <AdminEmptyState
                  title="Filtro activo en otra cola"
                  description="Cambia el filtro para consultar las solicitudes de retracto y cambio."
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link href={postSaleHref(q, estado, "RETURNS", 1)}>Ver retractos</Link>
                    </Button>
                  }
                />
              </AdminCard>
            ),
          },
          {
            id: "garantias",
            label: "Garantías",
            badge: (
              <AdminStatusBadge
                label={numberFormatter.format(queue.totals.warranties)}
                tone="neutral"
                className="tabular-nums"
              />
            ),
            content: showWarranties ? (
              <AdminCard
                id="garantias"
                headingId="admin-warranties"
                title="Garantías por serial"
                badge={
                  <AdminStatusBadge
                    label={numberFormatter.format(queue.totals.warranties)}
                    tone="neutral"
                    className="tabular-nums"
                  />
                }
                description={
                  queue.totals.warranties > 0
                    ? `Mostrando ${numberFormatter.format(queue.warranties.length)} de ${numberFormatter.format(queue.totals.warranties)}`
                    : undefined
                }
              >
                {queue.warranties.length === 0 ? (
                  <AdminEmptyState
                    title="Sin garantías"
                    description={
                      queue.totals.warranties > 0
                        ? `No hay más garantías en la página ${page} (${numberFormatter.format(queue.totals.warranties)} en total).`
                        : hasFilters
                          ? "No hay garantías con estos criterios."
                          : "No hay garantías registradas."
                    }
                  />
                ) : (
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
                                  ...(claim.remedy !== "REFUND" ||
                                  claim.refund?.status === "COMPLETED"
                                    ? (["RESOLVE"] as const)
                                    : []),
                                  ...(canCancelLinked ? (["CANCEL"] as const) : []),
                                ]
                              : [];
                      return (
                        <article
                          key={claim.id}
                          className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold text-foreground">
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
                              <span className="font-mono break-all">
                                {claim.serializedUnit.serial}
                              </span>
                              {claim.serializedUnit.imei ? (
                                <>
                                  {" "}
                                  · IMEI{" "}
                                  <span className="font-mono break-all">
                                    {claim.serializedUnit.imei}
                                  </span>
                                </>
                              ) : null}{" "}
                              · vigencia {dateFormatter.format(claim.warrantyDueAt)}
                            </p>
                          </div>
                          <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                            {claim.issueDescription}
                          </p>
                          {claim.refund ? (
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="text-muted-foreground">Reembolso:</span>
                              <AdminStatusBadge
                                status={claim.refund.status}
                                label={
                                  refundStatusLabels[claim.refund.status] ?? claim.refund.status
                                }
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
                            />
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            ) : (
              <AdminCard
                id="garantias"
                headingId="admin-warranties"
                title="Garantías por serial"
                description="Esta cola está oculta por el filtro de tipo seleccionado."
              >
                <AdminEmptyState
                  title="Filtro activo en otra cola"
                  description="Cambia el filtro para consultar las reclamaciones de garantía."
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link href={postSaleHref(q, estado, "WARRANTIES", 1)}>Ver garantías</Link>
                    </Button>
                  }
                />
              </AdminCard>
            ),
          },
          {
            id: "pqr",
            label: "PQR",
            badge: (
              <AdminStatusBadge
                label={numberFormatter.format(queue.totals.tickets)}
                tone="neutral"
                className="tabular-nums"
              />
            ),
            content: showTickets ? (
              <AdminCard
                id="pqr"
                headingId="admin-support"
                title="PQR y SLA"
                badge={
                  <AdminStatusBadge
                    label={numberFormatter.format(queue.totals.tickets)}
                    tone="neutral"
                    className="tabular-nums"
                  />
                }
                description={
                  queue.totals.tickets > 0
                    ? `Mostrando ${numberFormatter.format(queue.tickets.length)} de ${numberFormatter.format(queue.totals.tickets)}`
                    : undefined
                }
              >
                {queue.tickets.length === 0 ? (
                  <AdminEmptyState
                    title="Sin PQR"
                    description={
                      queue.totals.tickets > 0
                        ? `No hay más PQR en la página ${page} (${numberFormatter.format(queue.totals.tickets)} en total).`
                        : hasFilters
                          ? "No hay PQR con estos criterios."
                          : "No hay PQR registradas."
                    }
                  />
                ) : (
                  <div className="space-y-4">
                    {queue.tickets.map((ticket) => (
                      <article
                        key={ticket.id}
                        className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold text-foreground">{ticket.ticketNumber}</h3>
                            <AdminStatusBadge
                              status={ticket.status}
                              label={supportTicketStatusLabels[ticket.status] ?? ticket.status}
                              dot
                            />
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
                              <strong>
                                {message.authorType === "ADMIN" ? "Soporte" : "Cliente"}:
                              </strong>{" "}
                              <span className="break-words whitespace-pre-wrap">
                                {message.body}
                              </span>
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
                    ))}
                  </div>
                )}
              </AdminCard>
            ) : (
              <AdminCard
                id="pqr"
                headingId="admin-support"
                title="PQR y SLA"
                description="Esta cola está oculta por el filtro de tipo seleccionado."
              >
                <AdminEmptyState
                  title="Filtro activo en otra cola"
                  description="Cambia el filtro para consultar las solicitudes PQR."
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link href={postSaleHref(q, estado, "TICKETS", 1)}>Ver PQR</Link>
                    </Button>
                  }
                />
              </AdminCard>
            ),
          },
        ]}
      />

      {activeTotal > 0 ? (
        <nav
          aria-label="Paginación de posventa"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground tabular-nums">
            Página {page} de {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={postSaleHref(q, estado, tipo, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={postSaleHref(q, estado, tipo, page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
