"use client";

import {
  renderCmsBlock,
  type CmsBlockType,
  type CmsContentFor,
  type CmsTokens,
} from "@mundonettech/cms";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { Label } from "@/components/ui/label";

import { CharacterCounter, EditorInsertionAssistant } from "./editor-insertion-assistant";
import {
  cmsBlockContentError,
  cmsBlockInsertionError,
  cmsQuickBlocks,
  cmsTokenOptions,
} from "./editor-insertion";

type PreviewContent =
  | { readonly type: "HERO"; readonly content: CmsContentFor<"HERO"> }
  | { readonly type: "RICH_TEXT"; readonly content: CmsContentFor<"RICH_TEXT"> }
  | { readonly type: "IMAGE"; readonly content: CmsContentFor<"IMAGE"> }
  | { readonly type: "CTA"; readonly content: CmsContentFor<"CTA"> }
  | { readonly type: "PRODUCT_GRID"; readonly content: CmsContentFor<"PRODUCT_GRID"> }
  | { readonly type: "FAQ"; readonly content: CmsContentFor<"FAQ"> };

function parsePreview(blockType: CmsBlockType, source: string, tokens: CmsTokens): PreviewContent {
  const parsed: unknown = JSON.parse(source);
  switch (blockType) {
    case "HERO":
      return { type: blockType, content: renderCmsBlock("HERO", parsed, tokens) };
    case "RICH_TEXT":
      return { type: blockType, content: renderCmsBlock("RICH_TEXT", parsed, tokens) };
    case "IMAGE":
      return { type: blockType, content: renderCmsBlock("IMAGE", parsed, tokens) };
    case "CTA":
      return { type: blockType, content: renderCmsBlock("CTA", parsed, tokens) };
    case "PRODUCT_GRID":
      return { type: blockType, content: renderCmsBlock("PRODUCT_GRID", parsed, tokens) };
    case "FAQ":
      return { type: blockType, content: renderCmsBlock("FAQ", parsed, tokens) };
  }
}

function CmsBlockPreview({ preview }: { readonly preview: PreviewContent }) {
  switch (preview.type) {
    case "HERO":
      return (
        <div className="space-y-3">
          <p className="text-xs font-medium text-primary">Portada principal</p>
          <p className="text-2xl font-bold break-words">{preview.content.heading}</p>
          {preview.content.subheading ? (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {preview.content.subheading}
            </p>
          ) : null}
          {preview.content.primaryCta ? (
            <p className="text-sm">
              <strong>{preview.content.primaryCta.label}</strong>{" "}
              <span className="break-all text-muted-foreground">
                {preview.content.primaryCta.href}
              </span>
            </p>
          ) : null}
        </div>
      );
    case "RICH_TEXT":
      return (
        <div className="space-y-3">
          {preview.content.heading ? (
            <p className="text-xl font-semibold break-words">{preview.content.heading}</p>
          ) : null}
          <p className="text-sm leading-6 break-words whitespace-pre-wrap">
            {preview.content.body}
          </p>
        </div>
      );
    case "IMAGE":
      return (
        <div className="space-y-3">
          <div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-secondary p-5 text-center text-sm text-secondary-foreground">
            Imagen asociada a la mediateca
          </div>
          {preview.content.caption ? (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {preview.content.caption}
            </p>
          ) : null}
        </div>
      );
    case "CTA":
      return (
        <div className="space-y-3 rounded-xl bg-secondary/40 p-5">
          <p className="text-xl font-semibold break-words">{preview.content.title}</p>
          {preview.content.body ? (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {preview.content.body}
            </p>
          ) : null}
          <ul className="space-y-1 text-sm">
            {[preview.content.primaryCta, preview.content.secondaryCta]
              .filter((link) => link !== undefined)
              .map((link, index) => (
                <li key={`${link.href}-${index}`} className="break-words">
                  <strong>{link.label}</strong>{" "}
                  <span className="break-all text-muted-foreground">{link.href}</span>
                </li>
              ))}
          </ul>
        </div>
      );
    case "PRODUCT_GRID":
      return (
        <div className="space-y-3">
          {preview.content.heading ? (
            <p className="text-xl font-semibold">{preview.content.heading}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Se mostrarán hasta {preview.content.maxItems} productos
            {preview.content.productSlugs.length > 0
              ? ` de ${preview.content.productSlugs.length} seleccionados.`
              : preview.content.categorySlug
                ? ` de la categoría ${preview.content.categorySlug}.`
                : " según la selección editorial disponible."}
          </p>
          <p className="text-xs text-muted-foreground">
            La selección y los datos comerciales se resuelven con el catálogo real al publicar.
          </p>
        </div>
      );
    case "FAQ":
      return (
        <div className="space-y-3">
          {preview.content.heading ? (
            <p className="text-xl font-semibold">{preview.content.heading}</p>
          ) : null}
          <div className="space-y-2">
            {preview.content.items.map((item, index) => (
              <details
                key={`${index}-${item.question}`}
                className="rounded-lg border border-border p-3"
              >
                <summary className="cursor-pointer text-sm font-medium">{item.question}</summary>
                <p className="mt-2 text-sm whitespace-pre-wrap text-muted-foreground">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      );
  }
}

export function CmsContentEditor({
  idPrefix,
  blockType,
  value,
  tokens,
  disabled = false,
  showErrors = false,
  label = "Contenido JSON validado",
  onChange,
}: {
  readonly idPrefix: string;
  readonly blockType: CmsBlockType;
  readonly value: string;
  readonly tokens: CmsTokens;
  readonly disabled?: boolean;
  readonly showErrors?: boolean;
  readonly label?: string;
  readonly onChange: (value: string) => void;
}) {
  const targetRef = useRef<HTMLTextAreaElement>(null);
  const [touched, setTouched] = useState(false);
  const error = cmsBlockContentError(blockType, value, tokens);
  const visibleError = showErrors || touched ? error : undefined;
  const tokenOptions = useMemo(() => cmsTokenOptions(tokens), [tokens]);
  const preview = useMemo(() => {
    if (error || Object.keys(tokens).length === 0) return null;
    try {
      return parsePreview(blockType, value, tokens);
    } catch {
      return null;
    }
  }, [blockType, error, tokens, value]);
  const hintId = `${idPrefix}-content-hint`;
  const errorId = `${idPrefix}-content-error`;
  const counterId = `${idPrefix}-content-counter`;

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={`${idPrefix}-content`}>{label}</Label>
            <CharacterCounter id={counterId} value={value} maximum={250_000} />
          </div>
          <textarea
            ref={targetRef}
            id={`${idPrefix}-content`}
            name="content"
            value={value}
            onChange={(event) => {
              setTouched(true);
              onChange(event.target.value);
            }}
            onBlur={() => setTouched(true)}
            required
            disabled={disabled}
            maxLength={250_000}
            rows={12}
            wrap="soft"
            data-invalid={error ? "true" : undefined}
            aria-invalid={visibleError ? true : undefined}
            aria-describedby={`${hintId} ${counterId}${visibleError ? ` ${errorId}` : ""}`}
            className="min-h-72 w-full max-w-full min-w-0 resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-sm break-words outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
          />
          <p id={hintId} className="text-xs text-muted-foreground">
            El servidor conserva la validación estricta del bloque, los tokens y los enlaces. La
            vista previa resuelve los valores públicos vigentes de la tienda.
          </p>
          {visibleError ? (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {visibleError}
            </p>
          ) : null}
          {blockType === "HERO" || blockType === "IMAGE" ? (
            <p className="text-xs text-muted-foreground">
              Consulta o sube imágenes y copia su identificador de medio en la{" "}
              <Link
                href="/admin/contenido/medios"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                Mediateca
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </Link>
              .
            </p>
          ) : null}
        </div>
        <div className="min-w-0 space-y-4">
          <EditorInsertionAssistant
            targetRef={targetRef}
            tokens={tokenOptions}
            blocks={cmsQuickBlocks()}
            mode="json"
            disabled={disabled}
            onChange={onChange}
            validate={(nextValue) => cmsBlockInsertionError(nextValue, tokens)}
          />
          <section
            aria-label="Vista previa del bloque"
            className="min-w-0 rounded-xl border border-border bg-card p-4"
          >
            <p className="mb-3 text-sm font-semibold">Vista previa con datos vigentes</p>
            {preview ? (
              <CmsBlockPreview preview={preview} />
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                Corrige el contenido para generar una vista previa con los valores reales de la
                tienda.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
