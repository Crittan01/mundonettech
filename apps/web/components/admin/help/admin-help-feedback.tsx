"use client";

import type { AdminHelpFeedbackView } from "@mundonettech/db";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useActionState, useId, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { submitHelpFeedbackAction } from "@/lib/actions/admin-help";

export function AdminHelpFeedback({
  guideId,
  initialFeedback = null,
}: {
  readonly guideId: string;
  readonly initialFeedback?: AdminHelpFeedbackView | null;
}) {
  const [helpful, setHelpful] = useState<boolean | null>(initialFeedback?.isHelpful ?? null);
  const [comment, setComment] = useState(initialFeedback?.comment ?? "");
  const [state, action, pending] = useActionState(submitHelpFeedbackAction, initialActionState);
  const headingId = useId();
  const commentId = useId();

  return (
    <section
      aria-labelledby={headingId}
      data-testid={`help-feedback-${guideId}`}
      className="space-y-4 rounded-2xl border border-border/80 bg-card p-5 shadow-xs"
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
            setHelpful(true);
          }}
        >
          <input type="hidden" name="guideId" value={guideId} />
          <input type="hidden" name="isHelpful" value="true" />
          <input type="hidden" name="comment" value="" />
          <Button
            type="submit"
            variant={helpful === true ? "default" : "outline"}
            size="sm"
            className="rounded-full"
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
          className="rounded-full"
          aria-pressed={helpful === false}
          disabled={pending}
          onClick={() => setHelpful(false)}
          data-testid={`help-feedback-no-${guideId}`}
        >
          <ThumbsDown className="mr-1.5 size-4" aria-hidden="true" />
          Necesita mejorar
        </Button>
      </div>

      {helpful === false ? (
        <form
          action={action}
          className="space-y-3 rounded-xl border border-border bg-secondary/35 p-4"
        >
          <input type="hidden" name="guideId" value={guideId} />
          <input type="hidden" name="isHelpful" value="false" />
          <div className="space-y-1.5">
            <label htmlFor={commentId} className="text-xs font-semibold text-foreground">
              ¿Qué explicación faltó o podemos aclarar? (opcional)
            </label>
            <textarea
              id={commentId}
              name="comment"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Ej. Detallar el paso de conciliación cuando el proveedor responde timeout…"
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
              {comment.length} / 1000
            </p>
          </div>
          <Button
            type="submit"
            size="sm"
            className="rounded-full"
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
