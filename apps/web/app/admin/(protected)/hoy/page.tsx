import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { OperationsService } from "@mundonettech/db";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  PackageCheck,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";

import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import {
  fulfillmentStatusLabels,
  orderFulfillmentStatusLabels,
  paymentAttemptStatusLabels,
  paymentProviderLabels,
  paymentTransactionStatusLabels,
  refundStatusLabels,
  shipmentStatusLabels,
} from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Bandeja de hoy" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (
    (map as Record<string, string | undefined>)[value] ??
    (value === "PROCESSING" ? "En proceso" : value)
  );
}

function formatShipmentState(
  fulfillmentStatus: string | null | undefined,
  shipmentStatus: string,
): string {
  if (fulfillmentStatus) {
    return labelFor(orderFulfillmentStatusLabels, fulfillmentStatus);
  }
  return labelFor(shipmentStatusLabels, shipmentStatus);
}

function formatPaymentState(status: string): string {
  return (
    (paymentAttemptStatusLabels as Record<string, string | undefined>)[status] ??
    (paymentTransactionStatusLabels as Record<string, string | undefined>)[status] ??
    (refundStatusLabels as Record<string, string | undefined>)[status] ??
    (status === "PROCESSING" ? "En proceso" : status)
  );
}

export default async function TodayPage() {
  const session = await requireAdminPage();
  const snapshot = await new OperationsService(getDatabase()).snapshot(session.profile.id, {
    notificationsPage: 1,
    notificationsPageSize: 1,
  });
  const { permissions, totals } = snapshot;

  const queuePendingTotal =
    (permissions.orders ? totals.pendingOrders + totals.lateShipments : 0) +
    (permissions.payments ? totals.pendingPayments + totals.pendingRefunds : 0);
  const unreadAlertsNote =
    totals.unreadNotifications === 0
      ? "Sin alertas"
      : `${numberFormatter.format(totals.unreadNotifications)} ${
          totals.unreadNotifications === 1 ? "alerta sin leer" : "alertas sin leer"
        }`;

  const summaryCards = [
    ...(permissions.orders
      ? [
          {
            label: "Pedidos por alistar",
            value: totals.pendingOrders,
            icon: PackageCheck,
            tone: totals.pendingOrders > 0 ? ("warning" as const) : ("neutral" as const),
          },
          {
            label: "Envíos fuera de promesa",
            value: totals.lateShipments,
            icon: Clock,
            tone: totals.lateShipments > 0 ? ("destructive" as const) : ("neutral" as const),
          },
        ]
      : []),
    ...(permissions.payments
      ? [
          {
            label: "Pagos manuales por revisar",
            value: totals.pendingPayments,
            icon: CreditCard,
            tone: totals.pendingPayments > 0 ? ("warning" as const) : ("neutral" as const),
          },
          {
            label: "Reembolsos por revisar",
            value: totals.pendingRefunds,
            icon: RotateCcw,
            tone: totals.pendingRefunds > 0 ? ("warning" as const) : ("neutral" as const),
          },
        ]
      : []),
    {
      label: "Notificaciones sin leer",
      value: totals.unreadNotifications,
      icon: Bell,
      tone: totals.unreadNotifications > 0 ? ("info" as const) : ("neutral" as const),
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Centro operativo del día"
        title="Bandeja de hoy"
        description="Trabajo accionable de pagos, alistamiento, entregas, reembolsos e integraciones. Los datos se filtran según tu permiso con máscara en el servidor."
        actions={
          <>
            <Link
              href="/admin/notificaciones"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>
                Notificaciones
                {totals.unreadNotifications > 0
                  ? ` (${numberFormatter.format(totals.unreadNotifications)})`
                  : ""}
              </span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/admin"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>Ver Dashboard</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
            {hasAdminPermission(session.profile.role, "finance:read") ? (
              <Link
                href="/admin/finanzas"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
              >
                <span>Ver finanzas</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </>
        }
      />

      {/* Asymmetric Bento Operational Strip */}
      <section
        aria-label="Resumen operativo"
        className={
          summaryCards.length + 1 <= 2
            ? "grid gap-4 sm:grid-cols-2"
            : summaryCards.length + 1 <= 4
              ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
              : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        }
      >
        <AdminKpiCard
          variant="hero"
          label="Pendientes del turno"
          value={numberFormatter.format(queuePendingTotal)}
          icon={<CheckCircle2 className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          className="mnt-fade-up"
          footer={
            <>
              <span>
                {queuePendingTotal === 0 ? "Colas operativas al día" : "En colas operativas"}
              </span>
              <span className="font-mono font-semibold text-brand-cyan tabular-nums">
                {unreadAlertsNote}
              </span>
            </>
          }
        />
        {summaryCards.map((card, index) => {
          const Icon = card.icon;
          return (
            <AdminKpiCard
              key={card.label}
              label={card.label}
              value={numberFormatter.format(card.value)}
              tone={card.tone}
              className={`mnt-fade-up mnt-stagger-${Math.min(index + 1, 6)}`}
              icon={<Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            />
          );
        })}
      </section>

      {!permissions.orders && !permissions.payments ? (
        <AdminEmptyState
          title="Sin colas de pedidos ni pagos para tu rol"
          description="Tu perfil no gestiona despachos ni recaudo directo. Consulta tus alertas asignadas en Notificaciones o revisa el Dashboard."
          action={
            <Link
              href="/admin/notificaciones"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>Ir a Notificaciones</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        />
      ) : null}

      {permissions.audit && snapshot.failedOutbox > 0 ? (
        <section
          role="alert"
          className="flex items-start gap-3.5 rounded-[22px] border border-destructive bg-card p-5 shadow-xs"
        >
          <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive text-destructive-foreground">
            <AlertTriangle className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-semibold text-foreground">
              Integraciones que requieren intervención
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {numberFormatter.format(snapshot.failedOutbox)}{" "}
              {snapshot.failedOutbox === 1
                ? "evento agotó sus reintentos"
                : "eventos agotaron sus reintentos"}
              . Revisa la notificación crítica asociada en{" "}
              <Link href="/admin/notificaciones" className="font-semibold text-primary underline">
                Notificaciones
              </Link>{" "}
              antes de reprogramar el proceso en segundo plano; ningún evento se reenvía ciegamente.
            </p>
          </div>
        </section>
      ) : null}

      {permissions.orders ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <AdminCard
            headingId="today-orders"
            title="Pedidos pagados por alistar"
            description={
              snapshot.pendingOrders.length < totals.pendingOrders
                ? `Mostrando ${numberFormatter.format(snapshot.pendingOrders.length)} de ${numberFormatter.format(totals.pendingOrders)}`
                : undefined
            }
            badge={
              <AdminStatusBadge
                tone={totals.pendingOrders > 0 ? "warning" : "success"}
                label={`${numberFormatter.format(totals.pendingOrders)}`}
                dot
              />
            }
            actions={
              hasAdminPermission(session.profile.role, "orders:read") ? (
                <Link
                  href="/admin/pedidos"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-secondary/75 px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Ver todos los pedidos</span>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              ) : undefined
            }
          >
            {snapshot.pendingOrders.length === 0 ? (
              <AdminEmptyState>No hay pedidos pagados pendientes de alistamiento.</AdminEmptyState>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.pendingOrders.map((order) => (
                  <li
                    key={order.id}
                    className="group min-w-0 rounded-2xl border border-border/75 bg-secondary/40 p-4 transition-[border-color,background-color] duration-150 hover:border-primary/45 hover:bg-card"
                  >
                    <div className="flex flex-wrap justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/pedidos/${order.id}`}
                            className="font-mono text-sm font-semibold text-primary underline-offset-4 hover:underline"
                          >
                            {order.orderNumber}
                          </Link>
                          <AdminStatusBadge
                            status={order.fulfillmentStatus}
                            label={labelFor(fulfillmentStatusLabels, order.fulfillmentStatus)}
                            dot
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {order.recipientName} · {dateFormatter.format(new Date(order.createdAt))}
                        </p>
                      </div>
                      <p className="font-mono text-sm font-bold whitespace-nowrap text-foreground tabular-nums">
                        {formatCopCents(order.totalCents)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </AdminCard>

          <AdminCard
            headingId="today-shipments"
            title="Promesas de entrega vencidas"
            description={
              snapshot.lateShipments.length < totals.lateShipments
                ? `Mostrando ${numberFormatter.format(snapshot.lateShipments.length)} de ${numberFormatter.format(totals.lateShipments)}`
                : undefined
            }
            badge={
              <AdminStatusBadge
                tone={totals.lateShipments > 0 ? "destructive" : "success"}
                label={`${numberFormatter.format(totals.lateShipments)}`}
                dot
              />
            }
            actions={
              hasAdminPermission(session.profile.role, "fulfillment:read") ? (
                <Link
                  href="/admin/logistica"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-secondary/75 px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Ver logística</span>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              ) : undefined
            }
          >
            {snapshot.lateShipments.length === 0 ? (
              <AdminEmptyState>No hay envíos fuera de su promesa de entrega.</AdminEmptyState>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.lateShipments.map((shipment) => (
                  <li
                    key={shipment.id}
                    className="rounded-2xl border border-border/75 bg-secondary/40 p-4 transition-[border-color,background-color] duration-150 hover:border-destructive/45 hover:bg-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/admin/pedidos/${shipment.orderId}`}
                        className="font-mono text-sm font-semibold text-primary underline-offset-4 hover:underline"
                      >
                        {shipment.orderNumber}
                      </Link>
                      <AdminStatusBadge
                        status={shipment.fulfillmentStatus ?? shipment.status}
                        label={formatShipmentState(shipment.fulfillmentStatus, shipment.status)}
                        dot
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Prometido para {dateFormatter.format(new Date(shipment.promisedAt))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </AdminCard>
        </div>
      ) : null}

      {permissions.payments ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <AdminCard
            headingId="today-payments"
            title="Pagos manuales por revisar"
            description={
              snapshot.pendingPayments.length < totals.pendingPayments
                ? `Mostrando ${numberFormatter.format(snapshot.pendingPayments.length)} de ${numberFormatter.format(totals.pendingPayments)}`
                : undefined
            }
            badge={
              <AdminStatusBadge
                tone={totals.pendingPayments > 0 ? "warning" : "success"}
                label={`${numberFormatter.format(totals.pendingPayments)}`}
                dot
              />
            }
            actions={
              hasAdminPermission(session.profile.role, "payments:read") ? (
                <Link
                  href="/admin/pagos"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-secondary/75 px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Ver todos los pagos</span>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              ) : undefined
            }
          >
            {snapshot.pendingPayments.length === 0 ? (
              <AdminEmptyState>
                No hay transferencias ni remesas COD pendientes de validación.
              </AdminEmptyState>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.pendingPayments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap justify-between gap-3 rounded-2xl border border-border/75 bg-secondary/40 p-4 transition-[border-color,background-color] duration-150 hover:border-primary/45 hover:bg-card"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/pedidos/${payment.orderId}`}
                          className="font-mono text-sm font-semibold text-primary underline-offset-4 hover:underline"
                        >
                          {payment.orderNumber}
                        </Link>
                        <AdminStatusBadge
                          status={payment.status}
                          label={formatPaymentState(payment.status)}
                          dot
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {payment.provider === "COD"
                          ? "Contraentrega (discrepancia)"
                          : (paymentProviderLabels[
                              payment.provider as keyof typeof paymentProviderLabels
                            ] ?? payment.provider)}{" "}
                        · {dateFormatter.format(new Date(payment.createdAt))}
                      </p>
                    </div>
                    <p className="font-mono text-sm font-bold whitespace-nowrap text-foreground tabular-nums">
                      {formatCopCents(payment.amountCents)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </AdminCard>

          <AdminCard
            headingId="today-refunds"
            title="Reembolsos por revisar"
            description={
              snapshot.pendingRefunds.length < totals.pendingRefunds
                ? `Mostrando ${numberFormatter.format(snapshot.pendingRefunds.length)} de ${numberFormatter.format(totals.pendingRefunds)}`
                : undefined
            }
            badge={
              <AdminStatusBadge
                tone={totals.pendingRefunds > 0 ? "warning" : "success"}
                label={`${numberFormatter.format(totals.pendingRefunds)}`}
                dot
              />
            }
            actions={
              hasAdminPermission(session.profile.role, "payments:read") ? (
                <Link
                  href="/admin/pagos#refunds"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-secondary/75 px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Ver reembolsos</span>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              ) : undefined
            }
          >
            {snapshot.pendingRefunds.length === 0 ? (
              <AdminEmptyState>
                No hay reembolsos pendientes de aprobación, ejecución o conciliación.
              </AdminEmptyState>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.pendingRefunds.map((refund) => (
                  <li
                    key={refund.id}
                    className="flex flex-wrap justify-between gap-3 rounded-2xl border border-border/75 bg-secondary/40 p-4 transition-[border-color,background-color] duration-150 hover:border-primary/45 hover:bg-card"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/pedidos/${refund.orderId}`}
                          className="font-mono text-sm font-semibold text-primary underline-offset-4 hover:underline"
                        >
                          {refund.orderNumber}
                        </Link>
                        <AdminStatusBadge
                          status={refund.status}
                          label={labelFor(refundStatusLabels, refund.status)}
                          dot
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {dateFormatter.format(new Date(refund.createdAt))}
                      </p>
                    </div>
                    <p className="font-mono text-sm font-bold whitespace-nowrap text-foreground tabular-nums">
                      {formatCopCents(refund.totalCents)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </AdminCard>
        </div>
      ) : null}

      <AdminCard
        headingId="today-notifications-banner"
        title="Buzón de notificaciones"
        description="Gestiona alertas informativas, de atención y críticas en su vista dedicada."
        padding="compact"
        actions={
          <Link
            href="/admin/notificaciones"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/75 px-3.5 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Abrir notificaciones</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        }
      >
        <p className="text-sm text-muted-foreground">
          {totals.unreadNotifications > 0 ? (
            <>
              Tienes{" "}
              <strong className="font-mono text-foreground tabular-nums">
                {numberFormatter.format(totals.unreadNotifications)}
              </strong>{" "}
              {totals.unreadNotifications === 1
                ? "notificación sin leer"
                : "notificaciones sin leer"}{" "}
              de{" "}
              <strong className="font-mono text-foreground tabular-nums">
                {numberFormatter.format(totals.notifications)}
              </strong>{" "}
              activas para tu rol.
            </>
          ) : (
            "No tienes notificaciones sin leer en este momento."
          )}
        </p>
      </AdminCard>
    </div>
  );
}
