"use client";

import type { AdminHelpFeedbackView } from "@mundonettech/db";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useActionState, useId, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { initialActionState } from "@/lib/action-state";
import { submitHelpFeedbackAction } from "@/lib/actions/admin-help";

export function AdminHelpFeedback({
  guideId,
  initialFeedback = null,
}: {
  readonly guideId: string;
  readonly initialFeedback?: AdminHelpFeedbackView | null;
}) {
  const [selectedHelpful, setSelectedHelpful] = useState<boolean | null>(
    initialFeedback?.isHelpful ?? null,
  );
  const [submittedFromQuickYes, setSubmittedFromQuickYes] = useState(false);
  const [comment, setComment] = useState(initialFeedback?.comment ?? "");
  const [state, action, pending] = useActionState(submitHelpFeedbackAction, initialActionState);
  const headingId = useId();
  const commentId = useId();

  const helpful =
    submittedFromQuickYes && state.status === "error"
      ? (initialFeedback?.isHelpful ?? null)
      : selectedHelpful;

  return (
    <section
      aria-labelledby={headingId}
      data-testid={`help-feedback-${guideId}`}
      className="mnt-admin-surface space-y-4 rounded-3xl border border-border/80 bg-card p-5 sm:p-6"
    >
      <div>
        <h3 id={headingId} className="text-base font-bold text-foreground">
          ¿Te resultó útil esta guía?
        </h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Tu valoración mejora la documentación interna del equipo. No incluyas datos personales de
          clientes ni credenciales.
        </p>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <form
          action={action}
          onSubmit={() => {
            setSubmittedFromQuickYes(true);
            setSelectedHelpful(true);
          }}
        >
          <input type="hidden" name="guideId" value={guideId} />
          <input type="hidden" name="isHelpful" value="true" />
          <input type="hidden" name="comment" value="" />
          <Button
            type="submit"
            variant={helpful === true ? "default" : "outline"}
            size="sm"
            aria-pressed={helpful === true}
            disabled={pending}
            data-testid={`help-feedback-yes-${guideId}`}
          >
            <ThumbsUp className="mr-1.5 size-4" aria-hidden="true" />
            Sí, me ayudó
          </Button>
        </form>

        <Button
          type="button"
          variant={helpful === false ? "default" : "outline"}
          size="sm"
          aria-pressed={helpful === false}
          disabled={pending}
          onClick={() => {
            setSubmittedFromQuickYes(false);
            setSelectedHelpful(false);
          }}
          data-testid={`help-feedback-no-${guideId}`}
        >
          <ThumbsDown className="mr-1.5 size-4" aria-hidden="true" />
          Necesita mejorar
        </Button>
      </div>

      {helpful === false ? (
        <form
          action={action}
          onSubmit={() => {
            setSubmittedFromQuickYes(false);
          }}
          className="space-y-3 rounded-2xl border border-border/80 bg-secondary/35 p-4"
        >
          <input type="hidden" name="guideId" value={guideId} />
          <input type="hidden" name="isHelpful" value="false" />
          <div className="space-y-1.5">
            <label htmlFor={commentId} className="text-xs font-semibold text-foreground">
              ¿Qué explicación faltó o podemos aclarar? (opcional)
            </label>
            <Textarea
              id={commentId}
              name="comment"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Ej. Detallar el paso de conciliación cuando el proveedor responde timeout…"
              className="min-h-24"
            />
            <p className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
              {comment.length} / 1000
            </p>
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={pending}
            data-testid={`help-feedback-submit-${guideId}`}
          >
            {pending ? "Enviando…" : "Guardar valoración"}
          </Button>
        </form>
      ) : null}

      <FormMessage state={state} />
    </section>
  );
}
