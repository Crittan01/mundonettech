"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { JourneyEditorForm } from "@/components/admin/lifecycle-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import type { LifecycleSegmentOption, SerializedJourneyCard } from "./lifecycle-presenters";

export function LifecycleJourneysListPanel({
  journeys,
  segmentOptions,
  canWrite,
  showClearFilters,
  queryInvalid,
  detailNotFound,
  rawCursor,
  nextHref,
  firstPageHref,
}: {
  readonly journeys: readonly SerializedJourneyCard[];
  readonly segmentOptions: LifecycleSegmentOption[];
  readonly canWrite: boolean;
  readonly showClearFilters: boolean;
  readonly queryInvalid: boolean;
  readonly detailNotFound: boolean;
  readonly rawCursor?: string | undefined;
  readonly nextHref: string | null;
  readonly firstPageHref: string;
}) {
  const hydrated = useHydrated();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <>
      <AdminCard
        headingId="journey-list"
        title="Recorridos persistidos"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {showClearFilters ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/lifecycle">Limpiar filtros</Link>
              </Button>
            ) : null}
            {canWrite ? (
              <Button
                type="button"
                size="sm"
                disabled={!hydrated}
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                Nuevo recorrido
              </Button>
            ) : null}
          </div>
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

          {journeys.length === 0 ? (
            <AdminEmptyState
              title="Sin recorridos en esta página"
              description="No hay recorridos en esta página. Crea un segmento y una secuencia para comenzar."
            />
          ) : (
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              {journeys.map((journey) => (
                <article
                  key={journey.id}
                  className="min-w-0 rounded-xl border border-border bg-card p-5 wrap-break-word shadow-2xs"
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 text-lg font-semibold wrap-break-word">
                          {journey.name}
                        </h3>
                        <AdminStatusBadge
                          status={journey.status}
                          label={journey.statusLabel}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{journey.stepsSummary}</p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href={journey.href}>
                        Abrir<span className="sr-only"> {journey.name}</span>
                      </Link>
                    </Button>
                  </div>
                  <p className="mt-3 text-sm">{journey.description}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{journey.segmentLabel}</p>
                </article>
              ))}
            </div>
          )}

          {rawCursor || nextHref ? (
            <nav
              aria-label="Paginación de recorridos"
              className="flex flex-wrap items-center gap-3"
            >
              {rawCursor ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={firstPageHref}>Primera página</Link>
                </Button>
              ) : null}
              {nextHref ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={nextHref}>Página siguiente</Link>
                </Button>
              ) : null}
            </nav>
          ) : null}
        </div>
      </AdminCard>

      <AdminSlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        width="lg"
        eyebrow="Automatización consentida"
        title="Nuevo recorrido"
        subtitle="Define audiencia, espera progresiva y plantillas con tokens verificados antes de activar y sellar."
        testId="lifecycle-journey-create-drawer"
      >
        <JourneyEditorForm segments={segmentOptions} />
      </AdminSlideOver>
    </>
  );
}
