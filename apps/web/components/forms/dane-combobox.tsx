"use client";

import { formatDaneDisplayName } from "@mundonettech/core";
import { Check, ChevronDown, X } from "lucide-react";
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
  readonly showCode?: boolean | undefined;
  readonly formatLabels?: boolean | undefined;
  readonly limit?: number | undefined;
  readonly priorityCodes?: readonly string[] | undefined;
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
  showCode = true,
  formatLabels = false,
  limit = DANE_SEARCH_LIMIT,
  priorityCodes,
}: DaneComboboxProps) {
  const [initialResolution] = useState(() =>
    resolveDaneDefaults(options, { defaultValue, defaultValues, multiple, departmentCode }),
  );
  const [selected, setSelected] = useState<readonly DaneOption[]>(initialResolution.selected);
  const [query, setQuery] = useState(() =>
    !multiple && initialResolution.selected[0]
      ? daneOptionLabel(initialResolution.selected[0], formatLabels)
      : "",
  );
  const [isFiltering, setIsFiltering] = useState(false);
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
      setQuery(!multiple && filtered[0] ? daneOptionLabel(filtered[0], formatLabels) : "");
      setIsFiltering(false);
      setActiveIndex(-1);
    }
  }

  const searchableOptions = useMemo(() => {
    if (!multiple) return options;
    const selectedCodes = new Set(selected.map((option) => option.code));
    return options.filter((option) => !selectedCodes.has(option.code));
  }, [multiple, options, selected]);
  const effectiveQuery = !multiple && !isFiltering && selected.length > 0 ? "" : query;
  const search = useMemo(
    () =>
      searchDaneOptions(searchableOptions, effectiveQuery, departmentCode, limit, priorityCodes),
    [departmentCode, effectiveQuery, limit, priorityCodes, searchableOptions],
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
    setIsFiltering(false);
    if (multiple) {
      setQuery("");
    } else {
      setQuery(selected[0] ? daneOptionLabel(selected[0], formatLabels) : "");
    }
  }

  function chooseOption(option: DaneOption) {
    const nextSelected = multiple ? [...selected, option] : [option];
    setSelected(nextSelected);
    setResolutionError(null);
    setTouched(false);
    setIsFiltering(false);
    setQuery(multiple ? "" : daneOptionLabel(option, formatLabels));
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
        <div className="relative min-w-0">
          <Input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            value={query}
            placeholder={
              multiple
                ? "Busca y agrega municipios por nombre, departamento o código DANE"
                : (placeholder ?? "Selecciona o escribe para buscar…")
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
            className="pr-10"
            onFocus={() => {
              setIsFiltering(false);
              setOpen(true);
            }}
            onClick={() => {
              if (!disabled) {
                setIsFiltering(false);
                setOpen(true);
              }
            }}
            onInvalid={() => setTouched(true)}
            onChange={(event) => {
              const nextQuery = event.target.value;
              setQuery(nextQuery);
              setIsFiltering(true);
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
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={popoverOpen ? "Ocultar opciones" : "Desplegar opciones"}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (popoverOpen) {
                setOpen(false);
                setActiveIndex(-1);
                restoreSelectedLabel();
              } else {
                setIsFiltering(false);
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            <ChevronDown
              className={`size-4 transition-transform duration-150 ${popoverOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {popoverOpen ? (
          <div
            onMouseDown={(event) => event.preventDefault()}
            className="absolute z-50 mt-1.5 max-h-72 w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg ring-1 ring-border/40"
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
              className="space-y-0.5"
            >
              {search.options.map((option, index) => {
                const active = index === safeActiveIndex;
                const isSelected = selected.some((item) => item.code === option.code);
                const displayName = formatLabels ? formatDaneDisplayName(option.name) : option.name;
                const displayDept = formatLabels
                  ? formatDaneDisplayName(option.departmentName)
                  : option.departmentName;
                return (
                  <li
                    key={option.code}
                    id={`${id}-option-${option.code}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => chooseOption(option)}
                    className={`cursor-pointer rounded-lg px-3 py-2 text-sm outline-hidden transition-colors ${
                      active
                        ? "bg-accent text-accent-foreground"
                        : isSelected
                          ? "bg-primary/10 text-foreground"
                          : "hover:bg-accent/60"
                    }`}
                  >
                    <span className="flex min-w-0 items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-medium break-words">{displayName}</span>
                        {option.departmentName &&
                        normalizeDaneText(option.name) !==
                          normalizeDaneText(option.departmentName) ? (
                          <span className="block text-xs break-words text-muted-foreground">
                            {displayDept}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {showCode ? (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {option.code}
                          </span>
                        ) : null}
                        {isSelected ? (
                          <Check className="size-4 text-primary" aria-hidden="true" />
                        ) : null}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {search.truncated ? (
              <p
                role="status"
                className="mt-1 border-t border-border px-3 py-2 text-xs text-muted-foreground"
              >
                Hay {search.totalMatching} coincidencias. Mostramos las primeras{" "}
                {search.options.length}; escribe para refinar la búsqueda.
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
