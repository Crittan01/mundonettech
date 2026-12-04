import type { Metadata } from "next";
import { Suspense } from "react";

import { CatalogBrowser } from "@/components/catalog/catalog-browser";
import { defaultSocialImage } from "@/lib/brand-seo";
import { searchCatalog } from "@/lib/catalog";
import { parseCatalogParams } from "@/lib/catalog-params";
import { getPublicMediaOrigin } from "@/lib/env";

export const metadata: Metadata = {
  title: "Catálogo de tecnología",
  description: "Explora computadores, audio, energía y accesorios con disponibilidad real.",
  alternates: { canonical: "/productos" },
  openGraph: {
    type: "website",
    locale: "es_CO",
    url: "/productos",
    title: "Catálogo de tecnología",
    description: "Explora computadores, audio, energía y accesorios con disponibilidad real.",
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Catálogo de tecnología",
    description: "Explora computadores, audio, energía y accesorios con disponibilidad real.",
    images: [defaultSocialImage.url],
  },
};

const title = "Catálogo de tecnología";
const description =
  "Filtra por atributos técnicos, precio y disponibilidad. Los valores se consultan del catálogo activo.";

async function CatalogResults({
  searchParams,
}: {
  searchParams: PageProps<"/productos">["searchParams"];
}) {
  const parsed = parseCatalogParams(await searchParams);
  const result = await searchCatalog(parsed.filters);
  const visibleResult = parsed.error
    ? { ...result, items: [], total: 0, page: 1, totalPages: 1 }
    : result;
  return (
    <CatalogBrowser
      result={visibleResult}
      params={parsed.params}
      basePath="/productos"
      mediaOrigin={getPublicMediaOrigin()}
      compareSlugs={parsed.compareSlugs}
      {...(parsed.error ? { error: parsed.error } : {})}
    />
  );
}

export default function ProductsPage({ searchParams }: PageProps<"/productos">) {
  return (
    <div className="space-y-8">
      <header className="mnt-store-hero rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 lg:p-10">
        <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          <span className="size-1.5 rounded-full bg-brand-cyan" aria-hidden="true" />
          Inventario en vivo
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 max-w-3xl leading-7 text-brand-surface-muted">{description}</p>
      </header>
      <Suspense
        fallback={
          <div
            role="status"
            aria-live="polite"
            className="min-h-[80vh] space-y-6 rounded-[24px] border border-border/80 bg-card p-6"
          >
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((index) => (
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
              Cargando catálogo y disponibilidad…
            </p>
          </div>
        }
      >
        <CatalogResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
