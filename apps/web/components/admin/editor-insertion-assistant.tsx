"use client";

import { useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";

import {
  insertTextAtSelection,
  insertTextIntoJsonString,
  type EditorBlockOption,
  type EditorTokenOption,
} from "./editor-insertion";

interface EditorTargetProps {
  readonly targetRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  readonly tokens: readonly EditorTokenOption[];
  readonly blocks?: readonly EditorBlockOption[];
  readonly mode?: "plain" | "json";
  readonly disabled?: boolean;
  readonly onChange: (value: string, cursor: number) => void;
  readonly validate?: (value: string) => string | undefined;
  readonly label?: string;
}

export function EditorInsertionAssistant({
  targetRef,
  tokens,
  blocks = [],
  mode = "plain",
  disabled = false,
  onChange,
  validate,
  label = "Insertar tokens y bloques",
}: EditorTargetProps) {
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null,
  );

  function insert(insertion: string, label: string) {
    const target = targetRef.current;
    if (!target || disabled) return;
    const selectionStart = target.selectionStart ?? target.value.length;
    const selectionEnd = target.selectionEnd ?? selectionStart;
    const result =
      mode === "json"
        ? insertTextIntoJsonString(target.value, insertion, selectionStart, selectionEnd)
        : insertTextAtSelection(target.value, insertion, selectionStart, selectionEnd);
    if (!result.ok) {
      setFeedback({ type: "error", message: result.error });
      target.focus();
      return;
    }
    const validationError = validate?.(result.value);
    if (validationError) {
      setFeedback({ type: "error", message: validationError });
      target.focus();
      return;
    }
    onChange(result.value, result.cursor);
    setFeedback({
      type: "success",
      message: `${label} insertado sin reemplazar el resto del contenido.`,
    });
    window.requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(result.cursor, result.cursor);
    });
  }

  return (
    <details className="rounded-xl border border-border bg-secondary/20 p-4">
      <summary className="min-h-8 cursor-pointer font-medium outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        {label}
      </summary>
      <div className="mt-4 min-w-0 space-y-5">
        <p className="text-sm text-muted-foreground">
          Elige dónde insertar con el cursor o selecciona solo el texto que quieras sustituir. El
          resto del contenido se conserva.
        </p>
        <section aria-label="Tokens disponibles" className="space-y-2">
          <p className="text-sm font-semibold text-foreground">
            Tokens permitidos en este contexto
          </p>
          {tokens.length > 0 ? (
            <div className="grid max-h-80 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {tokens.map((token) => (
                <Button
                  key={token.name}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  title={token.description}
                  aria-label={`Insertar ${token.label}`}
                  data-token={token.name}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insert(token.token, token.label)}
                  className="h-auto min-h-16 min-w-0 flex-col items-start gap-0.5 px-3 py-2 text-left whitespace-normal sm:whitespace-normal"
                >
                  <span className="font-medium">{token.label}</span>
                  <code className="max-w-full font-mono text-xs break-all">{token.token}</code>
                  {token.previewValue ? (
                    <span className="line-clamp-2 max-w-full text-xs font-normal break-words text-muted-foreground">
                      {token.previewValue}
                    </span>
                  ) : null}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No hay tokens disponibles para este contexto.
            </p>
          )}
        </section>
        {blocks.length > 0 ? (
          <section aria-label="Bloques rápidos" className="space-y-2">
            <p className="text-sm font-semibold text-foreground">Bloques rápidos</p>
            <div className="flex flex-wrap gap-2">
              {blocks.map((block) => (
                <Button
                  key={block.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Insertar bloque ${block.label}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insert(block.text, `Bloque ${block.label}`)}
                >
                  {block.label}
                </Button>
              ))}
            </div>
          </section>
        ) : null}
        {feedback ? (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={`text-sm ${feedback.type === "error" ? "text-destructive" : "text-success"}`}
          >
            {feedback.message}
          </p>
        ) : null}
      </div>
    </details>
  );
}

export function CharacterCounter({
  id,
  value,
  maximum,
}: {
  readonly id: string;
  readonly value: string;
  readonly maximum: number;
}) {
  return (
    <span id={id} className="text-xs text-muted-foreground tabular-nums">
      {value.length}/{maximum} caracteres
    </span>
  );
}
