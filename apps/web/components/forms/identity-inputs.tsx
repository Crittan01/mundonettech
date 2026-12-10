"use client";

import {
  detectEmailTypo,
  normalizePersonName,
  suggestEmailDomains,
  validatePersonName,
} from "@mundonettech/core";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";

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
  calculateNitVerificationDigit,
  colombianDocumentTypes,
  completeNitWithVerificationDigit,
  formatColombianPhoneInput,
  normalizeDocumentNumber,
  normalizeEmail,
  normalizeNit,
  normalizeNitEditingValue,
  normalizeSocialUrl,
  normalizeTitleCase,
  serializeColombianPhone,
  validateColombianPhone,
  validateDocumentNumber,
  validateEmail,
  validateNit,
  validateSocialUrl,
  type ColombianDocumentType,
  type SocialPlatform,
} from "./identity-utils";
import type { SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

const documentTypeLabels: Readonly<Record<ColombianDocumentType, string>> = {
  CC: "CC — Cédula",
  NIT: "NIT",
  CE: "CE — Extranjería",
  TI: "TI — Tarjeta de identidad",
  PP: "PP — Pasaporte",
};

function isColombianDocumentType(value: string): value is ColombianDocumentType {
  return (colombianDocumentTypes as readonly string[]).includes(value);
}

function isRequiredField(optional: boolean | undefined, required: boolean | undefined): boolean {
  return required ?? !optional;
}

function rejectInvalidBeforeInput(event: FormEvent<HTMLInputElement>, allowedText: RegExp): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (data && !allowedText.test(data)) event.preventDefault();
}

function nitValidMessage(value: string): string | undefined {
  const normalized = normalizeNit(value);
  if (!normalized || validateNit(normalized, false)) return undefined;
  const match = normalized.match(/^(\d{6,10})-(\d)$/);
  const expectedDigit = match?.[1] ? calculateNitVerificationDigit(match[1]) : null;
  return expectedDigit ? `NIT válido. Dígito de verificación: ${expectedDigit}.` : undefined;
}

function nitValidationValue(value: string): string {
  const normalized = normalizeNitEditingValue(value);
  return normalized && !normalized.includes("-") ? `${normalized}-` : normalized;
}

function handleNitKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
  rejectInvalidKey(event, /^[0-9-]$/);
  if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
  const candidate = valueWithInsertedText(event.currentTarget, event.key);
  if ((candidate.match(/-/g)?.length ?? 0) > 1) {
    event.preventDefault();
    return;
  }
  const hyphenIndex = candidate.indexOf("-");
  if (hyphenIndex >= 0) {
    const base = candidate.slice(0, hyphenIndex);
    const dv = candidate.slice(hyphenIndex + 1);
    if (base.length > 10 || dv.length > 1) {
      event.preventDefault();
    }
  } else if (candidate.length > 11) {
    event.preventDefault();
  }
}

function handleNitBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (!data) return;
  if (!/^[0-9-]+$/.test(data)) {
    event.preventDefault();
    return;
  }
  const candidate = valueWithInsertedText(event.currentTarget, data);
  if ((candidate.match(/-/g)?.length ?? 0) > 1) {
    event.preventDefault();
    return;
  }
  const hyphenIndex = candidate.indexOf("-");
  if (hyphenIndex >= 0) {
    const base = candidate.slice(0, hyphenIndex);
    const dv = candidate.slice(hyphenIndex + 1);
    if (base.length > 10 || dv.length > 1) {
      event.preventDefault();
    }
  } else if (candidate.length > 11) {
    event.preventDefault();
  }
}

export function ColombianNitInput({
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
  error,
  onValueChange,
}: SmartFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => normalizeNit(defaultValue ?? ""));
  const [touched, setTouched] = useState(false);
  const isRequired = isRequiredField(optional, required);
  const normalizedValue = normalizeNitEditingValue(value);
  const validationValue = nitValidationValue(normalizedValue);
  const validationError = validateNit(validationValue, isRequired);
  const combinedError = error ?? (normalizedValue || touched ? validationError : undefined);
  const validMessage = nitValidMessage(validationValue);
  const describedBy = fieldDescribedBy(
    id,
    Boolean(description || impact),
    combinedError,
    validMessage,
  );
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string, pasted = false) {
    const normalized = pasted ? normalizeNit(nextValue) : normalizeNitEditingValue(nextValue);
    setValue(normalized);
    onValueChange?.(normalized);
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
      validMessage={validMessage}
    >
      <Input
        ref={inputRef}
        id={id}
        type="text"
        value={normalizedValue}
        onChange={(event) => updateValue(event.target.value)}
        onPaste={(event) => {
          event.preventDefault();
          const text = pastedText(event);
          if (!/\d/.test(text)) return;
          updateValue(text, true);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const text = droppedText(event);
          if (!/\d/.test(text)) return;
          updateValue(text, true);
        }}
        onBlur={() => {
          setTouched(true);
          updateValue(completeNitWithVerificationDigit(normalizedValue));
        }}
        onInvalid={() => setTouched(true)}
        onKeyDown={handleNitKeyDown}
        onBeforeInput={handleNitBeforeInput}
        required={isRequired}
        disabled={disabled}
        inputMode="text"
        autoComplete="off"
        maxLength={12}
        placeholder="800197268-4"
        aria-invalid={combinedError ? true : undefined}
        aria-describedby={describedBy}
      />
      <input type="hidden" name={name} value={normalizedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}

export interface ColombianDocumentInputProps extends SmartFieldProps {
  readonly typeName: string;
  readonly defaultType?: ColombianDocumentType | "" | undefined;
  readonly types?: readonly ColombianDocumentType[] | undefined;
  readonly allowEmptyType?: boolean | undefined;
  readonly emptyTypeLabel?: string | undefined;
  readonly onTypeChange?: ((type: ColombianDocumentType | "") => void) | undefined;
}

export function ColombianDocumentInput({
  id,
  name,
  typeName,
  defaultType,
  types,
  allowEmptyType = false,
  emptyTypeLabel = "Sin documento",
  onTypeChange,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error,
  onValueChange,
}: ColombianDocumentInputProps) {
  const availableTypes = Array.from(new Set(types?.length ? types : colombianDocumentTypes));
  const fallbackType: ColombianDocumentType | "" = allowEmptyType
    ? ""
    : (availableTypes[0] ?? "CC");
  const initialType: ColombianDocumentType | "" =
    defaultType && isColombianDocumentType(defaultType) && availableTypes.includes(defaultType)
      ? defaultType
      : fallbackType;
  const [selectedType, setSelectedType] = useState<ColombianDocumentType | "">(initialType);
  const currentType: ColombianDocumentType | "" =
    selectedType === ""
      ? allowEmptyType
        ? ""
        : (availableTypes[0] ?? "CC")
      : availableTypes.includes(selectedType)
        ? selectedType
        : fallbackType;
  const [value, setValue] = useState(() =>
    initialType ? normalizeDocumentNumber(initialType, defaultValue ?? "") : "",
  );
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isRequired = isRequiredField(optional, required);
  const normalizedValue = currentType
    ? currentType === "NIT"
      ? normalizeNitEditingValue(value)
      : normalizeDocumentNumber(currentType, value)
    : value
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 30);
  const validationValue =
    currentType === "NIT" ? nitValidationValue(normalizedValue) : normalizedValue;
  const validationError = currentType
    ? validateDocumentNumber(currentType, validationValue, isRequired || allowEmptyType)
    : normalizedValue
      ? "Selecciona el tipo de documento."
      : isRequired
        ? "Selecciona el tipo de documento."
        : undefined;
  const combinedError = error ?? (normalizedValue || touched ? validationError : undefined);
  const validMessage = currentType === "NIT" ? nitValidMessage(validationValue) : undefined;
  const describedBy = fieldDescribedBy(
    id,
    Boolean(description || impact),
    combinedError,
    validMessage,
  );
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string, pasted = false) {
    const normalized = !currentType
      ? nextValue
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, "")
          .slice(0, 30)
      : currentType === "NIT"
        ? pasted
          ? normalizeNit(nextValue)
          : normalizeNitEditingValue(nextValue)
        : normalizeDocumentNumber(currentType, nextValue);
    setValue(normalized);
    onValueChange?.(normalized);
  }

  function applyPastedDocument(rawText: string) {
    if (!currentType) {
      const cleaned = rawText
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 30);
      if (!cleaned) return;
      updateValue(cleaned, true);
      return;
    }
    if (currentType === "NIT" && !/\d/.test(rawText)) return;
    const candidate = normalizeDocumentNumber(currentType, rawText);
    if (!candidate) return;
    updateValue(rawText, true);
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
      validMessage={validMessage}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(9.5rem,0.42fr)_minmax(0,1fr)]">
        <Select
          id={`${id}-type`}
          name={typeName}
          value={currentType}
          onChange={(event) => {
            const nextType = event.target.value;
            if (nextType === "" && allowEmptyType) {
              setSelectedType("");
              setValue("");
              setTouched(false);
              onTypeChange?.("");
              onValueChange?.("");
              return;
            }
            if (!isColombianDocumentType(nextType)) return;
            const preserved =
              nextType === "NIT"
                ? normalizeNitEditingValue(value)
                : normalizeDocumentNumber(nextType, value);
            setSelectedType(nextType);
            setValue(preserved);
            setTouched(false);
            onTypeChange?.(nextType);
            onValueChange?.(preserved);
          }}
          required={isRequired}
          disabled={disabled}
          className="min-w-0 px-2"
          aria-label="Tipo de documento"
          aria-describedby={describedBy}
        >
          {allowEmptyType ? <option value="">{emptyTypeLabel}</option> : null}
          {availableTypes.map((type) => (
            <option key={type} value={type}>
              {documentTypeLabels[type]}
            </option>
          ))}
        </Select>
        <Input
          ref={inputRef}
          id={id}
          type="text"
          value={normalizedValue}
          onChange={(event) => updateValue(event.target.value)}
          onKeyDown={(event) => {
            if (currentType === "NIT") {
              handleNitKeyDown(event);
              return;
            }
            rejectInvalidKey(
              event,
              currentType === "CC" || currentType === "TI" ? /^[0-9]$/ : /^[A-Za-z0-9]$/,
            );
          }}
          onBeforeInput={(event) => {
            if (currentType === "NIT") {
              handleNitBeforeInput(event);
              return;
            }
            rejectInvalidBeforeInput(
              event,
              currentType === "CC" || currentType === "TI" ? /^[0-9]+$/ : /^[A-Za-z0-9]+$/,
            );
          }}
          onPaste={(event) => {
            event.preventDefault();
            applyPastedDocument(pastedText(event));
          }}
          onDrop={(event) => {
            event.preventDefault();
            applyPastedDocument(droppedText(event));
          }}
          onBlur={() => {
            setTouched(true);
            if (currentType === "NIT") {
              updateValue(completeNitWithVerificationDigit(normalizedValue));
            }
          }}
          onInvalid={() => setTouched(true)}
          required={isRequired || (allowEmptyType && currentType !== "")}
          disabled={disabled}
          inputMode={
            currentType === "CC" || currentType === "TI" || currentType === "NIT"
              ? "numeric"
              : "text"
          }
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={
            currentType === "NIT" ? 12 : currentType === "CC" || currentType === "TI" ? 10 : 30
          }
          placeholder={
            !currentType
              ? "Selecciona primero el tipo"
              : currentType === "NIT"
                ? "800197268-4"
                : currentType === "CC" || currentType === "TI"
                  ? "1234567890"
                  : "AB123456"
          }
          className="min-w-0"
          aria-invalid={combinedError ? true : undefined}
          aria-describedby={describedBy}
        />
      </div>
      <input type="hidden" name={name} value={normalizedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}

export function ColombianPhoneInput({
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
  error,
  onValueChange,
}: SmartFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => formatColombianPhoneInput(defaultValue ?? ""));
  const [touched, setTouched] = useState(false);
  const isRequired = isRequiredField(optional, required);
  const validationError = validateColombianPhone(value, isRequired);
  const combinedError = error ?? (value || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  const serializedValue = serializeColombianPhone(value);
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string) {
    const formatted = formatColombianPhoneInput(nextValue);
    setValue(formatted);
    onValueChange?.(serializeColombianPhone(formatted));
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
    >
      <div className="flex min-w-0 items-stretch">
        <span
          className={`inline-flex shrink-0 items-center rounded-l-md border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground ${disabled ? "opacity-50" : ""}`}
        >
          +57
        </span>
        <Input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          onChange={(event) => updateValue(event.target.value)}
          onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
          onBeforeInput={(event) => rejectInvalidBeforeInput(event, /^[0-9+()\s.-]+$/)}
          onPaste={(event) => {
            event.preventDefault();
            const text = pastedText(event);
            if (!/\d/.test(text)) return;
            updateValue(text);
          }}
          onDrop={(event) => {
            event.preventDefault();
            const text = droppedText(event);
            if (!/\d/.test(text)) return;
            updateValue(text);
          }}
          onBlur={() => {
            setTouched(true);
            updateValue(value);
          }}
          onInvalid={() => setTouched(true)}
          required={isRequired}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={16}
          placeholder="314 306 6212"
          className="min-w-0 rounded-l-none"
          aria-invalid={combinedError ? true : undefined}
          aria-describedby={describedBy}
        />
      </div>
      <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}

export function ValidatedEmailInput({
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
  error,
  onValueChange,
}: SmartFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => normalizeEmail(defaultValue ?? ""));
  const [touched, setTouched] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [typoSuggestion, setTypoSuggestion] = useState<string | null>(null);
  const isRequired = isRequiredField(optional, required);
  const validationError = validateEmail(value, isRequired);
  const combinedError = error ?? (value || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  const suggestions = suggestionsOpen ? suggestEmailDomains(value, 5) : [];
  const safeSuggestionIndex =
    activeSuggestionIndex >= 0 && activeSuggestionIndex < suggestions.length
      ? activeSuggestionIndex
      : -1;
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string, showDomainMenu = true) {
    const normalized = normalizeEmail(nextValue);
    setValue(normalized);
    setTypoSuggestion(null);
    setActiveSuggestionIndex(-1);
    setSuggestionsOpen(showDomainMenu && suggestEmailDomains(normalized, 5).length > 0);
    onValueChange?.(normalized);
  }

  function applySuggestion(suggestion: string) {
    setValue(suggestion);
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(-1);
    setTypoSuggestion(null);
    onValueChange?.(suggestion);
    inputRef.current?.focus();
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
    >
      <div className="relative min-w-0">
        <Input
          ref={inputRef}
          id={id}
          name={name}
          type="email"
          value={value}
          onChange={(event) => updateValue(event.target.value, true)}
          onFocus={() => {
            if (suggestEmailDomains(value, 5).length > 0) setSuggestionsOpen(true);
          }}
          onKeyDown={(event) => {
            if (suggestions.length === 0) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setActiveSuggestionIndex((current) =>
                current < 0
                  ? event.key === "ArrowDown"
                    ? 0
                    : suggestions.length - 1
                  : (current + delta + suggestions.length) % suggestions.length,
              );
              return;
            }
            if (event.key === "Enter" && safeSuggestionIndex >= 0) {
              const picked = suggestions[safeSuggestionIndex];
              if (picked) {
                event.preventDefault();
                applySuggestion(picked);
              }
              return;
            }
            if (event.key === "Escape") {
              setSuggestionsOpen(false);
              setActiveSuggestionIndex(-1);
            }
          }}
          onBlur={() => {
            setTouched(true);
            setSuggestionsOpen(false);
            setActiveSuggestionIndex(-1);
            const normalized = normalizeEmail(value);
            setValue(normalized);
            setTypoSuggestion(detectEmailTypo(normalized));
            onValueChange?.(normalized);
          }}
          onInvalid={() => setTouched(true)}
          required={isRequired}
          disabled={disabled}
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={320}
          placeholder="usuario@dominio.com"
          aria-invalid={combinedError ? true : undefined}
          aria-describedby={describedBy}
        />
        {suggestions.length > 0 ? (
          <ul
            role="listbox"
            aria-label="Sugerencias de dominio de correo"
            className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-border/40"
          >
            {suggestions.map((suggestion, index) => (
              <li
                key={suggestion}
                role="option"
                aria-selected={index === safeSuggestionIndex}
                onMouseDown={(event) => {
                  event.preventDefault();
                  applySuggestion(suggestion);
                }}
                onMouseEnter={() => setActiveSuggestionIndex(index)}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm transition-colors ${
                  index === safeSuggestionIndex
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-accent/60"
                }`}
              >
                {suggestion}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {typoSuggestion ? (
        <p role="status" className="mt-1.5 text-xs text-warning-foreground">
          ¿Quisiste decir{" "}
          <button
            type="button"
            onClick={() => applySuggestion(typoSuggestion)}
            className="font-semibold text-primary underline underline-offset-2"
          >
            {typoSuggestion}
          </button>
          ?
        </p>
      ) : null}
    </FieldShell>
  );
}

export interface SocialUrlInputProps extends SmartFieldProps {
  readonly platform: SocialPlatform;
}

export function SocialUrlInput({
  id,
  name,
  platform,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error,
  onValueChange,
}: SocialUrlInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);
  const isRequired = isRequiredField(optional, required);
  const validationError = validateSocialUrl(platform, value, isRequired);
  const combinedError = error ?? (value.trim() || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  const serializedValue = normalizeSocialUrl(platform, value) ?? "";
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string) {
    setValue(nextValue);
    onValueChange?.(normalizeSocialUrl(platform, nextValue) ?? "");
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
    >
      <Input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        onChange={(event) => updateValue(event.target.value)}
        onBlur={() => {
          setTouched(true);
          const normalized = normalizeSocialUrl(platform, value);
          updateValue(normalized === null ? value.trim() : normalized);
        }}
        onInvalid={() => setTouched(true)}
        required={isRequired}
        disabled={disabled}
        inputMode="url"
        autoComplete="url"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={`@usuario o https://${platform}.com/...`}
        aria-invalid={combinedError ? true : undefined}
        aria-describedby={describedBy}
      />
      <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
    </FieldShell>
  );
}

export interface TitleCaseInputProps extends SmartFieldProps {
  readonly value?: string | undefined;
  readonly minLength?: number | undefined;
  readonly maxLength?: number | undefined;
  readonly autoComplete?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly personName?: boolean | undefined;
  readonly maxWords?: number | undefined;
}

export function TitleCaseInput({
  id,
  name,
  label,
  value: controlledValue,
  defaultValue,
  description,
  impact,
  impactHref,
  optional,
  required,
  disabled = false,
  error,
  minLength,
  maxLength,
  autoComplete,
  placeholder,
  personName = false,
  maxWords = 5,
  onValueChange,
}: TitleCaseInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [internalValue, setInternalValue] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);
  const value = controlledValue !== undefined ? controlledValue : internalValue;
  const isRequired = isRequiredField(optional, required);
  const trimmed = value.trim();
  const personNameError = personName
    ? validatePersonName(value, {
        label: label.toLocaleLowerCase("es-CO"),
        maxWords,
        required: isRequired,
      })
    : undefined;
  const minLengthError =
    minLength !== undefined && trimmed.length > 0 && trimmed.length < minLength
      ? `Ingresa al menos ${minLength} caracteres.`
      : undefined;
  const lengthError =
    maxLength !== undefined && value.length > maxLength
      ? `Este campo puede tener máximo ${maxLength} caracteres.`
      : undefined;
  const validationError =
    lengthError ??
    (personName ? personNameError : undefined) ??
    minLengthError ??
    (isRequired && !trimmed ? "Este campo es obligatorio." : undefined);
  const combinedError = error ?? (lengthError || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  useNativeValidity(inputRef, validationError);

  function setNextValue(next: string) {
    if (controlledValue === undefined) setInternalValue(next);
    onValueChange?.(next);
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={combinedError}
    >
      <Input
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        onKeyDown={(event) => {
          if (personName) rejectInvalidKey(event, /^[\p{L}\s.''-]$/u);
        }}
        onBeforeInput={(event) => {
          if (personName) rejectInvalidBeforeInput(event, /^[\p{L}\s.''-]+$/u);
        }}
        onChange={(event) => {
          const raw = event.target.value;
          const sanitized = personName ? raw.replace(/[^\p{L}\s.''-]/gu, "") : raw;
          setNextValue(sanitized);
        }}
        onBlur={() => {
          setTouched(true);
          const normalized = personName ? normalizePersonName(value) : normalizeTitleCase(value);
          setNextValue(normalized);
        }}
        onInvalid={() => setTouched(true)}
        required={isRequired}
        disabled={disabled}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={autoComplete}
        placeholder={placeholder}
        autoCapitalize="words"
        aria-invalid={combinedError ? true : undefined}
        aria-describedby={describedBy}
      />
    </FieldShell>
  );
}
