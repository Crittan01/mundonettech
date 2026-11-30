import type { ReactNode } from "react";

import type { AdminStatusTone } from "@/components/admin/ui/admin-status-badge";

const valueToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "text-foreground",
  primary: "text-primary",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const barToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "bg-border",
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

export function AdminKpiCard({
  label,
  value,
  hint,
  tone = "neutral",
  icon,
  className = "",
}: {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly hint?: ReactNode;
  readonly tone?: AdminStatusTone | undefined;
  readonly icon?: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <article
      className={`relative overflow-hidden rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-xs ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-0.5 ${barToneClasses[tone]}`}
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {label}
        </p>
        {icon ? <span className="shrink-0 text-muted-foreground">{icon}</span> : null}
      </div>
      <p
        className={`mt-2.5 font-mono text-2xl font-bold tracking-tight tabular-nums ${valueToneClasses[tone]}`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
    </article>
  );
}
