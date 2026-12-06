"use client";

import { ArrowRight, Boxes, LayoutGrid, List, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import {
  AdminDataTable,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "./ui/admin-data-table";
import {
  StorefrontVisibilityChip,
  type StorefrontVisibilityState,
} from "./ui/storefront-visibility-chip";

export interface CatalogViewProductItem {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly brand: string;
  readonly category: string;
  readonly taxLabel: string;
  readonly visibilityState: StorefrontVisibilityState;
  readonly trackSerial: boolean;
  readonly variantCount: number;
  readonly activeVariantCount: number;
  readonly totalAvailableStock: number;
  readonly defaultSku: string | null;
  readonly defaultLocationName: string | null;
  readonly defaultSafetyStock: number;
  readonly defaultCommitted: number;
  readonly updatedAtMs: number;
  readonly updatedLabel: string;
}

type CatalogViewMode = "list" | "grid";

const CATALOG_VIEW_KEY = "mnt-admin-catalog-view";
const catalogViewListeners = new Set<() => void>();
const numberFormatter = new Intl.NumberFormat("es-CO");
let inMemoryCatalogView: CatalogViewMode | null = null;

function readCatalogViewSnapshot(): CatalogViewMode {
  if (typeof window === "undefined") return "list";
  try {
    const stored = window.localStorage.getItem(CATALOG_VIEW_KEY);
    if (stored === "grid") return "grid";
    if (stored === "list") return "list";
  } catch {
    if (inMemoryCatalogView !== null) return inMemoryCatalogView;
  }
  return inMemoryCatalogView ?? "list";
}

function getCatalogViewServerSnapshot(): CatalogViewMode {
  return "list";
}

function subscribeCatalogView(callback: () => void): () => void {
  catalogViewListeners.add(callback);
  function handleStorage(event: StorageEvent) {
    if (event.key === CATALOG_VIEW_KEY) {
      inMemoryCatalogView = event.newValue === "grid" ? "grid" : "list";
      callback();
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    catalogViewListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

function writeCatalogView(mode: CatalogViewMode): void {
  inMemoryCatalogView = mode;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CATALOG_VIEW_KEY, mode);
    } catch {
      // Ignore storage failures in private browsing; rely on in-memory reactive state.
    }
  }
  for (const listener of catalogViewListeners) {
    listener();
  }
}

function stockHealthMeta(
  available: number,
  safetyStock: number,
): {
  readonly toneClass: string;
  readonly labelClass: string;
  readonly statusLabel: string;
  readonly widthPct: number;
} {
  const lowThreshold = Math.max(5, safetyStock);
  const healthyTarget = Math.max(20, lowThreshold * 4);
  const widthPct =
    available <= 0 ? 0 : Math.max(8, Math.min(100, Math.round((available / healthyTarget) * 100)));

  if (available <= 0) {
    return {
      toneClass: "bg-destructive",
      labelClass: "text-destructive",
      statusLabel: "Agotado",
      widthPct: 0,
    };
  }
  if (available <= lowThreshold) {
    return {
      toneClass: "bg-warning",
      labelClass: "text-warning",
      statusLabel: "Stock bajo",
      widthPct,
    };
  }
  return {
    toneClass: "bg-success",
    labelClass: "text-success",
    statusLabel: "Saludable",
    widthPct,
  };
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "product", header: "Producto", sortable: true, hideOnMobile: true },
  { key: "taxonomy", header: "Marca, categoría e impuesto", sortable: true },
  { key: "visibility", header: "Tienda", sortable: true, hideOnMobile: true },
  { key: "inventory", header: "Variantes y stock", align: "right", sortable: true, mono: true },
  { key: "updatedAt", header: "Actualizado", align: "right", sortable: true },
];

export function CatalogViewSwitcher({
  products,
}: {
  readonly products: readonly CatalogViewProductItem[];
}) {
  const mode = useSyncExternalStore(
    subscribeCatalogView,
    readCatalogViewSnapshot,
    getCatalogViewServerSnapshot,
  );

  const setMode = useCallback((nextMode: CatalogViewMode) => {
    writeCatalogView(nextMode);
  }, []);

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      products.map((product) => {
        const health = stockHealthMeta(product.totalAvailableStock, product.defaultSafetyStock);
        const visibilityChip = (
          <StorefrontVisibilityChip
            state={product.visibilityState}
            publicHref={`/producto/${product.slug}`}
          />
        );
        return {
          id: product.id,
          sortValues: {
            product: product.name,
            taxonomy: `${product.brand} ${product.category}`,
            visibility: product.visibilityState,
            inventory: product.totalAvailableStock,
            updatedAt: product.updatedAtMs,
          },
          mobileTitle: (
            <Link
              href={`/admin/catalogo/${product.id}`}
              prefetch={false}
              className="text-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {product.name}
            </Link>
          ),
          mobileSubtitle: <span className="font-mono break-all">{product.slug}</span>,
          mobileBadge: visibilityChip,
          cells: {
            product: (
              <div className="min-w-0 space-y-1">
                <Link
                  href={`/admin/catalogo/${product.id}`}
                  prefetch={false}
                  className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                >
                  {product.name}
                </Link>
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="font-mono text-xs break-all text-muted-foreground">
                    {product.slug}
                  </p>
                  {product.defaultSku ? (
                    <span className="rounded-md border border-border/80 bg-secondary/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-secondary-foreground">
                      {product.defaultSku}
                    </span>
                  ) : null}
                </div>
              </div>
            ),
            taxonomy: (
              <div className="space-y-0.5 text-sm">
                <p className="font-medium text-foreground">
                  {product.brand} · {product.category}
                </p>
                <p className="text-xs text-muted-foreground">{product.taxLabel}</p>
              </div>
            ),
            visibility: visibilityChip,
            inventory: (
              <div className="w-full max-w-44 space-y-1.5 md:ml-auto md:text-right">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs md:justify-end">
                  <span className="text-muted-foreground">
                    {product.activeVariantCount}/{product.variantCount} act.
                  </span>
                  <span className={`font-semibold ${health.labelClass}`}>
                    {numberFormatter.format(product.totalAvailableStock)} disp.
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`Nivel de inventario de ${product.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={health.widthPct}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className={`mnt-bar-grow h-full rounded-full ${health.toneClass}`}
                    style={{ width: `${health.widthPct}%` }}
                  />
                </div>
              </div>
            ),
            updatedAt: (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {product.updatedLabel}
              </span>
            ),
          },
        };
      }),
    [products],
  );

  const viewToggle = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs font-medium text-muted-foreground">
        {numberFormatter.format(products.length)}{" "}
        {products.length === 1 ? "producto en esta página" : "productos en esta página"} · Barras de
        salud de inventario en tiempo real
      </p>
      <div
        role="group"
        aria-label="Modo de visualización del catálogo"
        className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-secondary/85 p-1"
      >
        <button
          type="button"
          aria-pressed={mode === "list"}
          data-testid="catalog-view-list"
          onClick={() => setMode("list")}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold outline-hidden transition-[background-color,color,box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] ${
            mode === "list"
              ? "bg-card text-foreground shadow-xs ring-1 ring-border/75"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <List className="size-3.5" aria-hidden="true" />
          <span>Lista</span>
        </button>
        <button
          type="button"
          aria-pressed={mode === "grid"}
          data-testid="catalog-view-grid"
          onClick={() => setMode("grid")}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold outline-hidden transition-[background-color,color,box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] ${
            mode === "grid"
              ? "bg-card text-foreground shadow-xs ring-1 ring-border/75"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <LayoutGrid className="size-3.5" aria-hidden="true" />
          <span>Tarjetas</span>
        </button>
      </div>
    </div>
  );

  if (mode === "grid") {
    return (
      <div className="space-y-4">
        <div className="mnt-admin-surface rounded-[22px] border border-border/75 bg-card px-4 py-3 sm:px-5">
          {viewToggle}
        </div>
        <div
          data-testid="catalog-cards-grid"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {products.map((product, index) => {
            const health = stockHealthMeta(product.totalAvailableStock, product.defaultSafetyStock);
            return (
              <article
                key={product.id}
                className="mnt-admin-surface mnt-fade-up group flex flex-col justify-between gap-4 rounded-[22px] border border-border/75 bg-card p-5 hover:border-primary/45 motion-safe:hover:-translate-y-0.5"
                style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-secondary/75 px-2.5 py-0.5 text-[11px] font-semibold text-secondary-foreground">
                      <span>{product.brand}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-muted-foreground">{product.category}</span>
                    </span>
                    <StorefrontVisibilityChip
                      state={product.visibilityState}
                      publicHref={`/producto/${product.slug}`}
                    />
                  </div>

                  <div>
                    <Link
                      href={`/admin/catalogo/${product.id}`}
                      prefetch={false}
                      className="text-base font-bold tracking-tight text-foreground underline-offset-4 transition-colors group-hover:text-primary hover:underline"
                    >
                      {product.name}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs break-all text-muted-foreground">
                        {product.slug}
                      </span>
                      {product.defaultSku ? (
                        <span className="rounded-md border border-border/80 bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                          {product.defaultSku}
                        </span>
                      ) : null}
                      {product.trackSerial ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
                          <ShieldCheck className="size-3" aria-hidden="true" />
                          Serial/IMEI
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Visual Stock Health Bar */}
                  <div className="space-y-2 rounded-2xl border border-border/70 bg-secondary/40 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                        <Boxes className="size-3.5 text-primary" aria-hidden="true" />
                        <span>{health.statusLabel}</span>
                      </span>
                      <span className={`font-mono font-bold tabular-nums ${health.labelClass}`}>
                        {numberFormatter.format(product.totalAvailableStock)} disp.
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`Nivel de inventario de ${product.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={health.widthPct}
                      className="h-2 w-full overflow-hidden rounded-full bg-card ring-1 ring-border/70"
                    >
                      <div
                        className={`mnt-bar-grow h-full rounded-full ${health.toneClass}`}
                        style={{
                          width: `${health.widthPct}%`,
                          animationDelay: `${Math.min(index, 8) * 45}ms`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      <span>
                        {product.activeVariantCount}/{product.variantCount} variantes activas
                      </span>
                      {product.defaultCommitted > 0 ? (
                        <span>{numberFormatter.format(product.defaultCommitted)} comp.</span>
                      ) : product.defaultLocationName ? (
                        <span className="truncate">{product.defaultLocationName}</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/65 pt-3 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-muted-foreground">{product.taxLabel}</p>
                    <p className="text-[11px] text-muted-foreground">{product.updatedLabel}</p>
                  </div>
                  <Link
                    href={`/admin/catalogo/${product.id}`}
                    prefetch={false}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-border bg-secondary/75 px-3 font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Gestionar</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <AdminDataTable
      caption="Productos administrados del catálogo"
      ariaLabel="Productos administrados"
      toolbar={viewToggle}
      columns={columns}
      rows={rows}
    />
  );
}
