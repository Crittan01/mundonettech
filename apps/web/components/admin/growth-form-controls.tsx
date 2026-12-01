"use client";

import { useRef, type ComponentProps } from "react";

import { FieldHelpHint } from "@/components/forms/field-help-hint";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { AdminCharacterCount } from "./admin-character-count";

interface GrowthControlProps {
  readonly id: string;
  readonly name?: string | undefined;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly onTouched?: (() => void) | undefined;
  readonly disabled?: boolean | undefined;
  readonly required?: boolean | undefined;
  readonly minLength?: number | undefined;
  readonly maxLength: number;
  readonly description?: string | undefined;
  readonly impact?: string | undefined;
  readonly impactHref?: string | undefined;
  readonly error?: string | undefined;
  readonly touched?: boolean | undefined;
  readonly placeholder?: string | undefined;
  readonly showCounter?: boolean | undefined;
}

interface GrowthTextFieldProps extends GrowthControlProps {
  readonly autoComplete?: string | undefined;
  readonly inputMode?: ComponentProps<"input">["inputMode"];
}

interface GrowthTextAreaProps extends GrowthControlProps {
  readonly rows?: number | undefined;
  readonly spellCheck?: boolean | undefined;
  readonly mono?: boolean | undefined;
}

function describedBy(
  id: string,
  help: boolean,
  counter: boolean,
  error: boolean,
): string | undefined {
  const ids = [
    help ? `${id}-hint` : null,
    counter ? `${id}-counter` : null,
    error ? `${id}-error` : null,
  ].filter((value): value is string => value !== null);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

function ControlLabel({
  id,
  label,
  required,
  value,
  maxLength,
  showCounter,
}: Pick<GrowthControlProps, "id" | "label" | "required" | "value" | "maxLength" | "showCounter">) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <Label htmlFor={id} className="min-w-0 leading-5">
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </Label>
      {showCounter ? (
        <AdminCharacterCount
          id={`${id}-counter`}
          current={value.length}
          maximum={maxLength}
          className="shrink-0"
        />
      ) : null}
    </div>
  );
}

export function GrowthTextField({
  id,
  name,
  label,
  value,
  onChange,
  onBlur,
  onTouched,
  disabled = false,
  required = false,
  minLength,
  maxLength,
  description,
  impact,
  impactHref,
  error,
  touched = false,
  placeholder,
  showCounter = false,
  autoComplete = "off",
  inputMode,
}: GrowthTextFieldProps) {
  const inputReference = useRef<HTMLInputElement>(null);
  const visibleError = error && (touched || value) ? error : undefined;
  const help = Boolean(description || impact);
  useNativeValidity(inputReference, error);
  return (
    <div className="min-w-0 space-y-2">
      <ControlLabel
        id={id}
        label={label}
        required={required}
        value={value}
        maxLength={maxLength}
        showCounter={showCounter}
      />
      <Input
        ref={inputReference}
        id={id}
        name={name}
        type="text"
        value={value}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy(id, help, showCounter, Boolean(visibleError))}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={() => {
          onTouched?.();
          onBlur?.();
        }}
        onInvalid={onTouched}
      />
      <FieldHelpHint
        id={help ? `${id}-hint` : undefined}
        description={description}
        impact={impact}
        impactHref={impactHref}
      />
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function GrowthTextArea({
  id,
  name,
  label,
  value,
  onChange,
  onBlur,
  onTouched,
  disabled = false,
  required = false,
  maxLength,
  description,
  impact,
  impactHref,
  error,
  touched = false,
  placeholder,
  showCounter = true,
  rows = 3,
  spellCheck = true,
  mono = false,
}: GrowthTextAreaProps) {
  const inputReference = useRef<HTMLTextAreaElement>(null);
  const visibleError = error && (touched || value) ? error : undefined;
  const help = Boolean(description || impact);
  useNativeValidity(inputReference, error);
  return (
    <div className="min-w-0 space-y-2">
      <ControlLabel
        id={id}
        label={label}
        required={required}
        value={value}
        maxLength={maxLength}
        showCounter={showCounter}
      />
      <Textarea
        ref={inputReference}
        id={id}
        name={name}
        value={value}
        required={required}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        rows={rows}
        spellCheck={spellCheck}
        className={mono ? "font-mono text-xs break-all" : undefined}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy(id, help, showCounter, Boolean(visibleError))}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={() => {
          onTouched?.();
          onBlur?.();
        }}
        onInvalid={onTouched}
      />
      <FieldHelpHint
        id={help ? `${id}-hint` : undefined}
        description={description}
        impact={impact}
        impactHref={impactHref}
      />
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function focusFirstGrowthError(form: HTMLFormElement): void {
  window.requestAnimationFrame(() => {
    const target = Array.from(
      form.querySelectorAll<HTMLElement>(
        'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"], input:invalid, select:invalid, textarea:invalid',
      ),
    ).find((element) => !element.matches(":disabled") && element.getClientRects().length > 0);
    target?.focus();
  });
}
