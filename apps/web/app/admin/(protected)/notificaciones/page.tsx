import { OperationsService } from "@mundonettech/db";
import { ArrowRight, Bell, BellRing, Filter } from "lucide-react";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  MarkAllNotificationsReadForm,
  NotificationReadForm,
} from "@/components/admin/notification-read-form";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Notificaciones" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedSeverities = ["INFO", "WARNING", "CRITICAL"] as const;
type NotificationSeverityFilter = (typeof allowedSeverities)[number];

const severityLabels: Record<NotificationSeverityFilter, string> = {
  INFO: "Informativa",
  WARNING: "Atención",
  CRITICAL: "Crítica",
};

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function notificationsHref(options: {
  unreadOnly: boolean;
  severity?: NotificationSeverityFilter;
  page: number;
}): string {
  const params = new URLSearchParams();
  if (options.unreadOnly) params.set("sinLeer", "1");
  if (options.severity) params.set("severidad", options.severity);
  if (options.page > 1) params.set("pagina", String(options.page));
  const qs = params.toString();
  return qs ? `/admin/notificaciones?${qs}` : "/admin/notificaciones";
}

export default async function AdminNotificationsPage({
  searchParams,
}: PageProps<"/admin/notificaciones">) {
  const session = await requireAdminPage();
  const raw = await searchParams;
  const requestedPage = parsePositivePage(single(raw.pagina));
  const unreadOnly = single(raw.sinLeer)?.trim() === "1";
  const rawSeverity = single(raw.severidad)?.trim().toUpperCase() ?? "";
  const severity: NotificationSeverityFilter | undefined = (
    allowedSeverities as readonly string[]
  ).includes(rawSeverity)
    ? (rawSeverity as NotificationSeverityFilter)
    : undefined;

  const snapshot = await new OperationsService(getDatabase()).snapshot(session.profile.id, {
    notificationsPage: requestedPage,
    notificationsPageSize: 20,
    ...(unreadOnly ? { unreadOnly: true } : {}),
    ...(severity ? { severity } : {}),
  });
  const { totals, notificationsPagination } = snapshot;
  const hasFilters = unreadOnly || severity !== undefined;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Centro de alertas"
        title="Notificaciones"
        description="Alertas operativas filtradas por tu rol. Cada lectura queda auditada de forma individual sin afectar a otros operadores."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MarkAllNotificationsReadForm unreadCount={totals.unreadNotifications} />
            <Link
              href="/admin/hoy"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-xs transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
            >
              <span>Bandeja de hoy</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        }
      />

      <CmsStepUp session={session} />

      <section aria-label="Resumen de notificaciones" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Notificaciones sin leer"
          value={numberFormatter.format(totals.unreadNotifications)}
          tone={totals.unreadNotifications > 0 ? "warning" : "success"}
          icon={<BellRing className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Activas para tu rol"
          value={numberFormatter.format(totals.notifications)}
          tone="neutral"
          icon={<Bell className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Resultados del filtro"
          value={numberFormatter.format(notificationsPagination.total)}
          tone="info"
          icon={<Filter className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <section aria-labelledby="notifications-list-heading" className="space-y-4">
        <h2 id="notifications-list-heading" className="text-xl font-semibold tracking-tight">
          Buzón operativo ({numberFormatter.format(notificationsPagination.total)})
        </h2>
        <AdminFilterBar
          action="/admin/notificaciones"
          formKey={`${unreadOnly ? "1" : "0"}|${severity ?? ""}`}
          clearHref={hasFilters ? "/admin/notificaciones" : undefined}
          clearLabel="Limpiar"
          gridClassName="flex flex-wrap items-center gap-3"
        >
          <Select
            name="sinLeer"
            defaultValue={unreadOnly ? "1" : ""}
            aria-label="Filtrar notificaciones por lectura"
            fullWidth={false}
            className="w-full sm:w-auto"
          >
            <option value="">Todas las notificaciones</option>
            <option value="1">Solo sin leer</option>
          </Select>
          <Select
            name="severidad"
            defaultValue={severity ?? ""}
            aria-label="Filtrar notificaciones por severidad"
            fullWidth={false}
            className="w-full sm:w-auto"
          >
            <option value="">Todas las severidades</option>
            {allowedSeverities.map((level) => (
              <option key={level} value={level}>
                {severityLabels[level]}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>

        {snapshot.notifications.length === 0 ? (
          <AdminEmptyState>
            {hasFilters
              ? "No hay notificaciones que coincidan con estos filtros."
              : "No hay notificaciones operativas activas."}
          </AdminEmptyState>
        ) : (
          <ul className="space-y-3">
            {snapshot.notifications.map((notification) => (
              <li
                key={notification.id}
                data-read={notification.readAt !== null ? "true" : undefined}
                className="rounded-2xl border border-border bg-card p-5 shadow-xs data-[read=true]:bg-secondary/50"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-3xl min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <AdminStatusBadge
                        status={notification.severity}
                        label={severityLabels[notification.severity] ?? notification.severity}
                        dot
                      />
                      <span>{dateFormatter.format(new Date(notification.createdAt))}</span>
                      <span>· {notification.readAt ? "Leída" : "Sin leer"}</span>
                    </div>
                    <Link
                      href={notification.href}
                      className="mt-2 inline-block font-semibold break-words text-foreground underline underline-offset-4 hover:text-primary"
                    >
                      {notification.title}
                    </Link>
                    <p className="mt-1.5 text-sm break-words text-muted-foreground">
                      {notification.message}
                    </p>
                  </div>
                  {notification.readAt === null ? (
                    <NotificationReadForm
                      notificationId={notification.id}
                      title={notification.title}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        {notificationsPagination.total > 0 ? (
          <nav
            aria-label="Paginación de notificaciones operativas"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <span className="text-sm text-muted-foreground">
              Página {numberFormatter.format(notificationsPagination.page)} de{" "}
              {numberFormatter.format(notificationsPagination.totalPages)} ·{" "}
              {numberFormatter.format(notificationsPagination.total)}{" "}
              {notificationsPagination.total === 1 ? "notificación" : "notificaciones"}
            </span>
            <div className="flex gap-2">
              {notificationsPagination.page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={notificationsHref({
                      unreadOnly,
                      ...(severity ? { severity } : {}),
                      page: notificationsPagination.page - 1,
                    })}
                  >
                    Anterior
                  </Link>
                </Button>
              ) : null}
              {notificationsPagination.page < notificationsPagination.totalPages ? (
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={notificationsHref({
                      unreadOnly,
                      ...(severity ? { severity } : {}),
                      page: notificationsPagination.page + 1,
                    })}
                  >
                    Siguiente
                  </Link>
                </Button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
