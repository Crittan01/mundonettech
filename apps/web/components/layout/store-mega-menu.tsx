"use client";

import { ChevronDown } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { StoreNavLink } from "@/components/layout/store-nav-link";
import type { StorefrontNavBrand, StorefrontNavCategory } from "@/lib/storefront";

const StoreMegaMenuPanel = dynamic(
  () => import("@/components/layout/store-mega-menu-panel").then(({ default: Panel }) => Panel),
  { ssr: false },
);

interface StoreMegaMenuProps {
  readonly categories: readonly StorefrontNavCategory[];
  readonly brands: readonly StorefrontNavBrand[];
  readonly totalActiveProducts: number;
}

export function StoreMegaMenu({ categories, brands, totalActiveProducts }: StoreMegaMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openedByHoverAtRef = useRef<number>(0);
  const panelId = useId();

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      clearCloseTimer();
      setOpen(false);
      if (restoreFocus) {
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
    },
    [clearCloseTimer],
  );

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 180);
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    }
    function onPointerDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, closeMenu]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  return (
    <div
      ref={wrapperRef}
      className="relative hidden items-center lg:inline-flex"
      onMouseEnter={() => {
        clearCloseTimer();
        setOpen((current) => {
          if (!current) {
            openedByHoverAtRef.current = Date.now();
          }
          return true;
        });
      }}
      onMouseLeave={scheduleClose}
    >
      <div className="inline-flex items-center rounded-full">
        <StoreNavLink
          href="/productos"
          prefetch={false}
          matchPrefixes={["/categoria", "/marca", "/producto"]}
          className="rounded-l-full rounded-r-none pr-1.5 pl-3"
        >
          Catálogo
        </StoreNavLink>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={
            open ? "Cerrar menú de categorías y marcas" : "Abrir menú de categorías y marcas"
          }
          onClick={() => {
            const recentlyOpenedByHover = Date.now() - openedByHoverAtRef.current < 400;
            openedByHoverAtRef.current = 0;
            if (recentlyOpenedByHover) {
              setOpen(true);
              return;
            }
            setOpen((current) => !current);
          }}
          className="inline-flex min-h-9 items-center justify-center rounded-l-none rounded-r-full pr-2.5 pl-1 text-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            className={`size-3.5 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            strokeWidth={2}
            aria-hidden="true"
          />
        </button>
      </div>

      {open ? (
        <StoreMegaMenuPanel
          panelId={panelId}
          categories={categories}
          brands={brands}
          totalActiveProducts={totalActiveProducts}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleClose}
          onClose={() => closeMenu(false)}
        />
      ) : null}
    </div>
  );
}
