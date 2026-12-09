"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { SegmentEditorForm } from "@/components/admin/segment-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import type { SerializedSegmentCard } from "./segments-presenters";

export function SegmentsListPanel({
  segments,
  canWrite,
  showClearFilters,
  queryInvalid,
  detailNotFound,
  rawCursor,
  nextHref,
  firstPageHref,
}: {
  readonly segments: readonly SerializedSegmentCard[];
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
        headingId="segment-list"
        title="Segmentos persistidos"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {showClearFilters ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/segmentos">Limpiar filtros</Link>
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
                Nuevo segmento
              </Button>
            ) : null}
          </div>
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

          {segments.length === 0 ? (
            <AdminEmptyState
              title="Sin segmentos en esta página"
              description="No hay segmentos en esta página. Crea uno para comenzar con una finalidad explícita."
            />
          ) : (
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              {segments.map((segment) => (
                <article
                  key={segment.id}
                  className="min-w-0 rounded-xl border border-border bg-card p-5 wrap-break-word shadow-2xs"
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 text-lg font-semibold wrap-break-word">
                          {segment.name}
                        </h3>
                        <AdminStatusBadge
                          status={segment.status}
                          label={segment.statusLabel}
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{segment.subtitle}</p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href={segment.href}>
                        Abrir<span className="sr-only"> {segment.name}</span>
                      </Link>
                    </Button>
                  </div>
                  <p className="mt-3 text-sm">{segment.description}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{segment.meta}</p>
                </article>
              ))}
            </div>
          )}

          {rawCursor || nextHref ? (
            <nav aria-label="Paginación de segmentos" className="flex flex-wrap items-center gap-3">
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
        eyebrow="Audiencias dinámicas"
        title="Nuevo segmento"
        subtitle="Define finalidad, clase RFM, umbrales exactos en COP y ventana de compra para evaluar miembros con consentimiento."
        testId="segment-create-drawer"
      >
        <SegmentEditorForm />
      </AdminSlideOver>
    </>
  );
}
