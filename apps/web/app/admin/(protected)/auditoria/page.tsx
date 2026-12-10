import {
  hasAdminPermission,
  maskEmail,
  maskIdentifier,
  sanitizeAuditValue,
} from "@mundonettech/core";
import { AlertTriangle, FileSearch, ShieldCheck } from "lucide-react";

import { AuditFilterForm } from "@/components/admin/governance-filter-forms";
import {
  AuditLogTable,
  type SerializedAuditLogRow,
} from "@/components/admin/governance/audit-log-table";
import {
  auditActionLabels,
  auditTargetTypeLabels,
  bogotaFilterDate,
  hasFilterErrors,
  validateAuditFilters,
} from "@/components/admin/governance-validation";
import {
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { keepSpanishMeridiemTogether } from "@/lib/admin-presenters";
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
  const params = await searchParams;
  const initialFilters = {
    actor: (single(params.actor) ?? "").trim(),
    action: (single(params.action) ?? "").trim().toUpperCase(),
    targetType: (single(params.targetType) ?? "").trim(),
    selfDealing: (single(params.selfDealing) ?? "").trim().toLowerCase(),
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
    Math.min(maxPage, Number.isSafeInteger(parsedPage) ? parsedPage : maxPage),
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
  const [total, selfDealingTotal] = invalidQuery
    ? [0, 0]
    : await Promise.all([
        db.adminActionLog.count({ where }),
        db.adminActionLog.count({ where: { ...where, selfDealing: true } }),
      ]);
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

  const serializedLogs: SerializedAuditLogRow[] = logs.map((log, index) => {
    const actionLabel = auditActionLabels[log.action] ?? null;
    const targetTypeLabel = auditTargetTypeLabels[log.targetType] ?? log.targetType;
    const targetSummary = log.target
      ? `${targetTypeLabel}: ${log.target.displayName} (${maskEmail(log.target.email)})`
      : log.targetId
        ? `${targetTypeLabel} · ${maskIdentifier(log.targetId)}`
        : targetTypeLabel;
    return {
      id: log.id,
      index,
      actionCode: log.action,
      actionLabel,
      actorDisplayName: log.actor.displayName,
      actorMaskedEmail: maskEmail(log.actor.email),
      targetSummary,
      maskedRequestId: maskIdentifier(log.requestId),
      selfDealing: log.selfDealing,
      createdAtIso: log.createdAt.toISOString(),
      createdAtLabel: keepSpanishMeridiemTogether(formatter.format(log.createdAt)),
      createdAtMs: log.createdAt.getTime(),
      redactedMetadataJson: JSON.stringify(sanitizeAuditValue(log.metadata), null, 2),
    };
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Trazabilidad inmutable"
        title="Auditoría"
        description="Registros inmutables con correos enmascarados, hashes fuera de la vista y metadatos redactados."
      />

      <section aria-label="Resumen de auditoría" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Registros encontrados"
          value={numberFormatter.format(total)}
          hint={`Página ${numberFormatter.format(page)} de ${numberFormatter.format(totalPages)}`}
          icon={<FileSearch className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Alertas de autogestión"
          value={numberFormatter.format(selfDealingTotal)}
          tone={selfDealingTotal > 0 ? "warning" : "success"}
          hint="Operaciones sobre el propio usuario o cuenta"
          icon={<AlertTriangle className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="En esta página"
          value={numberFormatter.format(serializedLogs.length)}
          tone="info"
          hint="Metadatos redactados disponibles en panel lateral"
          icon={<ShieldCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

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
      ) : serializedLogs.length ? (
        <AuditLogTable logs={serializedLogs} />
      ) : (
        <AdminEmptyState
          title="No hay registros para estos filtros"
          description="Prueba un rango de fechas o actor diferente."
        />
      )}

      {!invalidQuery ? (
        <AdminPagination
          ariaLabel="Paginación de auditoría"
          page={page}
          totalPages={totalPages}
          total={total}
          itemLabelSingular="registro"
          itemLabelPlural="registros"
          previousHref={page > 1 ? href(filters, page - 1) : undefined}
          nextHref={page < totalPages ? href(filters, page + 1) : undefined}
        />
      ) : null}
    </div>
  );
}
