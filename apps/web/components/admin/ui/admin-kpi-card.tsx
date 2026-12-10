import type { ReactNode } from "react";

import type { AdminStatusTone } from "./admin-status-badge";

const valueToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "text-foreground",
  primary: "text-primary",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const iconBadgeToneClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "border-border/80 bg-secondary text-muted-foreground",
  primary: "border-primary/20 bg-accent text-primary",
  info: "border-info/25 bg-info/10 text-info",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  destructive: "border-destructive/25 bg-destructive/10 text-destructive",
};

export function AdminKpiCard({
  label,
  value,
  hint,
  tone = "neutral",
  variant = "default",
  icon,
  delta,
  sparkline,
  footer,
  className = "",
}: {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly hint?: ReactNode;
  readonly tone?: AdminStatusTone | undefined;
  readonly variant?: "default" | "hero" | undefined;
  readonly icon?: ReactNode;
  readonly delta?: ReactNode;
  readonly sparkline?: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string | undefined;
}) {
  if (variant === "hero") {
    return (
      <article
        className={`mnt-obsidian-hero-card group relative flex flex-col justify-between overflow-hidden rounded-xl border p-5 text-brand-surface-foreground motion-safe:hover-fine:-translate-y-0.5 ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-brand-surface-muted uppercase">
              {label}
            </p>
            <p className="mt-2 font-mono text-2xl leading-none font-bold tracking-tight text-brand-surface-foreground tabular-nums sm:text-[1.75rem]">
              {value}
            </p>
          </div>
          {delta ? (
            <div className="shrink-0">{delta}</div>
          ) : icon ? (
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-brand-cyan/30 bg-brand-cyan-muted text-brand-cyan">
              {icon}
            </span>
          ) : null}
        </div>
        {sparkline ? <div className="mt-3.5">{sparkline}</div> : null}
        {footer ? (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-studio-frame-border/75 pt-2.5 text-xs text-brand-surface-muted">
            {footer}
          </div>
        ) : hint ? (
          <p className="mt-2.5 text-xs leading-5 text-brand-surface-muted">{hint}</p>
        ) : null}
      </article>
    );
  }

  return (
    <article
      className={`mnt-admin-surface group relative flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card p-5 text-card-foreground hover-fine:border-primary/35 ${className}`.trim()}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {label}
          </p>
          {delta ? (
            <div className="shrink-0">{delta}</div>
          ) : icon ? (
            <span
              className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg border ${iconBadgeToneClasses[tone]}`}
            >
              {icon}
            </span>
          ) : null}
        </div>
        <p
          className={`font-mono text-2xl leading-none font-bold tracking-tight tabular-nums sm:text-[1.65rem] ${valueToneClasses[tone]}`}
        >
          {value}
        </p>
      </div>
      {sparkline ? <div className="mt-3">{sparkline}</div> : null}
      {footer ? (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/65 pt-2.5 text-xs text-muted-foreground">
          {footer}
        </div>
      ) : hint ? (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{hint}</p>
      ) : null}
    </article>
  );
}
