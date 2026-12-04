"use client";

import { searchHelpFaqs, type HelpFaq } from "@mundonettech/config/help";
import { ChevronDown, Search, X } from "lucide-react";
import { useMemo, useState } from "react";

export function HelpFaqExplorer({
  faqs,
  initialQuery = "",
}: {
  readonly faqs: readonly HelpFaq[];
  readonly initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const trimmedQuery = query.trim();

  const filteredFaqs = useMemo(() => {
    if (!trimmedQuery) return faqs;
    return searchHelpFaqs(trimmedQuery, faqs);
  }, [faqs, trimmedQuery]);

  return (
    <div className="space-y-4">
      <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1">
            <label htmlFor="help-faq-filter" className="text-sm font-semibold text-foreground">
              Filtrar preguntas frecuentes
            </label>
            <div className="relative mt-2">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                id="help-faq-filter"
                type="search"
                value={query}
                maxLength={120}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Escribe una palabra clave, por ejemplo: pedido, garantía o PQR"
                className="min-h-11 w-full rounded-xl border border-input bg-card py-2 pr-3.5 pl-10 text-base text-foreground outline-hidden transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              />
            </div>
          </div>
          {trimmedQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-studio-canvas px-4 text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary/60 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
              <span>Limpiar</span>
            </button>
          ) : null}
        </div>
        <p role="status" className="mt-3 text-xs text-muted-foreground tabular-nums">
          {filteredFaqs.length} de {faqs.length}{" "}
          {filteredFaqs.length === 1 ? "pregunta frecuente" : "preguntas frecuentes"}
          {trimmedQuery ? ` para «${trimmedQuery}»` : ""}.
        </p>
      </div>

      {filteredFaqs.length === 0 ? (
        <div
          role="status"
          className="mnt-store-surface rounded-[22px] border border-border/80 p-8 text-center"
        >
          <p className="font-semibold text-foreground">
            No encontramos preguntas frecuentes para «{trimmedQuery}»
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Prueba otro término o limpia el filtro para ver todas las respuestas.
          </p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="mt-4 inline-flex min-h-10 items-center justify-center rounded-full border border-border bg-studio-canvas px-5 text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary/60 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
          >
            Limpiar
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((faq) => (
            <details
              key={faq.question}
              className="mnt-store-surface group rounded-[22px] border border-border/80 p-5 transition-colors open:border-primary/45"
            >
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span>{faq.question}</span>
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <div className="cms-markdown mt-3 text-sm">
                <p>{faq.answer}</p>
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
