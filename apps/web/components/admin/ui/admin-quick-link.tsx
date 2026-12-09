import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function AdminQuickLink({
  href,
  label,
  description,
  icon,
  badge,
  className = "",
}: {
  readonly href: string;
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly icon: ReactNode;
  readonly badge?: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      className={`mnt-admin-surface group flex flex-col justify-between rounded-xl border border-border/80 bg-card p-4 text-card-foreground outline-hidden transition-all hover:border-primary/45 focus-visible:ring-2 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5 ${className}`.trim()}
    >
      <div>
        <div className="mb-3 flex items-start justify-between gap-2">
          <span
            aria-hidden="true"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"
          >
            {icon}
          </span>
          <ArrowRight
            className="size-3.5 text-muted-foreground opacity-60 transition-all group-hover:translate-x-0.5 group-hover:text-primary group-hover:opacity-100"
            aria-hidden="true"
          />
        </div>
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {description ? (
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {badge ? <div className="mt-3">{badge}</div> : null}
    </Link>
  );
}
