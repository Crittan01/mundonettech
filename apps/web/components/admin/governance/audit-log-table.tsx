"use client";

import { Eye } from "lucide-react";
import { useMemo, useState } from "react";

import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedAuditLogRow {
  readonly id: string;
  readonly index: number;
  readonly actionCode: string;
  readonly actionLabel: string | null;
  readonly actorDisplayName: string;
  readonly actorMaskedEmail: string;
  readonly targetSummary: string;
  readonly maskedRequestId: string;
  readonly selfDealing: boolean;
  readonly createdAtIso: string;
  readonly createdAtLabel: string;
  readonly createdAtMs: number;
  readonly redactedMetadataJson: string;
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "action", header: "Acción", sortable: true, hideOnMobile: true },
  { key: "actor", header: "Actor", sortable: true },
  { key: "target", header: "Objetivo" },
  { key: "selfDealing", header: "Control", sortable: true, hideOnMobile: true },
  { key: "createdAt", header: "Fecha (CO)", sortable: true },
  { key: "detail", header: "Metadatos", align: "right", hideOnMobile: true },
];

export function AuditLogTable({ logs }: { readonly logs: readonly SerializedAuditLogRow[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedLog = useMemo(
    () => (selectedId ? (logs.find((item) => item.id === selectedId) ?? null) : null),
    [logs, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      logs.map((log) => {
        const displayTitle = log.actionLabel ?? log.actionCode;
        const badge = (
          <AdminStatusBadge
            tone={log.selfDealing ? "warning" : "neutral"}
            label={log.selfDealing ? "Autogestión detectada" : "Operación estándar"}
            dot={log.selfDealing}
          />
        );
        return {
          id: log.id,
          testId: `audit-log-row-${log.id}`,
          cells: {
            action: (
              <div className="min-w-0">
                {log.actionLabel ? (
                  <p className="font-semibold text-foreground">{log.actionLabel}</p>
                ) : (
                  <p className="font-mono text-xs font-semibold break-all text-foreground">
                    {log.actionCode}
                  </p>
                )}
                <p className="font-mono text-[11px] text-muted-foreground">
                  Sol. {log.maskedRequestId}
                </p>
              </div>
            ),
            actor: (
              <div className="min-w-0">
                <p className="font-medium text-foreground">{log.actorDisplayName}</p>
                <p className="font-mono text-xs break-all text-muted-foreground">
                  {log.actorMaskedEmail}
                </p>
              </div>
            ),
            target: (
              <span className="text-xs break-words text-foreground">{log.targetSummary}</span>
            ),
            selfDealing: badge,
            createdAt: (
              <time
                dateTime={log.createdAtIso}
                className="text-xs whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {log.createdAtLabel}
              </time>
            ),
            detail: (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`audit-inspect-${log.id}`}
                onClick={() => setSelectedId(log.id)}
              >
                <Eye className="size-3.5" aria-hidden="true" />
                <span>Metadatos</span>
              </Button>
            ),
          },
          sortValues: {
            action: displayTitle,
            actor: log.actorDisplayName,
            selfDealing: log.selfDealing ? "0" : "1",
            createdAt: log.createdAtMs,
          },
          mobileTitle: log.actionLabel ? (
            log.actionLabel
          ) : (
            <span className="font-mono text-xs break-all">{log.actionCode}</span>
          ),
          mobileSubtitle: `${log.actorDisplayName} · ${log.createdAtLabel}`,
          mobileBadge: badge,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] break-all text-muted-foreground">
                Sol. {log.maskedRequestId}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`audit-inspect-mobile-${log.id}`}
                onClick={() => setSelectedId(log.id)}
              >
                <Eye className="size-3.5" aria-hidden="true" />
                <span>Ver metadatos</span>
              </Button>
            </div>
          ),
        };
      }),
    [logs],
  );

  return (
    <>
      <AdminDataTable
        caption="Registros inmutables de auditoría administrativa con PII redactada"
        ariaLabel="Tabla de registros de auditoría"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[920px]"
      />

      <AdminSlideOver
        open={selectedLog !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Registro inmutable de auditoría"
        title={selectedLog ? (selectedLog.actionLabel ?? selectedLog.actionCode) : ""}
        subtitle={
          selectedLog
            ? `${selectedLog.actorDisplayName} (${selectedLog.actorMaskedEmail}) · ${selectedLog.createdAtLabel}`
            : undefined
        }
        badge={
          selectedLog ? (
            <AdminStatusBadge
              tone={selectedLog.selfDealing ? "warning" : "neutral"}
              label={selectedLog.selfDealing ? "Autogestión detectada" : "Operación estándar"}
              dot={selectedLog.selfDealing}
            />
          ) : undefined
        }
        testId="audit-metadata-drawer"
        closeLabel="Cerrar detalle de auditoría"
      >
        {selectedLog ? (
          <div className="space-y-5">
            <dl className="grid gap-3 rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-medium text-muted-foreground">Objetivo</dt>
                <dd className="mt-1 font-medium break-words text-foreground">
                  {selectedLog.targetSummary}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Identificador de solicitud</dt>
                <dd className="mt-1 font-mono break-all text-foreground">
                  {selectedLog.maskedRequestId}
                </dd>
              </div>
            </dl>
            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Metadatos redactados
              </p>
              <pre
                tabIndex={0}
                role="region"
                aria-label={`Detalle del registro ${selectedLog.index + 1}: ${selectedLog.actionLabel ?? selectedLog.actionCode}`}
                className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-secondary/50 p-4 font-mono text-xs whitespace-pre-wrap text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {selectedLog.redactedMetadataJson}
              </pre>
            </div>
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
