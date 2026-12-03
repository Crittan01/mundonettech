import Link from "next/link";
import type { ReactNode } from "react";

export function AdminFilterBar({
  action,
  formKey,
  children,
  clearHref,
  clearLabel = "Limpiar filtros",
  summary,
  className = "",
  gridClassName = "flex flex-wrap items-end gap-3",
}: {
  readonly action: string;
  readonly formKey?: string | undefined;
  readonly children: ReactNode;
  readonly clearHref?: string | undefined;
  readonly clearLabel?: string | undefined;
  readonly summary?: ReactNode;
  readonly className?: string | undefined;
  readonly gridClassName?: string | undefined;
}) {
  return (
    <div className={`space-y-2.5 ${className}`.trim()}>
      <form
        key={formKey}
        action={action}
        className="mnt-admin-surface rounded-3xl border border-border/80 bg-card p-4 sm:p-5"
      >
        <div className={gridClassName}>
          {children}
          {clearHref ? (
            <Link
              href={clearHref}
              prefetch={false}
              className="inline-flex min-h-10 items-center rounded-full border border-border/80 bg-secondary/75 px-4 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary/50 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {clearLabel}
            </Link>
          ) : null}
        </div>
      </form>
      {summary ? (
        <p role="status" className="px-1 text-sm text-muted-foreground">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
