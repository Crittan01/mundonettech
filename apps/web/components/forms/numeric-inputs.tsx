"use client";

import {
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

import { FieldShell, fieldDescribedBy } from "./field-shell";
import {
  droppedText,
  isEditingKey,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "./input-guards";
import {
  DEFAULT_DURATION_MAX_MINUTES,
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

export interface CopCurrencyInputProps extends SmartFieldProps {
  readonly minCents?: bigint | undefined;
  readonly minCentsMessage?: string | undefined;
}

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

function isDurationUnit(value: string): value is DurationUnit {
  return value === "minutes" || value === "hours" || value === "days";
}

function hasValidCopGrouping(value: string): boolean {
  const commaIndex = value.indexOf(",");
  const whole = (commaIndex === -1 ? value : value.slice(0, commaIndex)).trim();
  return /^\d{1,3}(?:\.\d{3})+$/.test(whole);
}

function stripWholeDots(value: string): string {
  const commaIndex = value.indexOf(",");
  if (commaIndex === -1) return value.replace(/\./g, "");
  return `${value.slice(0, commaIndex).replace(/\./g, "")}${value.slice(commaIndex)}`;
}

function valueWithInsertedUnformattedCop(input: HTMLInputElement, text: string): string {
  const raw = input.value;
  const start = input.selectionStart ?? raw.length;
  const end = input.selectionEnd ?? start;
  const candidate = `${raw.slice(0, start)}${text}${raw.slice(end)}`;
  return hasValidCopGrouping(raw) ? stripWholeDots(candidate) : candidate;
}

function beforeInputData(event: FormEvent<HTMLInputElement>): string | null {
  const native = event.nativeEvent;
  if ("data" in native && typeof native.data === "string") return native.data;
  return null;
}

function rejectInvalidCompleteKey(
  event: KeyboardEvent<HTMLInputElement>,
  allowed: RegExp,
  parse: NumericParser,
  buildCandidate: (input: HTMLInputElement, text: string) => string = valueWithInsertedText,
): void {
  rejectInvalidKey(event, allowed);
  if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
  if (!parse(buildCandidate(event.currentTarget, event.key)).ok) {
    event.preventDefault();
  }
}

function rejectInvalidBeforeInput(
  event: FormEvent<HTMLInputElement>,
  allowedText: RegExp,
  parse?: NumericParser,
  buildCandidate: (input: HTMLInputElement, text: string) => string = valueWithInsertedText,
): void {
  const data = beforeInputData(event);
  if (!data) return;
  if (!allowedText.test(data)) {
    event.preventDefault();
    return;
  }
  if (parse && !parse(buildCandidate(event.currentTarget, data)).ok) {
    event.preventDefault();
  }
}

function isValidTimeCandidate(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^[0-9:]+$/.test(trimmed)) return false;
  if (/^(?:\d{1,2}|\d{1,2}:|\d{1,2}:\d)$/.test(trimmed)) return true;
  return parseTimeOfDayMinutes(normalizeTimeOfDayInput(trimmed), { optional: true }).ok;
}

function isIncompleteTimePrefix(value: string): boolean {
  return /^(?:\d{1,2}|\d{1,2}:|\d{1,2}:\d)$/.test(value.trim());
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

function copInitialState(defaultValue: string | null | undefined): InitialFieldState {
  const raw = defaultValue?.trim() ?? "";
  if (!raw) return { value: "", defaultError: undefined };
  const parsed = parseCopCurrencyDefaultValue(raw, { optional: true });
  return {
    value: parsed.ok && parsed.cents !== null ? formatCopCurrency(parsed.cents, false) : raw,
    defaultError: parsed.ok ? undefined : parsed.error,
  };
}

function percentageInitialState(defaultValue: string | null | undefined): InitialFieldState {
  const raw = defaultValue?.trim() ?? "";
  if (!raw) return { value: "", defaultError: undefined };
  const parsed = parsePercentageBpsDefaultValue(raw, { optional: true });
  return {
    value: parsed.ok && parsed.bps !== null ? formatPercentageBps(parsed.bps, false) : raw,
    defaultError: parsed.ok ? undefined : parsed.error,
  };
}

function timeInitialState(defaultValue: string | null | undefined): InitialFieldState {
  const raw = defaultValue?.trim() ?? "";
  if (!raw) return { value: "", defaultError: undefined };
  const parsed = parseTimeOfDayDefaultValue(raw, { optional: true });
  return {
    value: parsed.ok && parsed.minutes !== null ? formatTimeOfDayMinutes(parsed.minutes) : raw,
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
  minCents,
  minCentsMessage,
  onValueChange,
}: CopCurrencyInputProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired };
  const [initial] = useState(() => copInitialState(defaultValue));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseCopCurrency(value, parseOptions);
  const minCentsError =
    !defaultError &&
    minCents !== undefined &&
    result.ok &&
    result.cents !== null &&
    result.cents < minCents
      ? (minCentsMessage ??
        (minCents === 1n
          ? "El valor debe ser mayor que $ 0."
          : `El valor mínimo permitido es ${formatCopCurrency(minCents)}.`))
      : undefined;
  const localError = defaultError ?? (result.ok ? minCentsError : result.error);
  const visibleLocalError = value.trim() || touched || defaultError ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, localError);

  const parseForInsertion: NumericParser = (candidate) =>
    parseCopCurrency(candidate, { optional: true });

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !isCopCurrencyPasteValid(trimmed)) return;
    const candidate = valueWithInsertedUnformattedCop(input, trimmed);
    if (!parseForInsertion(candidate).ok) return;
    const nextValue = sanitizeCopCurrencyInput(candidate);
    setValue(nextValue);
    setDefaultError(undefined);
    onValueChange?.(parseCopCurrency(nextValue, parseOptions).serializedValue);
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
          onInvalid={() => setTouched(true)}
          onKeyDown={(event) =>
            rejectInvalidCompleteKey(
              event,
              /^[0-9,]$/,
              parseForInsertion,
              valueWithInsertedUnformattedCop,
            )
          }
          onBeforeInput={(event) =>
            rejectInvalidBeforeInput(
              event,
              /^[0-9,]+$/,
              parseForInsertion,
              valueWithInsertedUnformattedCop,
            )
          }
          onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, pastedText(event));
          }}
          onDrop={(event: DragEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, droppedText(event));
          }}
          onChange={(event) => {
            const rawNext = hasValidCopGrouping(value)
              ? stripWholeDots(event.target.value)
              : event.target.value;
            const nextValue = sanitizeCopCurrencyInput(rawNext);
            setValue(nextValue);
            setDefaultError(undefined);
            onValueChange?.(parseCopCurrency(nextValue, parseOptions).serializedValue);
          }}
          onBlur={() => {
            setTouched(true);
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
        value={defaultError || minCentsError ? "" : result.serializedValue}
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
  const [initial] = useState(() => percentageInitialState(defaultValue));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parsePercentageBps(value, parseOptions);
  const localError = defaultError ?? (result.ok ? undefined : result.error);
  const visibleLocalError = value.trim() || touched || defaultError ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, localError);

  const parseForInsertion: NumericParser = (candidate) =>
    parsePercentageBps(candidate, { optional: true });

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !isPercentagePasteValid(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed);
    if (!parseForInsertion(candidate).ok) return;
    const nextValue = sanitizePercentageInput(candidate);
    setValue(nextValue);
    setDefaultError(undefined);
    onValueChange?.(parsePercentageBps(nextValue, parseOptions).serializedValue);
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
          onInvalid={() => setTouched(true)}
          onKeyDown={(event) => rejectInvalidCompleteKey(event, /^[0-9,]$/, parseForInsertion)}
          onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9,]+$/, parseForInsertion)}
          onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, pastedText(event));
          }}
          onDrop={(event: DragEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, droppedText(event));
          }}
          onChange={(event) => {
            const nextValue = sanitizePercentageInput(event.target.value);
            setValue(nextValue);
            setDefaultError(undefined);
            onValueChange?.(parsePercentageBps(nextValue, parseOptions).serializedValue);
          }}
          onBlur={() => {
            setTouched(true);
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
  const [initial] = useState(() => timeInitialState(defaultValue));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseTimeOfDayMinutes(value, parseOptions);
  const localError = defaultError ?? (result.ok ? undefined : result.error);
  const visibleLocalError =
    defaultError || touched || (value.trim() && !isIncompleteTimePrefix(value))
      ? localError
      : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  useNativeValidity(inputReference, localError);

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !/^[0-9:]+$/.test(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed);
    if (!isValidTimeCandidate(candidate)) return;
    const normalized =
      parseTimeOfDayMinutes(normalizeTimeOfDayInput(candidate), { optional: true }).ok &&
      candidate.length >= 3
        ? normalizeTimeOfDayInput(candidate)
        : sanitizeTimeOfDayInput(candidate).slice(0, 5);
    setValue(normalized);
    setDefaultError(undefined);
    onValueChange?.(parseTimeOfDayMinutes(normalized, parseOptions).serializedValue);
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
        onInvalid={() => setTouched(true)}
        onKeyDown={(event) => rejectInvalidKey(event, /^[0-9:]$/)}
        onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9:]+$/)}
        onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
          event.preventDefault();
          applyInsertedText(event.currentTarget, pastedText(event));
        }}
        onDrop={(event: DragEvent<HTMLInputElement>) => {
          event.preventDefault();
          applyInsertedText(event.currentTarget, droppedText(event));
        }}
        onChange={(event) => {
          const nextValue = sanitizeTimeOfDayInput(event.target.value);
          setValue(nextValue);
          setDefaultError(undefined);
          onValueChange?.(parseTimeOfDayMinutes(nextValue, parseOptions).serializedValue);
        }}
        onBlur={() => {
          setTouched(true);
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
  const [initial] = useState<{ readonly quantity: string; readonly unit: DurationUnit }>(() => {
    const raw = defaultValue?.trim() ?? "";
    if (!raw) return { quantity: "", unit: "minutes" };
    const parsed = parseDurationDefaultValue(raw, { optional: true, minMinutes, maxMinutes });
    if (parsed.ok && parsed.minutes !== null) {
      const unit = durationUnitForMinutes(parsed.minutes);
      return { quantity: durationQuantityInUnit(parsed.minutes, unit) ?? "", unit };
    }
    return { quantity: raw, unit: "minutes" };
  });
  const [quantity, setQuantity] = useState(initial.quantity);
  const [unit, setUnit] = useState<DurationUnit>(initial.unit);
  const [conversionError, setConversionError] = useState<string>();
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseDuration(quantity, unit, parseOptions);
  const localError = conversionError ?? (result.ok ? undefined : result.error);
  const visibleLocalError = quantity.trim() || touched || conversionError ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const validMessage =
    result.ok && result.minutes !== null && !conversionError ? result.preview : undefined;
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error, validMessage);
  const serializedValue = conversionError ? "" : result.serializedValue;
  useNativeValidity(inputReference, localError);

  const upperMaxMinutes = maxMinutes ?? DEFAULT_DURATION_MAX_MINUTES;

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!/^\d+$/.test(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed);
    if (!/^\d+$/.test(candidate)) return;
    const candidateCheck = parseDuration(candidate, unit, {
      optional: true,
      minMinutes: 0,
      maxMinutes: upperMaxMinutes,
    });
    if (!candidateCheck.ok) return;
    const nextQuantity = sanitizeStrictIntegerInput(candidate);
    setQuantity(nextQuantity);
    setConversionError(undefined);
    onValueChange?.(parseDuration(nextQuantity, unit, parseOptions).serializedValue);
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
      validMessage={validMessage}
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
          onInvalid={() => setTouched(true)}
          onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
          onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9]+$/)}
          onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, pastedText(event));
          }}
          onDrop={(event: DragEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, droppedText(event));
          }}
          onChange={(event) => {
            const nextQuantity = sanitizeStrictIntegerInput(event.target.value);
            setQuantity(nextQuantity);
            setConversionError(undefined);
            onValueChange?.(parseDuration(nextQuantity, unit, parseOptions).serializedValue);
          }}
          onBlur={() => {
            setTouched(true);
            if (!isRequired && !quantity.trim()) {
              setConversionError(undefined);
              onValueChange?.("");
              return;
            }
            if (result.ok && result.minutes !== null) {
              setQuantity(durationQuantityInUnit(result.minutes, unit) ?? quantity);
            }
            if (!conversionError) onValueChange?.(result.serializedValue);
          }}
        />
        <Select
          id={`${id}-unit`}
          aria-label={`Unidad de duración para ${label}`}
          value={unit}
          required={isRequired}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            const rawUnit = event.target.value;
            if (!isDurationUnit(rawUnit)) return;
            const nextUnit = rawUnit;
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
    const raw = defaultValue?.trim() ?? "";
    if (!raw) return "";
    const parsed = parseStrictInteger(raw, { ...parseOptions, optional: true });
    return parsed.ok ? parsed.serializedValue : raw;
  });
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseStrictInteger(value, parseOptions);
  const localError = result.ok ? undefined : result.error;
  const visibleLocalError = value.trim() || touched ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const suffixId = suffix ? `${id}-suffix` : undefined;
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error, undefined, [
    suffixId,
  ]);
  useNativeValidity(inputReference, localError);

  const allowedFragment = allowNegative ? /^-?\d*$/ : /^\d+$/;

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !allowedFragment.test(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed);
    const candidatePattern = allowNegative ? /^-?\d+$/ : /^\d+$/;
    if (!candidatePattern.test(candidate)) return;
    const upperBound = max ?? Number.MAX_SAFE_INTEGER;
    const lowerBound = allowNegative ? (min ?? Number.MIN_SAFE_INTEGER) : 0;
    if (
      !isStrictIntegerPasteValid(candidate, {
        allowNegative,
        min: Math.min(0, lowerBound),
        max: upperBound,
      })
    ) {
      return;
    }
    setValue(candidate);
    onValueChange?.(parseStrictInteger(candidate, parseOptions).serializedValue);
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
          onInvalid={() => setTouched(true)}
          onKeyDown={(event) => rejectInvalidKey(event, allowNegative ? /^[0-9-]$/ : /^[0-9]$/)}
          onBeforeInput={(event) =>
            rejectInvalidBeforeInput(event, allowNegative ? /^[0-9-]+$/ : /^[0-9]+$/)
          }
          onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, pastedText(event));
          }}
          onDrop={(event: DragEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedText(event.currentTarget, droppedText(event));
          }}
          onChange={(event) => {
            const sanitized = sanitizeStrictIntegerInput(event.target.value, allowNegative);
            setValue(sanitized);
            onValueChange?.(parseStrictInteger(sanitized, parseOptions).serializedValue);
          }}
          onBlur={() => {
            setTouched(true);
            const normalized = normalizeStrictIntegerInput(value, parseOptions);
            setValue(normalized);
            onValueChange?.(parseStrictInteger(normalized, parseOptions).serializedValue);
          }}
        />
        {suffix ? (
          <span id={suffixId} className="shrink-0 text-sm text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </div>
    </FieldShell>
  );
}
