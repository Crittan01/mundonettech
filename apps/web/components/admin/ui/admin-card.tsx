import type { ReactNode } from "react";

const paddingMap = {
  default: "p-5 sm:p-6",
  compact: "p-4",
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
      className={`rounded-2xl border border-border bg-card text-card-foreground shadow-xs transition-shadow duration-200 hover:shadow-sm ${paddingMap[padding]} ${className}`.trim()}
    >
      {title || description || actions || badge ? (
        <div
          className={`flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${
            padding === "none" ? "border-b border-border px-5 py-4" : "mb-4"
          }`}
        >
          <div className="min-w-0 space-y-1">
            {title ? (
              <div className="flex flex-wrap items-center gap-2">
                <Heading
                  id={headingId}
                  className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                >
                  {title}
                </Heading>
                {badge}
              </div>
            ) : null}
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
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
