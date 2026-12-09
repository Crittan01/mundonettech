import { customerSegmentStatusLabels } from "@mundonettech/core";
import type { ComponentProps } from "react";

import type { SegmentEditorForm } from "@/components/admin/segment-forms";
import type { AdminDataTableColumn } from "@/components/admin/ui";

export const segmentsDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

export const segmentsNumberFormatter = new Intl.NumberFormat("es-CO");

export function formatSegmentCount(value: number, singular: string, plural: string): string {
  return value === 1 ? `1 ${singular}` : `${segmentsNumberFormatter.format(value)} ${plural}`;
}

export function formatFrequencyText(value: string): string {
  if (!/^(?:0|[1-9][0-9]*)$/.test(value)) return `${value} pedidos`;
  const count = BigInt(value);
  return count === 1n ? "1 pedido" : `${segmentsNumberFormatter.format(count)} pedidos`;
}

export function segmentStatusLabel(status: string): string {
  return (
    customerSegmentStatusLabels[status as keyof typeof customerSegmentStatusLabels] ??
    "Estado desconocido"
  );
}

export const segmentHistoryColumns: readonly AdminDataTableColumn[] = [
  { key: "occurredAt", header: "Fecha", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "change", header: "Cambio", hideOnMobile: true },
  { key: "reason", header: "Motivo" },
  { key: "metrics", header: "Métricas al evaluar" },
  { key: "proof", header: "Prueba", mono: true },
];

export type SegmentEditorInput = NonNullable<ComponentProps<typeof SegmentEditorForm>["segment"]>;

export interface SerializedSegmentCard {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly subtitle: string;
  readonly description: string;
  readonly meta: string;
  readonly href: string;
}

export interface SerializedSegmentHistoryEntry {
  readonly id: string;
  readonly occurredAtMs: number;
  readonly occurredAtFormatted: string;
  readonly customerEmail: string;
  readonly status: "ENTERED" | "EXITED";
  readonly reasonLabel: string;
  readonly metricsLabel: string;
  readonly proofLabel: string;
}

export interface SerializedSegmentDetail {
  readonly id: string;
  readonly name: string;
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly statusLabel: string;
  readonly version: number;
  readonly description: string;
  readonly criteriaSummary: string;
  readonly editorSegment: SegmentEditorInput;
  readonly history: readonly SerializedSegmentHistoryEntry[];
}
