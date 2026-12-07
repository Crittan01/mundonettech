"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import type { LifecycleStepInput } from "@mundonettech/core";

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
import { FormMessage } from "@/components/auth/form-message";
import { DurationInput, FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState } from "@/lib/action-state";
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
  const [state, action, pending] = useActionState(
    journey ? updateJourneyAction : createJourneyAction,
    initialActionState,
  );
  const [stepDrafts, setStepDrafts] = useState<JourneyStepDraft[]>(() =>
    (journey?.steps ?? [firstStep]).map((step, index) => ({
      key: `initial-${index}`,
      step,
      touched: { subject: false, htmlBody: false, textBody: false },
    })),
  );
  const nextStepKey = useRef(stepDrafts.length);
  const [name, setName] = useState(journey?.name ?? "");
  const [description, setDescription] = useState(journey?.description ?? "");
  const [segmentId, setSegmentId] = useState(journey?.segmentId ?? "");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [touched, setTouched] = useState({ name: false, description: false, segment: false });
  const steps = stepDrafts.map((draft) => draft.step);
  const prefix = journey ? `journey-${journey.id}` : "journey-new";
  const selectableSegments = segments.filter(
    (segment) => segment.status !== "ARCHIVED" || segment.id === journey?.segmentId,
  );
  const nameError = growthNameError(name);
  const descriptionError = growthDescriptionError(description);
  const segmentError = segmentId ? undefined : "Selecciona un segmento de entrada.";
  const stepErrors = steps.map((step, index) =>
    growthLifecycleStepErrors(step, index > 0 ? steps[index - 1]?.offsetMinutes : undefined),
  );
  const serializedSteps = serializeGrowthLifecycleSteps(steps);
  const lastStep = steps[steps.length - 1];
  const hasAvailableSegment = selectableSegments.some((segment) => segment.status !== "ARCHIVED");

  function update(index: number, patch: Partial<LifecycleStepInput>): void {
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

  function addStep(): void {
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
            aria-invalid={segmentError && (attemptedSubmit || touched.segment) ? true : undefined}
            aria-describedby={`${prefix}-segment-hint${
              segmentError && (attemptedSubmit || touched.segment) ? ` ${prefix}-segment-error` : ""
            }`}
            onChange={(event) => setSegmentId(event.currentTarget.value)}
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
          {segmentError && (attemptedSubmit || touched.segment) ? (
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
        onChange={setDescription}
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
            Usa el catálogo guiado para insertar tokens canónicos. Cada paso debe incluir la baja y
            tener una espera mayor que el anterior. Al activar, definición y pasos quedan sellados.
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
      <FormMessage state={state} />
    </form>
  );
}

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
  const [state, action, pending] = useActionState(transitionJourneyAction, initialActionState);
  const actions =
    journey.status === "DRAFT"
      ? [{ action: "ACTIVATE", label: "Activar y sellar" }]
      : journey.status === "ACTIVE"
        ? [{ action: "PAUSE", label: "Pausar envíos" }]
        : journey.status === "PAUSED"
          ? [{ action: "RESUME", label: "Reanudar envíos" }]
          : [];
  return (
    <div className="space-y-3">
      {journey.status !== "ARCHIVED" ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || pending) return;
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const formData = new FormData(event.currentTarget);
            if (
              (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) &&
              submitter.name
            ) {
              formData.append(submitter.name, submitter.value);
            }
            startTransition(() => action(formData));
          }}
          aria-busy={pending}
          className="flex flex-wrap gap-2"
        >
          <input type="hidden" name="journeyId" value={journey.id} />
          <input type="hidden" name="expectedVersion" value={journey.version} />
          {actions.map((item) => (
            <Button
              key={item.action}
              type="submit"
              name="action"
              value={item.action}
              disabled={!hydrated || pending}
            >
              {item.label}
            </Button>
          ))}
          <Button
            type="submit"
            name="action"
            value="ARCHIVE"
            variant="outline"
            disabled={!hydrated || pending}
          >
            Archivar recorrido
          </Button>
        </form>
      ) : null}
      <FormMessage state={state} />
    </div>
  );
}
