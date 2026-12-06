import type { CatalogSearchResult } from "@mundonettech/db";
import { GitCompareArrows, X } from "lucide-react";
import Link from "next/link";

import { CatalogFiltersPanel } from "@/components/catalog/catalog-filters-panel";
import { CatalogMobileSheet } from "@/components/catalog/catalog-mobile-sheet";
import { CatalogSortBar } from "@/components/catalog/catalog-sort-bar";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { buildActiveFilterChips, countActiveCatalogFilters } from "@/lib/catalog-ui-helpers";

const plpCardImageSizes =
  "(min-width: 1280px) 26vw, (min-width: 1024px) 34vw, (min-width: 640px) 48vw, 100vw";

function pageHref(basePath: string, params: Record<string, string>, page: number): string {
  const query = new URLSearchParams(params);
  if (page <= 1) {
    query.delete("page");
  } else {
    query.set("page", String(page));
  }
  const serialized = query.toString();
  return serialized ? `${basePath}?${serialized}` : basePath;
}

export function CatalogBrowser({
  result,
  params,
  basePath,
  mediaOrigin,
  compareSlugs = [],
  error,
  fixedFilter,
}: {
  result: CatalogSearchResult;
  params: Record<string, string>;
  basePath: string;
  mediaOrigin: string | null;
  compareSlugs?: readonly string[];
  error?: string;
  fixedFilter?: { kind: "categoria" | "marca"; value: string };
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
    <div className="space-y-4 sm:space-y-6">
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

      <div className="mnt-store-surface flex flex-col gap-2.5 rounded-[18px] border border-border/80 px-3.5 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:rounded-[20px] sm:px-5 sm:py-3.5">
        <p
          role="status"
          className="text-xs font-medium text-muted-foreground tabular-nums sm:text-sm"
        >
          {error
            ? "Ajusta los filtros para consultar el catálogo"
            : `${result.total} ${result.total === 1 ? "producto encontrado" : "productos encontrados"}`}
        </p>

        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-3">
          <CatalogMobileSheet
            basePath={basePath}
            params={params}
            total={result.total}
            facets={result.facets}
            compareSlugs={compareSlugs}
            {...(fixedFilter ? { fixedFilter } : {})}
            clearHref={clearHref}
            activeFilterCount={activeFilterCount}
            hasError={Boolean(error)}
          />
          <CatalogSortBar basePath={basePath} params={params} />
        </div>
      </div>

      {activeChips.length > 0 ? (
        <section
          data-testid="catalog-active-chips"
          aria-label="Filtros activos"
          className="flex flex-wrap items-center gap-2"
        >
          {activeChips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.removeHref}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/35 bg-accent/70 px-3.5 py-1 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
            >
              <span>{chip.label}</span>
              <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">Quitar filtro {chip.label}</span>
            </Link>
          ))}
          <Link
            href={clearHref}
            className="inline-flex min-h-11 items-center rounded-full px-3 text-xs font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:px-2.5"
          >
            Limpiar filtros
          </Link>
        </section>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-[292px_minmax(0,1fr)]">
        <aside
          aria-label="Filtros laterales"
          className="mnt-store-surface hidden rounded-[24px] border border-border/80 p-5 lg:sticky lg:top-28 lg:block lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto"
        >
          <div className="mb-4 flex items-center justify-between border-b border-border/70 pb-3">
            <h2 className="text-xs font-bold tracking-widest text-foreground uppercase">Filtros</h2>
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-studio-frame px-2.5 py-0.5 font-mono text-xs font-semibold text-brand-cyan tabular-nums">
                {activeFilterCount}
              </span>
            ) : null}
          </div>
          <CatalogFiltersPanel
            idPrefix="catalog-"
            basePath={basePath}
            params={params}
            facets={result.facets}
            compareSlugs={compareSlugs}
            {...(fixedFilter ? { fixedFilter } : {})}
            clearHref={clearHref}
          />
        </aside>

        <div className="min-w-0 space-y-6">
          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] border border-destructive bg-card p-5 text-sm text-destructive"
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
              {result.items.map((product, index) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  mediaOrigin={mediaOrigin}
                  compareSlugs={compareSlugs}
                  priority={index === 0}
                  eager={index < 3}
                  imageSizes={plpCardImageSizes}
                />
              ))}
            </section>
          ) : (
            <section className="mnt-store-surface space-y-4 rounded-[24px] border border-border/80 p-10 text-center">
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
              className="mnt-store-surface flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-border/80 px-5 py-3.5"
              aria-label="Paginación del catálogo"
            >
              <span className="text-sm text-muted-foreground tabular-nums">
                Página {result.page} de {result.totalPages}
              </span>
              <div className="flex gap-2">
                {result.page > 1 ? (
                  <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
                    <Link href={pageHref(basePath, params, result.page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                {result.page < result.totalPages ? (
                  <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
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
