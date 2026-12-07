import {
  customerSegmentStatusLabels,
  hasAdminPermission,
  lifecycleEnrollmentExitReasonLabels,
  lifecycleEnrollmentStatusLabels,
  lifecycleJourneyStatusLabels,
  lifecycleMessageStatusLabels,
} from "@mundonettech/core";
import { LifecycleError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { formatGrowthDurationMinutes } from "@/components/admin/growth-validation";
import { JourneyEditorForm, JourneyStateButtons } from "@/components/admin/lifecycle-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { lifecycleService, segmentationService } from "@/lib/lifecycle";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Recorridos de ciclo de vida" };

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

function segmentStatusLabel(status: string): string {
  return (
    customerSegmentStatusLabels[status as keyof typeof customerSegmentStatusLabels] ??
    "Estado desconocido"
  );
}

function journeyStatusLabel(status: string): string {
  return (
    lifecycleJourneyStatusLabels[status as keyof typeof lifecycleJourneyStatusLabels] ??
    "Estado desconocido"
  );
}

function enrollmentStatusLabel(status: string): string {
  return (
    lifecycleEnrollmentStatusLabels[status as keyof typeof lifecycleEnrollmentStatusLabels] ??
    "Estado desconocido"
  );
}

function messageStatusLabel(status: string): string {
  return (
    lifecycleMessageStatusLabels[status as keyof typeof lifecycleMessageStatusLabels] ??
    "Estado desconocido"
  );
}

const redundantEmailStatusesByMessageStatus: Readonly<Record<string, ReadonlySet<string>>> = {
  QUEUED: new Set(["QUEUED"]),
  SUPPRESSED: new Set(["SUPPRESSED"]),
  CANCELLED: new Set(["CANCELLED"]),
  FAILED: new Set(["FAILED"]),
};

function distinctEmailEventLabel(messageStatus: string, emailStatus: string): string | null {
  if (redundantEmailStatusesByMessageStatus[messageStatus]?.has(emailStatus)) {
    return null;
  }
  const messageLabel = messageStatusLabel(messageStatus).trim().toLowerCase();
  const emailLabel = emailStatusLabels[emailStatus] ?? "Estado de correo no clasificado";
  if (emailLabel.trim().toLowerCase() === messageLabel) {
    return null;
  }
  return emailLabel;
}
const emailStatusLabels: Record<string, string> = {
  QUEUED: "Correo en cola",
  SENDING: "Enviando",
  SENT: "Enviado",
  DELIVERY_DELAYED: "Entrega demorada",
  DELIVERED: "Entregado",
  BOUNCED: "Rebotado",
  COMPLAINED: "Reportado como spam",
  SUPPRESSED: "Suprimido",
  CANCELLED: "Cancelado",
  FAILED: "Fallido",
};

type EnrollmentStatusKey = keyof typeof lifecycleEnrollmentStatusLabels;
type MessageStatusKey = keyof typeof lifecycleMessageStatusLabels;

function enrollmentTone(status: EnrollmentStatusKey): AdminStatusTone {
  switch (status) {
    case "COMPLETED":
      return "success";
    case "FAILED":
      return "destructive";
    case "CANCELLED":
      return "warning";
    case "ACTIVE":
      return "info";
  }
}

function messageTone(status: MessageStatusKey): AdminStatusTone {
  switch (status) {
    case "FAILED":
      return "destructive";
    case "SUPPRESSED":
      return "warning";
    case "CANCELLED":
      return "neutral";
    case "SCHEDULED":
    case "DISPATCHING":
    case "QUEUED":
      return "info";
  }
}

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
          value={numberFormatter.format(journeys.items.length)}
          tone="primary"
          hint={journeys.nextCursor ? "Hay más páginas disponibles" : "Página completa"}
        />
        <AdminKpiCard
          label="Activos en vista"
          value={numberFormatter.format(activeJourneysCount)}
          tone={activeJourneysCount > 0 ? "success" : "neutral"}
          hint="En ejecución automática en esta página"
        />
        <AdminKpiCard
          label="Segmentos disponibles"
          value={numberFormatter.format(availableSegmentsCount)}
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
                  label: "Nuevo recorrido",
                  content: (
                    <AdminCard headingId="journey-create" title="Nuevo recorrido">
                      <JourneyEditorForm segments={segmentOptions} />
                    </AdminCard>
                  ),
                },
              ]
            : []),
          {
            id: "list",
            label: "Recorridos",
            badge: journeys.items.length,
            content: (
              <AdminCard
                headingId="journey-list"
                title="Recorridos persistidos"
                actions={
                  showClearFilters ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href="/admin/lifecycle">Limpiar filtros</Link>
                    </Button>
                  ) : undefined
                }
              >
                <div className="space-y-4">
                  {queryInvalid ? (
                    <p role="alert" className="text-sm text-destructive">
                      El recorrido o cursor no es válido.
                    </p>
                  ) : detailNotFound ? (
                    <p role="alert" className="text-sm text-destructive">
                      El recorrido solicitado no existe o ya no está disponible.
                    </p>
                  ) : null}

                  {journeys.items.length === 0 ? (
                    <AdminEmptyState
                      title="Sin recorridos en esta página"
                      description="No hay recorridos en esta página. Crea un segmento y una secuencia para comenzar."
                    />
                  ) : (
                    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                      {journeys.items.map((journey) => (
                        <article
                          key={journey.id}
                          className="min-w-0 rounded-xl border border-border bg-secondary/25 p-5 break-words"
                        >
                          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="min-w-0 text-lg font-semibold break-words">
                                  {journey.name}
                                </h3>
                                <AdminStatusBadge
                                  status={journey.status}
                                  label={journeyStatusLabel(journey.status)}
                                  dot
                                />
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {formatCount(journey._count.steps, "paso", "pasos")} ·{" "}
                                {formatCount(
                                  journey._count.enrollments,
                                  "inscripción",
                                  "inscripciones",
                                )}
                              </p>
                            </div>
                            <Button asChild variant="outline" size="sm">
                              <Link href={openJourneyHref(journey.id)}>
                                Abrir<span className="sr-only"> {journey.name}</span>
                              </Link>
                            </Button>
                          </div>
                          <p className="mt-3 text-sm">
                            {journey.description ?? "Sin descripción."}
                          </p>
                          <p className="mt-2 text-xs text-muted-foreground">
                            Segmento: {journey.segment.name} (
                            {segmentStatusLabel(journey.segment.status)})
                          </p>
                        </article>
                      ))}
                    </div>
                  )}

                  {rawCursor || journeys.nextCursor ? (
                    <nav
                      aria-label="Paginación de recorridos"
                      className="flex flex-wrap items-center gap-3"
                    >
                      {rawCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={firstPageHref}>Primera página</Link>
                        </Button>
                      ) : null}
                      {journeys.nextCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/admin/lifecycle?${nextParams.toString()}`}>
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
            label: "Detalle y mensajes",
            badge: detail?.enrollments.length,
            content: detail ? (
              <AdminCard
                headingId="journey-detail"
                title={detail.name}
                badge={
                  <AdminStatusBadge
                    status={detail.status}
                    label={journeyStatusLabel(detail.status)}
                    dot
                  />
                }
                description={`${detail.segment.name} · versión ${numberFormatter.format(detail.version)}`}
              >
                <div className="space-y-5">
                  {canWrite ? (
                    <JourneyStateButtons
                      key={`state:${detail.id}`}
                      journey={{ id: detail.id, version: detail.version, status: detail.status }}
                    />
                  ) : null}
                  {canWrite && detail.status === "DRAFT" ? (
                    <div className="rounded-xl border border-border bg-secondary/25 p-5">
                      <JourneyEditorForm
                        key={`editor:${detail.id}:${detail.version}`}
                        journey={{
                          id: detail.id,
                          name: detail.name,
                          description: detail.description,
                          segmentId: detail.segmentId,
                          version: detail.version,
                          steps: detail.steps,
                        }}
                        segments={detailSegmentOptions}
                      />
                    </div>
                  ) : (
                    <div className="min-w-0 space-y-2 rounded-xl border border-border bg-secondary/25 p-5 break-words">
                      <h3 className="font-semibold">Pasos sellados</h3>
                      <ol className="space-y-2 text-sm">
                        {detail.steps.map((step) => (
                          <li key={step.position} className="min-w-0 break-words">
                            Paso {step.position + 1}: {step.subject} ·{" "}
                            {step.offsetMinutes === 0
                              ? `${formatGrowthDurationMinutes(0)} al inscribirse`
                              : `${formatGrowthDurationMinutes(step.offsetMinutes)} desde la inscripción`}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  <div className="space-y-3">
                    <h3 className="text-xl font-semibold">Inscripciones y mensajes</h3>
                    {detail.enrollments.length === 0 ? (
                      <AdminEmptyState
                        title="Sin inscripciones todavía"
                        description="No hay inscripciones. El programador inscribirá miembros elegibles una sola vez por recorrido."
                      />
                    ) : (
                      <div className="space-y-3">
                        {detail.enrollments.map((enrollment) => (
                          <article
                            key={enrollment.id}
                            className="min-w-0 rounded-xl border border-border bg-card p-5 break-words"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="min-w-0 font-medium break-all">
                                {enrollment.customerEmail}
                              </h4>
                              <AdminStatusBadge
                                tone={enrollmentTone(enrollment.status)}
                                label={enrollmentStatusLabel(enrollment.status)}
                                dot
                              />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Ingresó {dateFormatter.format(enrollment.enteredAt)}
                              {enrollment.exitReason
                                ? ` · ${
                                    lifecycleEnrollmentExitReasonLabels[
                                      enrollment.exitReason as keyof typeof lifecycleEnrollmentExitReasonLabels
                                    ] ?? "Motivo no clasificado"
                                  }`
                                : ""}
                            </p>
                            <ul className="mt-3 space-y-2 text-sm">
                              {enrollment.messages.map((message) => {
                                const secondaryEmailLabel = message.emailEvent
                                  ? distinctEmailEventLabel(
                                      message.status,
                                      message.emailEvent.status,
                                    )
                                  : null;
                                return (
                                  <li
                                    key={message.id}
                                    className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
                                  >
                                    <span>
                                      Paso {message.step.position + 1} ·{" "}
                                      {dateFormatter.format(message.scheduledAt)}
                                    </span>
                                    <span className="flex flex-wrap items-center gap-2">
                                      <AdminStatusBadge
                                        tone={messageTone(message.status)}
                                        label={messageStatusLabel(message.status)}
                                      />
                                      {secondaryEmailLabel ? (
                                        <span className="text-xs text-muted-foreground">
                                          {secondaryEmailLabel}
                                        </span>
                                      ) : null}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </AdminCard>
            ) : (
              <AdminCard headingId="journey-detail-empty" title="Detalle y mensajes">
                <AdminEmptyState
                  title="Selecciona un recorrido"
                  description="Abre un recorrido desde el listado para revisar sus pasos, editar el borrador o consultar inscripciones y mensajes."
                />
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
