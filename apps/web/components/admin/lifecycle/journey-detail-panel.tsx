"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";

import { JourneyEditorForm, JourneyStateButtons } from "@/components/admin/lifecycle-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import {
  lifecycleNumberFormatter,
  type LifecycleSegmentOption,
  type SerializedJourneyDetail,
} from "./lifecycle-presenters";

export function LifecycleJourneyDetailPanel({
  detail,
  detailSegmentOptions,
  canWrite,
}: {
  readonly detail: SerializedJourneyDetail | null;
  readonly detailSegmentOptions: LifecycleSegmentOption[];
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [editOpen, setEditOpen] = useState(false);

  if (!detail) {
    return (
      <AdminCard headingId="journey-detail-empty" title="Detalle y mensajes">
        <AdminEmptyState
          title="Selecciona un recorrido"
          description="Abre un recorrido desde el listado para revisar sus pasos, editar el borrador o consultar inscripciones y mensajes."
        />
      </AdminCard>
    );
  }

  return (
    <>
      <AdminCard
        headingId="journey-detail"
        title={detail.name}
        badge={
          <AdminStatusBadge
            status={detail.status}
            label={detail.statusLabel}
            dot
            className="shrink-0 whitespace-nowrap"
          />
        }
        description={`${detail.segmentName} · versión ${lifecycleNumberFormatter.format(detail.version)}`}
        actions={
          canWrite && detail.status === "DRAFT" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hydrated}
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
              Editar borrador
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-5">
          {canWrite ? (
            <JourneyStateButtons
              key={`state:${detail.id}`}
              journey={{ id: detail.id, version: detail.version, status: detail.status }}
            />
          ) : null}

          <div className="min-w-0 space-y-2 rounded-xl border border-border bg-secondary/25 p-5 wrap-break-word">
            <h3 className="font-semibold">
              {detail.status === "DRAFT" ? "Pasos en borrador" : "Pasos sellados"}
            </h3>
            <ol className="space-y-2 text-sm">
              {detail.stepsSummary.map((step) => (
                <li key={step.position} className="min-w-0 wrap-break-word">
                  Paso {step.position + 1}: {step.subject} · {step.offsetLabel}
                </li>
              ))}
            </ol>
          </div>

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
                    className="min-w-0 rounded-xl border border-border bg-card p-5 wrap-break-word shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="min-w-0 font-medium break-all">{enrollment.customerEmail}</h4>
                      <AdminStatusBadge
                        tone={enrollment.statusTone}
                        label={enrollment.statusLabel}
                        dot
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{enrollment.enteredMeta}</p>
                    <ul className="mt-3 space-y-2 text-sm">
                      {enrollment.messages.map((message) => (
                        <li
                          key={message.id}
                          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
                        >
                          <span>
                            Paso {message.stepNumber} · {message.scheduledLabel}
                          </span>
                          <span className="flex flex-wrap items-center gap-2">
                            <AdminStatusBadge
                              tone={message.statusTone}
                              label={message.statusLabel}
                              className="shrink-0 whitespace-nowrap"
                            />
                            {message.secondaryEmailLabel ? (
                              <span className="text-xs text-muted-foreground">
                                {message.secondaryEmailLabel}
                              </span>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </AdminCard>

      <AdminSlideOver
        open={editOpen}
        onClose={() => setEditOpen(false)}
        width="lg"
        eyebrow="Edición de borrador"
        title={`Editar recorrido · ${detail.name}`}
        subtitle={`Versión ${lifecycleNumberFormatter.format(detail.version)} · solo editable mientras permanezca en borrador.`}
        testId="lifecycle-journey-edit-drawer"
      >
        {detail.status === "DRAFT" ? (
          <JourneyEditorForm
            key={`editor:${detail.id}:${detail.version}`}
            journey={detail.editorJourney}
            segments={detailSegmentOptions}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
