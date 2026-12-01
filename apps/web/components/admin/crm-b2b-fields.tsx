"use client";

import { startTransition, useEffect, useRef, useState } from "react";

import { FieldShell, fieldDescribedBy } from "@/components/forms/field-shell";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { textFieldError } from "@/lib/crm-b2b-validation";

interface InlineFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly defaultValue?: string | null | undefined;
  readonly description?: string | undefined;
  readonly type?: "text" | "datetime-local" | undefined;
  readonly required?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly minLength?: number | undefined;
  readonly maxLength?: number | undefined;
  readonly error?: string | undefined;
  readonly validator?: ((value: string) => string | undefined) | undefined;
  readonly normalizeOnBlur?: ((value: string) => string) | undefined;
  readonly onValueChange?: ((value: string) => void) | undefined;
  readonly className?: string | undefined;
  readonly autoComplete?: string | undefined;
}

function useFieldReset(
  reference: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  initialValue: string,
  reset: (value: string) => void,
) {
  const initialReference = useRef(initialValue);
  const resetReference = useRef(reset);
  useEffect(() => {
    resetReference.current = reset;
  }, [reset]);
  useEffect(() => {
    const form = reference.current?.form;
    if (!form) return;
    const handleReset = () => resetReference.current(initialReference.current);
    form.addEventListener("reset", handleReset);
    return () => form.removeEventListener("reset", handleReset);
  }, [reference]);
}

export function InlineField({
  id,
  name,
  label,
  defaultValue,
  description,
  type = "text",
  required = false,
  disabled = false,
  minLength,
  maxLength = 200,
  error: externalError,
  validator,
  normalizeOnBlur,
  onValueChange,
  className,
  autoComplete = "off",
}: InlineFieldProps) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const localError = validator
    ? validator(value)
    : textFieldError(value, { label, required, minLength, maxLength });
  const error = externalError ?? localError;
  const visibleError = externalError ?? (touched || value ? localError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description), visibleError);
  useNativeValidity(inputReference, error);
  useFieldReset(inputReference, defaultValue ?? "", (resetValue) => {
    setValue(resetValue);
    setTouched(false);
    onValueChange?.(resetValue);
  });

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      required={required}
      error={visibleError}
      className={className}
    >
      <Input
        ref={inputReference}
        id={id}
        name={name}
        type={type}
        value={value}
        required={required}
        disabled={disabled}
        maxLength={type === "datetime-local" ? undefined : maxLength}
        autoComplete={autoComplete}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          setValue(event.target.value);
          onValueChange?.(event.target.value);
        }}
        onBlur={() => {
          setTouched(true);
          const normalized = normalizeOnBlur?.(value) ?? value;
          setValue(normalized);
          onValueChange?.(normalized);
        }}
        onInvalid={() => setTouched(true)}
      />
    </FieldShell>
  );
}

export function InlineTextarea({
  id,
  name,
  label,
  defaultValue,
  description,
  required = false,
  disabled = false,
  minLength,
  maxLength = 2000,
  rows = 3,
  error: externalError,
  onValueChange,
  className,
}: Omit<InlineFieldProps, "type" | "validator" | "normalizeOnBlur"> & {
  readonly rows?: number | undefined;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLTextAreaElement>(null);
  const localError = textFieldError(value, {
    label,
    required,
    minLength,
    maxLength,
    multiline: true,
  });
  const error = externalError ?? localError;
  const visibleError = externalError ?? (touched || value ? localError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description), visibleError);
  useNativeValidity(inputReference, error);
  useFieldReset(inputReference, defaultValue ?? "", (resetValue) => {
    setValue(resetValue);
    setTouched(false);
    onValueChange?.(resetValue);
  });

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      required={required}
      error={visibleError}
      className={className}
    >
      <Textarea
        ref={inputReference}
        id={id}
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        rows={rows}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          setValue(event.target.value);
          onValueChange?.(event.target.value);
        }}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
      />
      <p className="text-right text-xs text-muted-foreground tabular-nums">
        {value.length} / {maxLength}
      </p>
    </FieldShell>
  );
}

function focusFirstInvalidField(form: HTMLFormElement, preferredId?: string): void {
  window.requestAnimationFrame(() => {
    const preferred = preferredId ? document.getElementById(preferredId) : null;
    const target = preferred ?? form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid');
    target?.focus();
  });
}

export function submitValidatedForm(
  event: React.FormEvent<HTMLFormElement>,
  action: (formData: FormData) => void,
  pending: boolean,
  validate?: (form: HTMLFormElement) => string | undefined,
  hydrated = true,
): void {
  event.preventDefault();
  if (!hydrated || pending) return;
  const form = event.currentTarget;
  const invalidId = validate?.(form);
  const nativeValid = form.checkValidity();
  if (invalidId || !nativeValid) {
    focusFirstInvalidField(form, invalidId);
    return;
  }
  const formData = new FormData(form);
  startTransition(() => action(formData));
}
