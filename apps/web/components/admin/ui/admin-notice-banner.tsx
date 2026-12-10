import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";

import type { AdminStatusTone } from "./admin-status-badge";

const toneContainerClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "border-border/80 bg-card text-muted-foreground",
  primary: "border-primary/35 bg-accent/40 text-foreground",
  info: "border-info/40 bg-info/5 text-foreground",
  success: "border-success/40 bg-success/5 text-foreground",
  warning: "border-warning/45 bg-warning/10 text-foreground",
  destructive: "border-destructive/45 bg-destructive/5 text-destructive",
};

const toneIconClasses: Readonly<Record<AdminStatusTone, string>> = {
  neutral: "text-muted-foreground",
  primary: "text-primary",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

function BannerIcon({ tone }: { readonly tone: AdminStatusTone }) {
  const iconClass = `mt-0.5 size-4 shrink-0 ${toneIconClasses[tone]}`;
  switch (tone) {
    case "success":
      return <CheckCircle2 className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "warning":
      return <AlertTriangle className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "destructive":
      return <ShieldAlert className={iconClass} strokeWidth={2} aria-hidden="true" />;
    default:
      return <Info className={iconClass} strokeWidth={2} aria-hidden="true" />;
  }
}

export function AdminNoticeBanner({
  tone = "neutral",
  title,
  children,
  action,
  role,
  id,
  "data-testid": testId,
  className = "",
}: {
  readonly tone?: AdminStatusTone | undefined;
  readonly title?: ReactNode;
  readonly children: ReactNode;
  readonly action?: ReactNode;
  readonly role?: "alert" | "status" | undefined;
  readonly id?: string | undefined;
  readonly "data-testid"?: string | undefined;
  readonly className?: string | undefined;
}) {
  return (
    <div
      id={id}
      role={role}
      data-testid={testId}
      className={`mnt-admin-surface flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3.5 text-sm shadow-2xs ${toneContainerClasses[tone]} ${className}`.trim()}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <BannerIcon tone={tone} />
        <div className="min-w-0 space-y-1">
          {title ? <p className="font-semibold text-foreground">{title}</p> : null}
          <div className="leading-relaxed">{children}</div>
        </div>
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}
