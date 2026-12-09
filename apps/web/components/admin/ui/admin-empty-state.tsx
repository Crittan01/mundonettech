import { Inbox } from "lucide-react";
import type { ReactNode } from "react";

export function AdminEmptyState({
  title,
  description,
  children,
  action,
  icon,
  className = "",
}: {
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
  readonly icon?: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <div
      role="status"
      className={`flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-border/80 bg-card px-6 py-10 text-center text-sm text-muted-foreground ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-accent text-primary shadow-2xs"
      >
        {icon ?? <Inbox className="size-5" strokeWidth={1.9} />}
      </span>
      {title ? (
        <p className="text-base font-semibold tracking-tight text-foreground">{title}</p>
      ) : null}
      {description ? (
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {children ? <div className="max-w-md text-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}
