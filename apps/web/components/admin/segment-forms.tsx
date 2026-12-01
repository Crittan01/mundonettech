"use client";

import { startTransition, useActionState, useState } from "react";

import { rfmClassLabels, type CustomerSegmentDefinition } from "@mundonettech/core";

import {
  focusFirstGrowthError,
  GrowthTextArea,
  GrowthTextField,
} from "@/components/admin/growth-form-controls";
import {
  growthDescriptionError,
  growthNameError,
  growthSegmentRangeErrors,
  type GrowthSegmentRangeValues,
} from "@/components/admin/growth-validation";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, FieldHelpHint, StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState } from "@/lib/action-state";
import {
  createSegmentAction,
  refreshSegmentAction,
  transitionSegmentAction,
  updateSegmentAction,
} from "@/lib/actions/admin-lifecycle";
import { useHydrated } from "@/lib/use-hydrated";

const emptyDefinition: CustomerSegmentDefinition = {
  minFrequency: null,
  maxFrequency: null,
  minNetLtvCents: null,
  maxNetLtvCents: null,
  lastPurchaseWithinDays: null,
  lastPurchaseOlderThanDays: null,
  rfmClass: null,
};

export function SegmentEditorForm({
  segment,
}: {
  segment?: {
    id: string;
    name: string;
    description: string | null;
    version: number;
    definition: CustomerSegmentDefinition;
  };
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    segment ? updateSegmentAction : createSegmentAction,
    initialActionState,
  );
  const definition = segment?.definition ?? emptyDefinition;
  const prefix = segment ? `segment-${segment.id}` : "segment-new";
  const [name, setName] = useState(segment?.name ?? "");
  const [description, setDescription] = useState(segment?.description ?? "");
  const [rfmClass, setRfmClass] = useState(definition.rfmClass ?? "");
  const [ranges, setRanges] = useState<GrowthSegmentRangeValues>({
    minFrequency: definition.minFrequency?.toString() ?? "",
    maxFrequency: definition.maxFrequency?.toString() ?? "",
    minNetLtvCents: definition.minNetLtvCents ?? "",
    maxNetLtvCents: definition.maxNetLtvCents ?? "",
    lastPurchaseWithinDays: definition.lastPurchaseWithinDays?.toString() ?? "",
    lastPurchaseOlderThanDays: definition.lastPurchaseOlderThanDays?.toString() ?? "",
  });
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [touched, setTouched] = useState({ name: false, description: false });
  const nameError = growthNameError(name);
  const descriptionError = growthDescriptionError(description);
  const rangeErrors = growthSegmentRangeErrors(ranges);

  function updateRange(key: keyof GrowthSegmentRangeValues, value: string): void {
    setRanges((current) => ({ ...current, [key]: value }));
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        setAttemptedSubmit(true);
        const hasRangeError = Object.values(rangeErrors).some((error) => error !== undefined);
        if (nameError || descriptionError || hasRangeError || !form.checkValidity()) {
          focusFirstGrowthError(form);
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      {segment ? (
        <>
          <input type="hidden" name="segmentId" value={segment.id} />
          <input type="hidden" name="expectedVersion" value={segment.version} />
        </>
      ) : null}
      <div className="grid min-w-0 gap-5 sm:grid-cols-2">
        <GrowthTextField
          id={`${prefix}-name`}
          name="name"
          label="Nombre"
          value={name}
          onChange={setName}
          onBlur={() => setName((current) => current.trim())}
          onTouched={() => setTouched((current) => ({ ...current, name: true }))}
          touched={attemptedSubmit || touched.name}
          error={nameError}
          required
          minLength={2}
          maxLength={120}
          showCounter
          disabled={pending}
          description="Usa un propósito reconocible para quienes operan CRM y Lifecycle."
          impact="Trazabilidad, selección del segmento y auditoría."
        />
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${prefix}-rfm`}>Clase RFM</Label>
          <Select
            id={`${prefix}-rfm`}
            name="rfmClass"
            value={rfmClass}
            disabled={pending}
            aria-describedby={`${prefix}-rfm-hint`}
            onChange={(event) => setRfmClass(event.currentTarget.value)}
          >
            <option value="">Cualquier clase</option>
            {Object.entries(rfmClassLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <FieldHelpHint
            id={`${prefix}-rfm-hint`}
            description="La clase se calcula con compras pagadas, recencia y valor neto; no se asigna manualmente a cada cliente."
            impact="Pertenencia a la audiencia y elegibilidad de los recorridos."
          />
        </div>
      </div>
      <GrowthTextArea
        id={`${prefix}-description`}
        name="description"
        label="Descripción y finalidad"
        value={description}
        onChange={setDescription}
        onBlur={() => setDescription((current) => current.trim())}
        onTouched={() => setTouched((current) => ({ ...current, description: true }))}
        touched={attemptedSubmit || touched.description}
        error={descriptionError}
        maxLength={500}
        disabled={pending}
        placeholder="Explica qué comunicación recibirá este grupo y por qué."
        description="Documenta una finalidad comercial concreta; la membresía siempre exige consentimiento vigente y ausencia de supresión."
        impact="Consentimiento, revisión de audiencias y evidencia de entradas y salidas."
      />
      <fieldset className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Pedidos pagados</legend>
        <StrictIntegerInput
          id={`${prefix}-min-frequency`}
          name="minFrequency"
          label="Frecuencia mínima"
          defaultValue={ranges.minFrequency}
          min={0}
          max={2_147_483_647}
          suffix="pedidos"
          optional
          disabled={pending}
          onValueChange={(value) => updateRange("minFrequency", value)}
          description="Cantidad mínima de pedidos pagados. Déjala vacía para no aplicar un límite inferior."
          impact="Entrada y permanencia en el segmento."
        />
        <StrictIntegerInput
          id={`${prefix}-max-frequency`}
          name="maxFrequency"
          label="Frecuencia máxima"
          defaultValue={ranges.maxFrequency}
          min={0}
          max={2_147_483_647}
          suffix="pedidos"
          optional
          disabled={pending}
          error={rangeErrors.maxFrequency}
          onValueChange={(value) => updateRange("maxFrequency", value)}
          description="Cantidad máxima de pedidos pagados. Déjala vacía para no aplicar un límite superior."
          impact="Exclusión de cuentas que superen la frecuencia definida."
        />
      </fieldset>
      <fieldset className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">LTV neto en COP</legend>
        <CopCurrencyInput
          id={`${prefix}-min-ltv`}
          name="minNetLtvCents"
          label="Mínimo"
          defaultValue={ranges.minNetLtvCents}
          optional
          disabled={pending}
          onValueChange={(value) => updateRange("minNetLtvCents", value)}
          description="Valor neto mínimo de capturas menos anulaciones y reembolsos completados."
          impact="Analítica RFM/LTV y membresía evaluada con importes exactos."
        />
        <CopCurrencyInput
          id={`${prefix}-max-ltv`}
          name="maxNetLtvCents"
          label="Máximo"
          defaultValue={ranges.maxNetLtvCents}
          optional
          disabled={pending}
          error={rangeErrors.maxNetLtvCents}
          onValueChange={(value) => updateRange("maxNetLtvCents", value)}
          description="Valor neto máximo. Déjalo vacío para no aplicar un límite superior."
          impact="Segmentación por valor real sin redondeos intermedios."
        />
      </fieldset>
      <fieldset className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Recencia de la última captura</legend>
        <StrictIntegerInput
          id={`${prefix}-within`}
          name="lastPurchaseWithinDays"
          label="Compró en los últimos N días"
          defaultValue={ranges.lastPurchaseWithinDays}
          min={1}
          max={36_500}
          suffix="días"
          optional
          disabled={pending}
          onValueChange={(value) => updateRange("lastPurchaseWithinDays", value)}
          description="Incluye la última compra hasta este número de días. Combinado con el otro límite, forma una ventana."
          impact="Recencia usada por la evaluación de miembros."
        />
        <StrictIntegerInput
          id={`${prefix}-older`}
          name="lastPurchaseOlderThanDays"
          label="La última compra supera N días"
          defaultValue={ranges.lastPurchaseOlderThanDays}
          min={0}
          max={36_500}
          suffix="días"
          optional
          disabled={pending}
          error={rangeErrors.lastPurchaseOlderThanDays}
          onValueChange={(value) => updateRange("lastPurchaseOlderThanDays", value)}
          description="Exige que la última compra sea anterior a este límite. Debe dejar al menos un día dentro de la ventana."
          impact="Audiencias de reactivación sin ventanas vacías."
        />
      </fieldset>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : segment ? "Actualizar borrador" : "Crear segmento"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function SegmentStateButtons({
  segment,
}: {
  segment: { id: string; version: number; status: "DRAFT" | "ACTIVE" | "ARCHIVED" };
}) {
  const hydrated = useHydrated();
  const [transitionState, transition, transitioning] = useActionState(
    transitionSegmentAction,
    initialActionState,
  );
  const [refreshState, refresh, refreshing] = useActionState(
    refreshSegmentAction,
    initialActionState,
  );
  return (
    <div className="space-y-3">
      {segment.status !== "ARCHIVED" ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || transitioning) return;
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const formData = new FormData(event.currentTarget);
            if (
              (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) &&
              submitter.name
            ) {
              formData.append(submitter.name, submitter.value);
            }
            startTransition(() => transition(formData));
          }}
          aria-busy={transitioning}
          className="flex flex-wrap gap-2"
        >
          <input type="hidden" name="segmentId" value={segment.id} />
          <input type="hidden" name="expectedVersion" value={segment.version} />
          {segment.status === "DRAFT" ? (
            <Button
              type="submit"
              name="action"
              value="ACTIVATE"
              disabled={!hydrated || transitioning}
            >
              Activar y sellar
            </Button>
          ) : null}
          <Button
            type="submit"
            name="action"
            value="ARCHIVE"
            variant="outline"
            disabled={!hydrated || transitioning}
          >
            Archivar segmento
          </Button>
        </form>
      ) : null}
      <FormMessage state={transitionState} />
      {segment.status === "ACTIVE" ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || refreshing) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => refresh(formData));
          }}
          aria-busy={refreshing}
        >
          <input type="hidden" name="segmentId" value={segment.id} />
          <Button type="submit" variant="secondary" disabled={!hydrated || refreshing}>
            {refreshing ? "Evaluando…" : "Evaluar miembros ahora"}
          </Button>
        </form>
      ) : null}
      <FormMessage state={refreshState} />
    </div>
  );
}
