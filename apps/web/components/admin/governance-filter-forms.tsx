"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";

import { FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import {
  auditActionLabels,
  auditTargetTypeLabels,
  hasFilterErrors,
  validateAuditFilters,
  validateSecurityEventFilters,
  validateUserFilters,
  type AuditFilterValues,
  type FilterErrors,
  type SecurityEventFilterValues,
  type UserFilterValues,
} from "./governance-validation";

const emptyAuditFilters: AuditFilterValues = {
  actor: "",
  action: "",
  targetType: "",
  selfDealing: "",
  from: "",
  to: "",
};

const emptyUserFilters: UserFilterValues = {
  q: "",
  role: "",
  status: "",
};

const emptySecurityEventFilters: SecurityEventFilterValues = {
  eventType: "",
  from: "",
  to: "",
};

const auditActionSuggestions = Object.entries(auditActionLabels);
const auditTargetTypeSuggestions = Object.entries(auditTargetTypeLabels);

function FilterField({
  id,
  label,
  description,
  error,
  children,
  className = "",
}: {
  readonly id: string;
  readonly label: string;
  readonly description?: string | undefined;
  readonly error?: string | undefined;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`.trim()}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      <FieldHelpHint id={`${id}-hint`} description={description} />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function fieldProps(id: string, error: string | undefined, hasHint = false) {
  const describedBy =
    [hasHint ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter((value): value is string => Boolean(value))
      .join(" ") || undefined;
  return {
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": describedBy,
  };
}

function validateSubmission<T>(event: FormEvent<HTMLFormElement>, errors: FilterErrors<T>): void {
  if (!hasFilterErrors(errors)) return;
  event.preventDefault();
  event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

function FilterActions({
  hasFilters,
  clearHref,
  onClear,
}: {
  readonly hasFilters: boolean;
  readonly clearHref: string;
  readonly onClear: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3 self-end">
      <Button type="submit">Aplicar filtros</Button>
      {hasFilters ? (
        <Link
          href={clearHref}
          prefetch={false}
          onClick={onClear}
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-secondary px-3.5 text-xs font-semibold text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring hover-fine:border-primary/40 hover-fine:bg-accent hover-fine:text-accent-foreground"
        >
          Limpiar filtros
        </Link>
      ) : null}
    </div>
  );
}

export function AuditFilterForm({
  initialValues,
  canReadUsers,
}: {
  readonly initialValues: AuditFilterValues;
  readonly canReadUsers: boolean;
}) {
  const [values, setValues] = useState(initialValues);
  const errors = validateAuditFilters(values);
  const update = (field: keyof AuditFilterValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };
  const hasFilters = Object.values(values).some(Boolean);

  return (
    <form
      action="/admin/auditoria"
      noValidate
      onSubmit={(event) => validateSubmission(event, errors)}
      className="mnt-admin-surface rounded-xl border border-border/80 bg-card p-4"
    >
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <FilterField id="audit-actor" label="Actor" error={errors.actor}>
          <Input
            id="audit-actor"
            name="actor"
            value={values.actor}
            onChange={(event) => update("actor", event.target.value)}
            maxLength={100}
            placeholder={canReadUsers ? "Nombre o correo" : "Nombre"}
            autoComplete="off"
            {...fieldProps("audit-actor", errors.actor)}
          />
        </FilterField>
        <FilterField
          id="audit-action"
          label="Acción"
          description="Elige una sugerencia o escribe el código exacto en mayúsculas."
          error={errors.action}
        >
          <Input
            id="audit-action"
            name="action"
            list="audit-action-suggestions"
            value={values.action}
            onChange={(event) => update("action", event.target.value.toUpperCase())}
            maxLength={100}
            placeholder="Ej. Cambio de rol"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            {...fieldProps("audit-action", errors.action, true)}
          />
          <datalist id="audit-action-suggestions">
            {auditActionSuggestions.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </datalist>
        </FilterField>
        <FilterField
          id="audit-target-type"
          label="Entidad"
          description="Elige una sugerencia o escribe el nombre de la entidad auditada."
          error={errors.targetType}
        >
          <Input
            id="audit-target-type"
            name="targetType"
            list="audit-target-type-suggestions"
            value={values.targetType}
            onChange={(event) => update("targetType", event.target.value)}
            maxLength={100}
            placeholder="Ej. Usuario administrativo"
            autoComplete="off"
            spellCheck={false}
            {...fieldProps("audit-target-type", errors.targetType, true)}
          />
          <datalist id="audit-target-type-suggestions">
            {auditTargetTypeSuggestions.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </datalist>
        </FilterField>
        <FilterField id="audit-from" label="Desde" error={errors.from}>
          <Input
            id="audit-from"
            type="date"
            name="from"
            value={values.from}
            onChange={(event) => update("from", event.target.value)}
            {...fieldProps("audit-from", errors.from)}
          />
        </FilterField>
        <FilterField id="audit-to" label="Hasta" error={errors.to}>
          <Input
            id="audit-to"
            type="date"
            name="to"
            value={values.to}
            onChange={(event) => update("to", event.target.value)}
            {...fieldProps("audit-to", errors.to)}
          />
        </FilterField>
        <FilterField id="audit-self-dealing" label="Autogestión" error={errors.selfDealing}>
          <Select
            id="audit-self-dealing"
            name="selfDealing"
            value={values.selfDealing}
            onChange={(event) => update("selfDealing", event.target.value)}
            {...fieldProps("audit-self-dealing", errors.selfDealing)}
          >
            <option value="">Todos</option>
            <option value="true">Sí</option>
            <option value="false">No</option>
          </Select>
        </FilterField>
        <div className="sm:col-span-2 lg:col-span-3 xl:col-span-6">
          <FilterActions
            hasFilters={hasFilters}
            clearHref="/admin/auditoria"
            onClear={() => setValues(emptyAuditFilters)}
          />
        </div>
      </div>
    </form>
  );
}

export function UserFilterForm({
  initialValues,
  roles,
}: {
  readonly initialValues: UserFilterValues;
  readonly roles: readonly { readonly value: string; readonly label: string }[];
}) {
  const [values, setValues] = useState(initialValues);
  const errors = validateUserFilters(
    values,
    roles.map((role) => role.value),
  );
  const update = (field: keyof UserFilterValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };
  const hasFilters = Object.values(values).some(Boolean);

  return (
    <form
      action="/admin/usuarios"
      noValidate
      onSubmit={(event) => validateSubmission(event, errors)}
      className="mnt-admin-surface rounded-xl border border-border/80 bg-card p-4"
    >
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        <FilterField
          id="user-search"
          label="Buscar por correo o nombre"
          error={errors.q}
          className="w-full sm:min-w-56 sm:flex-1"
        >
          <Input
            id="user-search"
            name="q"
            value={values.q}
            onChange={(event) => update("q", event.target.value)}
            maxLength={100}
            placeholder="Buscar por correo o nombre"
            autoComplete="off"
            className="w-full min-w-0"
            {...fieldProps("user-search", errors.q)}
          />
        </FilterField>
        <FilterField
          id="user-role"
          label="Filtrar por rol"
          error={errors.role}
          className="w-full sm:w-auto"
        >
          <Select
            id="user-role"
            name="role"
            className="w-full sm:w-auto"
            value={values.role}
            onChange={(event) => update("role", event.target.value)}
            {...fieldProps("user-role", errors.role)}
          >
            <option value="">Todos los roles</option>
            {roles.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField
          id="user-status"
          label="Filtrar por estado"
          error={errors.status}
          className="w-full sm:w-auto"
        >
          <Select
            id="user-status"
            name="status"
            className="w-full sm:w-auto"
            value={values.status}
            onChange={(event) => update("status", event.target.value)}
            {...fieldProps("user-status", errors.status)}
          >
            <option value="">Todos los estados</option>
            <option value="ACTIVE">Activos</option>
            <option value="INVITED">Invitados</option>
            <option value="SUSPENDED">Suspendidos</option>
          </Select>
        </FilterField>
        <FilterActions
          hasFilters={hasFilters}
          clearHref="/admin/usuarios"
          onClear={() => setValues(emptyUserFilters)}
        />
      </div>
    </form>
  );
}

export function SecurityEventFilterForm({
  initialValues,
  eventTypes,
  actionPath = "/admin/seguridad",
  tabValue = "actividad",
  idPrefix = "security",
  clearHref = "/admin/seguridad?tab=actividad",
}: {
  readonly initialValues: SecurityEventFilterValues;
  readonly eventTypes: readonly { readonly value: string; readonly label: string }[];
  readonly actionPath?: string;
  readonly tabValue?: string;
  readonly idPrefix?: string;
  readonly clearHref?: string;
}) {
  const [values, setValues] = useState(initialValues);
  const errors = validateSecurityEventFilters(
    values,
    eventTypes.map((eventType) => eventType.value),
  );
  const update = (field: keyof SecurityEventFilterValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };
  const hasFilters = Object.values(values).some(Boolean);

  return (
    <form
      action={actionPath}
      noValidate
      onSubmit={(event) => validateSubmission(event, errors)}
      className="mnt-admin-surface rounded-xl border border-border/80 bg-card p-4"
    >
      <input type="hidden" name="tab" value={tabValue} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
        <FilterField id={`${idPrefix}-event-type`} label="Tipo de evento" error={errors.eventType}>
          <Select
            id={`${idPrefix}-event-type`}
            name="eventType"
            value={values.eventType}
            onChange={(event) => update("eventType", event.target.value)}
            {...fieldProps(`${idPrefix}-event-type`, errors.eventType)}
          >
            <option value="">Todos los eventos</option>
            {eventTypes.map((eventType) => (
              <option key={eventType.value} value={eventType.value}>
                {eventType.label}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id={`${idPrefix}-from`} label="Desde" error={errors.from}>
          <Input
            id={`${idPrefix}-from`}
            type="date"
            name="from"
            value={values.from}
            onChange={(event) => update("from", event.target.value)}
            {...fieldProps(`${idPrefix}-from`, errors.from)}
          />
        </FilterField>
        <FilterField id={`${idPrefix}-to`} label="Hasta" error={errors.to}>
          <Input
            id={`${idPrefix}-to`}
            type="date"
            name="to"
            value={values.to}
            onChange={(event) => update("to", event.target.value)}
            {...fieldProps(`${idPrefix}-to`, errors.to)}
          />
        </FilterField>
        <FilterActions
          hasFilters={hasFilters}
          clearHref={clearHref}
          onClear={() => setValues(emptySecurityEventFilters)}
        />
      </div>
    </form>
  );
}
