"use client";

import { formatCopCents } from "@mundonettech/core";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import {
  InlineField,
  InlineTextarea,
  submitValidatedForm,
} from "@/components/admin/crm-b2b-fields";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  activateB2bPriceListAction,
  archiveB2bPriceListAction,
  assignB2bOrganizationPriceListAction,
  createB2bPriceListAction,
  removeB2bPriceListItemAction,
  updateB2bPriceListAction,
  upsertB2bPriceListItemAction,
} from "@/lib/actions/admin-b2b";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  dateRangeError,
  localDateTimeError,
  priceListCodeError,
  skuFieldError,
} from "@/lib/crm-b2b-validation";
import { useHydrated } from "@/lib/use-hydrated";

function submitWithTransition(
  event: React.FormEvent<HTMLFormElement>,
  action: (formData: FormData) => void,
  pending: boolean,
  hydrated: boolean,
) {
  submitValidatedForm(event, action, pending, undefined, hydrated);
}

export interface B2bPriceListFormView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly version: number;
  readonly validFromInput: string;
  readonly validToInput: string;
}

function PriceListFields({
  record,
  values,
  disabled = false,
}: {
  record?: B2bPriceListFormView;
  values?: Record<string, string> | undefined;
  disabled?: boolean;
}) {
  const suffix = record?.id ?? "new";
  const [validFrom, setValidFrom] = useState(values?.validFrom ?? record?.validFromInput ?? "");
  const [validTo, setValidTo] = useState(values?.validTo ?? record?.validToInput ?? "");
  const rangeError = dateRangeError(validFrom, validTo);
  return (
    <>
      <InlineField
        id={`price-code-${suffix}`}
        name="code"
        label="Código"
        defaultValue={values?.code ?? record?.code}
        description="Se normaliza a mayúsculas y distingue esta lista en asignaciones y propuestas."
        maxLength={40}
        disabled={disabled}
        required
        validator={priceListCodeError}
        normalizeOnBlur={(value) => value.trim().toUpperCase()}
      />
      <InlineField
        id={`price-name-${suffix}`}
        name="name"
        label="Nombre"
        defaultValue={values?.name ?? record?.name}
        minLength={2}
        maxLength={160}
        disabled={disabled}
        required
      />
      <InlineTextarea
        id={`price-description-${suffix}`}
        name="description"
        label="Descripción (opcional)"
        defaultValue={values?.description ?? record?.description ?? ""}
        maxLength={500}
        rows={2}
        disabled={disabled}
        className="sm:col-span-2"
      />
      <InlineField
        id={`price-from-${suffix}`}
        name="validFrom"
        label="Vigente desde (opcional)"
        type="datetime-local"
        defaultValue={validFrom}
        disabled={disabled}
        onValueChange={setValidFrom}
        validator={(value) => localDateTimeError(value, "el inicio de vigencia", false)}
      />
      <InlineField
        id={`price-to-${suffix}`}
        name="validTo"
        label="Vigente hasta (opcional)"
        type="datetime-local"
        defaultValue={validTo}
        disabled={disabled}
        error={rangeError}
        onValueChange={setValidTo}
        validator={(value) => localDateTimeError(value, "el fin de vigencia", false)}
      />
    </>
  );
}

export function B2bPriceListCreateForm() {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createB2bPriceListAction, initialActionState);
  const [resetKey, setResetKey] = useState(0);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      setResetKey((current) => current + 1);
    }
  }, [state]);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
      aria-busy={pending}
    >
      <PriceListFields key={resetKey} values={state.values} disabled={pending} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Creando…" : "Crear lista en borrador"}
      </Button>
    </form>
  );
}

export function B2bPriceListEditForm({ record }: { readonly record: B2bPriceListFormView }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(updateB2bPriceListAction, initialActionState);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
      aria-busy={pending}
    >
      <input type="hidden" name="priceListId" value={record.id} />
      <input type="hidden" name="expectedVersion" value={record.version} />
      <PriceListFields record={record} values={state.values} disabled={pending} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : "Guardar datos del borrador"}
      </Button>
    </form>
  );
}

export function B2bPriceListStatusForms({ record }: { readonly record: B2bPriceListFormView }) {
  const hydrated = useHydrated();
  const [activateState, activateAction, activating] = useActionState(
    activateB2bPriceListAction,
    initialActionState,
  );
  const [archiveState, archiveAction, archiving] = useActionState(
    archiveB2bPriceListAction,
    initialActionState,
  );
  const [pendingArchiveFormData, setPendingArchiveFormData] = useState<FormData | null>(null);
  return (
    <div className="space-y-3">
      {record.status === "DRAFT" ? (
        <form
          method="post"
          noValidate
          onSubmit={(event) => submitWithTransition(event, activateAction, activating, hydrated)}
          aria-busy={activating}
        >
          <input type="hidden" name="priceListId" value={record.id} />
          <input type="hidden" name="expectedVersion" value={record.version} />
          <Button type="submit" disabled={!hydrated || activating}>
            {activating ? "Activando…" : "Activar lista"}
          </Button>
          <FormMessage state={activateState} />
        </form>
      ) : null}
      {record.status !== "ARCHIVED" ? (
        <form
          method="post"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || archiving) return;
            setPendingArchiveFormData(new FormData(event.currentTarget));
          }}
          aria-busy={archiving}
        >
          <input type="hidden" name="priceListId" value={record.id} />
          <input type="hidden" name="expectedVersion" value={record.version} />
          <Button type="submit" variant="outline" disabled={!hydrated || archiving}>
            {archiving ? "Archivando…" : "Archivar si no tiene organizaciones"}
          </Button>
          <FormMessage state={archiveState} />
          <AdminConfirmDialog
            open={pendingArchiveFormData !== null}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setPendingArchiveFormData(null);
            }}
            title="Confirmar archivo de lista de precios"
            description="La lista quedará archivada y no podrá asignarse a nuevas organizaciones ni editarse."
            confirmLabel="Archivar lista"
            tone="destructive"
            busy={archiving}
            onConfirm={() => {
              if (!pendingArchiveFormData || archiving) return;
              const nextFormData = pendingArchiveFormData;
              setPendingArchiveFormData(null);
              startTransition(() => archiveAction(nextFormData));
            }}
          />
        </form>
      ) : null}
    </div>
  );
}

export function B2bPriceListItemForm({
  priceListId,
  expectedVersion,
}: {
  readonly priceListId: string;
  readonly expectedVersion: number;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(upsertB2bPriceListItemAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [state]);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      className="grid min-w-0 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      aria-busy={pending}
    >
      <input type="hidden" name="priceListId" value={priceListId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      <InlineField
        id={`item-sku-${priceListId}`}
        name="sku"
        label="SKU activo"
        defaultValue={state.values?.sku}
        maxLength={64}
        disabled={pending}
        required
        validator={skuFieldError}
        normalizeOnBlur={(value) => value.trim().toUpperCase()}
      />
      <CopCurrencyInput
        id={`item-price-${priceListId}`}
        name="unitPrice"
        label="Precio unitario (COP)"
        defaultValue={state.values?.unitPrice}
        description="Valor por unidad para esta lista. No puede superar el precio de catálogo."
        disabled={pending}
        required
      />
      <Button type="submit" disabled={!hydrated || pending} className="w-full sm:mt-6 sm:w-auto">
        {pending ? "Guardando…" : "Guardar precio"}
      </Button>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function B2bRemovePriceListItemForm({
  priceListId,
  itemId,
  expectedVersion,
  sku,
  priceCents,
}: {
  readonly priceListId: string;
  readonly itemId: string;
  readonly expectedVersion: number;
  readonly sku: string;
  readonly priceCents: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(removeB2bPriceListItemAction, initialActionState);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
      <p className="text-sm">
        <span className="font-mono">{sku}</span> · {formatCopCents(priceCents)}
      </p>
      <form
        method="post"
        noValidate
        onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
        aria-busy={pending}
      >
        <input type="hidden" name="priceListId" value={priceListId} />
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="expectedVersion" value={expectedVersion} />
        <Button type="submit" size="sm" variant="outline" disabled={!hydrated || pending}>
          {pending ? "Retirando…" : "Retirar"}
        </Button>
      </form>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </div>
  );
}

export function B2bOrganizationAssignmentForm({
  organization,
  activeLists,
}: {
  readonly organization: {
    id: string;
    legalName: string;
    priceListId: string | null;
    version: number;
  };
  readonly activeLists: readonly B2bPriceListFormView[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    assignB2bOrganizationPriceListAction,
    initialActionState,
  );
  const [selectedId, setSelectedId] = useState(organization.priceListId ?? "");
  const selected = activeLists.find((list) => list.id === selectedId);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      className="grid min-w-0 items-end gap-4 rounded-lg border border-border p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      aria-busy={pending}
    >
      <input type="hidden" name="organizationId" value={organization.id} />
      <input type="hidden" name="expectedOrganizationVersion" value={organization.version} />
      <input type="hidden" name="expectedPriceListVersion" value={selected?.version ?? 0} />
      <p className="flex items-center text-sm font-medium sm:min-h-11">{organization.legalName}</p>
      <div className="space-y-2">
        <Label htmlFor={`org-list-${organization.id}`}>Lista asignada</Label>
        <Select
          id={`org-list-${organization.id}`}
          name="priceListId"
          value={selectedId}
          onChange={(event) => setSelectedId(event.target.value)}
          disabled={pending}
        >
          <option value="">Sin lista</option>
          {activeLists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.code} · {list.name}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : "Asignar"}
      </Button>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
