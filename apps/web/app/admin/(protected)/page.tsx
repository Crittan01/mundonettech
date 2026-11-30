import { hasAdminPermission } from "@mundonettech/core";
import { Activity, ArrowRight, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";

import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { getDatabase } from "@/lib/db";
import { getDatabaseClock } from "@/lib/database-clock";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Resumen administrativo" };
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function AdminDashboardPage() {
  const session = await requireAdminPage();
  const db = getDatabase();
  const now = await getDatabaseClock(db);
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [recoveryCodes, ownEvents, globalEvents, pendingOutbox] = await Promise.all([
    db.adminRecoveryCode.count({
      where: { adminUserId: session.profile.id, consumedAt: null, expiresAt: { gt: now } },
    }),
    db.securityEvent.count({
      where: { adminUserId: session.profile.id, occurredAt: { gte: since } },
    }),
    hasAdminPermission(session.profile.role, "audit:read")
      ? db.securityEvent.count({ where: { occurredAt: { gte: since } } })
      : Promise.resolve(null),
    hasAdminPermission(session.profile.role, "audit:read")
      ? db.domainOutbox.count({ where: { processedAt: null } })
      : Promise.resolve(null),
  ]);
  const cards: Array<{
    label: string;
    value: number;
    tone: AdminStatusTone;
    icon: typeof KeyRound;
  }> = [
    {
      label: "Códigos de recuperación vigentes",
      value: recoveryCodes,
      tone: recoveryCodes > 0 ? "primary" : "warning",
      icon: KeyRound,
    },
    {
      label: "Tus eventos de seguridad (24 h)",
      value: ownEvents,
      tone: "neutral",
      icon: ShieldCheck,
    },
    ...(globalEvents === null
      ? []
      : [
          {
            label: "Eventos globales (24 h)",
            value: globalEvents,
            tone: "info" as const,
            icon: ShieldAlert,
          },
        ]),
    ...(pendingOutbox === null
      ? []
      : [
          {
            label: "Eventos pendientes en la cola de salida",
            value: pendingOutbox,
            tone: pendingOutbox > 0 ? ("warning" as const) : ("success" as const),
            icon: Activity,
          },
        ]),
  ];
  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Panel administrativo"
        title="Resumen"
        description="Datos actuales consultados según tu rol y nivel de acceso."
      />
      {cards.length ? (
        <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <AdminKpiCard
                key={card.label}
                label={card.label}
                value={numberFormatter.format(card.value)}
                tone={card.tone}
                icon={<Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
              />
            );
          })}
        </section>
      ) : (
        <AdminEmptyState>No hay indicadores disponibles.</AdminEmptyState>
      )}
      <AdminCard title="Accesos rápidos" headingId="quick-links-title">
        <nav aria-label="Accesos rápidos administrativos" className="flex flex-wrap gap-3">
          <Link
            href="/admin/hoy"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
          >
            <span>Operación de hoy</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/admin/seguridad"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
          >
            <span>Seguridad y MFA</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
          {hasAdminPermission(session.profile.role, "orders:read") ? (
            <Link
              href="/admin/pedidos"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>Pedidos</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          {hasAdminPermission(session.profile.role, "audit:read") ? (
            <Link
              href="/admin/auditoria"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>Auditoría</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      </AdminCard>
      <AdminCard title="Tu sesión" headingId="session-info-title">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border/80 bg-secondary/45 p-4">
            <dt className="text-xs font-medium text-muted-foreground">Último acceso registrado</dt>
            <dd className="mt-1 font-medium text-foreground">
              {session.profile.lastSignInAt
                ? dateFormatter.format(session.profile.lastSignInAt)
                : "Primer acceso"}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/45 p-4">
            <dt className="text-xs font-medium text-muted-foreground">Último segundo factor</dt>
            <dd className="mt-1 font-medium text-foreground">
              {session.lastMfaAt ? dateFormatter.format(session.lastMfaAt) : "No disponible"}
            </dd>
          </div>
        </dl>
      </AdminCard>
    </div>
  );
}
