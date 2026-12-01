"use client";

import { useRef, useState, type KeyboardEvent } from "react";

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
  CC: "CC — Cédula de ciudadanía",
  NIT: "NIT — Número de identificación tributaria",
  CE: "CE — Cédula de extranjería",
  TI: "TI — Tarjeta de identidad",
  PP: "PP — Pasaporte",
};

function isColombianDocumentType(value: string): value is ColombianDocumentType {
  return (colombianDocumentTypes as readonly string[]).includes(value);
}

function isRequiredField(optional: boolean | undefined, required: boolean | undefined): boolean {
  return required ?? !optional;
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
  readonly defaultType?: ColombianDocumentType | undefined;
  readonly types?: readonly ColombianDocumentType[] | undefined;
}

export function ColombianDocumentInput({
  id,
  name,
  typeName,
  defaultType,
  types,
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
  const fallbackType = availableTypes[0] ?? "CC";
  const initialType =
    defaultType && availableTypes.includes(defaultType) ? defaultType : fallbackType;
  const [selectedType, setSelectedType] = useState<ColombianDocumentType>(initialType);
  const currentType = availableTypes.includes(selectedType) ? selectedType : fallbackType;
  const [value, setValue] = useState(() =>
    normalizeDocumentNumber(initialType, defaultValue ?? ""),
  );
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isRequired = isRequiredField(optional, required);
  const normalizedValue =
    currentType === "NIT"
      ? normalizeNitEditingValue(value)
      : normalizeDocumentNumber(currentType, value);
  const validationValue =
    currentType === "NIT" ? nitValidationValue(normalizedValue) : normalizedValue;
  const validationError = validateDocumentNumber(currentType, validationValue, isRequired);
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
    const normalized =
      currentType === "NIT"
        ? pasted
          ? normalizeNit(nextValue)
          : normalizeNitEditingValue(nextValue)
        : normalizeDocumentNumber(currentType, nextValue);
    setValue(normalized);
    onValueChange?.(normalized);
  }

  function applyPastedDocument(rawText: string) {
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
      <div className="grid grid-cols-[minmax(6.5rem,0.34fr)_minmax(0,1fr)] gap-2">
        <Select
          id={`${id}-type`}
          name={typeName}
          value={currentType}
          onChange={(event) => {
            const nextType = event.target.value;
            if (!isColombianDocumentType(nextType)) return;
            setSelectedType(nextType);
            setValue("");
            setTouched(false);
            onValueChange?.("");
          }}
          required={isRequired}
          disabled={disabled}
          className="min-w-0 px-2"
          aria-label="Tipo de documento"
          aria-describedby={describedBy}
        >
          {availableTypes.map((type) => (
            <option key={type} value={type}>
              {documentTypeLabels[type]}
            </option>
          ))}
        </Select>
        <Input
          ref={inputRef}
          id={id}
          value={normalizedValue}
          onChange={(event) => updateValue(event.target.value)}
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
          required={isRequired}
          disabled={disabled}
          inputMode={currentType === "CC" || currentType === "TI" ? "numeric" : "text"}
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={
            currentType === "NIT" ? 12 : currentType === "CC" || currentType === "TI" ? 10 : 30
          }
          placeholder={
            currentType === "NIT"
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
          value={value}
          onChange={(event) => updateValue(event.target.value)}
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
          onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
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
  const isRequired = isRequiredField(optional, required);
  const validationError = validateEmail(value, isRequired);
  const combinedError = error ?? (value || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  useNativeValidity(inputRef, validationError);

  function updateValue(nextValue: string) {
    const normalized = normalizeEmail(nextValue);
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
    >
      <Input
        ref={inputRef}
        id={id}
        name={name}
        type="email"
        value={value}
        onChange={(event) => updateValue(event.target.value)}
        onBlur={() => {
          setTouched(true);
          updateValue(value);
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
  readonly maxLength?: number | undefined;
}

export function TitleCaseInput({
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
  maxLength,
  onValueChange,
}: TitleCaseInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue ?? "");
  const [touched, setTouched] = useState(false);
  const isRequired = isRequiredField(optional, required);
  const lengthError =
    maxLength !== undefined && value.length > maxLength
      ? `Este campo puede tener máximo ${maxLength} caracteres.`
      : undefined;
  const validationError =
    lengthError ?? (isRequired && !value.trim() ? "Este campo es obligatorio." : undefined);
  const combinedError = error ?? (lengthError || touched ? validationError : undefined);
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), combinedError);
  useNativeValidity(inputRef, validationError);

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
        onChange={(event) => {
          setValue(event.target.value);
          onValueChange?.(event.target.value);
        }}
        onBlur={() => {
          setTouched(true);
          const normalized = normalizeTitleCase(value);
          setValue(normalized);
          onValueChange?.(normalized);
        }}
        onInvalid={() => setTouched(true)}
        required={isRequired}
        disabled={disabled}
        maxLength={maxLength}
        autoCapitalize="words"
        aria-invalid={combinedError ? true : undefined}
        aria-describedby={describedBy}
      />
    </FieldShell>
  );
}
