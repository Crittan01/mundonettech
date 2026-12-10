import Link from "next/link";
import type { ReactNode } from "react";

export function AdminFilterBar({
  action,
  formKey,
  children,
  clearHref,
  clearLabel = "Limpiar filtros",
  summary,
  variant = "card",
  className = "",
  gridClassName = "flex flex-wrap items-end gap-3",
}: {
  readonly action: string;
  readonly formKey?: string | undefined;
  readonly children: ReactNode;
  readonly clearHref?: string | undefined;
  readonly clearLabel?: string | undefined;
  readonly summary?: ReactNode;
  readonly variant?: "card" | "embedded" | undefined;
  readonly className?: string | undefined;
  readonly gridClassName?: string | undefined;
}) {
  const formClassName =
    variant === "embedded"
      ? "border-b border-border/75 bg-secondary/35 px-4 py-3.5 sm:px-5"
      : "mnt-admin-surface rounded-xl border border-border/80 bg-card p-4";

  return (
    <div className={`space-y-2 ${className}`.trim()}>
      <form key={formKey} action={action} className={formClassName}>
        <div className={gridClassName}>
          {children}
          {clearHref ? (
            <Link
              href={clearHref}
              prefetch={false}
              className="inline-flex min-h-10 items-center justify-center justify-self-start rounded-lg border border-border bg-secondary px-3.5 text-xs font-semibold text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring hover-fine:border-primary/40 hover-fine:bg-accent hover-fine:text-accent-foreground"
            >
              {clearLabel}
            </Link>
          ) : null}
        </div>
      </form>
      {summary ? (
        <p role="status" className="px-1 text-xs font-medium text-muted-foreground">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
