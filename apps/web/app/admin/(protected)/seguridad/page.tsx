import { adminRing } from "@mundonettech/core";
import { Clock, KeyRound, ShieldCheck } from "lucide-react";

import { SecurityEventFilterForm } from "@/components/admin/governance-filter-forms";
import {
  bogotaFilterDate,
  hasFilterErrors,
  validateSecurityEventFilters,
} from "@/components/admin/governance-validation";
import { SecurityManager } from "@/components/admin/security-manager";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
  AdminTabs,
} from "@/components/admin/ui";
import {
  adminOwnSecurityEventLabels,
  keepSpanishMeridiemTogether,
  roleLabels,
  securityEventLabels,
} from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";
import { adminAbsoluteSeconds, adminIdleSeconds } from "@/lib/security/session-policy";

export const metadata = { title: "Seguridad administrativa" };
const formatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const timeFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function formatBogotaDateTime(date: Date): string {
  return keepSpanishMeridiemTogether(formatter.format(date));
}

const pageSize = 20;
const eventTypes = Object.entries(adminOwnSecurityEventLabels).map(([value, label]) => ({
  value,
  label,
}));

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function securityHref(
  filters: { eventType: string; from: string; to: string },
  pagina: number,
): string {
  const query = new URLSearchParams({ tab: "actividad" });
  if (filters.eventType) query.set("eventType", filters.eventType);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (pagina > 1) query.set("pagina", String(pagina));
  const serialized = query.toString();
  return serialized ? `/admin/seguridad?${serialized}` : "/admin/seguridad";
}

export default async function AdminSecurityPage({ searchParams }: PageProps<"/admin/seguridad">) {
  const session = await requireAdminPage("security:read_own");
  const raw = await searchParams;
  const requestedPage = parsePositivePage(single(raw.pagina));
  const initialFilters = {
    eventType: (single(raw.eventType) ?? "").trim().toUpperCase(),
    from: (single(raw.from) ?? "").trim(),
    to: (single(raw.to) ?? "").trim(),
  };
  const filterErrors = validateSecurityEventFilters(
    initialFilters,
    eventTypes.map((eventType) => eventType.value),
  );
  const invalidQuery = hasFilterErrors(filterErrors);
  const eventType = filterErrors.eventType ? "" : initialFilters.eventType;
  const from = filterErrors.from ? undefined : bogotaFilterDate(initialFilters.from);
  const to = filterErrors.to ? undefined : bogotaFilterDate(initialFilters.to, true);
  const hasActivityQuery =
    single(raw.tab) === "actividad" ||
    Object.values(initialFilters).some(Boolean) ||
    single(raw.pagina) !== undefined;
  const defaultTab = hasActivityQuery ? "actividad" : "proteccion";
  const db = getDatabase();
  const now = await getDatabaseClock(db);
  const where = {
    adminUserId: session.profile.id,
    ...(eventType ? { eventType } : {}),
    ...(from || to
      ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
  };
  const [factors, remainingCodes, totalEvents, initialEvents] = await Promise.all([
    session.supabase.auth.mfa.listFactors(),
    db.adminRecoveryCode.count({
      where: { adminUserId: session.profile.id, consumedAt: null, expiresAt: { gt: now } },
    }),
    invalidQuery ? Promise.resolve(0) : db.securityEvent.count({ where }),
    invalidQuery
      ? Promise.resolve([])
      : db.securityEvent.findMany({
          where,
          select: { id: true, eventType: true, occurredAt: true },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          skip: (requestedPage - 1) * pageSize,
          take: pageSize,
        }),
  ]);
  const totalPages = Math.max(1, Math.min(10_000, Math.ceil(totalEvents / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const events =
    page !== requestedPage && !invalidQuery
      ? await db.securityEvent.findMany({
          where,
          select: { id: true, eventType: true, occurredAt: true },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : initialEvents;
  const factorsUnavailable = Boolean(factors.error);
  const factor = factorsUnavailable
    ? undefined
    : factors.data?.totp.find((item) => item.status === "verified");
  const mfaAge = session.lastMfaAt ? now.getTime() - session.lastMfaAt.getTime() : null;
  const recentMfa = mfaAge !== null && mfaAge >= -30_000 && mfaAge <= 600_000;
  const initialRemainingMs =
    recentMfa && mfaAge !== null ? Math.max(0, 600_000 - Math.max(0, mfaAge)) : 0;
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Protección de cuenta"
        title="Seguridad"
        description="Administra tu segundo factor y revisa tu propia actividad."
      />
      <section aria-label="Estado de autenticación" className="grid gap-3.5 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Autenticador"
          value={factorsUnavailable ? "Error temporal" : factor ? "Verificado" : "No disponible"}
          tone={factorsUnavailable ? "warning" : factor ? "success" : "destructive"}
          icon={<ShieldCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Códigos vigentes"
          value={numberFormatter.format(remainingCodes)}
          tone={remainingCodes > 0 ? "primary" : "warning"}
          icon={<KeyRound className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Último MFA"
          value={
            session.lastMfaAt ? (
              <time
                dateTime={session.lastMfaAt.toISOString()}
                className="flex flex-wrap items-baseline gap-x-1.5 text-lg leading-snug 2xl:text-xl"
              >
                <span className="whitespace-nowrap">
                  {dateFormatter.format(session.lastMfaAt)},
                </span>
                <span className="whitespace-nowrap">
                  {keepSpanishMeridiemTogether(timeFormatter.format(session.lastMfaAt))}
                </span>
              </time>
            ) : (
              "No disponible"
            )
          }
          tone={session.lastMfaAt ? "neutral" : "warning"}
          icon={<Clock className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>
      <AdminTabs
        key={defaultTab}
        ariaLabel="Áreas de seguridad administrativa"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "proteccion",
            label: "Protección de tu cuenta",
            content: factorsUnavailable ? (
              <AdminNoticeBanner tone="destructive" role="alert">
                No pudimos consultar tus factores de seguridad en este momento. Recarga la página e
                inténtalo de nuevo.
              </AdminNoticeBanner>
            ) : factor ? (
              <SecurityManager
                factorId={factor.id}
                recent={recentMfa}
                initialRemainingMs={initialRemainingMs}
                checkedAtMs={now.getTime()}
              />
            ) : (
              <AdminNoticeBanner tone="destructive" role="alert">
                No hay un autenticador verificado. Cierra sesión y completa el enrolamiento de
                nuevo.
              </AdminNoticeBanner>
            ),
          },
          {
            id: "actividad",
            label: "Actividad de seguridad",
            content: (
              <section aria-labelledby="security-activity-title" className="min-w-0 space-y-4">
                <div className="space-y-1">
                  <h2 id="security-activity-title" className="text-xl font-semibold tracking-tight">
                    Tu actividad reciente
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Filtra por tipo y rango de fechas en hora de Colombia. Solo consultas eventos
                    asociados a tu cuenta.
                  </p>
                </div>
                <SecurityEventFilterForm
                  key={JSON.stringify(initialFilters)}
                  initialValues={initialFilters}
                  eventTypes={eventTypes}
                  clearHref="/admin/seguridad?tab=actividad"
                />
                {invalidQuery ? (
                  <AdminEmptyState
                    title="Revisa los filtros de actividad"
                    description="Corrige los campos señalados. No se ejecutó una consulta con valores inválidos."
                  />
                ) : events.length ? (
                  <>
                    <AdminCard padding="none">
                      <ul className="divide-y divide-border">
                        {events.map((event) => (
                          <li
                            key={event.id}
                            className="flex flex-col gap-1 p-4 text-sm sm:flex-row sm:justify-between"
                          >
                            <span className="font-medium">
                              {securityEventLabels[event.eventType] ?? event.eventType}
                            </span>
                            <time
                              className="text-muted-foreground"
                              dateTime={event.occurredAt.toISOString()}
                            >
                              {formatBogotaDateTime(event.occurredAt)}
                            </time>
                          </li>
                        ))}
                      </ul>
                    </AdminCard>
                    <AdminPagination
                      mode="page"
                      ariaLabel="Paginación de eventos de seguridad"
                      page={page}
                      totalPages={totalPages}
                      total={totalEvents}
                      itemLabelSingular="evento"
                      itemLabelPlural="eventos"
                      previousHref={page > 1 ? securityHref(initialFilters, page - 1) : null}
                      nextHref={page < totalPages ? securityHref(initialFilters, page + 1) : null}
                    />
                  </>
                ) : (
                  <AdminEmptyState
                    title="No hay eventos para estos filtros"
                    description="Prueba otro tipo de evento o amplía el rango de fechas."
                  />
                )}
              </section>
            ),
          },
        ]}
      />
      <AdminCard title="Tu sesión" headingId="session-info-title">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div className="rounded-xl border border-border/80 bg-secondary/45 p-4">
            <dt className="text-xs font-medium text-muted-foreground">Último acceso registrado</dt>
            <dd className="mt-1 font-medium text-foreground">
              {session.profile.lastSignInAt
                ? formatBogotaDateTime(session.profile.lastSignInAt)
                : "Primer acceso"}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/45 p-4">
            <dt className="text-xs font-medium text-muted-foreground">Anillo de permisos</dt>
            <dd className="mt-1 font-medium text-foreground">
              {roleLabels[session.profile.role]} · Anillo {adminRing(session.profile.role)}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/45 p-4">
            <dt className="text-xs font-medium text-muted-foreground">Inactividad máxima</dt>
            <dd className="mt-1 font-medium text-foreground">
              {Math.round(adminIdleSeconds / 60)} min · tope{" "}
              {Math.round(adminAbsoluteSeconds / 3600)} h
            </dd>
          </div>
        </dl>
      </AdminCard>
    </div>
  );
}
