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
  neutral: "bg-border/90",
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

const iconBadgeToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "border-border/80 bg-secondary text-muted-foreground",
  primary: "border-primary/20 bg-accent text-primary",
  info: "border-info/25 bg-accent/80 text-info",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  destructive: "border-destructive/25 bg-destructive/10 text-destructive",
};

const dotRingToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "bg-muted-foreground/60 ring-secondary",
  primary: "bg-primary ring-accent",
  info: "bg-info ring-accent",
  success: "bg-success ring-success/15",
  warning: "bg-warning ring-warning/15",
  destructive: "bg-destructive ring-destructive/15",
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
      className={`mnt-admin-surface group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 text-card-foreground hover:-translate-y-0.5 hover:border-primary/40 motion-reduce:transform-none sm:p-5 ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-1 transition-opacity duration-200 ${barToneClasses[tone]}`}
      />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {label}
        </p>
        {icon ? (
          <span
            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-2xl border shadow-2xs transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none ${iconBadgeToneClasses[tone]}`}
          >
            {icon}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={`mt-1 inline-block size-2.5 shrink-0 rounded-full ring-4 ${dotRingToneClasses[tone]}`}
          />
        )}
      </div>
      <p
        className={`mt-3 font-mono text-2xl leading-none font-bold tracking-tight tabular-nums sm:text-[1.75rem] ${valueToneClasses[tone]}`}
      >
        {value}
      </p>
      {hint ? <p className="mt-2.5 text-xs leading-5 text-muted-foreground">{hint}</p> : null}
    </article>
  );
}
