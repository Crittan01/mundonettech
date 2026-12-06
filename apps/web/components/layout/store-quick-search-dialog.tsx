"use client";

import { formatCopCents } from "@mundonettech/core";
import { ArrowRight, Loader2, Package, Search, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { buildFramedVisualStyle, resolveMediaFraming } from "@/components/catalog/media-url";
import type { StorefrontNavCategory } from "@/lib/storefront";

interface QuickSearchItem {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly brandName: string;
  readonly categoryName: string;
  readonly minPriceCents: string;
  readonly maxPriceCents?: string;
  readonly inStock: boolean;
  readonly thumbnailUrl: string | null;
  readonly thumbnailAlt: string;
  readonly displayFit?: "CONTAIN" | "COVER";
  readonly displayScale?: number;
  readonly focalX?: number;
  readonly focalY?: number;
}

interface QuickSearchResponse {
  readonly items: readonly QuickSearchItem[];
  readonly total: number;
}

interface StoreQuickSearchDialogProps {
  readonly categories: readonly StorefrontNavCategory[];
  readonly onClose: () => void;
}

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

export default function StoreQuickSearchDialog({
  categories,
  onClose,
}: StoreQuickSearchDialogProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [searchResult, setSearchResult] = useState<{
    readonly query: string;
    readonly attempt: number;
    readonly items: readonly QuickSearchItem[];
    readonly total: number;
    readonly error: string | null;
  }>({ query: "", attempt: 0, items: [], total: 0, error: null });
  const [activeIndex, setActiveIndex] = useState(-1);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listboxId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const trimmedQuery = query.trim();
  const isCurrentResult = searchResult.query === trimmedQuery && searchResult.attempt === retryTick;
  const items = trimmedQuery && isCurrentResult ? searchResult.items : [];
  const total = trimmedQuery && isCurrentResult ? searchResult.total : 0;
  const fetchError = trimmedQuery && isCurrentResult ? searchResult.error : null;
  const loading = trimmedQuery.length > 0 && !isCurrentResult;

  useEffect(() => {
    if (!trimmedQuery) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/catalog/quick-search?q=${encodeURIComponent(trimmedQuery)}`, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("search_error");
          const data = (await response.json()) as QuickSearchResponse;
          if (!controller.signal.aborted) {
            setSearchResult({
              query: trimmedQuery,
              attempt: retryTick,
              items: data.items ?? [],
              total: data.total ?? 0,
              error: null,
            });
            setActiveIndex(-1);
          }
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setSearchResult({
            query: trimmedQuery,
            attempt: retryTick,
            items: [],
            total: 0,
            error: "No pudimos completar la búsqueda rápida. Inténtalo de nuevo.",
          });
        });
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, retryTick]);

  const clampedIndex =
    activeIndex >= 0 && items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;
  const activeOptionId = clampedIndex >= 0 ? `${listboxId}-opt-${clampedIndex}` : undefined;
  const populatedCategories = categories.filter((category) => category.productCount > 0);
  const shortcutCategories = (
    populatedCategories.length > 0 ? populatedCategories : categories
  ).slice(0, 8);

  useEffect(() => {
    if (!activeOptionId) return;
    const option = document.getElementById(activeOptionId);
    if (option && typeof option.scrollIntoView === "function") {
      option.scrollIntoView({ block: "nearest" });
    }
  }, [activeOptionId]);

  function navigateTo(href: string) {
    onClose();
    router.push(href);
  }

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
    if (!focusables || focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (event.shiftKey) {
      if (
        document.activeElement === first ||
        !dialogRef.current?.contains(document.activeElement)
      ) {
        event.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      !dialogRef.current?.contains(document.activeElement)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-12 sm:pt-20">
      <div
        aria-hidden="true"
        onMouseDown={onClose}
        className="mnt-backdrop-in fixed inset-0 bg-studio-frame/75 backdrop-blur-sm"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleDialogKeyDown}
        className="mnt-palette-in relative z-10 w-full max-w-2xl overflow-hidden rounded-[26px] border border-border/90 bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-studio-frame-border bg-studio-frame px-5 py-4 text-brand-surface-foreground">
          <Search className="size-4 shrink-0 text-brand-cyan" strokeWidth={2} aria-hidden="true" />
          <h2 id={titleId} className="sr-only">
            Búsqueda rápida de productos
          </h2>
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-autocomplete="list"
            aria-controls={items.length > 0 ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            aria-label="Buscar en el catálogo"
            value={query}
            maxLength={100}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && items.length > 0) {
                event.preventDefault();
                setActiveIndex(clampedIndex < 0 ? 0 : (clampedIndex + 1) % items.length);
              } else if (event.key === "ArrowUp" && items.length > 0) {
                event.preventDefault();
                setActiveIndex(
                  clampedIndex < 0
                    ? items.length - 1
                    : (clampedIndex - 1 + items.length) % items.length,
                );
              } else if (event.key === "Enter") {
                event.preventDefault();
                const selected = clampedIndex >= 0 ? items[clampedIndex] : undefined;
                if (selected) {
                  navigateTo(`/producto/${selected.slug}`);
                } else if (query.trim()) {
                  navigateTo(`/productos?q=${encodeURIComponent(query.trim())}`);
                }
              }
            }}
            placeholder="Busca audífonos, cargadores, marca o referencia…"
            className="w-full bg-transparent text-base text-brand-surface-foreground outline-hidden placeholder:text-brand-surface-muted sm:text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {loading ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar búsqueda rápida"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-studio-frame-border bg-studio-frame-elevated text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan/60 hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan sm:min-h-9 sm:min-w-9"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3.5">
          {fetchError ? (
            <div role="alert" className="space-y-3 px-3 py-6 text-center">
              <p className="text-sm text-destructive">{fetchError}</p>
              <button
                type="button"
                onClick={() => setRetryTick((value) => value + 1)}
                className="inline-flex min-h-10 items-center justify-center rounded-full border border-input bg-background px-4 text-xs font-semibold text-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Reintentar búsqueda
              </button>
            </div>
          ) : query.trim().length === 0 ? (
            <div className="space-y-3 p-2">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Explora por categoría
              </p>
              <div className="flex flex-wrap gap-2">
                {shortcutCategories.map((category) => (
                  <Link
                    key={category.id}
                    href={`/categoria/${category.slug}`}
                    prefetch={false}
                    onClick={onClose}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-studio-canvas px-3.5 py-1.5 text-xs font-semibold text-foreground outline-hidden transition-all duration-150 hover:-translate-y-px hover:border-primary/50 hover:bg-card hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{category.name}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {category.productCount}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : loading && items.length === 0 ? (
            <p
              role="status"
              aria-live="polite"
              className="px-3 py-8 text-center text-sm text-muted-foreground"
            >
              Buscando referencias vigentes…
            </p>
          ) : items.length === 0 ? (
            <div role="status" aria-live="polite" className="px-4 py-8 text-center">
              <p className="text-sm font-medium text-foreground">
                No encontramos coincidencias para «{query.trim()}».
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Intenta con otro término o consulta el catálogo completo.
              </p>
              <Link
                href={`/productos?q=${encodeURIComponent(query.trim())}`}
                prefetch={false}
                onClick={onClose}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4"
              >
                <span>Ver búsqueda en el catálogo</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="sr-only" role="status" aria-live="polite">
                {total === 1
                  ? `1 resultado encontrado para ${query.trim()}.`
                  : `${total} resultados encontrados para ${query.trim()}.`}
              </p>
              <div
                id={listboxId}
                role="listbox"
                aria-label="Resultados rápidos"
                className="space-y-1"
              >
                {items.map((item, index) => {
                  const selected = index === clampedIndex;
                  const framing = resolveMediaFraming(item);
                  const framedStyle = buildFramedVisualStyle(framing);
                  const fitClass =
                    framing.displayFit === "COVER" ? "object-cover" : "object-contain p-1";
                  const hasPriceRange =
                    item.maxPriceCents !== undefined && item.maxPriceCents !== item.minPriceCents;
                  return (
                    <button
                      key={item.id}
                      id={`${listboxId}-opt-${index}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => navigateTo(`/producto/${item.slug}`)}
                      className={`flex w-full items-center gap-3.5 rounded-2xl p-2.5 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                        selected
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground hover:bg-studio-canvas"
                      }`}
                    >
                      <div className="mnt-store-stage relative flex aspect-[4/3] w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/80">
                        {item.thumbnailUrl ? (
                          <Image
                            src={item.thumbnailUrl}
                            alt={item.thumbnailAlt}
                            fill
                            sizes="64px"
                            unoptimized
                            style={framedStyle}
                            className={fitClass}
                          />
                        ) : (
                          <Package className="size-5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{item.name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {item.brandName} · {item.categoryName}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-sm font-bold tabular-nums">
                          {hasPriceRange
                            ? `Desde ${formatCopCents(item.minPriceCents)}`
                            : formatCopCents(item.minPriceCents)}
                        </p>
                        <p
                          className={`mt-0.5 text-[11px] font-semibold ${
                            item.inStock ? "text-success" : "text-muted-foreground"
                          }`}
                        >
                          {item.inStock ? "Disponible" : "Agotado"}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
              {total > 0 ? (
                <div className="border-t border-border pt-2">
                  <Link
                    href={`/productos?q=${encodeURIComponent(query.trim())}`}
                    prefetch={false}
                    onClick={onClose}
                    className="flex min-h-11 items-center justify-between rounded-xl px-3 text-xs font-semibold text-primary outline-hidden hover:bg-studio-canvas focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
                  >
                    <span>
                      {total === 1
                        ? `Ver 1 resultado en el catálogo`
                        : `Ver los ${total} resultados en el catálogo`}
                    </span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 bg-studio-canvas px-5 py-2.5 text-xs text-muted-foreground">
          <span>Precios vigentes en COP desde catálogo en vivo</span>
          <span className="font-mono">↑↓ · Enter · Esc</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
