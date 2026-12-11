import {
  hasAdminPermission,
  maskEmail,
  maskIdentifier,
  sanitizeAuditValue,
} from "@mundonettech/core";
import { AlertTriangle, FileSearch, ShieldAlert, ShieldCheck } from "lucide-react";

import {
  AuditFilterForm,
  SecurityEventFilterForm,
} from "@/components/admin/governance-filter-forms";
import {
  AuditLogTable,
  type SerializedAuditLogRow,
} from "@/components/admin/governance/audit-log-table";
import {
  SecurityEventTable,
  type SerializedSecurityEventRow,
} from "@/components/admin/governance/security-event-table";
import {
  auditActionLabels,
  auditTargetTypeLabels,
  bogotaFilterDate,
  hasFilterErrors,
  validateAuditFilters,
  validateSecurityEventFilters,
} from "@/components/admin/governance-validation";
import {
  AdminEmptyState,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { keepSpanishMeridiemTogether, securityEventLabels } from "@/lib/admin-presenters";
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
const securityEventTypes = Object.entries(securityEventLabels).map(([value, label]) => ({
  value,
  label,
}));
const criticalSecurityEvents = new Set([
  "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
  "WEBHOOK_RESEND_SIGNATURE_REJECTED",
  "WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED",
  "SCHEDULER_AUTH_FAILED",
  "APPLICATION_ERROR",
  "ADMIN_LOGIN_FAILED",
  "ADMIN_MFA_FAILED",
  "ADMIN_STEP_UP_FAILED",
  "ADMIN_RECOVERY_CODE_FAILED",
]);
const warningSecurityEvents = new Set([
  "WEBHOOK_WOMPI_RATE_LIMITED",
  "WEBHOOK_RESEND_RATE_LIMITED",
  "WEBHOOK_MERCADO_LIBRE_RATE_LIMITED",
  "CHECKOUT_CONFIRM_CAPTCHA_FAILED",
  "CHECKOUT_CONFIRM_RATE_LIMITED",
  "CUSTOMER_OTP_FAILED",
  "SECURITY_ALERT_RECOVERY_QUEUED",
]);

function securityEventSeverity(eventType: string): {
  tone: "destructive" | "warning" | "neutral";
  label: string;
} {
  if (criticalSecurityEvents.has(eventType)) return { tone: "destructive", label: "Crítico" };
  if (warningSecurityEvents.has(eventType)) return { tone: "warning", label: "Alerta" };
  return { tone: "neutral", label: "Informativo" };
}

function href(filters: Record<string, string>, page: number): string {
  const query = new URLSearchParams(filters);
  query.set("page", String(page));
  return `/admin/auditoria?${query.toString()}`;
}

function securityHref(
  filters: { eventType: string; from: string; to: string },
  page: number,
): string {
  const query = new URLSearchParams({ tab: "eventos" });
  if (filters.eventType) query.set("eventType", filters.eventType);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (page > 1) query.set("page", String(page));
  return `/admin/auditoria?${query.toString()}`;
}

export default async function AuditPage({ searchParams }: PageProps<"/admin/auditoria">) {
  const session = await requireAdminPage("audit:read");
  const canReadUsers = hasAdminPermission(session.profile.role, "users:read");
  const params = await searchParams;
  const activeTab =
    single(params.tab)?.trim().toLowerCase() === "eventos" || single(params.eventType) !== undefined
      ? "eventos"
      : "acciones";
  const rawPage = single(params.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(maxPage, Number.isSafeInteger(parsedPage) ? parsedPage : maxPage),
  );
  const db = getDatabase();

  const tabItems = [
    {
      href: "/admin/auditoria",
      label: "Acciones administrativas",
      active: activeTab === "acciones",
    },
    {
      href: "/admin/auditoria?tab=eventos",
      label: "Eventos de seguridad",
      active: activeTab === "eventos",
    },
  ];

  if (activeTab === "eventos") {
    const initialSecurityFilters = {
      eventType: (single(params.eventType) ?? "").trim().toUpperCase(),
      from: (single(params.from) ?? "").trim(),
      to: (single(params.to) ?? "").trim(),
    };
    const securityFilterErrors = validateSecurityEventFilters(
      initialSecurityFilters,
      securityEventTypes.map((item) => item.value),
    );
    const invalidSecurityQuery = hasFilterErrors(securityFilterErrors);
    const eventType = securityFilterErrors.eventType ? "" : initialSecurityFilters.eventType;
    const from = securityFilterErrors.from
      ? undefined
      : bogotaFilterDate(initialSecurityFilters.from);
    const to = securityFilterErrors.to
      ? undefined
      : bogotaFilterDate(initialSecurityFilters.to, true);
    const where = {
      ...(eventType ? { eventType } : {}),
      ...(from || to
        ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };
    const [total, occurrenceSummary] = invalidSecurityQuery
      ? [0, { _sum: { occurrences: 0 } }]
      : await Promise.all([
          db.securityEvent.count({ where }),
          db.securityEvent.aggregate({ where, _sum: { occurrences: true } }),
        ]);
    const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(total / pageSize)));
    const page = Math.min(requestedPage, totalPages);
    const events = invalidSecurityQuery
      ? []
      : await db.securityEvent.findMany({
          where,
          select: {
            id: true,
            eventType: true,
            occurrences: true,
            occurredAt: true,
            metadata: true,
            adminUser: { select: { displayName: true, email: true } },
            customerId: true,
          },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
    const totalOccurrences = occurrenceSummary._sum.occurrences ?? 0;
    const serializedEvents: SerializedSecurityEventRow[] = events.map((event, index) => {
      const severity = securityEventSeverity(event.eventType);
      const sourceLabel = event.adminUser
        ? canReadUsers
          ? `${event.adminUser.displayName} (${maskEmail(event.adminUser.email)})`
          : event.adminUser.displayName
        : event.customerId
          ? `Cliente · ${maskIdentifier(event.customerId)}`
          : "Superficie pública / sistema";
      return {
        id: event.id,
        index,
        eventTypeCode: event.eventType,
        eventTypeLabel: securityEventLabels[event.eventType] ?? null,
        severityTone: severity.tone,
        severityLabel: severity.label,
        occurrences: event.occurrences,
        occurrencesLabel: numberFormatter.format(event.occurrences),
        sourceLabel,
        occurredAtIso: event.occurredAt.toISOString(),
        occurredAtLabel: keepSpanishMeridiemTogether(formatter.format(event.occurredAt)),
        occurredAtMs: event.occurredAt.getTime(),
        redactedMetadataJson: JSON.stringify(sanitizeAuditValue(event.metadata), null, 2),
      };
    });
    const criticalInPage = serializedEvents.filter(
      (event) => event.severityTone === "destructive",
    ).length;

    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Trazabilidad inmutable"
          title="Auditoría"
          description="Registros inmutables con correos enmascarados, hashes fuera de la vista y metadatos redactados."
        />

        <AdminLinkTabs ariaLabel="Vistas de auditoría y seguridad" items={tabItems} />

        <section aria-label="Resumen de eventos de seguridad" className="grid gap-4 sm:grid-cols-3">
          <AdminKpiCard
            variant="hero"
            label="Eventos registrados"
            value={numberFormatter.format(total)}
            hint={`Página ${numberFormatter.format(page)} de ${numberFormatter.format(totalPages)}`}
            icon={<ShieldAlert className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          />
          <AdminKpiCard
            label="Ocurrencias acumuladas"
            value={numberFormatter.format(totalOccurrences)}
            tone={totalOccurrences > 0 ? "warning" : "neutral"}
            hint="Incluye ráfagas agrupadas por minuto sin PII"
            icon={<AlertTriangle className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          />
          <AdminKpiCard
            label="Críticos en esta página"
            value={numberFormatter.format(criticalInPage)}
            tone={criticalInPage > 0 ? "destructive" : "success"}
            hint="Firmas rechazadas, fallos de autenticación y errores 500"
            icon={<ShieldCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          />
        </section>

        <SecurityEventFilterForm
          key={JSON.stringify(initialSecurityFilters)}
          initialValues={initialSecurityFilters}
          eventTypes={securityEventTypes}
          actionPath="/admin/auditoria"
          tabValue="eventos"
          idPrefix="audit-security"
          clearHref="/admin/auditoria?tab=eventos"
        />

        {invalidSecurityQuery ? (
          <AdminEmptyState
            title="Revisa los filtros de eventos"
            description="Corrige los campos señalados. No se ejecutó una consulta con valores inválidos."
          />
        ) : serializedEvents.length ? (
          <SecurityEventTable events={serializedEvents} />
        ) : (
          <AdminEmptyState
            title="No hay eventos de seguridad para estos filtros"
            description="Prueba otro tipo de evento o amplía el rango de fechas."
          />
        )}

        {!invalidSecurityQuery ? (
          <AdminPagination
            ariaLabel="Paginación de eventos de seguridad"
            page={page}
            totalPages={totalPages}
            total={total}
            itemLabelSingular="evento"
            itemLabelPlural="eventos"
            previousHref={page > 1 ? securityHref(initialSecurityFilters, page - 1) : undefined}
            nextHref={
              page < totalPages ? securityHref(initialSecurityFilters, page + 1) : undefined
            }
          />
        ) : null}
      </div>
    );
  }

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

      <AdminLinkTabs ariaLabel="Vistas de auditoría y seguridad" items={tabItems} />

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
