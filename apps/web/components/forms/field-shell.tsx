import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import { FieldHelpHint } from "./field-help-hint";

export function fieldDescribedBy(
  id: string,
  hasHelp: boolean,
  error?: string,
  validMessage?: string,
  extraIds: readonly (string | null | undefined)[] = [],
): string | undefined {
  const ids = [
    ...extraIds,
    hasHelp ? `${id}-hint` : null,
    error ? `${id}-error` : null,
    !error && validMessage ? `${id}-valid` : null,
  ].filter((value): value is string => Boolean(value));
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function FieldShell({
  id,
  label,
  labelAsGroup = false,
  description,
  impact,
  impactHref,
  required = false,
  error,
  validMessage,
  className,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly labelAsGroup?: boolean | undefined;
  readonly description?: string | undefined;
  readonly impact?: string | undefined;
  readonly impactHref?: string | undefined;
  readonly required?: boolean | undefined;
  readonly error?: string | undefined;
  readonly validMessage?: string | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 space-y-2", className)}>
      {labelAsGroup ? (
        <p id={`${id}-label`} className="text-sm leading-none font-medium text-foreground">
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </p>
      ) : (
        <Label htmlFor={id}>
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </Label>
      )}
      {children}
      <FieldHelpHint
        id={`${id}-hint`}
        description={description}
        impact={impact}
        impactHref={impactHref}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {!error && validMessage ? (
        <p id={`${id}-valid`} role="status" className="text-xs font-medium text-success">
          {validMessage}
        </p>
      ) : null}
    </div>
  );
}
