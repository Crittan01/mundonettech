"use client";

import { Search } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import type { StorefrontNavCategory } from "@/lib/storefront";

const StoreQuickSearchDialog = dynamic(
  () =>
    import("@/components/layout/store-quick-search-dialog").then(({ default: Dialog }) => Dialog),
  { ssr: false },
);

interface StoreQuickSearchProps {
  readonly categories: readonly StorefrontNavCategory[];
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function StoreQuickSearch({ categories }: StoreQuickSearchProps) {
  const [open, setOpen] = useState(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const openModal = useCallback(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setOpen(false);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus());
    }
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!open && isEditableElement(event.target)) return;
        event.preventDefault();
        if (open) closeModal();
        else openModal();
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        closeModal();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, openModal, closeModal]);

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        className="group hidden h-10 max-w-sm min-w-0 flex-1 items-center justify-between gap-3 rounded-full border border-border/90 bg-studio-canvas/90 px-4 text-sm text-muted-foreground outline-hidden transition-all duration-150 hover:border-primary/45 hover:bg-card hover:text-foreground focus-visible:border-primary focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring xl:flex xl:max-w-md"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Search
            className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="truncate">Buscar productos, marcas o SKU…</span>
        </span>
        <kbd
          aria-hidden="true"
          className="shrink-0 rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground shadow-2xs after:content-['⌘K']"
        />
      </button>

      <button
        type="button"
        onClick={openModal}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        aria-label="Buscar en el catálogo"
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-studio-canvas text-foreground outline-hidden transition-colors hover:border-primary/45 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring xl:hidden"
      >
        <Search className="size-4" strokeWidth={2} aria-hidden="true" />
      </button>

      {open ? <StoreQuickSearchDialog categories={categories} onClose={closeModal} /> : null}
    </>
  );
}
