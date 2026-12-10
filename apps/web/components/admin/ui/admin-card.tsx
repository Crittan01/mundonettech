import type { ReactNode } from "react";

const paddingMap = {
  default: "p-4 sm:p-5",
  compact: "p-3.5 sm:p-4",
  none: "",
} as const;

export function AdminCard({
  as = "section",
  title,
  description,
  headingId,
  headingLevel = "h2",
  badge,
  actions,
  children,
  interactive = false,
  className = "",
  padding = "default",
  id,
  ariaLabelledBy,
  "data-testid": dataTestId,
}: {
  readonly as?: "section" | "article" | undefined;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly headingId?: string | undefined;
  readonly headingLevel?: "h2" | "h3" | undefined;
  readonly badge?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly interactive?: boolean | undefined;
  readonly className?: string | undefined;
  readonly padding?: keyof typeof paddingMap | undefined;
  readonly id?: string | undefined;
  readonly ariaLabelledBy?: string | undefined;
  readonly "data-testid"?: string | undefined;
}) {
  const Container = as;
  const Heading = headingLevel;
  const resolvedAriaLabelledBy = ariaLabelledBy ?? (title && headingId ? headingId : undefined);
  return (
    <Container
      id={id}
      aria-labelledby={resolvedAriaLabelledBy}
      data-testid={dataTestId}
      className={`mnt-admin-surface rounded-xl border border-border/80 bg-card text-card-foreground ${
        interactive ? "hover-fine:border-primary/40 motion-safe:hover-fine:-translate-y-0.5" : ""
      } ${paddingMap[padding]} ${className}`.trim()}
    >
      {title || description || actions || badge ? (
        <div
          className={`flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between ${
            padding === "none"
              ? "border-b border-border/75 px-4 py-3.5 sm:px-5"
              : "mb-4 border-b border-border/70 pb-3.5"
          }`}
        >
          <div className="min-w-0 space-y-1">
            {title ? (
              <div className="flex flex-wrap items-center gap-2">
                <Heading
                  id={headingId}
                  className="text-base font-bold tracking-tight text-foreground"
                >
                  {title}
                </Heading>
                {badge}
              </div>
            ) : null}
            {description ? (
              <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      ) : null}
      {children}
    </Container>
  );
}
