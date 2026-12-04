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
      ? "border-b border-border/70 bg-secondary/30 px-4 py-4 sm:px-5"
      : "mnt-admin-surface rounded-[22px] border border-border/75 bg-card p-4 sm:p-5";

  return (
    <div className={`space-y-2.5 ${className}`.trim()}>
      <form key={formKey} action={action} className={formClassName}>
        <div className={gridClassName}>
          {children}
          {clearHref ? (
            <Link
              href={clearHref}
              prefetch={false}
              className="inline-flex min-h-10 items-center justify-center justify-self-start rounded-full border border-border/80 bg-secondary/75 px-4 text-xs font-semibold text-foreground outline-hidden transition-[border-color,background-color,color,scale] duration-150 hover:border-primary/50 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.98]"
            >
              {clearLabel}
            </Link>
          ) : null}
        </div>
      </form>
      {summary ? (
        <p role="status" className="px-1 text-xs font-medium text-muted-foreground sm:text-sm">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
