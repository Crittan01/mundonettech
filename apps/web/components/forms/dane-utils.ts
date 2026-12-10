import { formatDaneDisplayName } from "@mundonettech/core";

import type { DaneOption } from "./types";

export const DANE_SEARCH_LIMIT = 20;

export type DaneValueMode = "code" | "name";

export interface DaneSearchResults {
  readonly options: readonly DaneOption[];
  readonly totalMatching: number;
  readonly truncated: boolean;
}

export interface DaneDefaultResolution {
  readonly selected: readonly DaneOption[];
  readonly invalidValues: readonly string[];
}

export function normalizeDaneText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-CO")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function daneOptionLabel(option: DaneOption, formatLabels = false): string {
  const displayName = formatLabels ? formatDaneDisplayName(option.name) : option.name;
  const displayDepartment = formatLabels
    ? formatDaneDisplayName(option.departmentName)
    : option.departmentName;
  return normalizeDaneText(option.name) === normalizeDaneText(option.departmentName)
    ? displayName
    : `${displayName}, ${displayDepartment}`;
}

function uniqueOptions(options: readonly DaneOption[]): readonly DaneOption[] {
  const codes = new Set<string>();
  return options.filter((option) => {
    if (codes.has(option.code)) return false;
    codes.add(option.code);
    return true;
  });
}

function searchRank(option: DaneOption, query: string): number {
  const name = normalizeDaneText(option.name);
  const department = normalizeDaneText(option.departmentName);
  if (option.code === query || name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (department.startsWith(query)) return 2;
  return 3;
}

export function searchDaneOptions(
  options: readonly DaneOption[],
  query: string,
  departmentCode?: string,
  limit = DANE_SEARCH_LIMIT,
  priorityCodes?: readonly string[],
): DaneSearchResults {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("El límite de resultados DANE debe ser un entero positivo.");
  }

  const normalizedQuery = normalizeDaneText(query);
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  const priorityIndex =
    tokens.length === 0 && priorityCodes && priorityCodes.length > 0
      ? new Map(priorityCodes.map((code, index) => [code, index]))
      : null;
  const matches = uniqueOptions(options)
    .filter((option) => !departmentCode || option.departmentCode === departmentCode)
    .filter((option) => {
      if (tokens.length === 0) return true;
      const searchable = normalizeDaneText(
        `${option.name} ${option.departmentName} ${option.code}`,
      );
      return tokens.every((token) => searchable.includes(token));
    })
    .sort((left, right) => {
      if (priorityIndex) {
        const leftPriority = priorityIndex.get(left.code) ?? Number.MAX_SAFE_INTEGER;
        const rightPriority = priorityIndex.get(right.code) ?? Number.MAX_SAFE_INTEGER;
        if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      }
      return searchRank(left, normalizedQuery) - searchRank(right, normalizedQuery);
    });

  return {
    options: matches.slice(0, limit),
    totalMatching: matches.length,
    truncated: matches.length > limit,
  };
}

export function resolveDaneOption(
  options: readonly DaneOption[],
  value: string,
  departmentCode?: string,
): DaneOption | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalizedValue = normalizeDaneText(trimmed);
  const scoped = uniqueOptions(options).filter(
    (option) => !departmentCode || option.departmentCode === departmentCode,
  );
  const codeMatch = scoped.find((option) => option.code === trimmed);
  if (codeMatch) return codeMatch;

  const qualifiedMatches = scoped.filter((option) => {
    const commaLabel = normalizeDaneText(`${option.name}, ${option.departmentName}`);
    const parentheticalLabel = normalizeDaneText(`${option.name} (${option.departmentName})`);
    return normalizedValue === commaLabel || normalizedValue === parentheticalLabel;
  });
  if (qualifiedMatches.length === 1) return qualifiedMatches[0] ?? null;

  const nameMatches = scoped.filter((option) => normalizeDaneText(option.name) === normalizedValue);
  return nameMatches.length === 1 ? (nameMatches[0] ?? null) : null;
}

function resolveDaneOptions(
  options: readonly DaneOption[],
  values: readonly string[],
  departmentCode?: string,
): DaneDefaultResolution {
  const selected: DaneOption[] = [];
  const invalidValues: string[] = [];
  const selectedCodes = new Set<string>();

  for (const rawValue of values) {
    const value = rawValue.trim();
    if (!value) continue;
    const option = resolveDaneOption(options, value, departmentCode);
    if (!option) {
      invalidValues.push(value);
    } else if (!selectedCodes.has(option.code)) {
      selectedCodes.add(option.code);
      selected.push(option);
    }
  }

  return { selected, invalidValues };
}

function parseMultipleDefault(value: string): readonly string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (
        Array.isArray(parsed) &&
        parsed.every((entry): entry is string => typeof entry === "string")
      ) {
        return parsed;
      }
      return [trimmed];
    } catch {
      return [trimmed];
    }
  }
  if (/^\d{5}(?:\s*,\s*\d{5})*$/.test(trimmed)) {
    return trimmed.split(",").map((entry) => entry.trim());
  }
  return [trimmed];
}

export function resolveDaneDefaults(
  options: readonly DaneOption[],
  {
    defaultValue,
    defaultValues,
    multiple = false,
    departmentCode,
  }: {
    readonly defaultValue?: string | null | undefined;
    readonly defaultValues?: readonly string[] | undefined;
    readonly multiple?: boolean;
    readonly departmentCode?: string | undefined;
  },
): DaneDefaultResolution {
  const values =
    defaultValues ?? (multiple ? parseMultipleDefault(defaultValue ?? "") : [defaultValue ?? ""]);
  const resolved = resolveDaneOptions(options, values, departmentCode);
  return multiple ? resolved : { ...resolved, selected: resolved.selected.slice(0, 1) };
}

export function serializeDaneValue(
  option: DaneOption | null,
  valueMode: DaneValueMode = "code",
): string {
  if (!option) return "";
  return valueMode === "name" ? daneOptionLabel(option) : option.code;
}

export function serializeDaneValues(options: readonly DaneOption[]): string {
  return uniqueOptions(options)
    .map((option) => option.code)
    .join(",");
}
