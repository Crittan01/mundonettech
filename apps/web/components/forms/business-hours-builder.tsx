"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import {
  BUSINESS_HOURS_BLOCK_KEYS,
  BUSINESS_HOURS_BLOCK_LABELS,
  BUSINESS_HOURS_MAX_LENGTH,
  formatBusinessHours,
  getBusinessHoursAlerts,
  resolveBusinessHoursDefault,
  validateBusinessHours,
  validateBusinessHoursBlock,
  validateBusinessHoursText,
  type BusinessHoursBlockKey,
  type BusinessHoursSchedule,
} from "./business-hours-utils";
import { FieldShell, fieldDescribedBy } from "./field-shell";
import type { SmartFieldProps } from "./types";
import { useNativeValidity } from "./use-native-validity";

const hourOptions = Array.from({ length: 24 }, (_, hour) => hour.toString().padStart(2, "0"));
const minuteOptions = Array.from({ length: 60 }, (_, minute) => minute.toString().padStart(2, "0"));

export function BusinessHoursBuilder({
  id,
  name,
  label,
  defaultValue,
  description,
  impact,
  impactHref,
  optional = false,
  required,
  disabled = false,
  error,
  onValueChange,
}: SmartFieldProps) {
  const [initialState] = useState(() => resolveBusinessHoursDefault(defaultValue));
  const [schedule, setSchedule] = useState<BusinessHoursSchedule>(initialState.schedule);
  const [serializedValue, setSerializedValue] = useState(initialState.serializedValue);
  const [initialError, setInitialError] = useState<string | null>(initialState.error);
  const weekdaysStartRef = useRef<HTMLSelectElement>(null);
  const saturdayStartRef = useRef<HTMLSelectElement>(null);
  const sundayHolidaysStartRef = useRef<HTMLSelectElement>(null);
  const isRequired = required ?? !optional;

  const blockErrors: Readonly<Record<BusinessHoursBlockKey, string | null>> = {
    weekdays: validateBusinessHoursBlock(schedule.weekdays),
    saturday: validateBusinessHoursBlock(schedule.saturday),
    sundayHolidays: validateBusinessHoursBlock(schedule.sundayHolidays),
  };
  const hasBlockError = BUSINESS_HOURS_BLOCK_KEYS.some((key) => blockErrors[key] !== null);
  const scheduleErrors = validateBusinessHours(schedule);
  const textError = validateBusinessHoursText(serializedValue);
  const structureError = !hasBlockError
    ? (scheduleErrors[0] ?? textError)
    : serializedValue.length > BUSINESS_HOURS_MAX_LENGTH
      ? textError
      : null;
  const localGlobalError = initialError ?? structureError ?? undefined;
  const globalError = error ?? localGlobalError;
  const commonDescribedBy = fieldDescribedBy(id, Boolean(description || impact), globalError);
  const alerts = getBusinessHoursAlerts(schedule);
  useNativeValidity(weekdaysStartRef, localGlobalError ?? blockErrors.weekdays ?? undefined);
  useNativeValidity(saturdayStartRef, localGlobalError ?? blockErrors.saturday ?? undefined);
  useNativeValidity(
    sundayHolidaysStartRef,
    localGlobalError ?? blockErrors.sundayHolidays ?? undefined,
  );

  function commitSchedule(nextSchedule: BusinessHoursSchedule) {
    const nextSerializedValue = formatBusinessHours(nextSchedule);
    setSchedule(nextSchedule);
    setSerializedValue(nextSerializedValue);
    setInitialError(null);
    onValueChange?.(nextSerializedValue);
  }

  function toggleBlock(key: BusinessHoursBlockKey) {
    commitSchedule({
      ...schedule,
      [key]: { ...schedule[key], closed: !schedule[key].closed },
    });
  }

  function updateTime(
    key: BusinessHoursBlockKey,
    boundary: "start" | "end",
    part: "hour" | "minute",
    value: string,
  ) {
    const current = schedule[key][boundary];
    const hour = part === "hour" ? value : current.slice(0, 2);
    const minute = part === "minute" ? value : current.slice(3, 5);
    commitSchedule({
      ...schedule,
      [key]: { ...schedule[key], [boundary]: `${hour}:${minute}` },
    });
  }

  function describedByFor(key: BusinessHoursBlockKey): string | undefined {
    return (
      [commonDescribedBy, blockErrors[key] ? `${id}-${key}-error` : null]
        .filter((value): value is string => value !== null && value !== undefined)
        .join(" ") || undefined
    );
  }

  function renderTimeControl(key: BusinessHoursBlockKey, boundary: "start" | "end") {
    const block = schedule[key];
    const value = block[boundary];
    const boundaryLabel = boundary === "start" ? "Apertura" : "Cierre";
    const spokenBoundary = boundaryLabel.toLocaleLowerCase("es-CO");
    const hourId = `${id}-${key}-${boundary}-hour`;
    const minuteId = `${id}-${key}-${boundary}-minute`;
    const disabledTime = disabled || block.closed;
    const invalid = Boolean(globalError || blockErrors[key]);
    const startRef =
      key === "weekdays"
        ? weekdaysStartRef
        : key === "saturday"
          ? saturdayStartRef
          : sundayHolidaysStartRef;

    return (
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={hourId}>{boundaryLabel}</Label>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
          <Select
            ref={boundary === "start" ? startRef : undefined}
            id={hourId}
            compact
            value={value.slice(0, 2)}
            disabled={disabledTime}
            required={isRequired && !block.closed}
            aria-label={`Hora de ${spokenBoundary} para ${BUSINESS_HOURS_BLOCK_LABELS[key]}`}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedByFor(key)}
            onChange={(event) => updateTime(key, boundary, "hour", event.target.value)}
          >
            {hourOptions.map((hour) => (
              <option key={hour} value={hour}>
                {hour}
              </option>
            ))}
          </Select>
          <span aria-hidden="true" className="text-muted-foreground">
            :
          </span>
          <Select
            id={minuteId}
            compact
            value={value.slice(3, 5)}
            disabled={disabledTime}
            required={isRequired && !block.closed}
            aria-label={`Minutos de ${spokenBoundary} para ${BUSINESS_HOURS_BLOCK_LABELS[key]}`}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedByFor(key)}
            onChange={(event) => updateTime(key, boundary, "minute", event.target.value)}
          >
            {minuteOptions.map((minute) => (
              <option key={minute} value={minute}>
                {minute}
              </option>
            ))}
          </Select>
        </div>
      </div>
    );
  }

  return (
    <FieldShell
      id={id}
      label={label}
      labelAsGroup
      description={description}
      impact={impact}
      impactHref={impactHref}
      required={isRequired}
      error={globalError}
    >
      <input type="hidden" name={name} value={serializedValue} disabled={disabled} readOnly />
      <div id={id} role="group" aria-labelledby={`${id}-label`} className="space-y-3">
        {BUSINESS_HOURS_BLOCK_KEYS.map((key) => {
          const block = schedule[key];
          const blockError = blockErrors[key];
          return (
            <fieldset
              key={key}
              disabled={disabled}
              className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3"
            >
              <legend className="sr-only">{BUSINESS_HOURS_BLOCK_LABELS[key]}</legend>
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span aria-hidden="true" className="text-sm font-semibold text-foreground">
                  {BUSINESS_HOURS_BLOCK_LABELS[key]}
                </span>
                <Button
                  type="button"
                  role="switch"
                  aria-checked={block.closed}
                  aria-label={`Cerrado en ${BUSINESS_HOURS_BLOCK_LABELS[key]}`}
                  variant={block.closed ? "secondary" : "outline"}
                  size="sm"
                  disabled={disabled}
                  onClick={() => toggleBlock(key)}
                >
                  Cerrado: {block.closed ? "sí" : "no"}
                </Button>
              </div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                {renderTimeControl(key, "start")}
                {renderTimeControl(key, "end")}
              </div>
              {blockError ? (
                <p
                  id={`${id}-${key}-error`}
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  {blockError}
                </p>
              ) : null}
            </fieldset>
          );
        })}
      </div>

      {alerts.length > 0 ? (
        <aside
          id={`${id}-law-alert`}
          role="note"
          aria-live="polite"
          className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground"
        >
          <p className="font-semibold">Revisa el horario frente a la Ley 2300 de 2023</p>
          <ul className="list-disc space-y-1 pl-4">
            {alerts.map((alert) => (
              <li key={alert}>{alert}</li>
            ))}
          </ul>
          <p>
            Esta alerta es preventiva y no bloquea el guardado; confirma el horario antes de
            publicarlo.
          </p>
        </aside>
      ) : null}

      <div className="min-w-0 rounded-lg border border-border bg-muted/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-preview`}>Vista previa del texto final</Label>
          <span
            className={`text-xs tabular-nums ${
              serializedValue.length > BUSINESS_HOURS_MAX_LENGTH
                ? "font-medium text-destructive"
                : "text-muted-foreground"
            }`}
          >
            {serializedValue.length}/{BUSINESS_HOURS_MAX_LENGTH} caracteres
          </span>
        </div>
        <output
          id={`${id}-preview`}
          aria-live="polite"
          className="mt-1 block min-w-0 text-sm break-words text-foreground"
        >
          {serializedValue || "Configura un horario válido para generar el texto final."}
        </output>
      </div>
    </FieldShell>
  );
}
