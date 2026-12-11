"use client";

import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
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
  MAX_INT8,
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

const MAX_PERCENTAGE_BPS = 10_000n;

export interface CopCurrencyInputProps extends SmartFieldProps {
  readonly minCents?: bigint | undefined;
  readonly minCentsMessage?: string | undefined;
}

interface PercentageBpsInputProps extends SmartFieldProps {
  readonly minBps?: bigint | undefined;
  readonly minBpsMessage?: string | undefined;
  readonly maxBps?: bigint | undefined;
  readonly maxBpsMessage?: string | undefined;
}

export interface DurationInputProps extends SmartFieldProps {
  readonly minMinutes?: number | undefined;
  readonly maxMinutes?: number | undefined;
}

export interface StrictIntegerInputProps extends Omit<SmartFieldProps, "name"> {
  readonly name?: string | undefined;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly allowNegative?: boolean | undefined;
  readonly suffix?: string | undefined;
}

function useFormReset(
  inputReference: RefObject<HTMLInputElement | null>,
  onReset: () => void,
): void {
  const onResetReference = useRef(onReset);
  useEffect(() => {
    onResetReference.current = onReset;
  }, [onReset]);
  useEffect(() => {
    const form = inputReference.current?.form;
    if (!form) return;
    const handleReset = () => {
      onResetReference.current();
    };
    form.addEventListener("reset", handleReset);
    return () => form.removeEventListener("reset", handleReset);
  }, [inputReference]);
}

function formatBoundedCopCents(cents: bigint): string {
  if (cents >= 0n && cents <= MAX_INT8) return formatCopCurrency(cents);
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-$ " : "$ "}${whole}${fraction === "00" ? "" : `,${fraction}`}`;
}

function formatBoundedPercentageBps(bps: bigint): string {
  if (bps >= 0n && bps <= MAX_PERCENTAGE_BPS) return formatPercentageBps(bps);
  const negative = bps < 0n;
  const absolute = negative ? -bps : bps;
  const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = (absolute % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `,${fraction}` : ""} %`;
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

function isEditingGroupedCop(previous: string, next: string): boolean {
  if (!hasValidCopGrouping(previous)) return false;
  if (Math.abs(previous.length - next.length) !== 1) return false;
  const [shorter, longer] = previous.length < next.length ? [previous, next] : [next, previous];
  let mismatches = 0;
  for (
    let shortIndex = 0, longIndex = 0;
    shortIndex < shorter.length && longIndex < longer.length;
    longIndex += 1
  ) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1;
    } else {
      mismatches += 1;
      if (mismatches > 1) return false;
    }
  }
  return true;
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

  function evaluateMinCentsError(
    parsed: ReturnType<typeof parseCopCurrency>,
    hasDefaultError: boolean,
  ): string | undefined {
    if (
      hasDefaultError ||
      minCents === undefined ||
      !parsed.ok ||
      parsed.cents === null ||
      parsed.cents >= minCents
    ) {
      return undefined;
    }
    return (
      minCentsMessage ??
      (minCents === 1n
        ? "El valor debe ser mayor que $ 0."
        : `El valor mínimo permitido es ${formatBoundedCopCents(minCents)}.`)
    );
  }

  function serializedCopFor(
    parsed: ReturnType<typeof parseCopCurrency>,
    hasDefaultError = false,
  ): string {
    if (hasDefaultError || !parsed.ok || evaluateMinCentsError(parsed, hasDefaultError)) {
      return "";
    }
    return parsed.serializedValue;
  }

  const minCentsError = evaluateMinCentsError(result, Boolean(defaultError));
  const localError = defaultError ?? (result.ok ? minCentsError : result.error);
  const visibleLocalError = value.trim() || touched || defaultError ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  const serializedValue = serializedCopFor(result, Boolean(defaultError));
  useNativeValidity(inputReference, combinedError(externalError, localError));

  useFormReset(inputReference, () => {
    const reset = copInitialState(defaultValue);
    setValue(reset.value);
    setDefaultError(reset.defaultError);
    setTouched(false);
    const parsedReset = parseCopCurrency(reset.value, parseOptions);
    onValueChange?.(serializedCopFor(parsedReset, Boolean(reset.defaultError)));
  });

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
    onValueChange?.(serializedCopFor(parseCopCurrency(nextValue, parseOptions)));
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
            const rawNext = isEditingGroupedCop(value, event.target.value)
              ? stripWholeDots(event.target.value)
              : event.target.value;
            const nextValue = sanitizeCopCurrencyInput(rawNext);
            setValue(nextValue);
            setDefaultError(undefined);
            onValueChange?.(serializedCopFor(parseCopCurrency(nextValue, parseOptions)));
          }}
          onBlur={() => {
            setTouched(true);
            if (defaultError) return;
            if (result.ok && result.cents !== null) {
              setValue(formatCopCurrency(result.cents, false));
            }
            onValueChange?.(serializedCopFor(result));
          }}
        />
      </div>
      <SerializedHiddenInput name={name} value={serializedValue} disabled={disabled} />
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
  minBps,
  minBpsMessage,
  maxBps,
  maxBpsMessage,
  onValueChange,
}: PercentageBpsInputProps) {
  const isRequired = requiredState(optional, required);
  const parseOptions = { optional: !isRequired };
  const [initial] = useState(() => percentageInitialState(defaultValue));
  const [value, setValue] = useState(initial.value);
  const [defaultError, setDefaultError] = useState(initial.defaultError);
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parsePercentageBps(value, parseOptions);

  function evaluateBpsBoundsError(
    parsed: ReturnType<typeof parsePercentageBps>,
    hasDefaultError: boolean,
  ): string | undefined {
    if (hasDefaultError || !parsed.ok || parsed.bps === null) {
      return undefined;
    }
    if (minBps !== undefined && parsed.bps < minBps) {
      return (
        minBpsMessage ??
        (minBps === 1n
          ? "El porcentaje debe ser mayor que 0 %."
          : `El porcentaje mínimo permitido es ${formatBoundedPercentageBps(minBps)}.`)
      );
    }
    if (maxBps !== undefined && parsed.bps > maxBps) {
      return (
        maxBpsMessage ?? `El porcentaje máximo permitido es ${formatBoundedPercentageBps(maxBps)}.`
      );
    }
    return undefined;
  }

  function serializedPercentageFor(
    parsed: ReturnType<typeof parsePercentageBps>,
    hasDefaultError = false,
  ): string {
    if (hasDefaultError || !parsed.ok || evaluateBpsBoundsError(parsed, hasDefaultError)) {
      return "";
    }
    return parsed.serializedValue;
  }

  const boundsError = evaluateBpsBoundsError(result, Boolean(defaultError));
  const localError = defaultError ?? (result.ok ? boundsError : result.error);
  const visibleLocalError = value.trim() || touched || defaultError ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error);
  const serializedValue = serializedPercentageFor(result, Boolean(defaultError));
  useNativeValidity(inputReference, combinedError(externalError, localError));

  useFormReset(inputReference, () => {
    const reset = percentageInitialState(defaultValue);
    setValue(reset.value);
    setDefaultError(reset.defaultError);
    setTouched(false);
    const parsedReset = parsePercentageBps(reset.value, parseOptions);
    onValueChange?.(serializedPercentageFor(parsedReset, Boolean(reset.defaultError)));
  });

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
    onValueChange?.(serializedPercentageFor(parsePercentageBps(nextValue, parseOptions)));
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
            onValueChange?.(serializedPercentageFor(parsePercentageBps(nextValue, parseOptions)));
          }}
          onBlur={() => {
            setTouched(true);
            if (defaultError) return;
            if (result.ok && result.bps !== null) {
              setValue(formatPercentageBps(result.bps, false));
            }
            onValueChange?.(serializedPercentageFor(result));
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground"
        >
          %
        </span>
      </div>
      <SerializedHiddenInput name={name} value={serializedValue} disabled={disabled} />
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
          onBlur={(event) => {
            setTouched(true);
            const liveQuantity = sanitizeStrictIntegerInput(event.currentTarget.value);
            if (!isRequired && !liveQuantity.trim()) {
              setQuantity("");
              setConversionError(undefined);
              onValueChange?.("");
              return;
            }
            const liveResult = parseDuration(liveQuantity, unit, parseOptions);
            if (liveResult.ok && liveResult.minutes !== null) {
              setQuantity(durationQuantityInUnit(liveResult.minutes, unit) ?? liveQuantity);
            } else {
              setQuantity(liveQuantity);
            }
            if (!conversionError) onValueChange?.(liveResult.serializedValue);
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
  const initialIntegerValue = () => {
    const raw = defaultValue?.trim() ?? "";
    if (!raw) return "";
    const parsed = parseStrictInteger(raw, { ...parseOptions, optional: true });
    return parsed.ok ? parsed.serializedValue : raw;
  };
  const [value, setValue] = useState(initialIntegerValue);
  const [touched, setTouched] = useState(false);
  const inputReference = useRef<HTMLInputElement>(null);
  const result = parseStrictInteger(value, parseOptions);
  const localError = result.ok ? undefined : result.error;
  const incompleteNegative = allowNegative && value.trim() === "-" && !touched;
  const visibleLocalError =
    !incompleteNegative && (value.trim() || touched) ? localError : undefined;
  const error = combinedError(externalError, visibleLocalError);
  const suffixId = suffix ? `${id}-suffix` : undefined;
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), error, undefined, [
    suffixId,
  ]);
  const serializedValue = result.ok ? result.serializedValue : "";
  useNativeValidity(inputReference, combinedError(externalError, localError));

  useFormReset(inputReference, () => {
    const resetValue = initialIntegerValue();
    setValue(resetValue);
    setTouched(false);
    const parsedReset = parseStrictInteger(resetValue, parseOptions);
    onValueChange?.(parsedReset.ok ? parsedReset.serializedValue : "");
  });

  const allowedFragment = allowNegative ? /^-?\d*$/ : /^\d+$/;
  const candidateDraftPattern = allowNegative ? /^-?\d*$/ : /^\d*$/;

  function applyInsertedText(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !allowedFragment.test(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed);
    const candidatePattern = allowNegative ? /^-?\d+$/ : /^\d+$/;
    if (!candidatePattern.test(candidate)) return;
    const upperBound = max ?? Number.MAX_SAFE_INTEGER;
    const lowerBound = min ?? (allowNegative ? Number.MIN_SAFE_INTEGER : 0);
    if (
      !isStrictIntegerPasteValid(candidate, {
        allowNegative,
        min: lowerBound,
        max: upperBound,
      })
    ) {
      return;
    }
    const parsedCandidate = parseStrictInteger(candidate, parseOptions);
    const normalizedCandidate = parsedCandidate.ok ? parsedCandidate.serializedValue : candidate;
    setValue(normalizedCandidate);
    onValueChange?.(parsedCandidate.ok ? parsedCandidate.serializedValue : "");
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
          value={value}
          type="text"
          inputMode={allowNegative ? "text" : "numeric"}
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
          onKeyDown={(event) => {
            rejectInvalidKey(event, allowNegative ? /^[0-9-]$/ : /^[0-9]$/);
            if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
            const candidate = valueWithInsertedText(event.currentTarget, event.key);
            if (!candidateDraftPattern.test(candidate)) {
              event.preventDefault();
            }
          }}
          onBeforeInput={(event) => {
            const data = beforeInputData(event);
            if (!data) return;
            if (!(allowNegative ? /^[0-9-]+$/ : /^[0-9]+$/).test(data)) {
              event.preventDefault();
              return;
            }
            const candidate = valueWithInsertedText(event.currentTarget, data);
            if (!candidateDraftPattern.test(candidate)) {
              event.preventDefault();
            }
          }}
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
            const parsed = parseStrictInteger(sanitized, parseOptions);
            onValueChange?.(parsed.ok ? parsed.serializedValue : "");
          }}
          onBlur={(event) => {
            setTouched(true);
            const liveValue = sanitizeStrictIntegerInput(event.currentTarget.value, allowNegative);
            const normalized = normalizeStrictIntegerInput(liveValue, parseOptions);
            setValue(normalized);
            const parsed = parseStrictInteger(normalized, parseOptions);
            onValueChange?.(parsed.ok ? parsed.serializedValue : "");
          }}
        />
        {suffix ? (
          <span id={suffixId} className="shrink-0 text-sm text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </div>
      {name ? (
        <SerializedHiddenInput name={name} value={serializedValue} disabled={disabled} />
      ) : null}
    </FieldShell>
  );
}
