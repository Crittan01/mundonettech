"use client";

import type { CatalogSearchResult } from "@mundonettech/db";
import { SlidersHorizontal } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

const MobileFilterSheetDialog = dynamic(
  () =>
    import("@/components/catalog/catalog-mobile-sheet-dialog").then(
      ({ default: Dialog }) => Dialog,
    ),
  { ssr: false },
);

export function CatalogMobileSheet({
  basePath,
  params,
  total,
  facets,
  compareSlugs,
  fixedFilter,
  clearHref,
  activeFilterCount,
  hasError = false,
}: {
  readonly basePath: string;
  readonly params: Readonly<Record<string, string>>;
  readonly total: number;
  readonly facets: CatalogSearchResult["facets"];
  readonly compareSlugs: readonly string[];
  readonly fixedFilter?: { readonly kind: "categoria" | "marca"; readonly value: string };
  readonly clearHref: string;
  readonly activeFilterCount: number;
  readonly hasError?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeSheet = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="catalog-mobile-filters-trigger"
        className="lg:hidden"
      >
        <SlidersHorizontal className="size-4" aria-hidden="true" />
        <span>Filtros</span>
        {activeFilterCount > 0 ? (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary-foreground tabular-nums">
            {activeFilterCount}
          </span>
        ) : null}
      </Button>
      {open ? (
        <MobileFilterSheetDialog
          basePath={basePath}
          params={params}
          total={total}
          facets={facets}
          compareSlugs={compareSlugs}
          {...(fixedFilter ? { fixedFilter } : {})}
          clearHref={clearHref}
          hasError={hasError}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );
}
