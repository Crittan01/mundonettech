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
      className={`flex flex-col items-start gap-2.5 rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground ${className}`.trim()}
    >
      <div className="flex items-center gap-2.5 text-foreground">
        <span
          aria-hidden="true"
          className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground"
        >
          {icon ?? <Inbox className="size-4" strokeWidth={2} />}
        </span>
        {title ? <p className="font-semibold text-foreground">{title}</p> : null}
      </div>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      {children ? <div className="text-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
