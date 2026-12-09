import { hasAdminPermission, lifecycleEnrollmentExitReasonLabels } from "@mundonettech/core";
import { LifecycleError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { formatGrowthDurationMinutes } from "@/components/admin/growth-validation";
import { LifecycleJourneyDetailPanel } from "@/components/admin/lifecycle/journey-detail-panel";
import { LifecycleJourneysListPanel } from "@/components/admin/lifecycle/journeys-list-panel";
import {
  distinctEmailEventLabel,
  enrollmentStatusLabel,
  enrollmentTone,
  formatLifecycleCount,
  journeyStatusLabel,
  lifecycleDateFormatter,
  lifecycleNumberFormatter,
  messageStatusLabel,
  messageTone,
  segmentStatusLabel,
  type SerializedJourneyCard,
  type SerializedJourneyDetail,
} from "@/components/admin/lifecycle/lifecycle-presenters";
import { AdminCard, AdminKpiCard, AdminPageHeader, AdminTabs } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { lifecycleService, segmentationService } from "@/lib/lifecycle";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Recorridos de ciclo de vida" };

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuidParamSchema = z.string().regex(canonicalUuidPattern).optional();

export default async function LifecyclePage({ searchParams }: PageProps<"/admin/lifecycle">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const rawJourney = single(raw.journey) || undefined;
  const rawCursor = single(raw.cursor) || undefined;
  const parsedJourney = uuidParamSchema.safeParse(rawJourney);
  const parsedCursor = uuidParamSchema.safeParse(rawCursor);
  const paramsValid = parsedJourney.success && parsedCursor.success;
  const validJourney = parsedJourney.success ? parsedJourney.data : undefined;
  const validCursor = parsedCursor.success ? parsedCursor.data : undefined;

  const lifecycle = lifecycleService();
  let invalidCursorFromDb = false;
  const [journeys, segments] = await Promise.all([
    parsedCursor.success
      ? lifecycle
          .listJourneys(session.profile.id, {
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
      : Promise.resolve({ items: [], nextCursor: null }),
    segmentationService()
      .listSegments(session.profile.id, { limit: 100 })
      .catch((error: unknown) => {
        if (
          (error instanceof LifecycleError &&
            (error.code === "NOT_FOUND" || error.code === "VALIDATION")) ||
          error instanceof TypeError
        ) {
          return { items: [], nextCursor: null };
        }
        throw error;
      }),
  ]);
  const detailResult = validJourney
    ? await lifecycle.getJourneyDetail(session.profile.id, validJourney).then(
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
  if (validJourney && !detailNotFound) firstPageParams.set("journey", validJourney);
  const firstPageHref = firstPageParams.size
    ? `/admin/lifecycle?${firstPageParams.toString()}`
    : "/admin/lifecycle";

  const nextParams = new URLSearchParams(firstPageParams);
  if (journeys.nextCursor) nextParams.set("cursor", journeys.nextCursor);
  const nextHref = journeys.nextCursor ? `/admin/lifecycle?${nextParams.toString()}` : null;

  const openJourneyHref = (journeyId: string) => {
    const params = new URLSearchParams();
    params.set("journey", journeyId);
    if (validCursor && !invalidCursorFromDb) params.set("cursor", validCursor);
    return `/admin/lifecycle?${params.toString()}`;
  };
  const showClearFilters =
    Boolean(rawJourney) || Boolean(rawCursor) || queryInvalid || detailNotFound;

  const activeJourneysCount = journeys.items.filter(
    (journey) => journey.status === "ACTIVE",
  ).length;
  const availableSegmentsCount = segments.items.filter(
    (segment) => segment.status !== "ARCHIVED",
  ).length;
  const segmentOptions = segments.items.map(({ id, name, status }) => ({ id, name, status }));
  const detailSegmentOptions =
    detail && !segmentOptions.some((segment) => segment.id === detail.segment.id)
      ? [
          {
            id: detail.segment.id,
            name: detail.segment.name,
            status: detail.segment.status,
          },
          ...segmentOptions,
        ]
      : segmentOptions;

  const serializedJourneys: SerializedJourneyCard[] = journeys.items.map((journey) => ({
    id: journey.id,
    name: journey.name,
    status: journey.status,
    statusLabel: journeyStatusLabel(journey.status),
    stepsSummary: `${formatLifecycleCount(journey._count.steps, "paso", "pasos")} · ${formatLifecycleCount(journey._count.enrollments, "inscripción", "inscripciones")}`,
    description: journey.description ?? "Sin descripción.",
    segmentLabel: `Segmento: ${journey.segment.name} (${segmentStatusLabel(journey.segment.status)})`,
    href: openJourneyHref(journey.id),
  }));

  const serializedDetail: SerializedJourneyDetail | null = detail
    ? {
        id: detail.id,
        name: detail.name,
        status: detail.status,
        statusLabel: journeyStatusLabel(detail.status),
        version: detail.version,
        segmentName: detail.segment.name,
        editorJourney: {
          id: detail.id,
          name: detail.name,
          description: detail.description,
          segmentId: detail.segmentId,
          version: detail.version,
          steps: detail.steps,
        },
        stepsSummary: detail.steps.map((step) => ({
          position: step.position,
          subject: step.subject,
          offsetLabel:
            step.offsetMinutes === 0
              ? `${formatGrowthDurationMinutes(0)} al inscribirse`
              : `${formatGrowthDurationMinutes(step.offsetMinutes)} desde la inscripción`,
        })),
        enrollments: detail.enrollments.map((enrollment) => ({
          id: enrollment.id,
          customerEmail: enrollment.customerEmail,
          statusLabel: enrollmentStatusLabel(enrollment.status),
          statusTone: enrollmentTone(enrollment.status),
          enteredMeta: `Ingresó ${lifecycleDateFormatter.format(enrollment.enteredAt)}${
            enrollment.exitReason
              ? ` · ${
                  lifecycleEnrollmentExitReasonLabels[
                    enrollment.exitReason as keyof typeof lifecycleEnrollmentExitReasonLabels
                  ] ?? "Motivo no clasificado"
                }`
              : ""
          }`,
          messages: enrollment.messages.map((message) => ({
            id: message.id,
            stepNumber: message.step.position + 1,
            scheduledLabel: lifecycleDateFormatter.format(message.scheduledAt),
            statusLabel: messageStatusLabel(message.status),
            statusTone: messageTone(message.status),
            secondaryEmailLabel: message.emailEvent
              ? distinctEmailEventLabel(message.status, message.emailEvent.status)
              : null,
          })),
        })),
      }
    : null;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Automatización consentida"
        title="Recorridos de ciclo de vida"
        description="Secuencias persistentes e idempotentes. Cada despacho vuelve a validar recorrido, inscripción, membresía, consentimiento y supresión antes de crear o enviar el correo."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/crm">Abrir consola CRM 360°</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/fidelizacion">Ver fidelización y referidos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/segmentos">Administrar segmentos y evidencia</Link>
            </Button>
            {canReadFinance ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/analitica-rfm">Ver analítica RFM/LTV</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section aria-label="Resumen de recorridos" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Recorridos en vista"
          value={lifecycleNumberFormatter.format(journeys.items.length)}
          tone="primary"
          hint={journeys.nextCursor ? "Hay más páginas disponibles" : "Página completa"}
        />
        <AdminKpiCard
          label="Activos en vista"
          value={lifecycleNumberFormatter.format(activeJourneysCount)}
          tone={activeJourneysCount > 0 ? "success" : "neutral"}
          hint="En ejecución automática en esta página"
        />
        <AdminKpiCard
          label="Segmentos disponibles"
          value={lifecycleNumberFormatter.format(availableSegmentsCount)}
          tone="info"
          hint={detail ? `Abierto: ${detail.name}` : "Audiencias no archivadas conectables"}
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
        key={`${detail?.id ?? "none"}:${rawCursor ?? "first"}:${queryInvalid || detailNotFound ? "invalid" : "valid"}`}
        ariaLabel="Gestión de recorridos de ciclo de vida"
        defaultTabId={detail ? "detail" : "list"}
        tabs={[
          {
            id: "list",
            label: "Recorridos",
            badge: journeys.items.length,
            content: (
              <LifecycleJourneysListPanel
                journeys={serializedJourneys}
                segmentOptions={segmentOptions}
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
            label: "Detalle y mensajes",
            badge: detail?.enrollments.length,
            content: (
              <LifecycleJourneyDetailPanel
                detail={serializedDetail}
                detailSegmentOptions={detailSegmentOptions}
                canWrite={canWrite}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
