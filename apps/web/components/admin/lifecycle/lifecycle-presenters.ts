import {
  customerSegmentStatusLabels,
  lifecycleEnrollmentStatusLabels,
  lifecycleJourneyStatusLabels,
  lifecycleMessageStatusLabels,
} from "@mundonettech/core";
import type { ComponentProps } from "react";

import type { JourneyEditorForm } from "@/components/admin/lifecycle-forms";
import type { AdminStatusTone } from "@/components/admin/ui";

export const lifecycleDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

export const lifecycleNumberFormatter = new Intl.NumberFormat("es-CO");

export function formatLifecycleCount(value: number, singular: string, plural: string): string {
  return value === 1 ? `1 ${singular}` : `${lifecycleNumberFormatter.format(value)} ${plural}`;
}

export function segmentStatusLabel(status: string): string {
  return (
    customerSegmentStatusLabels[status as keyof typeof customerSegmentStatusLabels] ??
    "Estado desconocido"
  );
}

export function journeyStatusLabel(status: string): string {
  return (
    lifecycleJourneyStatusLabels[status as keyof typeof lifecycleJourneyStatusLabels] ??
    "Estado desconocido"
  );
}

export function enrollmentStatusLabel(status: string): string {
  return (
    lifecycleEnrollmentStatusLabels[status as keyof typeof lifecycleEnrollmentStatusLabels] ??
    "Estado desconocido"
  );
}

export function messageStatusLabel(status: string): string {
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

export function distinctEmailEventLabel(messageStatus: string, emailStatus: string): string | null {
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

type EnrollmentStatusKey = keyof typeof lifecycleEnrollmentStatusLabels;
type MessageStatusKey = keyof typeof lifecycleMessageStatusLabels;

export function enrollmentTone(status: EnrollmentStatusKey): AdminStatusTone {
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

export function messageTone(status: MessageStatusKey): AdminStatusTone {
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

export type LifecycleSegmentOption = ComponentProps<typeof JourneyEditorForm>["segments"][number];
export type LifecycleEditorJourney = NonNullable<
  ComponentProps<typeof JourneyEditorForm>["journey"]
>;

export interface SerializedJourneyCard {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly stepsSummary: string;
  readonly description: string;
  readonly segmentLabel: string;
  readonly href: string;
}

export interface SerializedJourneyDetail {
  readonly id: string;
  readonly name: string;
  readonly status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  readonly statusLabel: string;
  readonly version: number;
  readonly segmentName: string;
  readonly editorJourney: LifecycleEditorJourney;
  readonly stepsSummary: ReadonlyArray<{
    readonly position: number;
    readonly subject: string;
    readonly offsetLabel: string;
  }>;
  readonly enrollments: ReadonlyArray<{
    readonly id: string;
    readonly customerEmail: string;
    readonly statusLabel: string;
    readonly statusTone: AdminStatusTone;
    readonly enteredMeta: string;
    readonly messages: ReadonlyArray<{
      readonly id: string;
      readonly stepNumber: number;
      readonly scheduledLabel: string;
      readonly statusLabel: string;
      readonly statusTone: AdminStatusTone;
      readonly secondaryEmailLabel: string | null;
    }>;
  }>;
}
