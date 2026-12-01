import {
  hasAdminPermission,
  maskEmail,
  maskIdentifier,
  sanitizeAuditValue,
} from "@mundonettech/core";
import Link from "next/link";

import { AuditFilterForm } from "@/components/admin/governance-filter-forms";
import {
  auditActionLabels,
  auditTargetTypeLabels,
  bogotaFilterDate,
  hasFilterErrors,
  validateAuditFilters,
} from "@/components/admin/governance-validation";
import {
  AdminCard,
  AdminEmptyState,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Auditoría administrativa" };
const pageSize = 30;
const maxPage = 10_000;
const numberFormatter = new Intl.NumberFormat("es-CO");
const formatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "short",
  timeStyle: "medium",
});

function href(filters: Record<string, string>, page: number): string {
  const query = new URLSearchParams(filters);
  query.set("page", String(page));
  return `/admin/auditoria?${query.toString()}`;
}

export default async function AuditPage({ searchParams }: PageProps<"/admin/auditoria">) {
  const session = await requireAdminPage("audit:read");
  const canReadUsers = hasAdminPermission(session.profile.role, "users:read");
  const canReadOwnSecurity = hasAdminPermission(session.profile.role, "security:read_own");
  const params = await searchParams;
  const initialFilters = {
    actor: (single(params.actor) ?? "").trim(),
    action: (single(params.action) ?? "").trim().toUpperCase(),
    targetType: (single(params.targetType) ?? "").trim(),
    selfDealing: (single(params.selfDealing) ?? "").trim(),
    from: (single(params.from) ?? "").trim(),
    to: (single(params.to) ?? "").trim(),
  };
  const filterErrors = validateAuditFilters(initialFilters);
  const invalidQuery = hasFilterErrors(filterErrors);
  const actor = filterErrors.actor ? "" : initialFilters.actor;
  const action = filterErrors.action ? "" : initialFilters.action;
  const targetType = filterErrors.targetType ? "" : initialFilters.targetType;
  const selfDealing =
    !filterErrors.selfDealing && initialFilters.selfDealing === "true"
      ? true
      : !filterErrors.selfDealing && initialFilters.selfDealing === "false"
        ? false
        : undefined;
  const from = filterErrors.from ? undefined : bogotaFilterDate(initialFilters.from);
  const to = filterErrors.to ? undefined : bogotaFilterDate(initialFilters.to, true);
  const rawPage = single(params.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(maxPage, Number.isSafeInteger(parsedPage) ? parsedPage : 1),
  );
  const where = {
    ...(actor
      ? canReadUsers
        ? {
            OR: [
              { actor: { email: { contains: actor, mode: "insensitive" as const } } },
              { actor: { displayName: { contains: actor, mode: "insensitive" as const } } },
            ],
          }
        : {
            actor: { displayName: { contains: actor, mode: "insensitive" as const } },
          }
      : {}),
    ...(action ? { action } : {}),
    ...(targetType ? { targetType } : {}),
    ...(selfDealing === undefined ? {} : { selfDealing }),
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
  };
  const db = getDatabase();
  const total = invalidQuery ? 0 : await db.adminActionLog.count({ where });
  const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(total / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const logs = invalidQuery
    ? []
    : await db.adminActionLog.findMany({
        where,
        select: {
          id: true,
          action: true,
          targetType: true,
          targetId: true,
          requestId: true,
          metadata: true,
          selfDealing: true,
          createdAt: true,
          actor: { select: { displayName: true, email: true } },
          target: { select: { displayName: true, email: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
  const filters: Record<string, string> = {
    ...(actor ? { actor } : {}),
    ...(action ? { action } : {}),
    ...(targetType ? { targetType } : {}),
    ...(selfDealing !== undefined ? { selfDealing: String(selfDealing) } : {}),
    ...(from ? { from: initialFilters.from } : {}),
    ...(to ? { to: initialFilters.to } : {}),
  };
  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Trazabilidad inmutable"
        title="Auditoría"
        description="Registros inmutables con correos enmascarados, hashes fuera de la vista y metadatos redactados."
        links={
          <>
            <Link
              className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
              href="/admin/salud"
            >
              Ver estado de salud y respaldos
            </Link>
            {canReadUsers ? (
              <Link
                className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                href="/admin/usuarios"
              >
                Administrar usuarios
              </Link>
            ) : null}
            {canReadOwnSecurity ? (
              <Link
                className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                href="/admin/seguridad"
              >
                Configurar mi seguridad y MFA
              </Link>
            ) : null}
          </>
        }
      />
      <AuditFilterForm
        key={JSON.stringify(initialFilters)}
        initialValues={initialFilters}
        canReadUsers={canReadUsers}
      />
      {invalidQuery ? (
        <AdminEmptyState
          title="Revisa los filtros de auditoría"
          description="Corrige los campos señalados. No se ejecutó una consulta con valores inválidos."
        />
      ) : null}
      {!invalidQuery && logs.length ? (
        <div className="space-y-4">
          {logs.map((log, index) => {
            const actionLabel = auditActionLabels[log.action];
            const targetTypeLabel = auditTargetTypeLabels[log.targetType];
            return (
              <AdminCard
                key={log.id}
                headingLevel="h2"
                title={
                  actionLabel ? (
                    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span>{actionLabel}</span>
                      <span className="font-mono text-xs font-normal break-all text-muted-foreground">
                        ({log.action})
                      </span>
                    </span>
                  ) : (
                    <span className="font-mono text-sm font-semibold break-all">{log.action}</span>
                  )
                }
                description={
                  <span className="break-all">
                    {log.actor.displayName} · {maskEmail(log.actor.email)}
                  </span>
                }
                badge={
                  <AdminStatusBadge
                    tone={log.selfDealing ? "warning" : "neutral"}
                    label={log.selfDealing ? "Autogestión detectada" : "Operación estándar"}
                  />
                }
                actions={
                  <time
                    className="text-sm text-muted-foreground"
                    dateTime={log.createdAt.toISOString()}
                  >
                    {formatter.format(log.createdAt)}
                  </time>
                }
              >
                <dl className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">Objetivo</dt>
                    <dd className="break-all">
                      {targetTypeLabel ? `${targetTypeLabel} (${log.targetType})` : log.targetType}
                      {log.target
                        ? `: ${log.target.displayName} (${maskEmail(log.target.email)})`
                        : log.targetId
                          ? ` · ${maskIdentifier(log.targetId)}`
                          : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Solicitud</dt>
                    <dd className="font-mono break-all">{maskIdentifier(log.requestId)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Autogestión</dt>
                    <dd>{log.selfDealing ? "Detectada" : "No"}</dd>
                  </div>
                </dl>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium">
                    Metadatos redactados
                  </summary>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={`Detalle del registro ${index + 1}: ${log.action}`}
                    className="mt-2 max-h-72 overflow-auto rounded-md bg-secondary p-3 text-xs whitespace-pre-wrap outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {JSON.stringify(sanitizeAuditValue(log.metadata), null, 2)}
                  </pre>
                </details>
              </AdminCard>
            );
          })}
        </div>
      ) : null}
      {!invalidQuery && logs.length === 0 ? (
        <AdminEmptyState
          title="No hay registros para estos filtros"
          description="Prueba un rango de fechas o actor diferente."
        />
      ) : null}
      {!invalidQuery ? (
        <nav
          className="flex flex-wrap items-center justify-between gap-3"
          aria-label="Paginación de auditoría"
        >
          <span className="text-sm text-muted-foreground">
            Página {page} de {totalPages} · {numberFormatter.format(total)}{" "}
            {total === 1 ? "registro" : "registros"}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href(filters, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={href(filters, page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
