import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import { FieldHelpHint } from "./field-help-hint";

export function fieldDescribedBy(
  id: string,
  hasHelp: boolean,
  error?: string,
  validMessage?: string,
): string | undefined {
  const ids = [
    hasHelp ? `${id}-hint` : null,
    error ? `${id}-error` : null,
    !error && validMessage ? `${id}-valid` : null,
  ].filter((value): value is string => value !== null);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function FieldShell({
  id,
  label,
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
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </Label>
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
