"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

import {
  growthTemplateTokenCatalog,
  insertGrowthTemplateToken,
  type GrowthTemplateContext,
  type GrowthTemplateTokenName,
} from "./growth-template-tokens";

const contextLabels: Readonly<Record<GrowthTemplateContext, string>> = {
  subject: "asunto",
  html: "HTML",
  text: "texto",
};

export function GrowthTokenInserter({
  editorId,
  context,
  value,
  onChange,
  disabled = false,
}: {
  readonly editorId: string;
  readonly context: GrowthTemplateContext;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean | undefined;
}) {
  const [announcement, setAnnouncement] = useState<{
    readonly token: GrowthTemplateTokenName;
    readonly count: number;
  } | null>(null);
  const contextLabel = contextLabels[context];

  function insert(token: GrowthTemplateTokenName): void {
    const editor = document.getElementById(editorId);
    if (!(editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement)) return;
    const result = insertGrowthTemplateToken({
      value,
      selectionStart: editor.selectionStart ?? value.length,
      selectionEnd: editor.selectionEnd ?? value.length,
      token,
    });
    onChange(result.value);
    setAnnouncement((current) => ({
      token,
      count: (current?.count ?? 0) + 1,
    }));
    window.requestAnimationFrame(() => {
      editor.focus();
      editor.setSelectionRange(result.caretPosition, result.caretPosition);
    });
  }

  return (
    <details className="min-w-0 rounded-lg border border-border bg-secondary/20 p-3">
      <summary className="min-h-8 cursor-pointer rounded-md text-sm font-medium text-primary outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        Insertar token en {contextLabel}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs leading-relaxed text-muted-foreground">
          El token reemplaza el texto seleccionado o queda donde esté el cursor. No necesitas
          memorizar la sintaxis.
        </p>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {growthTemplateTokenCatalog.map((token) => (
            <div key={token.name} className="min-w-0 rounded-lg border border-border bg-card p-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-10 w-full flex-col items-start py-2 text-left whitespace-normal"
                disabled={disabled}
                aria-label={`Insertar ${token.label} en ${contextLabel}`}
                onClick={() => insert(token.name)}
              >
                <span>{token.label}</span>
                <code className="text-xs break-all">{`{{${token.name}}}`}</code>
              </Button>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {token.description} {token.guidance[context]}
              </p>
            </div>
          ))}
        </div>
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={announcement ? "text-xs font-medium text-success" : "sr-only"}
        >
          {announcement
            ? `{{${announcement.token}}} insertado en ${contextLabel}. El cursor quedó después del token.${
                announcement.count > 1 ? ` (Inserción ${announcement.count})` : ""
              }`
            : ""}
        </p>
      </div>
    </details>
  );
}
