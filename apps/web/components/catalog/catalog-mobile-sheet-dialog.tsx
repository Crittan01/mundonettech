"use client";

import type { CatalogSearchResult } from "@mundonettech/db";
import { X } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CatalogFiltersPanel } from "@/components/catalog/catalog-filters-panel";
import { Button } from "@/components/ui/button";

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), summary, [tabindex]:not([tabindex="-1"])';

function isVisibleFocusable(element: HTMLElement): boolean {
  const closedDetails = element.closest("details:not([open])");
  if (!closedDetails) return true;
  return element.tagName === "SUMMARY" && element.parentElement === closedDetails;
}

function RouteCloseWatcher({ onRouteChange }: { readonly onRouteChange: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const key = `${pathname}?${searchParams.toString()}`;
  const lastKeyRef = useRef(key);

  useEffect(() => {
    if (lastKeyRef.current !== key) {
      lastKeyRef.current = key;
      onRouteChange();
    }
  }, [key, onRouteChange]);

  return null;
}

export default function MobileFilterSheetDialog({
  basePath,
  params,
  total,
  facets,
  compareSlugs,
  fixedFilter,
  clearHref,
  hasError,
  onClose,
}: {
  readonly basePath: string;
  readonly params: Readonly<Record<string, string>>;
  readonly total: number;
  readonly facets: CatalogSearchResult["facets"];
  readonly compareSlugs: readonly string[];
  readonly fixedFilter?: { readonly kind: "categoria" | "marca"; readonly value: string };
  readonly clearHref: string;
  readonly hasError: boolean;
  readonly onClose: (restoreFocus: boolean) => void;
}) {
  const titleId = useId();
  const sheetFormId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose(true);
      }
    }

    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    function handleBreakpoint(event: MediaQueryListEvent) {
      if (event.matches) onClose(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    mediaQuery.addEventListener("change", handleBreakpoint);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      mediaQuery.removeEventListener("change", handleBreakpoint);
    };
  }, [onClose]);

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const rawFocusables = dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
    if (!rawFocusables || rawFocusables.length === 0) return;
    const focusables = [...rawFocusables].filter(isVisibleFocusable);
    if (focusables.length === 0) return;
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
    <>
      <Suspense fallback={null}>
        <RouteCloseWatcher onRouteChange={() => onClose(false)} />
      </Suspense>
      <div className="fixed inset-0 z-50 flex justify-end overflow-x-hidden lg:hidden">
        <div
          aria-hidden="true"
          onClick={() => onClose(true)}
          className="mnt-backdrop-in fixed inset-0 bg-studio-frame/75 backdrop-blur-sm"
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onKeyDown={handleDialogKeyDown}
          data-testid="catalog-mobile-sheet"
          className="mnt-slide-in-right relative z-10 flex h-full w-full max-w-sm flex-col border-l border-border bg-background text-foreground shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-studio-frame-border bg-studio-frame px-5 py-4 text-brand-surface-foreground">
            <h2 id={titleId} className="text-lg font-bold tracking-tight">
              Filtrar catálogo
            </h2>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => onClose(true)}
              aria-label="Cerrar panel de filtros"
              className="inline-flex size-10 items-center justify-center rounded-full border border-studio-frame-border bg-studio-frame-elevated text-brand-surface-foreground outline-hidden transition-colors hover:border-brand-cyan/60 focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-5">
            <CatalogFiltersPanel
              idPrefix="sheet-"
              formId={sheetFormId}
              basePath={basePath}
              params={params}
              facets={facets}
              compareSlugs={compareSlugs}
              {...(fixedFilter ? { fixedFilter } : {})}
              clearHref={clearHref}
              showFooterButtons={false}
              onNavigate={() => onClose(false)}
              onFormChange={() => setDirty(true)}
            />
          </div>

          <div className="flex items-center gap-3 border-t border-border bg-background px-5 py-4">
            <Button
              type="submit"
              form={sheetFormId}
              data-testid="catalog-sheet-apply"
              className="flex-1"
            >
              {dirty || hasError
                ? "Aplicar filtros"
                : `Ver ${total} ${total === 1 ? "producto" : "productos"}`}
            </Button>
            <Button asChild variant="outline">
              <Link href={clearHref} onClick={() => onClose(false)}>
                Limpiar
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
