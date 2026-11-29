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
  const [panelTopPx, setPanelTopPx] = useState(64);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openedByHoverAtRef = useRef<number>(0);
  const panelId = useId();

  const updatePanelTop = useCallback(() => {
    const header = wrapperRef.current?.closest("header");
    const rect = header?.getBoundingClientRect() ?? wrapperRef.current?.getBoundingClientRect();
    if (rect && rect.bottom > 0) {
      setPanelTopPx(Math.round(rect.bottom));
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openMenu = useCallback(
    (viaHover = false) => {
      clearCloseTimer();
      updatePanelTop();
      setOpen((current) => {
        if (!current && viaHover) {
          openedByHoverAtRef.current = Date.now();
        }
        return true;
      });
    },
    [clearCloseTimer, updatePanelTop],
  );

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
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        closeMenu(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", updatePanelTop);
    window.addEventListener("scroll", updatePanelTop, { passive: true });
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", updatePanelTop);
      window.removeEventListener("scroll", updatePanelTop);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, closeMenu, updatePanelTop]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  return (
    <div
      ref={wrapperRef}
      className="relative hidden items-center lg:inline-flex"
      onMouseEnter={() => openMenu(true)}
      onMouseLeave={scheduleClose}
      onBlur={(event) => {
        const nextFocus = event.relatedTarget as Node | null;
        if (
          open &&
          !wrapperRef.current?.contains(nextFocus) &&
          !panelRef.current?.contains(nextFocus)
        ) {
          closeMenu(false);
        }
      }}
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
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              openMenu(false);
              window.requestAnimationFrame(() => {
                const panel = document.getElementById(panelId);
                const firstLink = panel?.querySelector<HTMLElement>("a[href]");
                firstLink?.focus();
              });
            }
          }}
          onClick={() => {
            const recentlyOpenedByHover = Date.now() - openedByHoverAtRef.current < 400;
            openedByHoverAtRef.current = 0;
            if (recentlyOpenedByHover) {
              openMenu(false);
              return;
            }
            if (open) {
              closeMenu(false);
            } else {
              openMenu(false);
            }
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
          panelRef={panelRef}
          panelId={panelId}
          topOffsetPx={panelTopPx}
          categories={categories}
          brands={brands}
          totalActiveProducts={totalActiveProducts}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleClose}
          onBlur={(event) => {
            const nextFocus = event.relatedTarget as Node | null;
            if (
              !wrapperRef.current?.contains(nextFocus) &&
              !panelRef.current?.contains(nextFocus)
            ) {
              closeMenu(false);
            }
          }}
          onClose={() => closeMenu(false)}
        />
      ) : null}
    </div>
  );
}
