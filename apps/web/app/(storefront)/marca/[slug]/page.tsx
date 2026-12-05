import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd } from "@mundonettech/core";
import type { CatalogBrand } from "@mundonettech/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogBrowser } from "@/components/catalog/catalog-browser";
import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getCatalogBrand, searchCatalog } from "@/lib/catalog";
import { parseCatalogParams } from "@/lib/catalog-params";
import { getPublicMediaOrigin } from "@/lib/env";

// ADR-036: htmlLimitedBots resolves per-slug generateMetadata synchronously in <head>,
// while generateStaticParams and <Suspense> keep prerendering and streaming intact.
export const instant = false;

export async function generateStaticParams() {
  const result = await searchCatalog({ pageSize: 1 });
  const slugs = result.facets.brands.map((brand) => ({ slug: brand.slug }));
  return slugs.length > 0 ? slugs : [{ slug: "__empty_catalog__" }];
}

export async function generateMetadata({ params }: PageProps<"/marca/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const brand = await getCatalogBrand(slug);
  if (!brand) {
    return { title: "Marca no encontrada", robots: { index: false, follow: false } };
  }
  const description = brand.description ?? `Productos ${brand.name}.`;
  const canonical = `/marca/${brand.slug}`;
  return {
    title: brand.name,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "es_CO",
      url: canonical,
      title: brand.name,
      description,
      images: [defaultSocialImage],
    },
    twitter: {
      card: "summary_large_image",
      title: brand.name,
      description,
      images: [defaultSocialImage.url],
    },
  };
}

async function BrandResults({
  brand,
  searchParams,
}: {
  readonly brand: CatalogBrand;
  readonly searchParams: PageProps<"/marca/[slug]">["searchParams"];
}) {
  const parsed = parseCatalogParams(await searchParams, { marca: brand.slug });
  const result = await searchCatalog(parsed.filters);
  const visibleResult = parsed.error
    ? { ...result, items: [], total: 0, page: 1, totalPages: 1 }
    : result;
  return (
    <CatalogBrowser
      result={visibleResult}
      params={parsed.params}
      basePath={`/marca/${brand.slug}`}
      mediaOrigin={getPublicMediaOrigin()}
      compareSlugs={parsed.compareSlugs}
      fixedFilter={{ kind: "marca", value: brand.slug }}
      {...(parsed.error ? { error: parsed.error } : {})}
    />
  );
}

function BrandPageSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Cargando marca y productos…</span>
      <div className="h-4 w-44 rounded bg-secondary" />
      <div className="mnt-shimmer h-40 rounded-[26px] border border-border/70 bg-card" />
      <div className="min-h-[60vh] rounded-[24px] border border-border/80 bg-card p-6" />
    </div>
  );
}

async function BrandPageContent({ params, searchParams }: PageProps<"/marca/[slug]">) {
  const { slug } = await params;
  const brand = await getCatalogBrand(slug);
  if (!brand) notFound();
  const description = brand.description ?? `Productos originales y compatibles de ${brand.name}.`;
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Catálogo", url: new URL("/productos", storeConfig.url).toString() },
    { name: brand.name, url: new URL(`/marca/${brand.slug}`, storeConfig.url).toString() },
  ]);
  return (
    <div className="space-y-6">
      <JsonLd data={breadcrumbs} />
      <nav aria-label="Migas de pan" className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap gap-2">
          <li>
            <Link
              href="/productos"
              className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Catálogo
            </Link>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-foreground">
              {brand.name}
            </span>
          </li>
        </ol>
      </nav>
      <header className="mnt-store-hero rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 lg:p-10">
        <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          Marca oficial
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{brand.name}</h1>
        <p className="mt-3 max-w-3xl leading-7 text-brand-surface-muted">{description}</p>
      </header>
      <Suspense
        fallback={
          <div
            role="status"
            aria-live="polite"
            className="min-h-[60vh] space-y-6 rounded-[24px] border border-border/80 bg-card p-6"
          >
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
              Cargando productos y disponibilidad de la marca…
            </p>
          </div>
        }
      >
        <BrandResults brand={brand} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

export default function BrandPage({ params, searchParams }: PageProps<"/marca/[slug]">) {
  return (
    <Suspense fallback={<BrandPageSkeleton />}>
      <BrandPageContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
