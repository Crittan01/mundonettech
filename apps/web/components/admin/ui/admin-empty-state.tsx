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
      className={`flex flex-col items-start gap-3 rounded-[22px] border border-dashed border-border/90 bg-card/90 p-6 text-sm text-muted-foreground shadow-2xs sm:p-7 ${className}`.trim()}
    >
      <div className="flex items-center gap-3 text-foreground">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-accent text-primary shadow-2xs"
        >
          {icon ?? <Inbox className="size-4" strokeWidth={2} />}
        </span>
        {title ? (
          <p className="text-base font-semibold tracking-tight text-foreground">{title}</p>
        ) : null}
      </div>
      {description ? (
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">{description}</p>
      ) : null}
      {children ? <div className="text-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
