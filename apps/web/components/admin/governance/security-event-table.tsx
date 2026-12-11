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

export interface SerializedSecurityEventRow {
  readonly id: string;
  readonly index: number;
  readonly eventTypeCode: string;
  readonly eventTypeLabel: string | null;
  readonly severityTone: "destructive" | "warning" | "neutral";
  readonly severityLabel: string;
  readonly occurrences: number;
  readonly occurrencesLabel: string;
  readonly sourceLabel: string;
  readonly occurredAtIso: string;
  readonly occurredAtLabel: string;
  readonly occurredAtMs: number;
  readonly redactedMetadataJson: string;
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "event", header: "Evento", sortable: true, hideOnMobile: true },
  { key: "source", header: "Origen", sortable: true },
  { key: "severity", header: "Nivel", sortable: true, hideOnMobile: true },
  { key: "occurrences", header: "Ocurrencias", sortable: true, align: "right" },
  { key: "occurredAt", header: "Fecha (CO)", sortable: true },
  { key: "detail", header: "Metadatos", align: "right", hideOnMobile: true },
];

export function SecurityEventTable({
  events,
}: {
  readonly events: readonly SerializedSecurityEventRow[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedEvent = useMemo(
    () => (selectedId ? (events.find((item) => item.id === selectedId) ?? null) : null),
    [events, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      events.map((event) => {
        const displayTitle = event.eventTypeLabel ?? event.eventTypeCode;
        const badge = (
          <AdminStatusBadge
            tone={event.severityTone}
            label={event.severityLabel}
            dot={event.severityTone !== "neutral"}
          />
        );
        return {
          id: event.id,
          testId: `security-event-row-${event.id}`,
          cells: {
            event: (
              <div className="min-w-0">
                {event.eventTypeLabel ? (
                  <p className="font-semibold text-foreground">{event.eventTypeLabel}</p>
                ) : (
                  <p className="font-mono text-xs font-semibold break-all text-foreground">
                    {event.eventTypeCode}
                  </p>
                )}
              </div>
            ),
            source: (
              <span className="text-xs break-words text-foreground">{event.sourceLabel}</span>
            ),
            severity: badge,
            occurrences: (
              <span className="font-mono text-xs font-semibold whitespace-nowrap text-foreground tabular-nums">
                {event.occurrencesLabel}
              </span>
            ),
            occurredAt: (
              <time
                dateTime={event.occurredAtIso}
                className="text-xs whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {event.occurredAtLabel}
              </time>
            ),
            detail: (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`security-event-inspect-${event.id}`}
                onClick={() => setSelectedId(event.id)}
              >
                <Eye className="size-3.5" aria-hidden="true" />
                <span>Metadatos</span>
              </Button>
            ),
          },
          sortValues: {
            event: displayTitle,
            source: event.sourceLabel,
            severity: event.severityLabel,
            occurrences: event.occurrences,
            occurredAt: event.occurredAtMs,
          },
          mobileTitle: event.eventTypeLabel ? (
            event.eventTypeLabel
          ) : (
            <span className="font-mono text-xs break-all">{event.eventTypeCode}</span>
          ),
          mobileSubtitle: `${event.sourceLabel} · ${event.occurredAtLabel}`,
          mobileBadge: badge,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                Ocurrencias: {event.occurrencesLabel}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`security-event-inspect-mobile-${event.id}`}
                onClick={() => setSelectedId(event.id)}
              >
                <Eye className="size-3.5" aria-hidden="true" />
                <span>Ver metadatos</span>
              </Button>
            </div>
          ),
        };
      }),
    [events],
  );

  return (
    <>
      <AdminDataTable
        caption="Eventos de seguridad inmutables con metadatos redactados y sin PII ni hashes"
        ariaLabel="Tabla de eventos de seguridad"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[840px]"
      />

      <AdminSlideOver
        open={selectedEvent !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Evento de seguridad inmutable"
        title={selectedEvent ? (selectedEvent.eventTypeLabel ?? selectedEvent.eventTypeCode) : ""}
        subtitle={
          selectedEvent
            ? `${selectedEvent.sourceLabel} · ${selectedEvent.occurredAtLabel}`
            : undefined
        }
        badge={
          selectedEvent ? (
            <AdminStatusBadge
              tone={selectedEvent.severityTone}
              label={selectedEvent.severityLabel}
              dot={selectedEvent.severityTone !== "neutral"}
            />
          ) : undefined
        }
        testId="security-event-metadata-drawer"
        closeLabel="Cerrar detalle de evento de seguridad"
      >
        {selectedEvent ? (
          <div className="space-y-5">
            <dl className="grid gap-3 rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-medium text-muted-foreground">Origen</dt>
                <dd className="mt-1 font-medium break-words text-foreground">
                  {selectedEvent.sourceLabel}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Ocurrencias acumuladas</dt>
                <dd className="mt-1 font-mono font-semibold text-foreground tabular-nums">
                  {selectedEvent.occurrencesLabel}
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
                aria-label={`Detalle del evento ${selectedEvent.index + 1}: ${selectedEvent.eventTypeLabel ?? selectedEvent.eventTypeCode}`}
                className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-secondary/50 p-4 font-mono text-xs whitespace-pre-wrap text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {selectedEvent.redactedMetadataJson}
              </pre>
            </div>
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
