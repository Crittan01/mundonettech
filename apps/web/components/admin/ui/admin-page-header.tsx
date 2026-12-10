import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { AutoAdminPageHeaderIcon } from "./admin-page-header-icon";

export function AdminPageHeader({
  title,
  description,
  backHref,
  backLabel = "Volver",
  eyebrow,
  badge,
  icon,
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
  readonly icon?: ReactNode;
  readonly actions?: ReactNode;
  readonly links?: ReactNode;
  readonly meta?: ReactNode;
}) {
  return (
    <header className="rounded-xl border border-border/80 bg-card px-4 py-4 shadow-2xs sm:px-6 sm:py-5">
      <div className="space-y-3">
        {backHref ? (
          <div>
            <Link
              href={backHref}
              prefetch={false}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg text-xs font-medium text-muted-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring hover-fine:text-primary"
            >
              <ArrowLeft className="size-3.5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
              <span>{backLabel}</span>
            </Link>
          </div>
        ) : null}

        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-accent text-primary shadow-2xs sm:size-11"
            >
              {icon ?? (
                <Suspense fallback={null}>
                  <AutoAdminPageHeaderIcon />
                </Suspense>
              )}
            </span>
            <div className="min-w-0 space-y-1">
              {eyebrow ? (
                <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">
                  {eyebrow}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl leading-tight font-bold tracking-tight text-foreground sm:text-2xl">
                  {title}
                </h1>
                {badge ? <div className="flex flex-wrap items-center gap-1.5">{badge}</div> : null}
              </div>
              {description ? (
                <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>
              ) : null}
              {meta ? (
                <div className="pt-0.5 text-xs font-medium text-muted-foreground">{meta}</div>
              ) : null}
            </div>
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
      </div>
    </header>
  );
}
