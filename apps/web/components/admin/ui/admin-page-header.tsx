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
    <header className="space-y-4 border-b border-border/80 pb-6">
      {backHref ? (
        <div>
          <Link
            href={backHref}
            prefetch={false}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          {eyebrow ? (
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">{eyebrow}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {title}
            </h1>
            {badge ? <div className="flex flex-wrap items-center gap-2">{badge}</div> : null}
          </div>
          {description ? (
            <p className="max-w-3xl text-sm text-muted-foreground sm:text-base">{description}</p>
          ) : null}
          {meta ? <div className="text-xs text-muted-foreground sm:text-sm">{meta}</div> : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
        ) : null}
      </div>

      {links ? (
        <nav aria-label="Accesos relacionados" className="flex flex-wrap items-center gap-2">
          {links}
        </nav>
      ) : null}
    </header>
  );
}
