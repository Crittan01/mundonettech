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
        className="rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5"
      >
        <div className={gridClassName}>
          {children}
          {clearHref ? (
            <Link
              href={clearHref}
              prefetch={false}
              className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {clearLabel}
            </Link>
          ) : null}
        </div>
      </form>
      {summary ? (
        <p role="status" className="text-sm text-muted-foreground">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
