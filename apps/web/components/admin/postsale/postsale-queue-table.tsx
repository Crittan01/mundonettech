"use client";

import { MessageSquare, ShieldCheck, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  ReturnModerationForm,
  SupportAdminForm,
  WarrantyModerationForm,
} from "@/components/admin/postsale-moderation-forms";
import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export type ReturnTransitionValue = "APPROVE" | "REJECT" | "RECEIVE" | "COMPLETE" | "CANCEL";
export type WarrantyTransitionValue = "UNDER_REVIEW" | "APPROVE" | "REJECT" | "RESOLVE" | "CANCEL";

export interface SerializedReturnRow {
  readonly id: string;
  readonly version: number;
  readonly kind: "REFUND" | "EXCHANGE";
  readonly kindLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerEmail: string;
  readonly createdAtLabel: string;
  readonly createdAtMs: number;
  readonly retractRefundDueLabel: string | null;
  readonly refundOverdue: boolean;
  readonly reason: string;
  readonly resolutionNote: string | null;
  readonly items: readonly {
    readonly id: string;
    readonly title: string;
    readonly quantity: number;
    readonly deliveredAtLabel: string;
    readonly replacementSku: string | null;
    readonly legalExceptionReview: boolean;
    readonly unitsSummary: string | null;
  }[];
  readonly refund: {
    readonly status: string;
    readonly statusLabel: string;
    readonly totalFormatted: string;
  } | null;
  readonly transitions: readonly ReturnTransitionValue[];
  readonly blockedHint: string | undefined;
}

export interface SerializedWarrantyRow {
  readonly id: string;
  readonly version: number;
  readonly remedy: "REFUND" | "REPAIR" | "REPLACEMENT";
  readonly remedyLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly productTitle: string;
  readonly serial: string;
  readonly imei: string | null;
  readonly warrantyDueLabel: string;
  readonly warrantyDueMs: number;
  readonly issueDescription: string;
  readonly resolutionNote: string | null;
  readonly refund: {
    readonly status: string;
    readonly statusLabel: string;
    readonly totalFormatted: string;
  } | null;
  readonly transitions: readonly WarrantyTransitionValue[];
  readonly blockedHint: string | undefined;
}

export interface SerializedSupportTicketRow {
  readonly id: string;
  readonly version: number;
  readonly ticketNumber: string;
  readonly kindLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly slaOverdue: boolean;
  readonly slaDueLabel: string;
  readonly slaDueMs: number;
  readonly subject: string;
  readonly contactEmail: string;
  readonly assignedToName: string | null;
  readonly orderId: string | null;
  readonly orderNumber: string | null;
  readonly idempotencyKey: string;
  readonly canReply: boolean;
  readonly canClose: boolean;
  readonly messages: readonly {
    readonly id: string;
    readonly authorLabel: string;
    readonly createdAtLabel: string;
    readonly body: string;
  }[];
}

const returnColumns: readonly AdminDataTableColumn[] = [
  { key: "order", header: "Pedido y cliente", sortable: true, hideOnMobile: true },
  { key: "kind", header: "Tipo", sortable: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "items", header: "Artículos y reembolso" },
  { key: "createdAt", header: "Fecha", sortable: true },
  { key: "action", header: "Gestión", align: "right", hideOnMobile: true },
];

const warrantyColumns: readonly AdminDataTableColumn[] = [
  { key: "order", header: "Pedido y producto", sortable: true, hideOnMobile: true },
  { key: "serial", header: "Serial / IMEI", mono: true },
  { key: "remedy", header: "Remedio", sortable: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "due", header: "Vigencia", sortable: true },
  { key: "action", header: "Gestión", align: "right", hideOnMobile: true },
];

const ticketColumns: readonly AdminDataTableColumn[] = [
  { key: "ticket", header: "Radicado y asunto", sortable: true, hideOnMobile: true },
  { key: "contact", header: "Contacto y pedido" },
  { key: "status", header: "Estado y SLA", sortable: true, hideOnMobile: true },
  { key: "assigned", header: "Asignación", sortable: true },
  { key: "sla", header: "Límite SLA", sortable: true },
  { key: "action", header: "Atención", align: "right", hideOnMobile: true },
];

export function ReturnsQueueTable({
  items,
  canWrite,
  canRefund,
  canReadOrders,
}: {
  readonly items: readonly SerializedReturnRow[];
  readonly canWrite: boolean;
  readonly canRefund: boolean;
  readonly canReadOrders: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => (selectedId ? (items.find((entry) => entry.id === selectedId) ?? null) : null),
    [items, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      items.map((request) => {
        const badges = (
          <div className="flex flex-wrap items-center gap-1.5">
            <AdminStatusBadge status={request.status} label={request.statusLabel} dot />
            {request.refundOverdue ? (
              <AdminStatusBadge tone="destructive" label="Plazo vencido" dot />
            ) : null}
          </div>
        );
        return {
          id: request.id,
          testId: `return-row-${request.id}`,
          cells: {
            order: (
              <div className="min-w-0">
                {canReadOrders ? (
                  <Link
                    href={`/admin/pedidos/${request.orderId}`}
                    className="font-mono font-semibold text-primary underline-offset-4 hover-fine:underline"
                  >
                    {request.orderNumber}
                  </Link>
                ) : (
                  <span className="font-mono font-semibold text-foreground">
                    {request.orderNumber}
                  </span>
                )}
                <p className="truncate text-xs text-muted-foreground">{request.customerEmail}</p>
              </div>
            ),
            kind: <AdminStatusBadge label={request.kindLabel} tone="neutral" />,
            status: badges,
            items: (
              <div className="space-y-0.5 text-xs">
                <p className="font-medium text-foreground">
                  {request.items.length} {request.items.length === 1 ? "artículo" : "artículos"}
                </p>
                {request.refund ? (
                  <p className="font-mono text-muted-foreground tabular-nums">
                    Reembolso {request.refund.totalFormatted} ({request.refund.statusLabel})
                  </p>
                ) : (
                  <p className="line-clamp-1 text-muted-foreground">{request.reason}</p>
                )}
              </div>
            ),
            createdAt: (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {request.createdAtLabel}
              </span>
            ),
            action: (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`return-manage-${request.id}`}
                onClick={() => setSelectedId(request.id)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{canWrite ? "Gestionar" : "Ver detalle"}</span>
              </Button>
            ),
          },
          sortValues: {
            order: request.orderNumber,
            kind: request.kindLabel,
            status: request.statusLabel,
            createdAt: request.createdAtMs,
          },
          mobileTitle: request.orderNumber,
          mobileSubtitle: `${request.customerEmail} · ${request.kindLabel}`,
          mobileBadge: badges,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {canReadOrders ? (
                <Link
                  href={`/admin/pedidos/${request.orderId}`}
                  className="text-xs font-medium text-primary underline-offset-4 hover-fine:underline"
                >
                  Ver pedido
                </Link>
              ) : (
                <span className="text-xs text-muted-foreground">Versión {request.version}</span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`return-manage-mobile-${request.id}`}
                onClick={() => setSelectedId(request.id)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{canWrite ? "Gestionar" : "Ver detalle"}</span>
              </Button>
            </div>
          ),
        };
      }),
    [canReadOrders, canWrite, items],
  );

  return (
    <>
      <AdminDataTable
        caption="Solicitudes de retracto y cambio con trazabilidad y control de versiones"
        ariaLabel="Tabla de retractos y cambios"
        columns={returnColumns}
        rows={rows}
        minWidthClass="min-w-[880px]"
      />

      <AdminSlideOver
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Retracto / cambio Ley 1480"
        title={selected ? selected.orderNumber : ""}
        subtitle={
          selected
            ? `${selected.customerEmail} · ${selected.createdAtLabel} · Versión ${selected.version}${
                selected.retractRefundDueLabel
                  ? ` · Límite reembolso ${selected.retractRefundDueLabel}`
                  : ""
              }`
            : undefined
        }
        badge={
          selected ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <AdminStatusBadge label={selected.kindLabel} tone="neutral" />
              <AdminStatusBadge status={selected.status} label={selected.statusLabel} dot />
              {selected.refundOverdue ? (
                <AdminStatusBadge tone="destructive" label="Plazo de reembolso vencido" dot />
              ) : null}
            </div>
          ) : undefined
        }
        testId="postsale-case-drawer"
        closeLabel="Cerrar detalle de retracto"
      >
        {selected ? (
          <div className="space-y-5">
            <div className="space-y-2 rounded-xl border border-border/80 bg-secondary/35 p-4 text-sm">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Motivo reportado
              </p>
              <p className="break-words whitespace-pre-wrap text-foreground">{selected.reason}</p>
              {selected.resolutionNote ? (
                <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                  <strong className="text-foreground">Nota previa:</strong>{" "}
                  {selected.resolutionNote}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Artículos solicitados ({selected.items.length})
              </p>
              <ul className="space-y-2 text-sm">
                {selected.items.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-border bg-card p-3 break-words"
                  >
                    <p className="font-medium text-foreground">
                      {item.title} · {item.quantity} {item.quantity === 1 ? "unidad" : "unidades"}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Entrega: {item.deliveredAtLabel}
                    </p>
                    {item.replacementSku ? (
                      <p className="mt-1 text-xs font-medium text-foreground">
                        Reemplazo solicitado:{" "}
                        <span className="font-mono">{item.replacementSku}</span>
                      </p>
                    ) : null}
                    {item.legalExceptionReview ? (
                      <p className="mt-1 text-xs font-medium text-destructive">
                        Revisar excepción legal de retracto (Ley 1480 art. 47)
                      </p>
                    ) : null}
                    {item.unitsSummary ? (
                      <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                        {item.unitsSummary}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>

            {selected.refund ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/35 px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Reembolso:</span>
                  <AdminStatusBadge
                    status={selected.refund.status}
                    label={selected.refund.statusLabel}
                    dot
                  />
                </div>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {selected.refund.totalFormatted}
                </span>
              </div>
            ) : null}

            {canWrite ? (
              <div className="border-t border-border pt-4">
                <ReturnModerationForm
                  key={`${selected.id}-${selected.version}`}
                  id={selected.id}
                  version={selected.version}
                  kind={selected.kind}
                  hasLinkedRefund={Boolean(selected.refund)}
                  canRefund={canRefund}
                  transitions={selected.transitions}
                  blockedHint={selected.blockedHint}
                  orderHref={canReadOrders ? `/admin/pedidos/${selected.orderId}` : undefined}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}

export function WarrantiesQueueTable({
  items,
  canWrite,
  canRefund,
  canReadOrders,
}: {
  readonly items: readonly SerializedWarrantyRow[];
  readonly canWrite: boolean;
  readonly canRefund: boolean;
  readonly canReadOrders: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => (selectedId ? (items.find((entry) => entry.id === selectedId) ?? null) : null),
    [items, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      items.map((claim) => ({
        id: claim.id,
        testId: `warranty-row-${claim.id}`,
        cells: {
          order: (
            <div className="min-w-0">
              {canReadOrders ? (
                <Link
                  href={`/admin/pedidos/${claim.orderId}`}
                  className="font-mono font-semibold text-primary underline-offset-4 hover-fine:underline"
                >
                  {claim.orderNumber}
                </Link>
              ) : (
                <span className="font-mono font-semibold text-foreground">{claim.orderNumber}</span>
              )}
              <p className="truncate text-xs text-muted-foreground">{claim.productTitle}</p>
            </div>
          ),
          serial: (
            <div className="text-xs">
              <p className="font-mono font-medium break-all text-foreground">{claim.serial}</p>
              {claim.imei ? (
                <p className="font-mono text-[11px] text-muted-foreground">IMEI {claim.imei}</p>
              ) : null}
            </div>
          ),
          remedy: <AdminStatusBadge label={claim.remedyLabel} tone="neutral" />,
          status: <AdminStatusBadge status={claim.status} label={claim.statusLabel} dot />,
          due: (
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {claim.warrantyDueLabel}
            </span>
          ),
          action: (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`warranty-manage-${claim.id}`}
              onClick={() => setSelectedId(claim.id)}
            >
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              <span>{canWrite ? "Gestionar" : "Ver detalle"}</span>
            </Button>
          ),
        },
        sortValues: {
          order: claim.orderNumber,
          remedy: claim.remedyLabel,
          status: claim.statusLabel,
          due: claim.warrantyDueMs,
        },
        mobileTitle: claim.orderNumber,
        mobileSubtitle: `${claim.productTitle} · ${claim.serial}`,
        mobileBadge: <AdminStatusBadge status={claim.status} label={claim.statusLabel} dot />,
        mobileFooter: (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Vigencia {claim.warrantyDueLabel}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`warranty-manage-mobile-${claim.id}`}
              onClick={() => setSelectedId(claim.id)}
            >
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              <span>{canWrite ? "Gestionar" : "Ver detalle"}</span>
            </Button>
          </div>
        ),
      })),
    [canReadOrders, canWrite, items],
  );

  return (
    <>
      <AdminDataTable
        caption="Reclamaciones de garantía técnica trazadas por serial o IMEI"
        ariaLabel="Tabla de garantías por serial"
        columns={warrantyColumns}
        rows={rows}
        minWidthClass="min-w-[880px]"
      />

      <AdminSlideOver
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Garantía técnica por serial"
        title={selected ? selected.orderNumber : ""}
        subtitle={
          selected
            ? `${selected.productTitle} · Vigencia hasta ${selected.warrantyDueLabel}`
            : undefined
        }
        badge={
          selected ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <AdminStatusBadge label={selected.remedyLabel} tone="neutral" />
              <AdminStatusBadge status={selected.status} label={selected.statusLabel} dot />
            </div>
          ) : undefined
        }
        testId="postsale-case-drawer"
        closeLabel="Cerrar detalle de garantía"
      >
        {selected ? (
          <div className="space-y-5">
            <dl className="grid gap-3 rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-medium text-muted-foreground">Serial</dt>
                <dd className="mt-1 font-mono font-semibold break-all text-foreground">
                  {selected.serial}
                </dd>
              </div>
              {selected.imei ? (
                <div>
                  <dt className="font-medium text-muted-foreground">IMEI</dt>
                  <dd className="mt-1 font-mono font-semibold break-all text-foreground">
                    {selected.imei}
                  </dd>
                </div>
              ) : null}
            </dl>

            <div className="space-y-2 rounded-xl border border-border/80 bg-card p-4 text-sm">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Falla reportada
              </p>
              <p className="break-words whitespace-pre-wrap text-foreground">
                {selected.issueDescription}
              </p>
              {selected.resolutionNote ? (
                <p className="rounded-lg border border-border bg-secondary/35 px-3 py-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">
                  <strong className="text-foreground">Nota previa:</strong>{" "}
                  {selected.resolutionNote}
                </p>
              ) : null}
            </div>

            {selected.refund ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/35 px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Reembolso:</span>
                  <AdminStatusBadge
                    status={selected.refund.status}
                    label={selected.refund.statusLabel}
                    dot
                  />
                </div>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {selected.refund.totalFormatted}
                </span>
              </div>
            ) : null}

            {canWrite ? (
              <div className="border-t border-border pt-4">
                <WarrantyModerationForm
                  key={`${selected.id}-${selected.version}`}
                  id={selected.id}
                  version={selected.version}
                  remedy={selected.remedy}
                  hasLinkedRefund={Boolean(selected.refund)}
                  canRefund={canRefund}
                  transitions={selected.transitions}
                  blockedHint={selected.blockedHint}
                  orderHref={canReadOrders ? `/admin/pedidos/${selected.orderId}` : undefined}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}

export function SupportTicketsQueueTable({
  items,
  canWrite,
  canReadOrders,
}: {
  readonly items: readonly SerializedSupportTicketRow[];
  readonly canWrite: boolean;
  readonly canReadOrders: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => (selectedId ? (items.find((entry) => entry.id === selectedId) ?? null) : null),
    [items, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      items.map((ticket) => {
        const statusBadges = (
          <div className="flex flex-wrap items-center gap-1.5">
            <AdminStatusBadge status={ticket.status} label={ticket.statusLabel} dot />
            {ticket.slaOverdue ? (
              <AdminStatusBadge tone="destructive" label="SLA vencido" dot />
            ) : null}
          </div>
        );
        return {
          id: ticket.id,
          testId: `ticket-row-${ticket.id}`,
          cells: {
            ticket: (
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-primary">
                  {ticket.ticketNumber}
                </p>
                <p className="font-medium break-words text-foreground">{ticket.subject}</p>
                <p className="text-[11px] text-muted-foreground">
                  {ticket.kindLabel} · {ticket.messages.length}{" "}
                  {ticket.messages.length === 1 ? "mensaje" : "mensajes"}
                </p>
              </div>
            ),
            contact: (
              <div className="min-w-0 text-xs">
                <p className="break-all text-foreground">{ticket.contactEmail}</p>
                {ticket.orderNumber ? (
                  canReadOrders && ticket.orderId ? (
                    <Link
                      href={`/admin/pedidos/${ticket.orderId}`}
                      className="font-mono text-primary underline-offset-4 hover-fine:underline"
                    >
                      {ticket.orderNumber}
                    </Link>
                  ) : (
                    <span className="font-mono text-muted-foreground">{ticket.orderNumber}</span>
                  )
                ) : (
                  <span className="text-muted-foreground">Sin pedido asociado</span>
                )}
              </div>
            ),
            status: statusBadges,
            assigned: (
              <span className="text-xs text-muted-foreground">
                {ticket.assignedToName ?? "Sin asignar"}
              </span>
            ),
            sla: (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {ticket.slaDueLabel}
              </span>
            ),
            action: (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`ticket-manage-${ticket.id}`}
                onClick={() => setSelectedId(ticket.id)}
              >
                <MessageSquare className="size-3.5" aria-hidden="true" />
                <span>{canWrite && ticket.status !== "CLOSED" ? "Atender" : "Ver hilo"}</span>
              </Button>
            ),
          },
          sortValues: {
            ticket: ticket.ticketNumber,
            status: ticket.statusLabel,
            assigned: ticket.assignedToName ?? "zzz",
            sla: ticket.slaDueMs,
          },
          mobileTitle: `${ticket.ticketNumber} · ${ticket.subject}`,
          mobileSubtitle: ticket.contactEmail,
          mobileBadge: statusBadges,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">SLA {ticket.slaDueLabel}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`ticket-manage-mobile-${ticket.id}`}
                onClick={() => setSelectedId(ticket.id)}
              >
                <MessageSquare className="size-3.5" aria-hidden="true" />
                <span>{canWrite && ticket.status !== "CLOSED" ? "Atender" : "Ver hilo"}</span>
              </Button>
            </div>
          ),
        };
      }),
    [canReadOrders, canWrite, items],
  );

  return (
    <>
      <AdminDataTable
        caption="Tickets PQR con seguimiento de SLA legal y asignación"
        ariaLabel="Tabla de tickets de soporte y PQR"
        columns={ticketColumns}
        rows={rows}
        minWidthClass="min-w-[920px]"
      />

      <AdminSlideOver
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Hilo PQR y atención"
        title={selected ? selected.ticketNumber : ""}
        subtitle={
          selected
            ? `${selected.subject} · ${selected.contactEmail} · SLA ${selected.slaDueLabel}`
            : undefined
        }
        badge={
          selected ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <AdminStatusBadge label={selected.kindLabel} tone="neutral" />
              <AdminStatusBadge status={selected.status} label={selected.statusLabel} dot />
              {selected.slaOverdue ? (
                <AdminStatusBadge tone="destructive" label="SLA vencido" dot />
              ) : null}
            </div>
          ) : undefined
        }
        testId="postsale-case-drawer"
        closeLabel="Cerrar hilo de soporte"
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/35 px-4 py-3 text-xs text-muted-foreground">
              <span>
                Asignación:{" "}
                <strong className="text-foreground">
                  {selected.assignedToName ?? "Sin asignar"}
                </strong>
              </span>
              {selected.orderNumber ? (
                canReadOrders && selected.orderId ? (
                  <Link
                    href={`/admin/pedidos/${selected.orderId}`}
                    className="font-mono font-semibold text-primary underline-offset-4 hover-fine:underline"
                  >
                    Pedido {selected.orderNumber}
                  </Link>
                ) : (
                  <span className="font-mono font-semibold text-foreground">
                    Pedido {selected.orderNumber}
                  </span>
                )
              ) : null}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Mensajes ({selected.messages.length})
              </p>
              <ol className="space-y-2.5">
                {selected.messages.map((message) => (
                  <li
                    key={message.id}
                    className="rounded-xl border border-border bg-card p-3.5 text-sm"
                  >
                    <p className="mb-1 text-xs text-muted-foreground tabular-nums">
                      <strong className="text-foreground">{message.authorLabel}</strong> ·{" "}
                      {message.createdAtLabel}
                    </p>
                    <p className="break-words whitespace-pre-wrap text-foreground">
                      {message.body}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            {canWrite && selected.status !== "CLOSED" ? (
              <div className="border-t border-border pt-4">
                <SupportAdminForm
                  key={`${selected.id}-${selected.version}`}
                  id={selected.id}
                  version={selected.version}
                  idempotencyKey={selected.idempotencyKey}
                  canReply={selected.canReply}
                  canClose={selected.canClose}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
