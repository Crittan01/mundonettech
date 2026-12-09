import {
  formatSignedCopCents,
  hasAdminPermission,
  rfmClassLabels,
  segmentMembershipReasonLabels,
} from "@mundonettech/core";
import { LifecycleError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { SegmentDetailPanel } from "@/components/admin/segments/segment-detail-panel";
import { SegmentsListPanel } from "@/components/admin/segments/segments-list-panel";
import {
  formatFrequencyText,
  formatSegmentCount,
  segmentStatusLabel,
  segmentsDateFormatter,
  segmentsNumberFormatter,
  type SerializedSegmentCard,
  type SerializedSegmentDetail,
} from "@/components/admin/segments/segments-presenters";
import { AdminCard, AdminKpiCard, AdminPageHeader, AdminTabs } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { segmentationService } from "@/lib/lifecycle";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Segmentos y consentimiento" };

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuidParamSchema = z.string().regex(canonicalUuidPattern).optional();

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
  const nextHref = segments.nextCursor ? `/admin/segmentos?${nextParams.toString()}` : null;

  const openSegmentHref = (segmentId: string) => {
    const params = new URLSearchParams();
    params.set("segmento", segmentId);
    if (validCursor && !invalidCursorFromDb) params.set("cursor", validCursor);
    return `/admin/segmentos?${params.toString()}`;
  };
  const showClearFilters =
    Boolean(rawSegmento) || Boolean(rawCursor) || queryInvalid || detailNotFound;
  const activeCount = segments.items.filter((segment) => segment.status === "ACTIVE").length;

  const serializedSegments: SerializedSegmentCard[] = segments.items.map((segment) => ({
    id: segment.id,
    name: segment.name,
    status: segment.status,
    statusLabel: segmentStatusLabel(segment.status),
    subtitle: `${formatSegmentCount(segment.members, "miembro", "miembros")} · versión ${segmentsNumberFormatter.format(segment.version)}`,
    description: segment.description ?? "Sin descripción.",
    meta: `${
      segment.definition.rfmClass
        ? (rfmClassLabels[segment.definition.rfmClass] ?? "Clase desconocida")
        : "Todas las clases RFM"
    } · ${
      segment.lastRefreshedAt
        ? `Evaluado ${segmentsDateFormatter.format(segment.lastRefreshedAt)}`
        : "Pendiente de primera evaluación"
    }`,
    href: openSegmentHref(segment.id),
  }));

  const serializedDetail: SerializedSegmentDetail | null = detail
    ? {
        id: detail.segment.id,
        name: detail.segment.name,
        status: detail.segment.status,
        statusLabel: segmentStatusLabel(detail.segment.status),
        version: detail.segment.version,
        description: detail.segment.description ?? "Sin descripción registrada.",
        criteriaSummary: detail.segment.definition.rfmClass
          ? `Clase RFM: ${rfmClassLabels[detail.segment.definition.rfmClass] ?? "Clase desconocida"}`
          : "Aplica a todas las clases RFM que cumplan umbrales y consentimiento.",
        editorSegment: {
          id: detail.segment.id,
          name: detail.segment.name,
          description: detail.segment.description,
          version: detail.segment.version,
          definition: detail.segment.definition,
        },
        history: detail.history.map((entry) => {
          const reasonLabel =
            segmentMembershipReasonLabels[
              entry.reason as keyof typeof segmentMembershipReasonLabels
            ] ?? "Motivo no clasificado";
          const rfmLabel =
            rfmClassLabels[entry.metrics.rfmClass as keyof typeof rfmClassLabels] ??
            "Clase desconocida";
          return {
            id: entry.id,
            occurredAtMs: entry.occurredAt.getTime(),
            occurredAtFormatted: segmentsDateFormatter.format(entry.occurredAt),
            customerEmail: entry.customerEmail,
            status: entry.status,
            reasonLabel,
            metricsLabel: `${rfmLabel} · ${formatFrequencyText(entry.metrics.frequency)} · ${formatSignedCopCents(entry.metrics.ltvCents)}`,
            proofLabel: `Consentimiento ${entry.consentId.slice(0, 8)} · secuencia ${segmentsNumberFormatter.format(entry.sequence)} · versión ${segmentsNumberFormatter.format(entry.segmentVersion)}`,
          };
        }),
      }
    : null;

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
          value={segmentsNumberFormatter.format(segments.items.length)}
          tone="primary"
          hint={segments.nextCursor ? "Hay más páginas disponibles" : "Página completa"}
        />
        <AdminKpiCard
          label="Activos en vista"
          value={segmentsNumberFormatter.format(activeCount)}
          tone={activeCount > 0 ? "success" : "neutral"}
          hint="Evaluables y listos para recorridos en esta página"
        />
        <AdminKpiCard
          label="Evidencia del segmento"
          value={detail ? segmentsNumberFormatter.format(detail.history.length) : "—"}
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
        defaultTabId={detail ? "detail" : "list"}
        tabs={[
          {
            id: "list",
            label: "Segmentos",
            badge: segments.items.length,
            content: (
              <SegmentsListPanel
                segments={serializedSegments}
                canWrite={canWrite}
                showClearFilters={showClearFilters}
                queryInvalid={queryInvalid}
                detailNotFound={detailNotFound}
                rawCursor={rawCursor}
                nextHref={nextHref}
                firstPageHref={firstPageHref}
              />
            ),
          },
          {
            id: "detail",
            label: "Detalle y evidencia",
            badge: detail?.history.length,
            content: <SegmentDetailPanel detail={serializedDetail} canWrite={canWrite} />,
          },
        ]}
      />
    </div>
  );
}
