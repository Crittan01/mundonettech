"use client";

import { useRef, useState, type FocusEvent, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
  DEFAULT_ORDER_CODE_PREFIX,
  DEFAULT_ORDER_CODE_SEQUENCE_LENGTH,
  DEFAULT_PASSWORD_MIN_LENGTH,
  OTP_LENGTH,
  PASSWORD_MAX_LENGTH,
  buildOrderCodePattern,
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
import {
  droppedText,
  isEditingKey,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "./input-guards";
import type { SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

export interface PasswordStrengthInputProps extends SmartFieldProps {
  readonly minLength?: number | undefined;
}

export interface OrderCodeInputProps extends SmartFieldProps {
  readonly prefix?: string | undefined;
  readonly sequenceLength?: number | undefined;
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

function rejectInvalidBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (data && !/^[0-9]+$/.test(data)) event.preventDefault();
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
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const strength = evaluatePasswordStrength(value, minLength);
  const validation = validatePassword(value, { optional: !isRequired, minLength });
  const localError = validation.ok ? undefined : validation.error;
  const visibleLocalError = value || touched ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const criteriaId = `${id}-criteria`;
  const validMessage =
    value && validation.ok && strength.isStrong
      ? "La contraseña cumple todos los criterios de seguridad."
      : undefined;
  const baseDescribedBy = fieldDescribedBy(id, Boolean(description || impact), error, validMessage);
  const describedBy = baseDescribedBy ? `${baseDescribedBy} ${criteriaId}` : criteriaId;
  useNativeValidity(inputReference, localError);

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={error}
      validMessage={validMessage}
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
            onBlur={() => setTouched(true)}
            onInvalid={() => setTouched(true)}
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
  prefix = DEFAULT_ORDER_CODE_PREFIX,
  sequenceLength = DEFAULT_ORDER_CODE_SEQUENCE_LENGTH,
  onValueChange,
}: OrderCodeInputProps) {
  const isRequired = requiredState(optional, required);
  const codeOptions = { optional: !isRequired, prefix, sequenceLength };
  const [value, setValue] = useState(() =>
    normalizeOrderCodeInput(defaultValue ?? "", codeOptions),
  );
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const validation = validateOrderCode(value, codeOptions);
  const localError = validation.ok ? undefined : validation.error;
  const visibleLocalError = value.trim() || touched ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, localError);

  const normalizedPrefix = prefix.trim().toUpperCase();
  const placeholder = `${normalizedPrefix}-YYYY-${"N".repeat(sequenceLength)}`;
  const pattern = buildOrderCodePattern(codeOptions);

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    if (!isOrderCodeTextAllowed(rawText)) return;
    const candidate = valueWithInsertedText(input, rawText);
    if (!isPartialOrderCodeInput(candidate, codeOptions)) return;
    const normalized = normalizeOrderCodeInput(candidate, codeOptions);
    setValue(normalized);
    onValueChange?.(validateOrderCode(normalized, codeOptions).serializedValue);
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
        placeholder={placeholder}
        pattern={pattern}
        className="font-mono uppercase tabular-nums"
        required={isRequired}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onInvalid={() => setTouched(true)}
        onKeyDown={(event) => {
          rejectInvalidKey(event, /^[A-Za-z0-9-]$/);
          if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
          if (
            !isPartialOrderCodeInput(
              valueWithInsertedText(event.currentTarget, event.key),
              codeOptions,
            )
          ) {
            event.preventDefault();
          }
        }}
        onPaste={(event) => {
          event.preventDefault();
          applyInsertedText(event.currentTarget, pastedText(event));
        }}
        onDrop={(event) => {
          event.preventDefault();
          applyInsertedText(event.currentTarget, droppedText(event));
        }}
        onChange={(event) => {
          const normalized = normalizeOrderCodeInput(event.target.value, codeOptions);
          setValue(normalized);
          onValueChange?.(validateOrderCode(normalized, codeOptions).serializedValue);
        }}
        onBlur={() => {
          setTouched(true);
          const normalized = normalizeOrderCodeInput(value, codeOptions);
          setValue(normalized);
          onValueChange?.(validateOrderCode(normalized, codeOptions).serializedValue);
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
    const raw = defaultValue?.trim() ?? "";
    if (!raw) {
      return { digits: emptyOtpDigits(), defaultError: undefined };
    }
    const initialValidation = validateOtpCode(raw, { optional: true });
    return {
      digits: distributeOtpDigits(emptyOtpDigits(), raw).digits,
      defaultError: initialValidation.ok ? undefined : initialValidation.error,
    };
  });
  const [digits, setDigits] = useState<OtpDigits>(initial.digits);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const [touched, setTouched] = useState(false);
  const inputReferences = useRef<Array<HTMLInputElement | null>>([]);
  const firstInputReference = useRef<HTMLInputElement>(null);
  const validation = validateOtpDigits(digits, parseOptions);
  const localError = defaultError ?? (validation.ok ? undefined : validation.error);
  const hasAnyDigit = digits.some((digit) => digit !== "");
  const visibleLocalError = defaultError || touched || hasAnyDigit ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  const serializedValue = defaultError ? "" : serializeOtpDigits(digits);
  useNativeValidity(firstInputReference, localError);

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

  function applyOtpText(rawText: string, index: number): void {
    if (!sanitizeOtpInput(rawText)) return;
    const distribution = distributeOtpDigits(digits, rawText, index);
    commitDigits(distribution.digits);
    focusInput(distribution.focusIndex);
  }

  function handleGroupBlur(event: FocusEvent<HTMLDivElement>): void {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && event.currentTarget.contains(nextFocus)) return;
    setTouched(true);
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
        onBlur={handleGroupBlur}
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
            maxLength={OTP_LENGTH}
            pattern="[0-9]"
            aria-label={`Dígito ${index + 1} de 6`}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className="h-11 px-0 text-center font-mono text-lg tabular-nums"
            required={isRequired}
            disabled={disabled}
            onFocus={(event) => event.currentTarget.select()}
            onInvalid={() => setTouched(true)}
            onKeyDown={(event) => {
              rejectInvalidKey(event, /^[0-9]$/);
              if (event.defaultPrevented) return;
              const navigation = navigateOtp(digits, event.key, index);
              if (!navigation.handled) return;
              event.preventDefault();
              if (navigation.changed) commitDigits(navigation.digits);
              focusInput(navigation.focusIndex);
            }}
            onBeforeInput={rejectInvalidBeforeInput}
            onChange={(event) => {
              const rawValue = event.target.value;
              const sanitized = sanitizeOtpInput(rawValue);
              if (rawValue && !sanitized) return;
              if (!rawValue) {
                commitDigits(navigateOtp(digits, "Delete", index).digits);
                return;
              }
              const effectiveInput =
                sanitized.length === 2 && digit && sanitized.includes(digit)
                  ? sanitized.replace(digit, "")
                  : sanitized;
              const distribution = distributeOtpDigits(digits, effectiveInput, index);
              commitDigits(distribution.digits);
              focusInput(distribution.focusIndex);
            }}
            onPaste={(event) => {
              event.preventDefault();
              applyOtpText(pastedText(event), index);
            }}
            onDrop={(event) => {
              event.preventDefault();
              applyOtpText(droppedText(event), index);
            }}
          />
        ))}
      </div>
      <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}
