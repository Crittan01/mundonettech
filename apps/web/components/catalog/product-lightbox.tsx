"use client";

import type { CatalogMedia } from "@mundonettech/db";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), video[controls], summary, [tabindex]:not([tabindex="-1"])';

const interactiveArrowTags = new Set(["MODEL-VIEWER", "VIDEO", "INPUT", "TEXTAREA", "SELECT"]);

export default function ProductLightbox({
  items,
  activeIndex,
  productName,
  onChangeIndex,
  onClose,
  renderMedia,
}: {
  readonly items: readonly CatalogMedia[];
  readonly activeIndex: number;
  readonly productName: string;
  readonly onChangeIndex: (index: number) => void;
  readonly onClose: () => void;
  readonly renderMedia: (
    media: CatalogMedia,
    options: { readonly zoomed: boolean; readonly onToggleZoom: () => void },
  ) => ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const [syncedIndex, setSyncedIndex] = useState(activeIndex);

  if (syncedIndex !== activeIndex) {
    setSyncedIndex(activeIndex);
    setZoomed(false);
  }

  const safeIndex = Math.max(0, Math.min(activeIndex, items.length - 1));
  const current = items[safeIndex];
  const hasMultiple = items.length > 1;
  const isImage = current?.mediaType === "IMAGE";

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.requestAnimationFrame(() => {
        previouslyFocused?.focus();
      });
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (event.defaultPrevented) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (!hasMultiple) return;
      const activeEl = document.activeElement;
      const activeRole = activeEl?.getAttribute("role");
      const activeTag = activeEl?.tagName?.toUpperCase() ?? "";
      if (activeRole === "slider" || interactiveArrowTags.has(activeTag)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setZoomed(false);
        onChangeIndex((safeIndex + 1) % items.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setZoomed(false);
        onChangeIndex((safeIndex - 1 + items.length) % items.length);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [hasMultiple, items.length, onChangeIndex, onClose, safeIndex]);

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

  if (!current) return null;

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleDialogKeyDown}
      data-testid="pdp-lightbox"
      className="fixed inset-0 z-50 flex flex-col bg-brand-surface/95 text-brand-surface-foreground backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-4 border-b border-brand-surface-border px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h2 id={titleId} className="truncate text-sm font-semibold sm:text-base">
            {productName}
          </h2>
          <p className="font-mono text-xs text-brand-surface-muted tabular-nums">
            {safeIndex + 1} / {items.length} · {current.altText || productName}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isImage ? (
            <button
              type="button"
              onClick={() => setZoomed((prev) => !prev)}
              aria-pressed={zoomed}
              aria-label={zoomed ? "Restablecer zoom" : "Acercar imagen"}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-brand-surface-border bg-brand-surface-elevated px-3 text-xs font-semibold text-brand-surface-foreground outline-hidden hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan lg:min-h-10"
            >
              {zoomed ? (
                <ZoomOut className="size-4" aria-hidden="true" />
              ) : (
                <ZoomIn className="size-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{zoomed ? "Alejar" : "Zoom"}</span>
            </button>
          ) : null}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar galería ampliada"
            data-testid="pdp-lightbox-close"
            className="inline-flex size-11 items-center justify-center rounded-xl border border-brand-surface-border bg-brand-surface-elevated text-brand-surface-foreground outline-hidden hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan lg:size-10"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8">
        {hasMultiple ? (
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              onChangeIndex((safeIndex - 1 + items.length) % items.length);
            }}
            aria-label="Elemento anterior"
            data-testid="pdp-lightbox-prev"
            className="absolute left-3 z-10 inline-flex size-11 items-center justify-center rounded-full border border-brand-surface-border bg-brand-surface-elevated/90 text-brand-surface-foreground shadow-lg outline-hidden hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan sm:left-6"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
        ) : null}

        <div className="max-h-full w-full max-w-4xl overflow-auto rounded-2xl border border-brand-surface-border bg-background p-4 text-foreground shadow-2xl">
          {renderMedia(current, {
            zoomed,
            onToggleZoom: () => setZoomed((prev) => !prev),
          })}
        </div>

        {hasMultiple ? (
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              onChangeIndex((safeIndex + 1) % items.length);
            }}
            aria-label="Siguiente elemento"
            data-testid="pdp-lightbox-next"
            className="absolute right-3 z-10 inline-flex size-11 items-center justify-center rounded-full border border-brand-surface-border bg-brand-surface-elevated/90 text-brand-surface-foreground shadow-lg outline-hidden hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan sm:right-6"
          >
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {hasMultiple ? (
        <div className="flex items-center justify-center gap-2 overflow-x-auto border-t border-brand-surface-border px-4 py-3">
          {items.map((item, index) => {
            const active = index === safeIndex;
            const kindLabel =
              item.mediaType === "SPIN_360"
                ? "360°"
                : item.mediaType === "MODEL_3D"
                  ? "3D"
                  : item.mediaType === "VIDEO"
                    ? "Video"
                    : item.mediaType === "GAUSSIAN_SPLAT"
                      ? "Volumétrica"
                      : `Foto ${index + 1}`;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setZoomed(false);
                  onChangeIndex(index);
                }}
                aria-current={active ? "true" : undefined}
                className={`inline-flex min-h-9 shrink-0 items-center rounded-full border px-3 py-1 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-brand-cyan ${
                  active
                    ? "border-brand-cyan bg-brand-cyan text-brand-cyan-foreground"
                    : "border-brand-surface-border bg-brand-surface-elevated text-brand-surface-foreground hover:border-brand-cyan"
                }`}
              >
                {kindLabel}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
