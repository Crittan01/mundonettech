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
  alternates: { canonical: "/comparar" },
  openGraph: {
    type: "website",
    locale: "es_CO",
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

async function CompareResults({
  searchParams,
}: {
  readonly searchParams: PageProps<"/comparar">["searchParams"];
}) {
  const params = await searchParams;
  const rawProductos = Array.isArray(params.productos)
    ? params.productos.join(",")
    : String(params.productos ?? "");
  const slugs = [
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

  let comparison = { products: [], rows: [] } as Awaited<ReturnType<typeof compareCatalogProducts>>;
  let error: string | null = null;
  try {
    comparison = await compareCatalogProducts(slugs);
  } catch (cause) {
    if (cause instanceof CatalogNotFoundError || cause instanceof CatalogQueryError) {
      error = "El comparador admite hasta cuatro productos activos y válidos. Revisa la selección.";
    } else {
      throw cause;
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
    <div className="space-y-8">
      {comparison.products.length > 0 || slugs.length > 0 ? (
        <div className="flex justify-end">
          <Button asChild variant="outline" size="sm">
            <Link href="/comparar">Limpiar comparación</Link>
          </Button>
        </div>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive bg-card p-4 text-destructive"
        >
          {error}
        </p>
      ) : null}
      {comparison.products.length ? (
        <section
          aria-label="Productos seleccionados"
          className={
            comparison.products.length === 1
              ? "grid max-w-sm gap-6"
              : comparison.products.length === 2
                ? "grid max-w-3xl gap-6 sm:grid-cols-2"
                : comparison.products.length === 3
                  ? "grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
                  : "grid gap-6 sm:grid-cols-2 lg:grid-cols-4"
          }
        >
          {comparison.products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              mediaOrigin={mediaOrigin}
              compareSlugs={activeSlugs}
              {...(compareExtraParams ? { compareExtraParams } : {})}
            />
          ))}
        </section>
      ) : !error ? (
        <section className="mnt-store-surface rounded-[24px] border border-border/80 p-10 text-center">
          <h2 className="text-xl font-semibold">Tu comparación está vacía</h2>
          <p className="mt-2 text-muted-foreground">
            Usa «Añadir al comparador» en una tarjeta para comenzar.
          </p>
        </section>
      ) : null}
      {comparison.products.length === 1 ? (
        <p
          role="status"
          className="rounded-2xl border border-primary/30 bg-accent/45 p-4 text-sm font-medium text-foreground"
        >
          Añade al menos otro producto abajo para ver la tabla comparativa lado a lado.
        </p>
      ) : null}
      {comparison.products.length >= 2 ? (
        <CompareMatrix
          products={comparison.products}
          rows={comparison.rows}
          mediaOrigin={mediaOrigin}
          candidateQuery={candidateQuery}
        />
      ) : null}
      {activeSlugs.length < 4 ? (
        <section aria-labelledby="candidate-title" className="space-y-5">
          <div className="border-b border-border/80 pb-4">
            <h2 id="candidate-title" className="text-2xl font-bold tracking-tight">
              Añadir productos
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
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
            className="mnt-store-surface flex flex-wrap items-end gap-3 rounded-[22px] border border-border/80 p-5"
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
                placeholder="Nombre, marca, SKU o MPN"
              />
            </div>
            <Button type="submit" variant="outline">
              Buscar
            </Button>
            {candidateQuery.length > 0 ? (
              <Button asChild variant="ghost">
                <Link href={clearSearchHref}>Limpiar búsqueda</Link>
              </Button>
            ) : null}
          </form>
          {selectableCandidates.length ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {selectableCandidates.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  mediaOrigin={mediaOrigin}
                  compareSlugs={activeSlugs}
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
    <div className="space-y-8">
      <header className="mnt-store-hero rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 lg:p-10">
        <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          Decisión guiada · Especificaciones en vivo
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Comparador de productos
        </h1>
        <p className="mt-3 max-w-3xl leading-7 text-brand-surface-muted">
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
