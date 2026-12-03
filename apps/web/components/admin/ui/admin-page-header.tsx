import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function AdminPageHeader({
  title,
  description,
  backHref,
  backLabel = "Volver",
  eyebrow,
  badge,
  actions,
  links,
  meta,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly backHref?: string | undefined;
  readonly backLabel?: string | undefined;
  readonly eyebrow?: ReactNode;
  readonly badge?: ReactNode;
  readonly actions?: ReactNode;
  readonly links?: ReactNode;
  readonly meta?: ReactNode;
}) {
  return (
    <header className="mnt-admin-hero relative overflow-hidden rounded-3xl border border-border/80 p-5 sm:p-7">
      <div className="relative space-y-4">
        {backHref ? (
          <div>
            <Link
              href={backHref}
              prefetch={false}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-secondary/75 px-3.5 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary/50 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
              <span>{backLabel}</span>
            </Link>
          </div>
        ) : null}

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            {eyebrow ? (
              <p className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-accent/85 px-3 py-1 text-[11px] font-semibold tracking-wider text-accent-foreground uppercase">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
                <span>{eyebrow}</span>
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {title}
              </h1>
              {badge ? <div className="flex flex-wrap items-center gap-2">{badge}</div> : null}
            </div>
            {description ? (
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground sm:text-[15px]">
                {description}
              </p>
            ) : null}
            {meta ? (
              <div className="pt-0.5 text-xs font-medium text-muted-foreground sm:text-sm">
                {meta}
              </div>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
          ) : null}
        </div>

        {links ? (
          <nav
            aria-label="Accesos relacionados"
            className="flex flex-wrap items-center gap-2 border-t border-border/65 pt-4"
          >
            {links}
          </nav>
        ) : null}
      </div>
    </header>
  );
}
