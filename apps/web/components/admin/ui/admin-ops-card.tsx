import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import type { AdminStatusTone } from "./admin-status-badge";

const toneStyles: Readonly<
  Record<AdminStatusTone, { icon: string; value: string; urgentBorder: string; dot: string }>
> = {
  neutral: {
    icon: "border-border/80 bg-secondary text-muted-foreground",
    value: "text-foreground",
    urgentBorder: "border-border ring-1 ring-border",
    dot: "bg-muted-foreground",
  },
  primary: {
    icon: "border-primary/20 bg-accent text-primary",
    value: "text-primary",
    urgentBorder: "border-primary/40 ring-1 ring-primary/25",
    dot: "bg-primary",
  },
  info: {
    icon: "border-info/25 bg-info/10 text-info",
    value: "text-info",
    urgentBorder: "border-info/40 ring-1 ring-info/25",
    dot: "bg-info",
  },
  success: {
    icon: "border-success/25 bg-success/10 text-success",
    value: "text-success",
    urgentBorder: "border-success/40 ring-1 ring-success/25",
    dot: "bg-success",
  },
  warning: {
    icon: "border-warning/30 bg-warning/10 text-warning",
    value: "text-warning",
    urgentBorder: "border-warning/45 ring-1 ring-warning/30",
    dot: "bg-warning",
  },
  destructive: {
    icon: "border-destructive/30 bg-destructive/10 text-destructive",
    value: "text-destructive",
    urgentBorder: "border-destructive/45 ring-1 ring-destructive/30",
    dot: "bg-destructive",
  },
};

export function AdminOpsCard({
  href,
  label,
  value,
  description,
  icon,
  tone = "primary",
  urgent = false,
  className = "",
}: {
  readonly href: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly description?: ReactNode;
  readonly icon: ReactNode;
  readonly tone?: AdminStatusTone | undefined;
  readonly urgent?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const styles = toneStyles[tone];
  return (
    <Link
      href={href}
      prefetch={false}
      className={`mnt-admin-surface group flex flex-col justify-between rounded-xl border bg-card p-4 text-card-foreground outline-hidden transition-all focus-visible:ring-2 focus-visible:ring-ring sm:p-5 hover-fine:border-primary/45 motion-safe:hover-fine:-translate-y-0.5 ${
        urgent ? styles.urgentBorder : "border-border/80"
      } ${className}`.trim()}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span
          aria-hidden="true"
          className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg border ${styles.icon}`}
        >
          {icon}
        </span>
        <span className="flex items-center gap-1.5">
          {urgent ? (
            <span
              aria-hidden="true"
              className={`size-2 rounded-full motion-safe:animate-pulse ${styles.dot}`}
            />
          ) : null}
          <ArrowRight
            className="size-3.5 text-muted-foreground opacity-60 transition-all hover-fine:group-hover:translate-x-0.5 hover-fine:group-hover:text-primary hover-fine:group-hover:opacity-100"
            aria-hidden="true"
          />
        </span>
      </div>
      <div>
        <p className={`font-mono text-2xl leading-none font-bold tabular-nums ${styles.value}`}>
          {value}
        </p>
        <p className="mt-1.5 text-sm font-semibold text-foreground">{label}</p>
        {description ? (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </Link>
  );
}
