"use client";

import { startTransition, useActionState, useRef, useState, useSyncExternalStore } from "react";

import { hasUnsafeEmailHtml, type LifecycleStepInput } from "@mundonettech/core";

import {
  focusFirstGrowthError,
  GrowthTextArea,
  GrowthTextField,
} from "@/components/admin/growth-form-controls";
import { GrowthTokenInserter } from "@/components/admin/growth-token-inserter";
import {
  growthDescriptionError,
  growthLifecycleDurationExternalError,
  growthLifecycleStepErrors,
  growthNameError,
  hasGrowthLifecycleStepErrors,
  serializeGrowthLifecycleSteps,
  type GrowthLifecycleStepErrors,
} from "@/components/admin/growth-validation";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { DurationInput, FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  createJourneyAction,
  transitionJourneyAction,
  updateJourneyAction,
} from "@/lib/actions/admin-lifecycle";
import { useHydrated } from "@/lib/use-hydrated";

interface JourneyStepDraft {
  readonly key: string;
  readonly step: LifecycleStepInput;
  readonly touched: {
    readonly subject: boolean;
    readonly htmlBody: boolean;
    readonly textBody: boolean;
  };
}

const firstStep: LifecycleStepInput = {
  position: 0,
  offsetMinutes: 0,
  subject: "Te damos la bienvenida a {{storeName}}",
  htmlBody:
    '<p>Hola {{customerFirstName}}. Queremos ayudarte a encontrar tu próxima tecnología en {{storeName}}.</p><p><a href="{{accountUrl}}">Visitar mi cuenta</a></p><p><a href="{{unsubscribeUrl}}">Dejar de recibir comunicaciones comerciales</a></p>',
  textBody:
    "Hola {{customerFirstName}}. Queremos ayudarte a encontrar tu próxima tecnología en {{storeName}}. Cuenta: {{accountUrl}}. Baja: {{unsubscribeUrl}}",
  variables: ["accountUrl", "customerFirstName", "storeName", "unsubscribeUrl"],
};

const previewTokenValues: Readonly<Record<string, string>> = {
  customerFirstName: "[Nombre del cliente]",
  storeName: "[Nombre de la tienda]",
  accountUrl: "#mi-cuenta",
  unsubscribeUrl: "#baja-comunicaciones",
};

function escapePreviewHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function interpolatePreview(body: string, html: boolean): string {
  return body.replaceAll(/\{\{([a-zA-Z][a-zA-Z0-9]{0,59})\}\}/g, (_match, key: string) => {
    const replacement = previewTokenValues[key] ?? "";
    return html ? escapePreviewHtml(replacement) : replacement;
  });
}

function buildSafeStepPreview(
  step: LifecycleStepInput,
  errors: GrowthLifecycleStepErrors,
): { readonly subject: string; readonly htmlBody: string; readonly textBody: string } | null {
  if (
    errors.subject ||
    errors.htmlBody ||
    errors.textBody ||
    errors.unsubscribe ||
    hasUnsafeEmailHtml(step.htmlBody)
  ) {
    return null;
  }
  const htmlBody = interpolatePreview(step.htmlBody, true);
  if (hasUnsafeEmailHtml(htmlBody)) return null;
  return {
    subject: interpolatePreview(step.subject, false),
    htmlBody,
    textBody: interpolatePreview(step.textBody, false),
  };
}

const savedJourneyMessages = new Map<string, ActionState>();
const savedJourneyListeners = new Set<() => void>();

function subscribeSavedJourneyMessages(listener: () => void): () => void {
  savedJourneyListeners.add(listener);
  return () => {
    savedJourneyListeners.delete(listener);
  };
}

function publishSavedJourneyMessage(key: string, nextState: ActionState): void {
  if (typeof window === "undefined") return;
  savedJourneyMessages.clear();
  savedJourneyMessages.set(key, nextState);
  for (const listener of savedJourneyListeners) listener();
}

function clearSavedJourneyMessage(key: string | null): void {
  if (!key || typeof window === "undefined") return;
  if (savedJourneyMessages.delete(key)) {
    for (const listener of savedJourneyListeners) listener();
  }
}

function getServerJourneyMessage(): ActionState {
  return initialActionState;
}

export function JourneyEditorForm({
  journey,
  segments,
}: {
  journey?: {
    id: string;
    name: string;
    description: string | null;
    segmentId: string;
    version: number;
    steps: LifecycleStepInput[];
  };
  segments: Array<{ id: string; name: string; status: string }>;
}) {
  const hydrated = useHydrated();
  const savedKey = journey ? `${journey.id}:${journey.version}` : null;
  const savedNotice = useSyncExternalStore(
    subscribeSavedJourneyMessages,
    () =>
      savedKey ? (savedJourneyMessages.get(savedKey) ?? initialActionState) : initialActionState,
    getServerJourneyMessage,
  );
  const [stepDrafts, setStepDrafts] = useState<JourneyStepDraft[]>(() =>
    (journey?.steps ?? [firstStep]).map((step, index) => ({
      key: `initial-${index}`,
      step,
      touched: { subject: false, htmlBody: false, textBody: false },
    })),
  );
  const nextStepKey = useRef(stepDrafts.length);
  const [openPreviews, setOpenPreviews] = useState<Readonly<Record<string, boolean>>>({});
  const [name, setName] = useState(journey?.name ?? "");
  const [description, setDescription] = useState(journey?.description ?? "");
  const [segmentId, setSegmentId] = useState(journey?.segmentId ?? "");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [touched, setTouched] = useState({ name: false, description: false, segment: false });

  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = journey
        ? await updateJourneyAction(previous, formData)
        : await createJourneyAction(previous, formData);
      if (result.status === "success") {
        if (journey) {
          publishSavedJourneyMessage(`${journey.id}:${journey.version + 1}`, result);
        } else {
          const resetKey = `reset-${nextStepKey.current++}`;
          setName("");
          setDescription("");
          setSegmentId("");
          setStepDrafts([
            {
              key: resetKey,
              step: firstStep,
              touched: { subject: false, htmlBody: false, textBody: false },
            },
          ]);
          setOpenPreviews({});
          setAttemptedSubmit(false);
          setTouched({ name: false, description: false, segment: false });
        }
      }
      return result;
    },
    initialActionState,
  );

  const steps = stepDrafts.map((draft) => draft.step);
  const prefix = journey ? `journey-${journey.id}` : "journey-new";
  const selectableSegments = segments.filter(
    (segment) => segment.status !== "ARCHIVED" || segment.id === journey?.segmentId,
  );
  const selectedSegment = selectableSegments.find((segment) => segment.id === segmentId);
  const selectedSegmentArchived = selectedSegment?.status === "ARCHIVED";
  const nameError = growthNameError(name);
  const descriptionError = growthDescriptionError(description);
  const segmentError = !segmentId
    ? "Selecciona un segmento de entrada."
    : selectedSegmentArchived
      ? "El segmento seleccionado está archivado. Elige un segmento en borrador o activo antes de guardar."
      : undefined;
  const showSegmentError = Boolean(
    segmentError && (attemptedSubmit || touched.segment || selectedSegmentArchived),
  );
  const stepErrors = steps.map((step, index) =>
    growthLifecycleStepErrors(step, index > 0 ? steps[index - 1]?.offsetMinutes : undefined),
  );
  const serializedSteps = serializeGrowthLifecycleSteps(steps);
  const lastStep = steps[steps.length - 1];
  const hasAvailableSegment = selectableSegments.some((segment) => segment.status !== "ARCHIVED");
  const visibleState = state.status !== "idle" ? state : savedNotice;

  function update(index: number, patch: Partial<LifecycleStepInput>): void {
    clearSavedJourneyMessage(savedKey);
    setStepDrafts((current) =>
      current.map((draft, candidate) =>
        candidate === index ? { ...draft, step: { ...draft.step, ...patch } } : draft,
      ),
    );
  }

  function markStepTouched(index: number, field: keyof JourneyStepDraft["touched"]): void {
    setStepDrafts((current) =>
      current.map((draft, candidate) =>
        candidate === index ? { ...draft, touched: { ...draft.touched, [field]: true } } : draft,
      ),
    );
  }

  function togglePreview(stepKey: string): void {
    setOpenPreviews((current) => ({ ...current, [stepKey]: !current[stepKey] }));
  }

  function addStep(): void {
    clearSavedJourneyMessage(savedKey);
    const previous = stepDrafts[stepDrafts.length - 1]?.step;
    if (
      stepDrafts.length >= 20 ||
      !previous ||
      previous.offsetMinutes < 0 ||
      previous.offsetMinutes >= 525_600
    ) {
      return;
    }
    const newIndex = stepDrafts.length;
    const newKey = `added-${nextStepKey.current++}`;
    setStepDrafts((current) => {
      const last = current[current.length - 1]?.step;
      if (
        current.length >= 20 ||
        !last ||
        last.offsetMinutes < 0 ||
        last.offsetMinutes >= 525_600
      ) {
        return current;
      }
      return [
        ...current,
        {
          key: newKey,
          step: {
            ...firstStep,
            position: current.length,
            offsetMinutes: Math.min(525_600, last.offsetMinutes + 1440),
          },
          touched: { subject: false, htmlBody: false, textBody: false },
        },
      ];
    });
    window.requestAnimationFrame(() => {
      document.getElementById(`${prefix}-step-${newIndex}-offset`)?.focus();
    });
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        clearSavedJourneyMessage(savedKey);
        const form = event.currentTarget;
        setAttemptedSubmit(true);
        const hasStepError = stepErrors.some(hasGrowthLifecycleStepErrors);
        if (
          nameError ||
          descriptionError ||
          segmentError ||
          hasStepError ||
          !serializedSteps ||
          !form.checkValidity()
        ) {
          focusFirstGrowthError(form);
          return;
        }
        const formData = new FormData(form);
        formData.delete("offsetMinutesDraft");
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      {journey ? (
        <>
          <input type="hidden" name="journeyId" value={journey.id} />
          <input type="hidden" name="expectedVersion" value={journey.version} />
        </>
      ) : null}
      <input type="hidden" name="stepsJson" value={serializedSteps} readOnly />
      <div className="grid min-w-0 gap-5 sm:grid-cols-2">
        <GrowthTextField
          id={`${prefix}-name`}
          name="name"
          label="Nombre"
          value={name}
          onChange={(value) => {
            clearSavedJourneyMessage(savedKey);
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
          description="Distingue el objetivo del recorrido sin incluir datos de destinatarios."
          impact="Operación, auditoría y control de versiones."
        />
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`${prefix}-segment`}>
            Segmento de entrada{" "}
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          </Label>
          <Select
            id={`${prefix}-segment`}
            name="segmentId"
            required
            value={segmentId}
            disabled={pending}
            data-invalid={segmentError ? "true" : undefined}
            aria-invalid={showSegmentError ? true : undefined}
            aria-describedby={`${prefix}-segment-hint${
              showSegmentError ? ` ${prefix}-segment-error` : ""
            }`}
            onChange={(event) => {
              clearSavedJourneyMessage(savedKey);
              setSegmentId(event.currentTarget.value);
            }}
            onBlur={() => setTouched((current) => ({ ...current, segment: true }))}
          >
            <option value="" disabled>
              Selecciona un segmento
            </option>
            {selectableSegments.map((segment) => (
              <option key={segment.id} value={segment.id} disabled={segment.status === "ARCHIVED"}>
                {segment.name}
                {segment.status === "ACTIVE"
                  ? ""
                  : segment.status === "DRAFT"
                    ? " (borrador; actívalo antes de activar el recorrido)"
                    : " (archivado; selecciona un segmento activo)"}
              </option>
            ))}
          </Select>
          <FieldHelpHint
            id={`${prefix}-segment-hint`}
            description="Puedes preparar el borrador con un segmento en borrador. Ambos deben estar activos para iniciar envíos."
            impact="Membresía, consentimiento, supresión e inscripción única."
          />
          {showSegmentError ? (
            <p
              id={`${prefix}-segment-error`}
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {segmentError}
            </p>
          ) : null}
          {!hasAvailableSegment ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              No hay segmentos disponibles. Crea uno antes de guardar el recorrido.
            </p>
          ) : null}
        </div>
      </div>
      <GrowthTextArea
        id={`${prefix}-description`}
        name="description"
        label="Objetivo del recorrido"
        value={description}
        onChange={(value) => {
          clearSavedJourneyMessage(savedKey);
          setDescription(value);
        }}
        onBlur={() => setDescription((current) => current.trim())}
        onTouched={() => setTouched((current) => ({ ...current, description: true }))}
        touched={attemptedSubmit || touched.description}
        error={descriptionError}
        maxLength={500}
        disabled={pending}
        description="Explica qué espera lograr la secuencia y qué comunicación recibirá la audiencia."
        impact="Revisión de finalidad, consentimiento y medición del recorrido."
      />
      <div className="min-w-0 space-y-4">
        <div className="space-y-1">
          <h3 className="font-semibold">Pasos y contenido</h3>
          <p className="text-sm text-muted-foreground">
            Usa el catálogo guiado para insertar tokens canónicos. Cada paso debe incluir la baja en
            el HTML o en el texto y tener una espera mayor que el anterior. Al activar, definición y
            pasos quedan sellados.
          </p>
          <p className="text-xs text-muted-foreground">
            {steps.length} de 20 pasos · Impacta en: programación, contenido del correo y
            cancelación segura de envíos.
          </p>
        </div>
        {stepDrafts.map((draft, index) => {
          const { step, touched: stepTouched } = draft;
          const id = `${prefix}-step-${index}`;
          const errors: GrowthLifecycleStepErrors = stepErrors[index] ?? {};
          const htmlError = errors.htmlBody ?? errors.unsubscribe;
          const durationExternalError = growthLifecycleDurationExternalError(
            step.offsetMinutes,
            index > 0 ? steps[index - 1]?.offsetMinutes : undefined,
            attemptedSubmit,
          );
          const previewOpen = Boolean(openPreviews[draft.key]);
          const preview = previewOpen ? buildSafeStepPreview(step, errors) : null;
          return (
            <fieldset
              key={draft.key}
              className="min-w-0 space-y-5 rounded-xl border border-border p-4"
            >
              <legend className="px-1 font-medium">Paso {index + 1}</legend>
              <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_auto]">
                <DurationInput
                  id={`${id}-offset`}
                  name="offsetMinutesDraft"
                  label="Espera desde la inscripción"
                  defaultValue={step.offsetMinutes < 0 ? "" : String(step.offsetMinutes)}
                  minMinutes={index === 0 ? 0 : 1}
                  maxMinutes={525_600}
                  required
                  disabled={pending}
                  error={durationExternalError}
                  onValueChange={(value) =>
                    update(index, { offsetMinutes: value ? Number(value) : -1 })
                  }
                  description={
                    index === 0
                      ? "El primer paso puede enviarse de inmediato o después de una espera."
                      : "Debe programarse después del paso anterior; el máximo es 365 días."
                  }
                  impact="Fecha de cada mensaje e idempotencia del despacho."
                />
                <div className="flex items-start lg:justify-end lg:pt-7">
                  {steps.length > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        clearSavedJourneyMessage(savedKey);
                        setStepDrafts((current) =>
                          current.filter((_draft, candidate) => candidate !== index),
                        );
                      }}
                    >
                      Eliminar paso
                      <span className="sr-only"> {index + 1}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="space-y-3">
                <GrowthTextField
                  id={`${id}-subject`}
                  label="Asunto"
                  value={step.subject}
                  onChange={(value) => update(index, { subject: value })}
                  onTouched={() => markStepTouched(index, "subject")}
                  error={errors.subject}
                  touched={attemptedSubmit || stepTouched.subject}
                  required
                  maxLength={200}
                  showCounter
                  disabled={pending}
                  description="Escribe un asunto claro y usa solo tokens del catálogo."
                  impact="Entrega y reconocimiento del correo."
                />
                <GrowthTokenInserter
                  editorId={`${id}-subject`}
                  context="subject"
                  value={step.subject}
                  onChange={(value) => update(index, { subject: value })}
                  disabled={pending}
                />
              </div>
              <div className="space-y-3">
                <GrowthTextArea
                  id={`${id}-html`}
                  label="Cuerpo HTML"
                  value={step.htmlBody}
                  onChange={(value) => update(index, { htmlBody: value })}
                  onTouched={() => markStepTouched(index, "htmlBody")}
                  error={htmlError}
                  touched={attemptedSubmit || stepTouched.htmlBody}
                  required
                  rows={7}
                  maxLength={50_000}
                  mono
                  spellCheck={false}
                  disabled={pending}
                  description="No incluyas scripts, formularios, iframes ni URLs activas inseguras. Para enlaces, ubica el cursor dentro de href."
                  impact="Seguridad del correo, accesibilidad y baja duradera."
                />
                <GrowthTokenInserter
                  editorId={`${id}-html`}
                  context="html"
                  value={step.htmlBody}
                  onChange={(value) => update(index, { htmlBody: value })}
                  disabled={pending}
                />
              </div>
              <div className="space-y-3">
                <GrowthTextArea
                  id={`${id}-text`}
                  label="Versión de texto"
                  value={step.textBody}
                  onChange={(value) => update(index, { textBody: value })}
                  onTouched={() => markStepTouched(index, "textBody")}
                  error={errors.textBody}
                  touched={attemptedSubmit || stepTouched.textBody}
                  required
                  rows={5}
                  maxLength={20_000}
                  disabled={pending}
                  description="Conserva una alternativa completa para clientes que no muestran HTML."
                  impact="Legibilidad, entrega y acceso a la baja sin depender del HTML."
                />
                <GrowthTokenInserter
                  editorId={`${id}-text`}
                  context="text"
                  value={step.textBody}
                  onChange={(value) => update(index, { textBody: value })}
                  disabled={pending}
                />
              </div>
              <div className="space-y-3 border-t border-border pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded={previewOpen}
                  aria-controls={`${id}-preview`}
                  disabled={pending}
                  onClick={() => togglePreview(draft.key)}
                >
                  {previewOpen ? "Ocultar vista previa" : "Ver vista previa segura"}
                  <span className="sr-only"> del paso {index + 1}</span>
                </Button>
                {previewOpen ? (
                  <section
                    id={`${id}-preview`}
                    aria-label={`Vista previa del paso ${index + 1}`}
                    className="min-w-0 space-y-3 rounded-xl border border-border bg-secondary/20 p-4"
                  >
                    <p className="text-xs text-muted-foreground">
                      Marco aislado sin scripts ni envío de formularios. Los textos entre corchetes
                      indican variables de ejemplo sin datos personales reales.
                    </p>
                    {preview ? (
                      <>
                        <p className="text-sm break-words">
                          <strong>Asunto:</strong> {preview.subject}
                        </p>
                        <iframe
                          title={`Vista previa HTML del paso ${index + 1}`}
                          sandbox=""
                          srcDoc={`<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><title>Vista previa del paso ${index + 1}</title></head><body>${preview.htmlBody}</body></html>`}
                          className="min-h-56 w-full min-w-0 rounded-lg border border-border bg-background"
                        />
                        <pre className="max-h-56 overflow-auto rounded-lg bg-background p-3 text-xs break-words whitespace-pre-wrap">
                          {preview.textBody}
                        </pre>
                      </>
                    ) : (
                      <p
                        role="status"
                        className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground"
                      >
                        Corrige los campos marcados para generar la vista previa segura.
                      </p>
                    )}
                  </section>
                ) : null}
              </div>
            </fieldset>
          );
        })}
        <Button
          type="button"
          variant="outline"
          disabled={
            pending ||
            steps.length >= 20 ||
            !lastStep ||
            lastStep.offsetMinutes < 0 ||
            lastStep.offsetMinutes >= 525_600
          }
          onClick={addStep}
        >
          Añadir paso
        </Button>
      </div>
      <Button type="submit" disabled={!hydrated || pending || !hasAvailableSegment}>
        {pending ? "Guardando…" : journey ? "Actualizar borrador" : "Crear recorrido"}
      </Button>
      <FormMessage state={visibleState} />
    </form>
  );
}

type JourneyTransitionKind = "ACTIVATE" | "PAUSE" | "RESUME" | "ARCHIVE";

const journeyTransitionCopy: Readonly<
  Record<
    JourneyTransitionKind,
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
      "El recorrido pasará a estado activo y sus pasos quedarán sellados de forma irreversible. El programador comenzará a inscribir y despachar correos a los miembros elegibles.",
    confirmLabel: "Confirmar activación",
    tone: "primary",
  },
  PAUSE: {
    title: "Confirmar pausa del recorrido",
    description:
      "Se detendrá temporalmente el despacho de nuevos envíos y los correos en cola quedarán en espera hasta que reanudes el recorrido.",
    confirmLabel: "Confirmar pausa",
    tone: "primary",
  },
  RESUME: {
    title: "Confirmar reanudación del recorrido",
    description:
      "El recorrido volverá a estar activo y los envíos diferidos retomarán su despacho tras revalidar consentimiento y supresión.",
    confirmLabel: "Confirmar reanudación",
    tone: "primary",
  },
  ARCHIVE: {
    title: "Confirmar archivo del recorrido",
    description:
      "El recorrido quedará archivado de forma irreversible y todas sus inscripciones y envíos pendientes serán cancelados.",
    confirmLabel: "Confirmar archivo",
    tone: "destructive",
  },
};

export function JourneyStateButtons({
  journey,
}: {
  journey: {
    id: string;
    version: number;
    status: "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
  };
}) {
  const hydrated = useHydrated();
  const [pendingTransition, setPendingTransition] = useState<{
    readonly action: JourneyTransitionKind;
    readonly version: number;
  } | null>(null);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await transitionJourneyAction(previous, formData);
      setPendingTransition(null);
      return result;
    },
    initialActionState,
  );
  const actions: ReadonlyArray<{ readonly action: JourneyTransitionKind; readonly label: string }> =
    journey.status === "DRAFT"
      ? [{ action: "ACTIVATE", label: "Activar y sellar" }]
      : journey.status === "ACTIVE"
        ? [{ action: "PAUSE", label: "Pausar envíos" }]
        : journey.status === "PAUSED"
          ? [{ action: "RESUME", label: "Reanudar envíos" }]
          : [];
  const transitionDialog = pendingTransition
    ? journeyTransitionCopy[pendingTransition.action]
    : null;

  return (
    <div className="space-y-3">
      {journey.status !== "ARCHIVED" ? (
        <form
          method="post"
          onSubmit={(event) => event.preventDefault()}
          aria-busy={pending}
          className="flex flex-wrap gap-2"
        >
          <input type="hidden" name="journeyId" value={journey.id} />
          <input type="hidden" name="expectedVersion" value={journey.version} />
          {actions.map((item) => (
            <Button
              key={item.action}
              type="button"
              disabled={!hydrated || pending}
              onClick={() =>
                setPendingTransition({ action: item.action, version: journey.version })
              }
            >
              {item.label}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={!hydrated || pending}
            onClick={() => setPendingTransition({ action: "ARCHIVE", version: journey.version })}
          >
            Archivar recorrido
          </Button>
        </form>
      ) : null}
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={pendingTransition !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTransition(null);
        }}
        title={transitionDialog?.title ?? ""}
        description={transitionDialog?.description ?? ""}
        confirmLabel={transitionDialog?.confirmLabel ?? "Confirmar"}
        tone={transitionDialog?.tone ?? "primary"}
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !pendingTransition) return;
          const formData = new FormData();
          formData.set("journeyId", journey.id);
          formData.set("expectedVersion", String(pendingTransition.version));
          formData.set("action", pendingTransition.action);
          startTransition(() => action(formData));
        }}
      />
    </div>
  );
}
