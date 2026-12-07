import {
  customerSegmentStatusLabels,
  formatSignedCopCents,
  hasAdminPermission,
  rfmClassLabels,
  segmentMembershipReasonLabels,
} from "@mundonettech/core";
import { LifecycleError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { SegmentEditorForm, SegmentStateButtons } from "@/components/admin/segment-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { segmentationService } from "@/lib/lifecycle";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Segmentos y consentimiento" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");
const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuidParamSchema = z.string().regex(canonicalUuidPattern).optional();

function formatCount(value: number, singular: string, plural: string): string {
  return value === 1 ? `1 ${singular}` : `${numberFormatter.format(value)} ${plural}`;
}

function formatFrequencyText(value: string): string {
  if (!/^(?:0|[1-9][0-9]*)$/.test(value)) return `${value} pedidos`;
  const count = BigInt(value);
  return count === 1n ? "1 pedido" : `${numberFormatter.format(count)} pedidos`;
}

function segmentStatusLabel(status: string): string {
  return (
    customerSegmentStatusLabels[status as keyof typeof customerSegmentStatusLabels] ??
    "Estado desconocido"
  );
}

const historyColumns: readonly AdminDataTableColumn[] = [
  { key: "occurredAt", header: "Fecha", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "change", header: "Cambio", hideOnMobile: true },
  { key: "reason", header: "Motivo" },
  { key: "metrics", header: "Métricas al evaluar" },
  { key: "proof", header: "Prueba", mono: true },
];

export default async function SegmentsPage({ searchParams }: PageProps<"/admin/segmentos">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const rawSegmento = single(raw.segmento) || undefined;
  const rawCursor = single(raw.cursor) || undefined;
  const parsedSegmento = uuidParamSchema.safeParse(rawSegmento);
  const parsedCursor = uuidParamSchema.safeParse(rawCursor);
  const paramsValid = parsedSegmento.success && parsedCursor.success;
  const validSegmento = parsedSegmento.success ? parsedSegmento.data : undefined;
  const validCursor = parsedCursor.success ? parsedCursor.data : undefined;

  const service = segmentationService();
  let invalidCursorFromDb = false;
  const segments = parsedCursor.success
    ? await service
        .listSegments(session.profile.id, {
          ...(validCursor ? { cursor: validCursor } : {}),
        })
        .catch((error: unknown) => {
          if (
            (error instanceof LifecycleError &&
              (error.code === "NOT_FOUND" || error.code === "VALIDATION")) ||
            error instanceof TypeError
          ) {
            invalidCursorFromDb = true;
            return { items: [], nextCursor: null };
          }
          throw error;
        })
    : { items: [], nextCursor: null };
  const detailResult = validSegmento
    ? await service.getSegmentDetail(session.profile.id, validSegmento).then(
        (record) => ({ record, notFound: false, invalid: false }),
        (error: unknown) => {
          if (error instanceof LifecycleError && error.code === "NOT_FOUND") {
            return { record: null, notFound: true, invalid: false };
          }
          if (
            (error instanceof LifecycleError && error.code === "VALIDATION") ||
            error instanceof TypeError
          ) {
            return { record: null, notFound: false, invalid: true };
          }
          throw error;
        },
      )
    : null;
  const detail = detailResult?.record ?? null;
  const detailNotFound = detailResult?.notFound ?? false;
  const queryInvalid = !paramsValid || invalidCursorFromDb || Boolean(detailResult?.invalid);
  const canWrite = hasAdminPermission(session.profile.role, "crm:write");
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");

  const firstPageParams = new URLSearchParams();
  if (validSegmento && !detailNotFound) firstPageParams.set("segmento", validSegmento);
  const firstPageHref = firstPageParams.size
    ? `/admin/segmentos?${firstPageParams.toString()}`
    : "/admin/segmentos";

  const nextParams = new URLSearchParams(firstPageParams);
  if (segments.nextCursor) nextParams.set("cursor", segments.nextCursor);

  const openSegmentHref = (segmentId: string) => {
    const params = new URLSearchParams();
    params.set("segmento", segmentId);
    if (validCursor && !invalidCursorFromDb) params.set("cursor", validCursor);
    return `/admin/segmentos?${params.toString()}`;
  };
  const showClearFilters =
    Boolean(rawSegmento) || Boolean(rawCursor) || queryInvalid || detailNotFound;

  const activeCount = segments.items.filter((segment) => segment.status === "ACTIVE").length;

  const historyRows: AdminDataTableRow[] = (detail?.history ?? []).map((entry) => {
    const changeLabel = entry.status === "ENTERED" ? "Entrada" : "Salida";
    const changeBadge = (
      <AdminStatusBadge
        tone={entry.status === "ENTERED" ? "success" : "warning"}
        label={changeLabel}
        dot
      />
    );
    const reasonLabel =
      segmentMembershipReasonLabels[entry.reason as keyof typeof segmentMembershipReasonLabels] ??
      "Motivo no clasificado";
    const rfmLabel =
      rfmClassLabels[entry.metrics.rfmClass as keyof typeof rfmClassLabels] ?? "Clase desconocida";

    return {
      id: entry.id,
      sortValues: { occurredAt: entry.occurredAt.getTime() },
      mobileTitle: entry.customerEmail,
      mobileSubtitle: dateFormatter.format(entry.occurredAt),
      mobileBadge: changeBadge,
      cells: {
        occurredAt: dateFormatter.format(entry.occurredAt),
        customerEmail: entry.customerEmail,
        change: changeBadge,
        reason: reasonLabel,
        metrics: `${rfmLabel} · ${formatFrequencyText(entry.metrics.frequency)} · ${formatSignedCopCents(entry.metrics.ltvCents)}`,
        proof: `Consentimiento ${entry.consentId.slice(0, 8)} · secuencia ${numberFormatter.format(entry.sequence)} · versión ${numberFormatter.format(entry.segmentVersion)}`,
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Audiencias dinámicas"
        title="Segmentos y consentimiento"
        description="Audiencias calculadas sobre capturas y reembolsos reales. Solo ingresan cuentas activas con autorización comercial vigente y sin supresión de ciclo de vida."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/crm">Abrir consola CRM 360°</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/fidelizacion">Ver fidelización y referidos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/lifecycle">Administrar recorridos de ciclo de vida</Link>
            </Button>
            {canReadFinance ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/analitica-rfm">Ver analítica RFM/LTV</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section aria-label="Resumen de segmentos" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Segmentos en vista"
          value={numberFormatter.format(segments.items.length)}
          tone="primary"
          hint={segments.nextCursor ? "Hay más páginas disponibles" : "Página completa"}
        />
        <AdminKpiCard
          label="Activos en vista"
          value={numberFormatter.format(activeCount)}
          tone={activeCount > 0 ? "success" : "neutral"}
          hint="Evaluables y listos para recorridos en esta página"
        />
        <AdminKpiCard
          label="Evidencia del segmento"
          value={detail ? numberFormatter.format(detail.history.length) : "—"}
          tone="info"
          hint={detail ? detail.segment.name : "Selecciona un segmento"}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <AdminTabs
        key={`${detail?.segment.id ?? "none"}:${rawCursor ?? "first"}:${queryInvalid || detailNotFound ? "invalid" : "valid"}`}
        ariaLabel="Gestión de segmentos"
        defaultTabId={
          detail
            ? "detail"
            : Boolean(rawCursor) || queryInvalid || detailNotFound || !canWrite
              ? "list"
              : "create"
        }
        tabs={[
          ...(canWrite
            ? [
                {
                  id: "create",
                  label: "Nuevo segmento",
                  content: (
                    <AdminCard headingId="segment-create" title="Nuevo segmento">
                      <SegmentEditorForm />
                    </AdminCard>
                  ),
                },
              ]
            : []),
          {
            id: "list",
            label: "Segmentos",
            badge: segments.items.length,
            content: (
              <AdminCard
                headingId="segment-list"
                title="Segmentos persistidos"
                actions={
                  showClearFilters ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href="/admin/segmentos">Limpiar filtros</Link>
                    </Button>
                  ) : undefined
                }
              >
                <div className="space-y-4">
                  {queryInvalid ? (
                    <p role="alert" className="text-sm text-destructive">
                      El segmento o cursor solicitado no es válido.
                    </p>
                  ) : detailNotFound ? (
                    <p role="alert" className="text-sm text-destructive">
                      El segmento solicitado no existe o ya no está disponible.
                    </p>
                  ) : null}

                  {segments.items.length === 0 ? (
                    <AdminEmptyState
                      title="Sin segmentos en esta página"
                      description="No hay segmentos en esta página. Crea uno para comenzar con una finalidad explícita."
                    />
                  ) : (
                    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                      {segments.items.map((segment) => (
                        <article
                          key={segment.id}
                          className="min-w-0 rounded-xl border border-border bg-secondary/25 p-5 break-words"
                        >
                          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="min-w-0 text-lg font-semibold break-words">
                                  {segment.name}
                                </h3>
                                <AdminStatusBadge
                                  status={segment.status}
                                  label={segmentStatusLabel(segment.status)}
                                  dot
                                />
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {formatCount(segment.members, "miembro", "miembros")} · versión{" "}
                                {numberFormatter.format(segment.version)}
                              </p>
                            </div>
                            <Button asChild variant="outline" size="sm">
                              <Link href={openSegmentHref(segment.id)}>
                                Abrir<span className="sr-only"> {segment.name}</span>
                              </Link>
                            </Button>
                          </div>
                          <p className="mt-3 text-sm">
                            {segment.description ?? "Sin descripción."}
                          </p>
                          <p className="mt-2 text-xs text-muted-foreground">
                            {segment.definition.rfmClass
                              ? (rfmClassLabels[segment.definition.rfmClass] ?? "Clase desconocida")
                              : "Todas las clases RFM"}
                            {" · "}
                            {segment.lastRefreshedAt
                              ? `Evaluado ${dateFormatter.format(segment.lastRefreshedAt)}`
                              : "Pendiente de primera evaluación"}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}

                  {rawCursor || segments.nextCursor ? (
                    <nav
                      aria-label="Paginación de segmentos"
                      className="flex flex-wrap items-center gap-3"
                    >
                      {rawCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={firstPageHref}>Primera página</Link>
                        </Button>
                      ) : null}
                      {segments.nextCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/admin/segmentos?${nextParams.toString()}`}>
                            Página siguiente
                          </Link>
                        </Button>
                      ) : null}
                    </nav>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "detail",
            label: "Detalle y evidencia",
            badge: detail?.history.length,
            content: detail ? (
              <AdminCard
                headingId="segment-detail"
                title={detail.segment.name}
                badge={
                  <AdminStatusBadge
                    status={detail.segment.status}
                    label={segmentStatusLabel(detail.segment.status)}
                    dot
                  />
                }
                description={`Versión ${numberFormatter.format(detail.segment.version)} · ${formatCount(detail.history.length, "registro de evidencia", "registros de evidencia")}`}
              >
                <div className="space-y-5">
                  {canWrite ? (
                    <SegmentStateButtons
                      key={`state:${detail.segment.id}`}
                      segment={{
                        id: detail.segment.id,
                        version: detail.segment.version,
                        status: detail.segment.status,
                      }}
                    />
                  ) : null}
                  {canWrite && detail.segment.status === "DRAFT" ? (
                    <div className="rounded-xl border border-border bg-secondary/25 p-5">
                      <SegmentEditorForm
                        key={`editor:${detail.segment.id}:${detail.segment.version}`}
                        segment={detail.segment}
                      />
                    </div>
                  ) : null}
                  <div className="space-y-3">
                    <h3 className="text-xl font-semibold">Evidencia de entradas y salidas</h3>
                    {detail.history.length === 0 ? (
                      <AdminEmptyState
                        title="Sin cambios de membresía"
                        description="Todavía no hay cambios de membresía. Activa el segmento y ejecuta su evaluación."
                      />
                    ) : (
                      <AdminDataTable
                        caption="Historial auditable de membresía del segmento"
                        ariaLabel="Tabla de historial de membresía del segmento"
                        columns={historyColumns}
                        rows={historyRows}
                        minWidthClass="min-w-[68rem]"
                      />
                    )}
                  </div>
                </div>
              </AdminCard>
            ) : (
              <AdminCard headingId="segment-detail-empty" title="Detalle y evidencia">
                <AdminEmptyState
                  title="Selecciona un segmento"
                  description="Abre un segmento desde el listado para editar su borrador, cambiar su estado o consultar la evidencia histórica inmutable."
                />
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
