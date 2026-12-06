import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd } from "@mundonettech/core";
import type { CatalogCategory } from "@mundonettech/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogBrowser } from "@/components/catalog/catalog-browser";
import { resolvePrimaryCatalogImage } from "@/components/catalog/media-url";
import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getCatalogCategory, searchCatalog } from "@/lib/catalog";
import { parseCatalogParams } from "@/lib/catalog-params";
import { getPublicMediaOrigin } from "@/lib/env";

// ADR-036: htmlLimitedBots resolves per-slug generateMetadata synchronously in <head>,
// while generateStaticParams and <Suspense> keep prerendering and streaming intact.
export const instant = false;

function defaultCategoryDescription(name: string): string {
  return `Explora ${name} en ${storeConfig.name}: referencias con garantía verificada, precios en pesos colombianos y despacho nacional.`;
}

export async function generateStaticParams() {
  const result = await searchCatalog({ pageSize: 1 });
  const slugs = result.facets.categories.map((category) => ({ slug: category.slug }));
  return slugs.length > 0 ? slugs : [{ slug: "__empty_catalog__" }];
}

export async function generateMetadata({
  params,
}: PageProps<"/categoria/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCatalogCategory(slug);
  if (!category) {
    return { title: "Categoría no encontrada", robots: { index: false, follow: false } };
  }
  const description = category.description?.trim() || defaultCategoryDescription(category.name);
  const canonical = `/categoria/${category.slug}`;
  return {
    title: category.name,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "es_CO",
      siteName: storeConfig.name,
      url: canonical,
      title: category.name,
      description,
      images: [defaultSocialImage],
    },
    twitter: {
      card: "summary_large_image",
      title: category.name,
      description,
      images: [defaultSocialImage.url],
    },
  };
}

async function CategoryResults({
  category,
  description,
  searchParams,
}: {
  readonly category: CatalogCategory;
  readonly description: string;
  readonly searchParams: PageProps<"/categoria/[slug]">["searchParams"];
}) {
  const parsed = parseCatalogParams(await searchParams, { categoria: category.slug });
  const result = parsed.error
    ? await searchCatalog({ categorySlug: category.slug, pageSize: 1 })
    : await searchCatalog(parsed.filters);
  const visibleResult = parsed.error
    ? { ...result, items: [], total: 0, page: 1, totalPages: 1 }
    : result;
  const mediaOrigin = getPublicMediaOrigin();
  const extraKeys = Object.keys(parsed.params).filter(
    (key) => key !== "page" && key !== "categoria",
  );
  const collectionJsonLd =
    !parsed.error && extraKeys.length === 0 && visibleResult.page === 1
      ? buildCollectionPageJsonLd({
          name: category.name,
          description,
          url: new URL(`/categoria/${category.slug}`, storeConfig.url).toString(),
          totalItems: visibleResult.total,
          items: visibleResult.items.map((product) => {
            const primary = resolvePrimaryCatalogImage(product.media, product.name, mediaOrigin);
            const isPublicHttpsImage = primary?.src.startsWith("https://") ?? false;
            return {
              name: product.name,
              url: new URL(`/producto/${product.slug}`, storeConfig.url).toString(),
              ...(isPublicHttpsImage && primary ? { imageUrl: primary.src } : {}),
            };
          }),
        })
      : null;
  return (
    <>
      {collectionJsonLd ? <JsonLd data={collectionJsonLd} /> : null}
      <CatalogBrowser
        result={visibleResult}
        params={parsed.params}
        basePath={`/categoria/${category.slug}`}
        mediaOrigin={mediaOrigin}
        compareSlugs={parsed.compareSlugs}
        fixedFilter={{ kind: "categoria", value: category.slug }}
        {...(parsed.error ? { error: parsed.error } : {})}
      />
    </>
  );
}

export default async function CategoryPage({
  params,
  searchParams,
}: PageProps<"/categoria/[slug]">) {
  const { slug } = await params;
  const category = await getCatalogCategory(slug);
  if (!category) notFound();
  const description = category.description?.trim() || defaultCategoryDescription(category.name);
  const visibleBreadcrumbs = category.breadcrumbs.length
    ? category.breadcrumbs
    : [{ slug: category.slug, name: category.name }];
  const categoryCrumbs = visibleBreadcrumbs.map((crumb) => ({
    name: crumb.name,
    url: new URL(`/categoria/${crumb.slug}`, storeConfig.url).toString(),
  }));
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Catálogo", url: new URL("/productos", storeConfig.url).toString() },
    ...categoryCrumbs,
  ]);
  return (
    <div className="space-y-4 sm:space-y-6">
      <JsonLd data={breadcrumbs} />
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
          {visibleBreadcrumbs.map((crumb, index) => (
            <li
              key={crumb.slug}
              className={`flex items-center gap-1.5 sm:gap-2 ${index === visibleBreadcrumbs.length - 1 ? "min-w-0" : "shrink-0"}`}
            >
              <span aria-hidden="true">/</span>
              {index === visibleBreadcrumbs.length - 1 ? (
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {crumb.name}
                </span>
              ) : (
                <Link
                  href={`/categoria/${crumb.slug}`}
                  className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {crumb.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <header className="mnt-store-hero rounded-[20px] border border-studio-frame-border px-4 py-3.5 text-brand-surface-foreground sm:rounded-[26px] sm:p-7 lg:p-9 short-landscape:py-3">
        <p className="text-[11px] font-semibold tracking-widest text-brand-cyan uppercase sm:text-xs">
          Categoría
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:mt-2 sm:text-4xl short-landscape:text-2xl">
          {category.name}
        </h1>
        <p className="mt-1.5 line-clamp-2 max-w-3xl text-xs leading-5 text-brand-surface-muted sm:mt-2.5 sm:line-clamp-none sm:text-base sm:leading-7 short-landscape:hidden">
          {description}
        </p>
      </header>
      <Suspense
        fallback={
          <div
            role="status"
            aria-live="polite"
            className="grid min-h-[60vh] items-start gap-8 lg:grid-cols-[292px_minmax(0,1fr)]"
          >
            <div className="mnt-shimmer hidden h-[460px] rounded-[24px] border border-border/80 bg-card p-5 lg:block" />
            <div className="space-y-6 rounded-[24px] border border-border/80 bg-card p-6">
              <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className="mnt-shimmer rounded-[22px] border border-border/70 bg-studio-canvas p-4"
                  >
                    <div className="aspect-[4/3] rounded-xl bg-card" />
                    <div className="mt-4 h-3 w-20 rounded-full bg-secondary" />
                    <div className="mt-2 h-5 w-4/5 rounded-lg bg-secondary" />
                  </div>
                ))}
              </div>
              <p className="text-center text-sm text-muted-foreground">
                Cargando productos y disponibilidad de la categoría…
              </p>
            </div>
          </div>
        }
      >
        <CategoryResults
          category={category}
          description={description}
          searchParams={searchParams}
        />
      </Suspense>
    </div>
  );
}
