"use client";

import { startTransition, useActionState, useState, useSyncExternalStore } from "react";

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
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, FieldHelpHint, StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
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

const emptyRanges: GrowthSegmentRangeValues = {
  minFrequency: "",
  maxFrequency: "",
  minNetLtvCents: "",
  maxNetLtvCents: "",
  lastPurchaseWithinDays: "",
  lastPurchaseOlderThanDays: "",
};

const savedSegmentMessages = new Map<string, ActionState>();
const savedSegmentListeners = new Set<() => void>();

function subscribeSavedSegmentMessages(listener: () => void): () => void {
  savedSegmentListeners.add(listener);
  return () => {
    savedSegmentListeners.delete(listener);
  };
}

function publishSavedSegmentMessage(key: string, nextState: ActionState): void {
  if (typeof window === "undefined") return;
  savedSegmentMessages.clear();
  savedSegmentMessages.set(key, nextState);
  for (const listener of savedSegmentListeners) listener();
}

function clearSavedSegmentMessage(key: string | null): void {
  if (!key || typeof window === "undefined") return;
  if (savedSegmentMessages.delete(key)) {
    for (const listener of savedSegmentListeners) listener();
  }
}

function getServerSegmentMessage(): ActionState {
  return initialActionState;
}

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
  const savedKey = segment ? `${segment.id}:${segment.version}` : null;
  const savedNotice = useSyncExternalStore(
    subscribeSavedSegmentMessages,
    () =>
      savedKey ? (savedSegmentMessages.get(savedKey) ?? initialActionState) : initialActionState,
    getServerSegmentMessage,
  );
  const definition = segment?.definition ?? emptyDefinition;
  const prefix = segment ? `segment-${segment.id}` : "segment-new";
  const [createResetKey, setCreateResetKey] = useState(0);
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

  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = segment
        ? await updateSegmentAction(previous, formData)
        : await createSegmentAction(previous, formData);
      if (result.status === "success") {
        if (segment) {
          publishSavedSegmentMessage(`${segment.id}:${segment.version + 1}`, result);
        } else {
          setName("");
          setDescription("");
          setRfmClass("");
          setRanges(emptyRanges);
          setAttemptedSubmit(false);
          setTouched({ name: false, description: false });
          setCreateResetKey((current) => current + 1);
        }
      }
      return result;
    },
    initialActionState,
  );

  const nameError = growthNameError(name);
  const descriptionError = growthDescriptionError(description);
  const rangeErrors = growthSegmentRangeErrors(ranges);
  const visibleState = state.status !== "idle" ? state : savedNotice;

  function updateRange(key: keyof GrowthSegmentRangeValues, value: string): void {
    clearSavedSegmentMessage(savedKey);
    setRanges((current) => ({ ...current, [key]: value }));
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        clearSavedSegmentMessage(savedKey);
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
          onChange={(value) => {
            clearSavedSegmentMessage(savedKey);
            setName(value);
          }}
          onBlur={() => setName((current) => current.trim())}
          onTouched={() => setTouched((current) => ({ ...current, name: true }))}
          touched={attemptedSubmit || touched.name}
          error={nameError}
          required
          minLength={2}
          maxLength={120}
          showCounter
          disabled={pending}
          description="Usa un propósito reconocible para quienes operan CRM y ciclo de vida."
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
            onChange={(event) => {
              clearSavedSegmentMessage(savedKey);
              setRfmClass(event.currentTarget.value);
            }}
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
        onChange={(value) => {
          clearSavedSegmentMessage(savedKey);
          setDescription(value);
        }}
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
      <fieldset
        key={`freq-${createResetKey}`}
        className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2"
      >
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
      <fieldset
        key={`ltv-${createResetKey}`}
        className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2"
      >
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
      <fieldset
        key={`recency-${createResetKey}`}
        className="grid min-w-0 gap-5 rounded-lg border border-border p-4 sm:grid-cols-2"
      >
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
      <FormMessage state={visibleState} />
    </form>
  );
}

type SegmentTransitionKind = "ACTIVATE" | "ARCHIVE";

const segmentTransitionCopy: Readonly<
  Record<
    SegmentTransitionKind,
    {
      readonly title: string;
      readonly description: string;
      readonly confirmLabel: string;
      readonly tone: "primary" | "destructive";
    }
  >
> = {
  ACTIVATE: {
    title: "Confirmar activación y sellado",
    description:
      "El segmento pasará a estado activo y su definición quedará sellada de forma irreversible. Ya no podrás editar los criterios de este borrador.",
    confirmLabel: "Confirmar activación",
    tone: "primary",
  },
  ARCHIVE: {
    title: "Confirmar archivo del segmento",
    description:
      "El segmento quedará archivado de forma irreversible y todos sus miembros actuales registrarán salida en la evidencia histórica.",
    confirmLabel: "Confirmar archivo",
    tone: "destructive",
  },
};

export function SegmentStateButtons({
  segment,
}: {
  segment: { id: string; version: number; status: "DRAFT" | "ACTIVE" | "ARCHIVED" };
}) {
  const hydrated = useHydrated();
  const [pendingTransition, setPendingTransition] = useState<{
    readonly action: SegmentTransitionKind;
    readonly version: number;
  } | null>(null);
  const [confirmRefreshOpen, setConfirmRefreshOpen] = useState(false);

  const [transitionState, transition, transitioning] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await transitionSegmentAction(previous, formData);
      setPendingTransition(null);
      return result;
    },
    initialActionState,
  );
  const [refreshState, refresh, refreshing] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await refreshSegmentAction(previous, formData);
      setConfirmRefreshOpen(false);
      return result;
    },
    initialActionState,
  );

  const transitionDialog = pendingTransition
    ? segmentTransitionCopy[pendingTransition.action]
    : null;

  return (
    <div className="space-y-3">
      {segment.status !== "ARCHIVED" ? (
        <form
          method="post"
          onSubmit={(event) => event.preventDefault()}
          aria-busy={transitioning}
          className="flex flex-wrap gap-2"
        >
          <input type="hidden" name="segmentId" value={segment.id} />
          <input type="hidden" name="expectedVersion" value={segment.version} />
          {segment.status === "DRAFT" ? (
            <Button
              type="button"
              disabled={!hydrated || transitioning}
              onClick={() => setPendingTransition({ action: "ACTIVATE", version: segment.version })}
            >
              Activar y sellar
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={!hydrated || transitioning}
            onClick={() => setPendingTransition({ action: "ARCHIVE", version: segment.version })}
          >
            Archivar segmento
          </Button>
        </form>
      ) : null}
      <FormMessage state={transitionState} />
      {segment.status === "ACTIVE" ? (
        <form method="post" onSubmit={(event) => event.preventDefault()} aria-busy={refreshing}>
          <input type="hidden" name="segmentId" value={segment.id} />
          <Button
            type="button"
            variant="secondary"
            disabled={!hydrated || refreshing}
            onClick={() => setConfirmRefreshOpen(true)}
          >
            {refreshing ? "Evaluando…" : "Evaluar miembros ahora"}
          </Button>
        </form>
      ) : null}
      <FormMessage state={refreshState} />
      <AdminConfirmDialog
        open={pendingTransition !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTransition(null);
        }}
        title={transitionDialog?.title ?? ""}
        description={transitionDialog?.description ?? ""}
        confirmLabel={transitionDialog?.confirmLabel ?? "Confirmar"}
        tone={transitionDialog?.tone ?? "primary"}
        busy={transitioning}
        onConfirm={() => {
          if (!hydrated || transitioning || !pendingTransition) return;
          const formData = new FormData();
          formData.set("segmentId", segment.id);
          formData.set("expectedVersion", String(pendingTransition.version));
          formData.set("action", pendingTransition.action);
          startTransition(() => transition(formData));
        }}
      />
      <AdminConfirmDialog
        open={confirmRefreshOpen}
        onOpenChange={setConfirmRefreshOpen}
        title="Confirmar evaluación de miembros"
        description="Se recalcularán las entradas y salidas del segmento con base en capturas, reembolsos, consentimiento vigente y supresiones. Las cuentas que salgan cancelarán sus inscripciones activas asociadas."
        confirmLabel="Confirmar evaluación"
        tone="primary"
        busy={refreshing}
        onConfirm={() => {
          if (!hydrated || refreshing) return;
          const formData = new FormData();
          formData.set("segmentId", segment.id);
          startTransition(() => refresh(formData));
        }}
      />
    </div>
  );
}
