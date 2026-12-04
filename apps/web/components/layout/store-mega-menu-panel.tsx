"use client";

import { ArrowRight, Layers, Tag } from "lucide-react";
import Link from "next/link";
import type { FocusEventHandler, RefObject } from "react";
import { createPortal } from "react-dom";

import type { StorefrontNavBrand, StorefrontNavCategory } from "@/lib/storefront";

interface StoreMegaMenuPanelProps {
  readonly panelRef: RefObject<HTMLDivElement | null>;
  readonly panelId: string;
  readonly topOffsetPx: number;
  readonly categories: readonly StorefrontNavCategory[];
  readonly brands: readonly StorefrontNavBrand[];
  readonly totalActiveProducts: number;
  readonly onMouseEnter: () => void;
  readonly onMouseLeave: () => void;
  readonly onBlur: FocusEventHandler<HTMLDivElement>;
  readonly onClose: () => void;
}

export default function StoreMegaMenuPanel({
  panelRef,
  panelId,
  topOffsetPx,
  categories,
  brands,
  totalActiveProducts,
  onMouseEnter,
  onMouseLeave,
  onBlur,
  onClose,
}: StoreMegaMenuPanelProps) {
  return createPortal(
    <div
      ref={panelRef}
      style={{ top: `${topOffsetPx}px` }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onBlur={onBlur}
      className="fixed left-1/2 z-50 w-[min(92vw,960px)] -translate-x-1/2 pt-2"
    >
      <div
        id={panelId}
        role="region"
        aria-label="Categorías y marcas del catálogo"
        className="mnt-palette-in max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-[26px] border border-border/90 bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="grid gap-6 p-6 md:grid-cols-[1.55fr_1fr]">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-border/80 pb-3">
              <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                <Layers className="size-3.5 text-primary" aria-hidden="true" />
                <span>Categorías activas</span>
              </p>
              <span className="rounded-full bg-studio-canvas px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                {totalActiveProducts} {totalActiveProducts === 1 ? "producto" : "productos"}
              </span>
            </div>
            {categories.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {categories.map((category) => (
                  <li
                    key={category.id}
                    className="group rounded-2xl border border-transparent p-3 transition-all duration-150 hover:border-border/80 hover:bg-studio-canvas"
                  >
                    <Link
                      href={`/categoria/${category.slug}`}
                      prefetch={false}
                      onClick={onClose}
                      className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate">{category.name}</span>
                      <span className="shrink-0 rounded-full border border-border/80 bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tabular-nums transition-colors group-hover:border-primary/40 group-hover:text-primary">
                        {category.productCount}
                      </span>
                    </Link>
                    {category.children.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        {category.children.slice(0, 4).map((child) => (
                          <li key={child.id}>
                            <Link
                              href={`/categoria/${child.slug}`}
                              prefetch={false}
                              onClick={onClose}
                              className="text-xs text-muted-foreground outline-hidden transition-colors hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {child.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Explora las referencias disponibles directamente en el catálogo completo.
              </p>
            )}
          </div>

          <div className="flex flex-col justify-between gap-5 border-t border-border/80 pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-6">
            <div className="space-y-3.5">
              <p className="inline-flex items-center gap-2 border-b border-border/80 pb-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                <Tag className="size-3.5 text-primary" aria-hidden="true" />
                <span>Marcas oficiales</span>
              </p>
              {brands.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {brands.map((brand) => (
                    <li key={brand.id}>
                      <Link
                        href={`/marca/${brand.slug}`}
                        prefetch={false}
                        onClick={onClose}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-studio-canvas px-3 py-1 text-xs font-semibold text-foreground outline-hidden transition-all duration-150 hover:-translate-y-px hover:border-primary/50 hover:bg-card hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>{brand.name}</span>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {brand.productCount}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Consulta todas las marcas desde el catálogo.
                </p>
              )}
            </div>

            <div className="mnt-obsidian-hero-card rounded-2xl border p-4 text-brand-surface-foreground">
              <p className="text-[11px] font-semibold tracking-widest text-brand-cyan uppercase">
                Inventario verificado
              </p>
              <p className="mt-1.5 text-xs leading-5 text-brand-surface-muted">
                Filtra por precio en COP, especificaciones técnicas, compatibilidad y stock real.
              </p>
              <Link
                href="/productos"
                prefetch={false}
                onClick={onClose}
                className="group mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-brand-cyan px-3.5 py-1.5 text-xs font-semibold text-brand-cyan-foreground outline-hidden transition-all duration-150 hover:-translate-y-px hover:opacity-95 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame"
              >
                <span>Ver todo el catálogo</span>
                <ArrowRight
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
