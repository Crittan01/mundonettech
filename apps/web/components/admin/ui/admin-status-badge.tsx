import type { ReactNode } from "react";

export type AdminStatusTone =
  "neutral" | "primary" | "info" | "success" | "warning" | "destructive";

const successStatuses = new Set([
  "ACCEPTED",
  "ACTIVE",
  "APPROVED",
  "AVAILABLE",
  "CAPTURED",
  "COMPLETED",
  "CONFIRMED",
  "CONVERTED",
  "DELIVERED",
  "ENABLED",
  "FULFILLED",
  "FULLY_VERIFIED",
  "HEALTHY",
  "IN_STOCK",
  "LIVE",
  "PAID",
  "PUBLISHED",
  "READY",
  "RECEIVED",
  "RECONCILED",
  "RESOLVED",
  "SUBSCRIBED",
  "SUCCEEDED",
  "VERIFIED",
  "WITHIN_LIMIT",
  "WON",
]);

const warningStatuses = new Set([
  "APPROACHING_LIMIT",
  "DEGRADED",
  "DRAFT",
  "EXPIRED",
  "INVITED",
  "LABELLED",
  "OUT_OF_STOCK",
  "PARTIALLY_FULFILLED",
  "PARTIALLY_PAID",
  "PARTIALLY_RECEIVED",
  "PARTIALLY_REFUNDED",
  "PAUSED",
  "PENDING",
  "PENDING_COLLECTION",
  "PICKING",
  "PROCESSING",
  "QUARANTINED",
  "RECONCILE_REQUIRED",
  "RECONCILING",
  "REQUESTED",
  "REQUIRES_ACTION",
  "RESERVED",
  "RETURNED",
  "SCHEDULED",
  "STALE",
  "UNCERTAIN",
  "UNFULFILLED",
  "WARNING",
]);

const destructiveStatuses = new Set([
  "ANONYMIZED",
  "ARCHIVED",
  "BLOCKED",
  "CANCELLED",
  "CRITICAL",
  "DELETED",
  "DISABLED",
  "DISCREPANCY",
  "FAILED",
  "FORFEIT",
  "LOST",
  "REAUTH_REQUIRED",
  "REJECTED",
  "REVOKED",
  "SUPPRESSED",
  "SUSPENDED",
  "THRESHOLD_REACHED",
  "UNHEALTHY",
  "UNPAID",
  "UNSUBSCRIBED",
  "VOID",
  "VOIDED",
]);

const infoStatuses = new Set([
  "AWAITING_RETURN",
  "CLAIMED",
  "DISPATCHED",
  "DISPATCHING",
  "INFO",
  "IN_PROGRESS",
  "IN_TRANSIT",
  "ISSUED",
  "NEW",
  "OPEN",
  "ORDERED",
  "PACKED",
  "PROPOSAL_SENT",
  "QUALIFYING",
  "RUNNING",
  "SEALED",
  "SENT",
  "SHIPPED",
  "SOLD",
  "TRANSMITTING",
  "UNDER_REVIEW",
  "WAITING_CUSTOMER",
]);

export function resolveAdminStatusTone(status: string): AdminStatusTone {
  const normalized = status.trim().toUpperCase();
  if (successStatuses.has(normalized)) return "success";
  if (destructiveStatuses.has(normalized)) return "destructive";
  if (warningStatuses.has(normalized)) return "warning";
  if (infoStatuses.has(normalized)) return "info";
  return "neutral";
}

const toneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "border-border/80 bg-secondary text-secondary-foreground",
  primary: "border-primary/25 bg-accent text-accent-foreground",
  info: "border-info/25 bg-info/10 text-info",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  destructive: "border-destructive/25 bg-destructive/10 text-destructive",
};

const dotClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "bg-muted-foreground",
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

export function AdminStatusBadge({
  label,
  tone,
  status,
  dot = false,
  className = "",
}: {
  readonly label: ReactNode;
  readonly tone?: AdminStatusTone | undefined;
  readonly status?: string | undefined;
  readonly dot?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const resolvedTone = tone ?? (status ? resolveAdminStatusTone(status) : "neutral");
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold sm:whitespace-nowrap ${toneClasses[resolvedTone]} ${className}`.trim()}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${dotClasses[resolvedTone]}`}
        />
      ) : null}
      <span>{label}</span>
    </span>
  );
}
