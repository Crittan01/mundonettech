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
    <header className="space-y-3.5">
      {backHref ? (
        <div>
          <Link
            href={backHref}
            prefetch={false}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 text-xs font-semibold text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,color,transform] duration-150 hover:border-primary/50 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.98]"
          >
            <ArrowLeft className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        </div>
      ) : null}

      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          {eyebrow ? (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-primary uppercase">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
              <span>{eyebrow}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[1.75rem] sm:leading-tight">
              {title}
            </h1>
            {badge ? <div className="flex flex-wrap items-center gap-2">{badge}</div> : null}
          </div>
          {description ? (
            <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
          ) : null}
          {meta ? (
            <div className="pt-0.5 text-xs font-medium text-muted-foreground">{meta}</div>
          ) : null}
        </div>
        {actions ? (
          <div className="flex max-w-full flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
            {actions}
          </div>
        ) : null}
      </div>

      {links ? (
        <nav
          aria-label="Accesos relacionados"
          className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3"
        >
          {links}
        </nav>
      ) : null}
    </header>
  );
}
