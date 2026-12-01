"use client";

import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

import { FieldShell, fieldDescribedBy } from "./field-shell";
import { isEditingKey, pastedText, rejectInvalidKey } from "./input-guards";
import {
  durationQuantityInUnit,
  durationUnitForMinutes,
  formatCopCurrency,
  formatPercentageBps,
  formatTimeOfDayMinutes,
  isCopCurrencyPasteValid,
  isPercentagePasteValid,
  isStrictIntegerPasteValid,
  normalizeStrictIntegerInput,
  normalizeTimeOfDayInput,
  parseCopCurrency,
  parseCopCurrencyDefaultValue,
  parseDuration,
  parseDurationDefaultValue,
  parsePercentageBps,
  parsePercentageBpsDefaultValue,
  parseStrictInteger,
  parseTimeOfDayDefaultValue,
  parseTimeOfDayMinutes,
  sanitizeCopCurrencyInput,
  sanitizePercentageInput,
  sanitizeStrictIntegerInput,
  sanitizeTimeOfDayInput,
  type DurationUnit,
  type NumericParseFailure,
  type NumericParseSuccess,
} from "./numeric-utils";
import type { SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

export interface DurationInputProps extends SmartFieldProps {
  readonly minMinutes?: number | undefined;
  readonly maxMinutes?: number | undefined;
}

export interface StrictIntegerInputProps extends SmartFieldProps {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly allowNegative?: boolean | undefined;
  readonly suffix?: string | undefined;
}

type NumericParser = (value: string) => NumericParseSuccess | NumericParseFailure;

interface InitialFieldState {
  readonly value: string;
  readonly defaultError: string | undefined;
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

function rejectInvalidCompleteKey(
  event: KeyboardEvent<HTMLInputElement>,
  allowed: RegExp,
  parse: NumericParser,
): void {
  rejectInvalidKey(event, allowed);
  if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
  if (!parse(valueWithInsertedText(event.currentTarget, event.key)).ok) {
    event.preventDefault();
  }
}

function rejectInvalidCompletePaste(
  event: ClipboardEvent<HTMLInputElement>,
  isPastedTextValid: (value: string) => boolean,
  parse: NumericParser,
): void {
  const text = pastedText(event);
  if (!isPastedTextValid(text) || !parse(valueWithInsertedText(event.currentTarget, text)).ok) {
    event.preventDefault();
  }
}

function SerializedHiddenInput({
  name,
  value,
  disabled,
}: {
  readonly name: string;
  readonly value: string;
  readonly disabled: boolean;
}) {
  return <input type="hidden" name={name} value={value} disabled={disabled} readOnly />;
}

function copInitialState(
  defaultValue: string | null | undefined,
  optional: boolean,
): InitialFieldState {
  const parsed = parseCopCurrencyDefaultValue(defaultValue, { optional });
  return {
    value:
      parsed.ok && parsed.cents !== null
        ? formatCopCurrency(parsed.cents, false)
        : parsed.ok
          ? ""
          : (defaultValue ?? ""),
    defaultError: parsed.ok ? undefined : parsed.error,
  };
}

function percentageInitialState(
  defaultValue: string | null | undefined,
  optional: boolean,
): InitialFieldState {
  const parsed = parsePercentageBpsDefaultValue(defaultValue, { optional });
  return {
    value:
      parsed.ok && parsed.bps !== null
        ? formatPercentageBps(parsed.bps, false)
        : parsed.ok
          ? ""
          : (defaultValue ?? ""),
    defaultError: parsed.ok ? undefined : parsed.error,
  };
}

function timeInitialState(
  defaultValue: string | null | undefined,
  optional: boolean,
): InitialFieldState {
  const parsed = parseTimeOfDayDefaultValue(defaultValue, { optional });
  return {
    value:
      parsed.ok && parsed.minutes !== null
        ? formatTimeOfDayMinutes(parsed.minutes)
        : parsed.ok
          ? ""
          : (defaultValue ?? ""),
    defaultError: parsed.ok ? undefined : parsed.error,
  };
}

export function CopCurrencyInput({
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
  const [initial] = useState(() => copInitialState(defaultValue, parseOptions.optional));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseCopCurrency(value, parseOptions);
  const localError = defaultError ?? (result.ok ? undefined : result.error);
  const error = combinedError(externalError, localError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, error);

  const parseForInsertion: NumericParser = (candidate) =>
    parseCopCurrency(candidate, { optional: true });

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
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
        >
          $
        </span>
        <Input
          ref={inputReference}
          id={id}
          value={value}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          placeholder="0"
          className="pl-8 tabular-nums"
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onKeyDown={(event) => rejectInvalidCompleteKey(event, /^[0-9,]$/, parseForInsertion)}
          onPaste={(event) =>
            rejectInvalidCompletePaste(event, isCopCurrencyPasteValid, parseForInsertion)
          }
          onChange={(event) => {
            const nextValue = sanitizeCopCurrencyInput(event.target.value);
            setValue(nextValue);
            setDefaultError(undefined);
            onValueChange?.(parseCopCurrency(nextValue, parseOptions).serializedValue);
          }}
          onBlur={() => {
            if (defaultError) return;
            if (result.ok && result.cents !== null) {
              setValue(formatCopCurrency(result.cents, false));
            }
            onValueChange?.(result.serializedValue);
          }}
        />
      </div>
      <SerializedHiddenInput
        name={name}
        value={defaultError ? "" : result.serializedValue}
        disabled={disabled}
      />
    </FieldShell>
  );
}

export function PercentageBpsInput({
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
  const [initial] = useState(() => percentageInitialState(defaultValue, parseOptions.optional));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parsePercentageBps(value, parseOptions);
  const localError = defaultError ?? (result.ok ? undefined : result.error);
  const error = combinedError(externalError, localError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, error);

  const parseForInsertion: NumericParser = (candidate) =>
    parsePercentageBps(candidate, { optional: true });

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
      <div className="relative">
        <Input
          ref={inputReference}
          id={id}
          value={value}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          maxLength={6}
          placeholder="0"
          className="pr-10 tabular-nums"
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onKeyDown={(event) => rejectInvalidCompleteKey(event, /^[0-9,]$/, parseForInsertion)}
          onPaste={(event) =>
            rejectInvalidCompletePaste(event, isPercentagePasteValid, parseForInsertion)
          }
          onChange={(event) => {
            const nextValue = sanitizePercentageInput(event.target.value);
            setValue(nextValue);
            setDefaultError(undefined);
            onValueChange?.(parsePercentageBps(nextValue, parseOptions).serializedValue);
          }}
          onBlur={() => {
            if (defaultError) return;
            if (result.ok && result.bps !== null) {
              setValue(formatPercentageBps(result.bps, false));
            }
            onValueChange?.(result.serializedValue);
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground"
        >
          %
        </span>
      </div>
      <SerializedHiddenInput
        name={name}
        value={defaultError ? "" : result.serializedValue}
        disabled={disabled}
      />
    </FieldShell>
  );
}

export function TimeOfDayMinutesInput({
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
  const [initial] = useState(() => timeInitialState(defaultValue, parseOptions.optional));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseTimeOfDayMinutes(value, parseOptions);
  const localError = defaultError ?? (result.ok ? undefined : result.error);
  const error = combinedError(externalError, localError);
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
        value={value}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        maxLength={5}
        placeholder="HH:MM"
        pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]"
        className="tabular-nums"
        required={isRequired}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onKeyDown={(event) => rejectInvalidKey(event, /^[0-9:]$/)}
        onPaste={(event) => {
          if (!/^[0-9:]+$/.test(pastedText(event))) event.preventDefault();
        }}
        onChange={(event) => {
          const nextValue = sanitizeTimeOfDayInput(event.target.value);
          setValue(nextValue);
          setDefaultError(undefined);
          onValueChange?.(parseTimeOfDayMinutes(nextValue, parseOptions).serializedValue);
        }}
        onBlur={() => {
          if (defaultError) return;
          const normalized = normalizeTimeOfDayInput(value);
          const normalizedResult = parseTimeOfDayMinutes(normalized, parseOptions);
          setValue(normalized);
          onValueChange?.(normalizedResult.serializedValue);
        }}
      />
      <SerializedHiddenInput
        name={name}
        value={defaultError ? "" : result.serializedValue}
        disabled={disabled}
      />
    </FieldShell>
  );
}

export function DurationInput({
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
  minMinutes,
  maxMinutes,
  onValueChange,
}: DurationInputProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired, minMinutes, maxMinutes };
  const [initial] = useState(() => {
    const parsed = parseDurationDefaultValue(defaultValue, parseOptions);
    if (parsed.ok && parsed.minutes !== null) {
      const unit = durationUnitForMinutes(parsed.minutes);
      return { quantity: durationQuantityInUnit(parsed.minutes, unit) ?? "", unit };
    }
    return { quantity: defaultValue ?? "", unit: "minutes" as DurationUnit };
  });
  const [quantity, setQuantity] = useState(initial.quantity);
  const [unit, setUnit] = useState<DurationUnit>(initial.unit);
  const [conversionError, setConversionError] = useState<string>();
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseDuration(quantity, unit, parseOptions);
  const localError = conversionError ?? (result.ok ? undefined : result.error);
  const error = combinedError(externalError, localError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  const serializedValue = conversionError ? "" : result.serializedValue;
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
        result.ok && result.minutes !== null && !conversionError ? result.preview : undefined
      }
    >
      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.65fr)]">
        <Input
          ref={inputReference}
          id={id}
          value={quantity}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={18}
          placeholder="0"
          className="tabular-nums"
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
          onPaste={(event) => {
            const text = pastedText(event);
            const candidate = valueWithInsertedText(event.currentTarget, text);
            if (
              !isStrictIntegerPasteValid(text, { min: 0 }) ||
              !parseDuration(candidate, unit, { ...parseOptions, optional: true }).ok
            ) {
              event.preventDefault();
            }
          }}
          onChange={(event) => {
            const nextQuantity = sanitizeStrictIntegerInput(event.target.value);
            setQuantity(nextQuantity);
            setConversionError(undefined);
            onValueChange?.(parseDuration(nextQuantity, unit, parseOptions).serializedValue);
          }}
          onBlur={() => {
            if (result.ok && result.minutes !== null) {
              setQuantity(durationQuantityInUnit(result.minutes, unit) ?? quantity);
            }
            if (!conversionError) onValueChange?.(result.serializedValue);
          }}
        />
        <Select
          id={`${id}-unit`}
          aria-label="Unidad de duración"
          value={unit}
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            const nextUnit = event.target.value as DurationUnit;
            let nextQuantity = quantity;
            let nextConversionError: string | undefined;
            if (result.ok && result.minutes !== null) {
              const converted = durationQuantityInUnit(result.minutes, nextUnit);
              if (converted === null) {
                const labels: Readonly<Record<DurationUnit, string>> = {
                  minutes: "minutos",
                  hours: "horas",
                  days: "días",
                };
                nextQuantity = "";
                nextConversionError = `La duración actual no equivale a una cantidad entera de ${labels[nextUnit]}. Ingresa la cantidad en la nueva unidad.`;
              } else {
                nextQuantity = converted;
              }
            }
            setUnit(nextUnit);
            setQuantity(nextQuantity);
            setConversionError(nextConversionError);
            onValueChange?.(
              nextConversionError
                ? ""
                : parseDuration(nextQuantity, nextUnit, parseOptions).serializedValue,
            );
          }}
        >
          <option value="minutes">minutos</option>
          <option value="hours">horas</option>
          <option value="days">días</option>
        </Select>
      </div>
      <SerializedHiddenInput name={name} value={serializedValue} disabled={disabled} />
    </FieldShell>
  );
}

export function StrictIntegerInput({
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
  min,
  max,
  allowNegative = false,
  suffix,
  onValueChange,
}: StrictIntegerInputProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired, min, max, allowNegative };
  const [value, setValue] = useState(() => {
    const parsed = parseStrictInteger(defaultValue ?? "", parseOptions);
    return parsed.ok ? parsed.serializedValue : (defaultValue ?? "");
  });
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseStrictInteger(value, parseOptions);
  const error = combinedError(externalError, result.ok ? undefined : result.error);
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
      <div className="flex min-w-0 items-center gap-2">
        <Input
          ref={inputReference}
          id={id}
          name={name}
          value={value}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          placeholder="0"
          pattern={allowNegative ? "-?[0-9]*" : "[0-9]*"}
          className="min-w-0 tabular-nums"
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onKeyDown={(event) => rejectInvalidKey(event, allowNegative ? /^[0-9-]$/ : /^[0-9]$/)}
          onPaste={(event) =>
            rejectInvalidCompletePaste(
              event,
              (text) => isStrictIntegerPasteValid(text, parseOptions),
              (candidate) => parseStrictInteger(candidate, { ...parseOptions, optional: true }),
            )
          }
          onChange={(event) => {
            const sanitized = sanitizeStrictIntegerInput(event.target.value, allowNegative);
            const nextValue = normalizeStrictIntegerInput(sanitized, parseOptions);
            setValue(nextValue);
            onValueChange?.(parseStrictInteger(nextValue, parseOptions).serializedValue);
          }}
          onBlur={() => {
            if (result.ok) setValue(result.serializedValue);
            onValueChange?.(result.serializedValue);
          }}
        />
        {suffix ? (
          <span aria-hidden="true" className="shrink-0 text-sm text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </div>
    </FieldShell>
  );
}
