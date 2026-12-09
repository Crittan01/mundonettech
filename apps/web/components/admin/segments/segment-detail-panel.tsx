"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";

import { SegmentEditorForm, SegmentStateButtons } from "@/components/admin/segment-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import {
  formatSegmentCount,
  segmentHistoryColumns,
  segmentsNumberFormatter,
  type SerializedSegmentDetail,
} from "./segments-presenters";

export function SegmentDetailPanel({
  detail,
  canWrite,
}: {
  readonly detail: SerializedSegmentDetail | null;
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [editOpen, setEditOpen] = useState(false);

  if (!detail) {
    return (
      <AdminCard headingId="segment-detail-empty" title="Detalle y evidencia">
        <AdminEmptyState
          title="Selecciona un segmento"
          description="Abre un segmento desde el listado para editar su borrador, cambiar su estado o consultar la evidencia histórica inmutable."
        />
      </AdminCard>
    );
  }

  const historyRows: AdminDataTableRow[] = detail.history.map((entry) => {
    const changeLabel = entry.status === "ENTERED" ? "Entrada" : "Salida";
    const changeBadge = (
      <AdminStatusBadge
        tone={entry.status === "ENTERED" ? "success" : "warning"}
        label={changeLabel}
        dot
      />
    );
    return {
      id: entry.id,
      sortValues: { occurredAt: entry.occurredAtMs },
      mobileTitle: entry.customerEmail,
      mobileSubtitle: entry.occurredAtFormatted,
      mobileBadge: changeBadge,
      cells: {
        occurredAt: entry.occurredAtFormatted,
        customerEmail: entry.customerEmail,
        change: changeBadge,
        reason: entry.reasonLabel,
        metrics: entry.metricsLabel,
        proof: entry.proofLabel,
      },
    };
  });

  return (
    <>
      <AdminCard
        headingId="segment-detail"
        title={detail.name}
        badge={
          <AdminStatusBadge
            status={detail.status}
            label={detail.statusLabel}
            dot
            className="shrink-0 whitespace-nowrap"
          />
        }
        description={`Versión ${segmentsNumberFormatter.format(detail.version)} · ${formatSegmentCount(detail.history.length, "registro de evidencia", "registros de evidencia")}`}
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
            <SegmentStateButtons
              key={`state:${detail.id}`}
              segment={{
                id: detail.id,
                version: detail.version,
                status: detail.status,
              }}
            />
          ) : null}

          <div className="rounded-xl border border-border bg-secondary/25 p-4 text-sm">
            <p className="font-medium text-foreground">{detail.description}</p>
            <p className="mt-1 text-xs text-muted-foreground">{detail.criteriaSummary}</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xl font-semibold">Evidencia de entradas y salidas</h3>
            {historyRows.length === 0 ? (
              <AdminEmptyState
                title="Sin cambios de membresía"
                description="Todavía no hay cambios de membresía. Activa el segmento y ejecuta su evaluación."
              />
            ) : (
              <AdminDataTable
                caption="Historial auditable de membresía del segmento"
                ariaLabel="Tabla de historial de membresía del segmento"
                columns={segmentHistoryColumns}
                rows={historyRows}
                minWidthClass="min-w-[68rem]"
              />
            )}
          </div>
        </div>
      </AdminCard>

      <AdminSlideOver
        open={editOpen}
        onClose={() => setEditOpen(false)}
        width="lg"
        eyebrow="Edición de borrador"
        title={`Editar segmento · ${detail.name}`}
        subtitle={`Versión ${segmentsNumberFormatter.format(detail.version)} · solo editable mientras permanezca en borrador.`}
        testId="segment-edit-drawer"
      >
        {detail.status === "DRAFT" ? (
          <SegmentEditorForm
            key={`editor:${detail.id}:${detail.version}`}
            segment={detail.editorSegment}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
