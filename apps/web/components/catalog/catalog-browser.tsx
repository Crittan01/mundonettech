import type { CatalogSearchResult } from "@mundonettech/db";
import { GitCompareArrows, X } from "lucide-react";
import Link from "next/link";

import { CatalogFiltersPanel } from "@/components/catalog/catalog-filters-panel";
import { CatalogMobileSheet } from "@/components/catalog/catalog-mobile-sheet";
import { CatalogSortBar } from "@/components/catalog/catalog-sort-bar";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { buildActiveFilterChips, countActiveCatalogFilters } from "@/lib/catalog-ui-helpers";

function pageHref(basePath: string, params: Record<string, string>, page: number): string {
  const query = new URLSearchParams(params);
  query.set("page", String(page));
  return `${basePath}?${query.toString()}`;
}

export function CatalogBrowser({
  result,
  params,
  basePath,
  title,
  description,
  mediaOrigin,
  compareSlugs = [],
  error,
  fixedFilter,
  showHeader = true,
}: {
  result: CatalogSearchResult;
  params: Record<string, string>;
  basePath: string;
  title: string;
  description: string;
  mediaOrigin: string | null;
  compareSlugs?: readonly string[];
  error?: string;
  fixedFilter?: { kind: "categoria" | "marca"; value: string };
  showHeader?: boolean;
}) {
  const clearHref =
    compareSlugs.length > 0
      ? `${basePath}?comparar=${encodeURIComponent(compareSlugs.join(","))}`
      : basePath;

  const activeChips = buildActiveFilterChips({
    basePath,
    params,
    result,
    ...(fixedFilter ? { fixedFilter } : {}),
    compareSlugs,
  });
  const activeFilterCount = countActiveCatalogFilters(params, fixedFilter);

  return (
    <div className="space-y-6">
      {showHeader ? (
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">{description}</p>
        </div>
      ) : null}

      {compareSlugs.length > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-accent/45 px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-medium text-foreground">
            <GitCompareArrows className="size-4 text-primary" aria-hidden="true" />
            <span>
              Tienes {compareSlugs.length}{" "}
              {compareSlugs.length === 1 ? "producto seleccionado" : "productos seleccionados"} para
              comparar.
            </span>
          </span>
          <Button asChild variant="outline" size="sm">
            <Link
              href={`/comparar?productos=${encodeURIComponent(compareSlugs.join(","))}`}
              prefetch={false}
            >
              Ver comparación ({compareSlugs.length})
            </Link>
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-xs">
        <p role="status" className="text-sm font-medium text-muted-foreground tabular-nums">
          {error
            ? "Ajusta los filtros para consultar el catálogo"
            : `${result.total} ${result.total === 1 ? "producto encontrado" : "productos encontrados"}`}
        </p>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-3">
          <CatalogMobileSheet
            basePath={basePath}
            params={params}
            result={result}
            compareSlugs={compareSlugs}
            {...(fixedFilter ? { fixedFilter } : {})}
            clearHref={clearHref}
            activeFilterCount={activeFilterCount}
          />
          <CatalogSortBar basePath={basePath} params={params} />
        </div>
      </div>

      {activeChips.length > 0 ? (
        <div
          data-testid="catalog-active-chips"
          aria-label="Filtros activos"
          className="flex flex-wrap items-center gap-2"
        >
          {activeChips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.removeHref}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/30 bg-accent/60 px-3 py-1 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{chip.label}</span>
              <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">Quitar filtro {chip.label}</span>
            </Link>
          ))}
          <Link
            href={clearHref}
            className="inline-flex min-h-9 items-center rounded-full px-2.5 text-xs font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Limpiar filtros
          </Link>
        </div>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-[288px_minmax(0,1fr)]">
        <aside
          aria-label="Filtros laterales"
          className="hidden rounded-2xl border border-border bg-card p-5 shadow-xs lg:sticky lg:top-24 lg:block"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold tracking-wide text-foreground uppercase">Filtros</h2>
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                {activeFilterCount}
              </span>
            ) : null}
          </div>
          <CatalogFiltersPanel
            idPrefix="catalog-"
            basePath={basePath}
            params={params}
            result={result}
            compareSlugs={compareSlugs}
            {...(fixedFilter ? { fixedFilter } : {})}
            clearHref={clearHref}
          />
        </aside>

        <div className="min-w-0 space-y-6">
          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-destructive bg-card p-5 text-sm text-destructive"
            >
              <p>{error}</p>
              <Button asChild variant="outline" size="sm" className="text-foreground">
                <Link href={clearHref}>Restablecer filtros</Link>
              </Button>
            </div>
          ) : result.items.length ? (
            <section
              aria-label="Resultados del catálogo"
              className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3"
            >
              {result.items.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  mediaOrigin={mediaOrigin}
                  compareSlugs={compareSlugs}
                />
              ))}
            </section>
          ) : (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
              <h2 className="text-xl font-semibold">No hay productos con estos criterios</h2>
              <p className="text-muted-foreground">
                Ajusta la búsqueda o elimina algunos filtros para ver otras opciones.
              </p>
              <div>
                <Button asChild variant="outline">
                  <Link href={clearHref}>Ver todos los productos</Link>
                </Button>
              </div>
            </section>
          )}

          {!error && result.totalPages > 1 ? (
            <nav
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-3.5"
              aria-label="Paginación del catálogo"
            >
              <span className="text-sm text-muted-foreground tabular-nums">
                Página {result.page} de {result.totalPages}
              </span>
              <div className="flex gap-2">
                {result.page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(basePath, params, result.page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                {result.page < result.totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(basePath, params, result.page + 1)}>Siguiente</Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}
