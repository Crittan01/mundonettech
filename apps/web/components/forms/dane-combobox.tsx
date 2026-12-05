"use client";

import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { FieldShell, fieldDescribedBy } from "./field-shell";
import {
  DANE_SEARCH_LIMIT,
  daneOptionLabel,
  normalizeDaneText,
  resolveDaneDefaults,
  searchDaneOptions,
  serializeDaneValue,
  serializeDaneValues,
  type DaneValueMode,
} from "./dane-utils";
import type { DaneOption, SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

export interface DaneComboboxProps extends SmartFieldProps {
  readonly options: readonly DaneOption[];
  readonly multiple?: boolean;
  readonly defaultValues?: readonly string[] | undefined;
  readonly departmentCode?: string | undefined;
  readonly valueMode?: DaneValueMode | undefined;
  readonly placeholder?: string | undefined;
  readonly listboxLabel?: string | undefined;
  readonly missingSelectionMessage?: string | undefined;
  readonly emptyMessage?: string | undefined;
  readonly catalogUnavailableMessage?: string | null | undefined;
  readonly noMatchesHint?: string | undefined;
}

export function DaneCombobox({
  id,
  name,
  label,
  defaultValue,
  defaultValues,
  description,
  impact,
  impactHref,
  optional = false,
  required,
  disabled = false,
  error,
  onValueChange,
  options,
  multiple = false,
  departmentCode,
  valueMode = "code",
  placeholder,
  listboxLabel = "Municipios DANE",
  missingSelectionMessage: customMissingSelectionMessage,
  emptyMessage,
  catalogUnavailableMessage = "El catálogo DANE no está disponible. Recarga el formulario para intentarlo de nuevo.",
  noMatchesHint = "Revisa la escritura o busca por código DANE.",
}: DaneComboboxProps) {
  const [initialResolution] = useState(() =>
    resolveDaneDefaults(options, { defaultValue, defaultValues, multiple, departmentCode }),
  );
  const [selected, setSelected] = useState<readonly DaneOption[]>(initialResolution.selected);
  const [query, setQuery] = useState(() =>
    !multiple && initialResolution.selected[0]
      ? daneOptionLabel(initialResolution.selected[0])
      : "",
  );
  const [trackedDepartmentCode, setTrackedDepartmentCode] = useState(departmentCode);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [touched, setTouched] = useState(false);
  const [resolutionError, setResolutionError] = useState<string | null>(() =>
    initialResolution.invalidValues.length > 0
      ? `No encontramos en el catálogo DANE: ${initialResolution.invalidValues.join(", ")}. Selecciona una opción válida.`
      : null,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const isRequired = required ?? !optional;
  const listboxId = `${id}-listbox`;

  if (trackedDepartmentCode !== departmentCode) {
    setTrackedDepartmentCode(departmentCode);
    const filtered =
      departmentCode === undefined
        ? selected
        : departmentCode === ""
          ? []
          : selected.filter((option) => option.departmentCode === departmentCode);
    if (filtered.length !== selected.length) {
      setSelected(filtered);
      setQuery(!multiple && filtered[0] ? daneOptionLabel(filtered[0]) : "");
      setActiveIndex(-1);
    }
  }

  const searchableOptions = useMemo(() => {
    if (!multiple) return options;
    const selectedCodes = new Set(selected.map((option) => option.code));
    return options.filter((option) => !selectedCodes.has(option.code));
  }, [multiple, options, selected]);
  const search = useMemo(
    () => searchDaneOptions(searchableOptions, query, departmentCode, DANE_SEARCH_LIMIT),
    [departmentCode, query, searchableOptions],
  );
  const safeActiveIndex =
    activeIndex >= 0 && activeIndex < search.options.length ? activeIndex : -1;
  const activeOption = safeActiveIndex >= 0 ? search.options[safeActiveIndex] : undefined;
  const serializedValue = multiple
    ? serializeDaneValues(selected)
    : serializeDaneValue(selected[0] ?? null, valueMode);

  const missingSelectionMessage =
    customMissingSelectionMessage ??
    (multiple ? "Selecciona al menos un municipio." : "Selecciona un municipio de la lista.");
  const catalogError = options.length === 0 ? (catalogUnavailableMessage ?? null) : null;
  const popoverOpen = open && !catalogError;
  const localError =
    resolutionError ??
    catalogError ??
    (isRequired && selected.length === 0 ? missingSelectionMessage : null) ??
    undefined;
  const visibleError =
    error ??
    resolutionError ??
    catalogError ??
    (touched && isRequired && selected.length === 0 ? missingSelectionMessage : null) ??
    undefined;
  const describedBy = fieldDescribedBy(id, Boolean(description || impact), visibleError);
  useNativeValidity(inputRef, localError);

  const previousSerializedRef = useRef(serializedValue);
  useEffect(() => {
    if (previousSerializedRef.current !== serializedValue) {
      previousSerializedRef.current = serializedValue;
      onValueChange?.(serializedValue);
    }
  }, [onValueChange, serializedValue]);

  useEffect(() => {
    if (!open || !activeOption) return;
    document
      .getElementById(`${id}-option-${activeOption.code}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeOption, id, open]);

  function restoreSelectedLabel() {
    if (multiple) {
      setQuery("");
    } else {
      setQuery(selected[0] ? daneOptionLabel(selected[0]) : "");
    }
  }

  function chooseOption(option: DaneOption) {
    const nextSelected = multiple ? [...selected, option] : [option];
    setSelected(nextSelected);
    setResolutionError(null);
    setTouched(false);
    setQuery(multiple ? "" : daneOptionLabel(option));
    setActiveIndex(-1);
    setOpen(false);
    inputRef.current?.focus();
  }

  function removeOption(code: string) {
    const nextSelected = selected.filter((option) => option.code !== code);
    setSelected(nextSelected);
    setResolutionError(null);
    setTouched(true);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (search.options.length > 0) {
        if (safeActiveIndex < 0) {
          setActiveIndex(event.key === "ArrowDown" ? 0 : search.options.length - 1);
        } else {
          const direction = event.key === "ArrowDown" ? 1 : -1;
          setActiveIndex(
            (safeActiveIndex + direction + search.options.length) % search.options.length,
          );
        }
      }
      return;
    }
    if (open && search.options.length > 0 && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : search.options.length - 1);
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      if (activeOption) chooseOption(activeOption);
      return;
    }
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(false);
      setActiveIndex(-1);
      restoreSelectedLabel();
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && event.currentTarget.contains(nextFocus)) return;
    setOpen(false);
    setActiveIndex(-1);
    setTouched(true);
    restoreSelectedLabel();
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={visibleError}
    >
      <div className="relative min-w-0" onBlur={handleBlur}>
        <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
        <Input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          value={query}
          placeholder={
            multiple
              ? "Busca y agrega municipios por nombre, departamento o código DANE"
              : (placeholder ?? "Busca por municipio, departamento o código DANE")
          }
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          required={isRequired && selected.length === 0}
          aria-required={isRequired || undefined}
          aria-autocomplete="list"
          aria-expanded={popoverOpen}
          aria-controls={popoverOpen ? listboxId : undefined}
          aria-activedescendant={
            popoverOpen && activeOption ? `${id}-option-${activeOption.code}` : undefined
          }
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={describedBy}
          onFocus={() => setOpen(true)}
          onClick={() => {
            if (!disabled) setOpen(true);
          }}
          onInvalid={() => setTouched(true)}
          onChange={(event) => {
            const nextQuery = event.target.value;
            setQuery(nextQuery);
            setOpen(true);
            setActiveIndex(-1);
            if (!multiple && !nextQuery && selected.length > 0) {
              setSelected([]);
              setResolutionError(null);
            } else if (!nextQuery.trim()) {
              setResolutionError(null);
            }
          }}
          onKeyDown={handleKeyDown}
        />

        {popoverOpen ? (
          <div
            onMouseDown={(event) => event.preventDefault()}
            className="absolute z-50 mt-1 max-h-80 w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            {search.options.length === 0 ? (
              <p
                role="status"
                aria-live="polite"
                className="px-3 py-4 text-sm text-muted-foreground"
              >
                {catalogError
                  ? (emptyMessage ?? "No hay municipios disponibles en el catálogo.")
                  : query.trim()
                    ? `No encontramos coincidencias para «${query.trim()}». ${noMatchesHint}`
                    : departmentCode
                      ? (emptyMessage ??
                        "No hay municipios disponibles para el departamento seleccionado.")
                      : (emptyMessage ?? "No hay municipios disponibles para esta selección.")}
              </p>
            ) : null}
            <ul
              id={listboxId}
              role="listbox"
              aria-label={listboxLabel}
              aria-multiselectable={multiple || undefined}
              className="space-y-1"
            >
              {search.options.map((option, index) => {
                const active = index === safeActiveIndex;
                const isSelected = selected.some((item) => item.code === option.code);
                return (
                  <li
                    key={option.code}
                    id={`${id}-option-${option.code}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => chooseOption(option)}
                    className={`cursor-pointer rounded-md px-3 py-2.5 text-sm outline-hidden ${
                      active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"
                    }`}
                  >
                    <span className="flex min-w-0 items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-medium break-words">{option.name}</span>
                        {option.departmentName &&
                        normalizeDaneText(option.name) !==
                          normalizeDaneText(option.departmentName) ? (
                          <span className="block text-xs break-words text-muted-foreground">
                            {option.departmentName}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {option.code}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {search.truncated ? (
              <p
                role="status"
                className="border-t border-border px-3 py-2 text-xs text-muted-foreground"
              >
                Hay {search.totalMatching} coincidencias. Mostramos las primeras{" "}
                {search.options.length}; escribe más para refinar la búsqueda.
              </p>
            ) : null}
          </div>
        ) : null}

        {multiple && selected.length > 0 ? (
          <ul aria-label="Municipios seleccionados" className="mt-2 flex min-w-0 flex-wrap gap-2">
            {selected.map((option) => (
              <li
                key={option.code}
                className="flex max-w-full min-w-0 items-center gap-1 rounded-md bg-secondary py-1 pr-1 pl-3 text-sm text-secondary-foreground"
              >
                <span className="min-w-0 break-words">{daneOptionLabel(option)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="size-8 min-h-8 shrink-0 rounded-full p-0"
                  aria-label={`Quitar ${daneOptionLabel(option)}`}
                  disabled={disabled}
                  onClick={() => removeOption(option.code)}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </FieldShell>
  );
}
