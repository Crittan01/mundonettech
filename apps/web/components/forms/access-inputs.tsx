"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
  DEFAULT_PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  distributeOtpDigits,
  emptyOtpDigits,
  evaluatePasswordStrength,
  isOrderCodeTextAllowed,
  isPartialOrderCodeInput,
  navigateOtp,
  normalizeOrderCodeInput,
  sanitizeOtpInput,
  serializeOtpDigits,
  validateOrderCode,
  validateOtpCode,
  validateOtpDigits,
  validatePassword,
  type OtpDigits,
} from "./access-utils";
import { FieldShell, fieldDescribedBy } from "./field-shell";
import { isEditingKey, pastedText, rejectInvalidKey } from "./input-guards";
import type { SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

export interface PasswordStrengthInputProps extends SmartFieldProps {
  readonly minLength?: number | undefined;
}

function requiredState(optional: boolean | undefined, required: boolean | undefined): boolean {
  return required ?? optional !== true;
}

function combinedError(
  externalError: string | undefined,
  localError: string | undefined,
): string | undefined {
  return externalError || localError;
}

function valueWithInsertedText(input: HTMLInputElement, text: string): string {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  return `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
}

export function PasswordStrengthInput({
  id,
  name,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error: externalError,
  minLength = DEFAULT_PASSWORD_MIN_LENGTH,
  onValueChange,
}: PasswordStrengthInputProps) {
  const isRequired = requiredState(optional, required);
  const [value, setValue] = useState(defaultValue ?? "");
  const [isVisible, setIsVisible] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const strength = evaluatePasswordStrength(value, minLength);
  const validation = validatePassword(value, { optional: !isRequired, minLength });
  const error = combinedError(externalError, validation.ok ? undefined : validation.error);
  const criteriaId = `${id}-criteria`;
  const baseDescribedBy = fieldDescribedBy(
    id,
    Boolean(description || impact),
    error,
    value && validation.ok && strength.isStrong
      ? "La contraseña cumple todos los criterios de seguridad."
      : undefined,
  );
  const describedBy = baseDescribedBy ? `${baseDescribedBy} ${criteriaId}` : criteriaId;
  useNativeValidity(inputReference, error);

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={error}
      validMessage={
        value && validation.ok && strength.isStrong
          ? "La contraseña cumple todos los criterios de seguridad."
          : undefined
      }
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="min-w-0 flex-1">
          <Input
            ref={inputReference}
            id={id}
            name={name}
            value={value}
            type={isVisible ? "text" : "password"}
            autoComplete="new-password"
            minLength={minLength}
            maxLength={PASSWORD_MAX_LENGTH}
            required={isRequired}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              setValue(event.target.value);
              onValueChange?.(event.target.value);
            }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 sm:self-start"
          disabled={disabled}
          aria-controls={id}
          aria-pressed={isVisible}
          onClick={() => setIsVisible((current) => !current)}
        >
          {isVisible ? "Ocultar contraseña" : "Mostrar contraseña"}
        </Button>
      </div>
      <ul
        id={criteriaId}
        aria-label="Criterios de seguridad de la contraseña"
        className="space-y-1"
      >
        {strength.criteria.map((criterion) => (
          <li key={criterion.key} className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">{criterion.label}</span>
            <span className={criterion.met ? "font-medium text-success" : "text-muted-foreground"}>
              {criterion.met ? "Cumple" : "Pendiente"}
            </span>
          </li>
        ))}
      </ul>
    </FieldShell>
  );
}

export function OrderCodeInput({
  id,
  name,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error: externalError,
  onValueChange,
}: SmartFieldProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired };
  const [value, setValue] = useState(() => normalizeOrderCodeInput(defaultValue ?? ""));
  const inputReference = useRef<HTMLInputElement>(null);
  const validation = validateOrderCode(value, parseOptions);
  const error = combinedError(externalError, validation.ok ? undefined : validation.error);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, error);

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={error}
    >
      <Input
        ref={inputReference}
        id={id}
        name={name}
        value={value}
        type="text"
        inputMode="text"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={30}
        placeholder="MNT-YYYY-NNNN"
        pattern="MNT-[0-9]{4}-[0-9]{4}"
        className="font-mono uppercase tabular-nums"
        required={isRequired}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onKeyDown={(event) => {
          rejectInvalidKey(event, /^[A-Za-z0-9-]$/);
          if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
          if (!isPartialOrderCodeInput(valueWithInsertedText(event.currentTarget, event.key))) {
            event.preventDefault();
          }
        }}
        onPaste={(event) => {
          const text = pastedText(event);
          if (
            !isOrderCodeTextAllowed(text) ||
            !isPartialOrderCodeInput(valueWithInsertedText(event.currentTarget, text))
          ) {
            event.preventDefault();
          }
        }}
        onChange={(event) => {
          const normalized = normalizeOrderCodeInput(event.target.value);
          setValue(normalized);
          onValueChange?.(validateOrderCode(normalized, parseOptions).serializedValue);
        }}
        onBlur={() => {
          const normalized = normalizeOrderCodeInput(value);
          setValue(normalized);
          onValueChange?.(validateOrderCode(normalized, parseOptions).serializedValue);
        }}
      />
    </FieldShell>
  );
}

export function OtpCodeInput({
  id,
  name,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error: externalError,
  onValueChange,
}: SmartFieldProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired };
  const [initial] = useState(() => {
    const initialValidation = validateOtpCode(defaultValue ?? "", parseOptions);
    return {
      digits: distributeOtpDigits(emptyOtpDigits(), defaultValue ?? "").digits,
      defaultError: initialValidation.ok ? undefined : initialValidation.error,
    };
  });
  const [digits, setDigits] = useState<OtpDigits>(initial.digits);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const inputReferences = useRef<Array<HTMLInputElement | null>>([]);
  const firstInputReference = useRef<HTMLInputElement>(null);
  const validation = validateOtpDigits(digits, parseOptions);
  const localError = defaultError ?? (validation.ok ? undefined : validation.error);
  const error = combinedError(externalError, localError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  const serializedValue = defaultError ? "" : serializeOtpDigits(digits);
  useNativeValidity(firstInputReference, error);

  function focusInput(index: number): void {
    const input = inputReferences.current[index];
    input?.focus();
    input?.select();
  }

  function commitDigits(nextDigits: OtpDigits): void {
    setDigits(nextDigits);
    setDefaultError(undefined);
    onValueChange?.(serializeOtpDigits(nextDigits));
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={error}
    >
      <div
        role="group"
        aria-label={label}
        aria-describedby={describedBy}
        className="grid max-w-80 grid-cols-6 gap-2"
      >
        {digits.map((digit, index) => (
          <Input
            key={index}
            ref={(element) => {
              inputReferences.current[index] = element;
              if (index === 0) firstInputReference.current = element;
            }}
            id={index === 0 ? id : `${id}-${index + 1}`}
            value={digit}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            spellCheck={false}
            maxLength={1}
            pattern="[0-9]"
            aria-label={`Dígito ${index + 1} de 6`}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className="h-11 px-0 text-center font-mono text-lg tabular-nums"
            required={isRequired}
            disabled={disabled}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              rejectInvalidKey(event, /^[0-9]$/);
              if (event.defaultPrevented) return;
              const navigation = navigateOtp(digits, event.key, index);
              if (!navigation.handled) return;
              event.preventDefault();
              if (navigation.changed) commitDigits(navigation.digits);
              focusInput(navigation.focusIndex);
            }}
            onChange={(event) => {
              const rawValue = event.target.value;
              if (rawValue && !sanitizeOtpInput(rawValue)) return;
              if (!rawValue) {
                commitDigits(navigateOtp(digits, "Delete", index).digits);
                return;
              }
              const distribution = distributeOtpDigits(digits, rawValue, index);
              commitDigits(distribution.digits);
              focusInput(distribution.focusIndex);
            }}
            onPaste={(event) => {
              event.preventDefault();
              const text = pastedText(event);
              if (!sanitizeOtpInput(text)) return;
              const distribution = distributeOtpDigits(digits, text, index);
              commitDigits(distribution.digits);
              focusInput(distribution.focusIndex);
            }}
          />
        ))}
      </div>
      <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}
