import { storeConfig } from "@mundonettech/config/store";
import { CatalogNotFoundError, CatalogQueryError } from "@mundonettech/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CompareMatrix } from "@/components/catalog/compare-matrix";
import { ProductCard } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { defaultSocialImage } from "@/lib/brand-seo";
import { compareCatalogProducts, searchCatalog } from "@/lib/catalog";
import { getPublicMediaOrigin } from "@/lib/env";

const description =
  "Compara precio, disponibilidad y atributos técnicos de hasta cuatro productos.";

export const metadata: Metadata = {
  title: "Comparador de productos",
  description,
  robots: { index: false, follow: true },
  alternates: { canonical: "/comparar" },
  openGraph: {
    type: "website",
    locale: "es_CO",
    siteName: storeConfig.name,
    url: "/comparar",
    title: "Comparador de productos",
    description,
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Comparador de productos",
    description,
    images: [defaultSocialImage.url],
  },
};

const maxRawCompareParamLength = 1000;

async function CompareResults({
  searchParams,
}: {
  readonly searchParams: PageProps<"/comparar">["searchParams"];
}) {
  const params = await searchParams;
  const rawProductos = Array.isArray(params.productos)
    ? params.productos.join(",")
    : String(params.productos ?? "");
  const exceedsLength = rawProductos.length > maxRawCompareParamLength;
  const slugs = exceedsLength
    ? []
    : [
        ...new Set(
          rawProductos
            .split(",")
            .map((slug) => slug.trim())
            .filter(Boolean),
        ),
      ];
  const rawCandidateQuery = Array.isArray(params.q) ? (params.q[0] ?? "") : (params.q ?? "");
  const candidateQuery = rawCandidateQuery
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);

  let comparison: Awaited<ReturnType<typeof compareCatalogProducts>> = {
    products: [],
    rows: [],
    missingCount: 0,
  };
  let error: string | null = exceedsLength
    ? "El comparador admite hasta cuatro productos activos y válidos. Revisa la selección."
    : null;
  let notice: string | null = null;

  if (!exceedsLength && slugs.length > 0) {
    try {
      comparison = await compareCatalogProducts(slugs, { allowMissing: true });
      if (comparison.missingCount > 0) {
        if (comparison.products.length === 0) {
          error =
            "Los productos seleccionados ya no están disponibles en el catálogo activo. Elige otras referencias.";
        } else {
          notice =
            comparison.missingCount === 1
              ? "1 producto seleccionado ya no está disponible y se retiró de la comparación."
              : `${comparison.missingCount} productos seleccionados ya no están disponibles y se retiraron de la comparación.`;
        }
      }
    } catch (cause) {
      if (cause instanceof CatalogNotFoundError || cause instanceof CatalogQueryError) {
        error =
          "El comparador admite hasta cuatro productos activos y válidos. Revisa la selección.";
      } else {
        throw cause;
      }
    }
  }

  const activeSlugs = comparison.products.map((product) => product.slug);
  const compareExtraParams = candidateQuery ? { q: candidateQuery } : undefined;
  const catalogExploreHref =
    activeSlugs.length > 0
      ? `/productos?comparar=${encodeURIComponent(activeSlugs.join(","))}`
      : "/productos";
  const clearSearchHref =
    activeSlugs.length > 0
      ? `/comparar?productos=${encodeURIComponent(activeSlugs.join(","))}`
      : "/comparar";
  const candidates = await searchCatalog({
    ...(candidateQuery ? { q: candidateQuery } : {}),
    pageSize: 12,
    sort: candidateQuery ? "relevance" : "newest",
  });
  const selectableCandidates = candidates.items.filter((item) => !activeSlugs.includes(item.slug));
  const mediaOrigin = getPublicMediaOrigin();

  return (
    <div className="space-y-6 sm:space-y-8">
      {comparison.products.length > 0 || slugs.length > 0 || exceedsLength ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {notice ? (
            <p
              role="status"
              className="rounded-xl border border-warning/40 bg-card px-4 py-2 text-xs font-medium text-foreground sm:text-sm"
            >
              {notice}
            </p>
          ) : (
            <span />
          )}
          <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
            <Link href="/comparar">Limpiar comparación</Link>
          </Button>
        </div>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive bg-card p-4 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      {comparison.products.length === 1 ? (
        <>
          <section aria-label="Producto seleccionado" className="grid max-w-sm gap-6">
            {comparison.products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                mediaOrigin={mediaOrigin}
                compareSlugs={activeSlugs}
                eager
                {...(compareExtraParams ? { compareExtraParams } : {})}
              />
            ))}
          </section>
          <p
            role="status"
            className="rounded-2xl border border-primary/30 bg-accent/45 p-4 text-sm font-medium text-foreground"
          >
            Añade al menos otro producto abajo para ver la tabla comparativa lado a lado.
          </p>
        </>
      ) : comparison.products.length >= 2 ? (
        <CompareMatrix
          products={comparison.products}
          rows={comparison.rows}
          mediaOrigin={mediaOrigin}
          candidateQuery={candidateQuery}
        />
      ) : !error ? (
        <section className="mnt-store-surface rounded-[22px] border border-border/80 px-6 py-7 text-center sm:rounded-[24px] sm:p-10">
          <h2 className="text-lg font-semibold sm:text-xl">Tu comparación está vacía</h2>
          <p className="mt-1.5 text-sm text-muted-foreground sm:mt-2 sm:text-base">
            Usa «Añadir al comparador» en una tarjeta para comenzar.
          </p>
        </section>
      ) : null}
      {activeSlugs.length < 4 ? (
        <section aria-labelledby="candidate-title" className="space-y-4 sm:space-y-5">
          <div className="border-b border-border/80 pb-3 sm:pb-4">
            <h2 id="candidate-title" className="text-xl font-bold tracking-tight sm:text-2xl">
              Añadir productos
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Busca aquí o{" "}
              <Link
                href={catalogExploreHref}
                className="rounded-sm font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                explora todo el catálogo
              </Link>
              .
            </p>
          </div>
          <form
            key={`${candidateQuery}|${activeSlugs.join(",")}`}
            action="/comparar"
            className="mnt-store-surface flex flex-wrap items-end gap-3 rounded-[20px] border border-border/80 p-4 sm:rounded-[22px] sm:p-5"
          >
            {activeSlugs.length > 0 ? (
              <input type="hidden" name="productos" value={activeSlugs.join(",")} />
            ) : null}
            <div className="w-full min-w-0 flex-1 space-y-2 sm:w-auto sm:min-w-64">
              <Label htmlFor="compare-q">Buscar producto para comparar</Label>
              <Input
                id="compare-q"
                name="q"
                defaultValue={candidateQuery}
                maxLength={100}
                placeholder="Nombre, marca o referencia"
              />
            </div>
            <Button type="submit" variant="outline" className="min-h-11 sm:min-h-10">
              Buscar
            </Button>
            {candidateQuery.length > 0 ? (
              <Button asChild variant="ghost" className="min-h-11 sm:min-h-10">
                <Link href={clearSearchHref}>Limpiar búsqueda</Link>
              </Button>
            ) : null}
          </form>
          {selectableCandidates.length ? (
            <div className="grid gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
              {selectableCandidates.map((product, index) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  mediaOrigin={mediaOrigin}
                  compareSlugs={activeSlugs}
                  eager={comparison.products.length === 0 && index < 3}
                  {...(compareExtraParams ? { compareExtraParams } : {})}
                  headingLevel={3}
                />
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">
              No hay otros productos que coincidan con tu búsqueda actual.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}

export default function ComparePage({ searchParams }: PageProps<"/comparar">) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <nav aria-label="Migas de pan" className="text-xs text-muted-foreground sm:text-sm">
        <ol className="flex items-center gap-1.5 overflow-hidden whitespace-nowrap sm:gap-2">
          <li className="shrink-0">
            <Link
              href="/"
              className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Inicio
            </Link>
          </li>
          <li className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span aria-hidden="true">/</span>
            <Link
              href="/productos"
              className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Catálogo
            </Link>
          </li>
          <li className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="truncate font-medium text-foreground">
              Comparar
            </span>
          </li>
        </ol>
      </nav>
      <header className="mnt-store-hero rounded-[20px] border border-studio-frame-border px-4 py-3.5 text-brand-surface-foreground sm:rounded-[26px] sm:p-7 lg:p-9 short-landscape:py-3">
        <p className="text-[11px] font-semibold tracking-widest text-brand-cyan uppercase sm:text-xs">
          Decisión guiada · Especificaciones en vivo
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:mt-2 sm:text-4xl short-landscape:text-2xl">
          Comparador de productos
        </h1>
        <p className="mt-1.5 line-clamp-2 max-w-3xl text-xs leading-5 text-brand-surface-muted sm:mt-2.5 sm:line-clamp-none sm:text-base sm:leading-7 short-landscape:hidden">
          Selecciona hasta cuatro productos para contrastar sus especificaciones y disponibilidad
          actual.
        </p>
      </header>
      <Suspense
        fallback={
          <div
            role="status"
            aria-live="polite"
            className="mnt-shimmer min-h-[50vh] rounded-[24px] border border-border/80 bg-card p-6 text-sm text-muted-foreground"
          >
            Cargando comparación y disponibilidad…
          </div>
        }
      >
        <CompareResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
