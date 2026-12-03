"use client";

import type { AdminInteractiveStep } from "@mundonettech/core";
import type { AdminHelpProgressView } from "@mundonettech/db";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { saveHelpProgressAction } from "@/lib/actions/admin-help";

export function AdminInteractiveGuide({
  guideId,
  title,
  version,
  steps,
  initialProgress = null,
  readOnly = false,
  defaultExpanded = false,
}: {
  readonly guideId: string;
  readonly title: string;
  readonly version: number;
  readonly steps: readonly AdminInteractiveStep[];
  readonly initialProgress?: AdminHelpProgressView | null;
  readonly readOnly?: boolean;
  readonly defaultExpanded?: boolean;
}) {
  const validProgress = initialProgress?.version === version ? initialProgress : null;
  const maxStep = Math.max(0, steps.length - 1);
  const syncKey = `${guideId}:${version}:${validProgress?.updatedAt ?? "none"}`;
  const [override, setOverride] = useState<{
    readonly key: string;
    readonly step: number;
    readonly completed: boolean;
    readonly fromSubmit: boolean;
  } | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [state, action, pending] = useActionState(saveHelpProgressAction, initialActionState);

  const useOverride =
    override !== null &&
    override.key === syncKey &&
    !(override.fromSubmit && state.status === "error");

  const currentStep = useOverride
    ? Math.min(override.step, maxStep)
    : Math.min(validProgress?.currentStep ?? 0, maxStep);
  const isCompleted = useOverride ? override.completed : Boolean(validProgress?.completedAt);

  function setStep(nextStep: number, nextCompleted = isCompleted, fromSubmit = false) {
    setOverride({
      key: syncKey,
      step: Math.max(0, Math.min(maxStep, nextStep)),
      completed: nextCompleted,
      fromSubmit,
    });
  }

  const activeStep = steps[currentStep] ?? steps[0];
  if (!activeStep) return null;

  const progressPct = isCompleted
    ? 100
    : steps.length > 0
      ? Math.round(((currentStep + 1) / steps.length) * 100)
      : 0;
  const isFirst = currentStep <= 0;
  const isLast = currentStep >= maxStep;

  return (
    <section
      aria-label={`Recorrido interactivo: ${title}`}
      data-testid={`interactive-guide-${guideId}`}
      className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <GraduationCap className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              Recorrido interactivo guiado
            </p>
            <h3 className="truncate text-base font-bold text-foreground">{title}</h3>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminStatusBadge
            tone={isCompleted ? "success" : validProgress ? "info" : "neutral"}
            label={
              isCompleted
                ? "Completado"
                : validProgress
                  ? `Paso ${currentStep + 1} de ${steps.length}`
                  : `${steps.length} pasos`
            }
            dot
          />
          {!defaultExpanded ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => setExpanded((prev) => !prev)}
              data-testid={`interactive-guide-toggle-${guideId}`}
            >
              {expanded ? "Ocultar recorrido" : isCompleted ? "Repasar pasos" : "Iniciar recorrido"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Paso {currentStep + 1} de {steps.length}
          </span>
          <span className="font-mono font-semibold text-foreground tabular-nums">
            {progressPct} %
          </span>
        </div>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Avance de ${title}`}
        >
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {expanded ? (
        <div className="mt-5 space-y-4">
          <ol className="flex flex-wrap gap-1.5" aria-label="Selector de pasos">
            {steps.map((step, index) => {
              const active = index === currentStep;
              const done = isCompleted || index < currentStep;
              return (
                <li key={step.id}>
                  <button
                    type="button"
                    onClick={() => setStep(index)}
                    aria-current={active ? "step" : undefined}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : done
                          ? "border-success/40 bg-success/10 text-foreground hover:border-primary"
                          : "border-border bg-secondary/60 text-muted-foreground hover:border-primary hover:text-foreground"
                    }`}
                  >
                    <span className="font-mono tabular-nums">{index + 1}</span>
                    {done && !active ? (
                      <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>

          <article className="space-y-3 rounded-2xl border border-border bg-secondary/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-foreground">
                {currentStep + 1}. {activeStep.title}
              </h4>
              {activeStep.gateBadge ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  <ShieldCheck className="size-3.5 text-warning" aria-hidden="true" />
                  {activeStep.gateBadge}
                </span>
              ) : null}
            </div>
            <p className="text-sm leading-6 text-muted-foreground">{activeStep.body}</p>
            {activeStep.href ? (
              <div>
                <Button asChild variant="outline" size="sm" className="rounded-full">
                  <Link href={activeStep.href}>
                    <span>{activeStep.hrefLabel ?? `Abrir ${activeStep.href}`}</span>
                    <ExternalLink className="ml-1.5 size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            ) : null}
          </article>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                disabled={isFirst || pending}
                onClick={() => setStep(currentStep - 1)}
              >
                <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
                Anterior
              </Button>
              {!isLast ? (
                readOnly ? (
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full"
                    onClick={() => setStep(currentStep + 1)}
                  >
                    Siguiente paso
                    <ChevronRight className="ml-1 size-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <form
                    action={action}
                    onSubmit={() => {
                      setStep(currentStep + 1, isCompleted, true);
                    }}
                  >
                    <input type="hidden" name="guideId" value={guideId} />
                    <input
                      type="hidden"
                      name="currentStep"
                      value={String(Math.min(maxStep, currentStep + 1))}
                    />
                    <input type="hidden" name="intent" value="progress" />
                    <Button
                      type="submit"
                      size="sm"
                      className="rounded-full"
                      disabled={pending}
                      data-testid={`interactive-guide-next-${guideId}`}
                    >
                      {pending ? "Guardando…" : "Siguiente y guardar"}
                      <ChevronRight className="ml-1 size-4" aria-hidden="true" />
                    </Button>
                  </form>
                )
              ) : readOnly ? (
                <span className="text-xs font-medium text-muted-foreground">
                  Modo simulación (solo lectura)
                </span>
              ) : (
                <form
                  action={action}
                  onSubmit={() => {
                    setStep(maxStep, true, true);
                  }}
                >
                  <input type="hidden" name="guideId" value={guideId} />
                  <input type="hidden" name="currentStep" value={String(maxStep)} />
                  <input type="hidden" name="intent" value="complete" />
                  <Button
                    type="submit"
                    size="sm"
                    className="rounded-full"
                    disabled={pending}
                    data-testid={`interactive-guide-complete-${guideId}`}
                  >
                    <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
                    {pending
                      ? "Guardando…"
                      : isCompleted
                        ? "Confirmar completado"
                        : "Completar guía"}
                  </Button>
                </form>
              )}
            </div>

            {!readOnly && (isCompleted || currentStep > 0) ? (
              <form
                action={action}
                onSubmit={() => {
                  setStep(0, false, true);
                }}
              >
                <input type="hidden" name="guideId" value={guideId} />
                <input type="hidden" name="currentStep" value="0" />
                <input type="hidden" name="intent" value="reset" />
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  className="rounded-full text-xs text-muted-foreground"
                  disabled={pending}
                >
                  <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
                  Reiniciar
                </Button>
              </form>
            ) : null}
          </div>

          {!readOnly ? <FormMessage state={state} /> : null}
        </div>
      ) : null}
    </section>
  );
}
