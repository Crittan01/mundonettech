import {
  ArrowRight,
  BookOpen,
  Building2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { Suspense } from "react";

import { helpArticles } from "@mundonettech/config/help";
import { storeConfig } from "@mundonettech/config/store";
import { ProductCard } from "@/components/catalog/product-card";
import { VerifiedReviewsSection } from "@/components/home/verified-reviews-section";
import { HomePromoBanner } from "@/components/layout/home-promo-banner";
import { FadeIn, SpotlightCard } from "@/components/motion/primitives";
import { defaultSocialImage } from "@/lib/brand-seo";
import { searchCatalog } from "@/lib/catalog";
import { getPublicCmsPageLinks } from "@/lib/cms";
import { getPublicMediaOrigin } from "@/lib/env";
import { getHomeFeaturedReviews } from "@/lib/reviews";
import { getHomePromoBanner, getStorefrontPublicSettings } from "@/lib/storefront";

export const metadata: Metadata = {
  title: "Tecnología que conecta tu mundo",
  description: storeConfig.description,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "es_CO",
    siteName: storeConfig.name,
    url: "/",
    title: storeConfig.name,
    description: storeConfig.description,
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: storeConfig.name,
    description: storeConfig.description,
    images: [defaultSocialImage.url],
  },
};

interface VisualCategoryCard {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly image: string;
  readonly alt: string;
  readonly keywords: readonly string[];
  readonly fallbackHref: string;
}

const visualCategoryBlueprints: readonly VisualCategoryCard[] = [
  {
    id: "audio",
    title: "Audio Pro",
    subtitle: "Audífonos ANC, parlantes y estudio",
    image: "/brand/category-audio.webp",
    alt: "Audífonos inalámbricos over-ear con cancelación de ruido en acabado grafito mate",
    keywords: ["audio", "audifon", "parlant", "sonido"],
    fallbackHref: "/productos",
  },
  {
    id: "charging",
    title: "Carga GaN",
    subtitle: "Alta potencia USB-C PD hasta 140W",
    image: "/brand/category-charging.webp",
    alt: "Cargador rápido GaN compacto USB-C de alta potencia en acabado blanco y titanio",
    keywords: ["cargador", "energi", "gan", "bateri", "power"],
    fallbackHref: "/productos",
  },
  {
    id: "wearables",
    title: "Wearables",
    subtitle: "Relojes inteligentes y monitoreo",
    image: "/brand/category-wearables.webp",
    alt: "Reloj inteligente deportivo con caja de titanio cepillado y pantalla AMOLED",
    keywords: ["wearable", "reloj", "watch", "smartwatch"],
    fallbackHref: "/productos",
  },
  {
    id: "accessories",
    title: "Accesorios",
    subtitle: "Hubs USB-C, conectividad y cómputo",
    image: "/brand/category-accessories.webp",
    alt: "Hub multipuerto USB-C de aluminio anodizado con puertos HDMI y USB",
    keywords: ["accesori", "hub", "perifer", "cable", "comput", "ultrabook", "portatil", "tablet"],
    fallbackHref: "/productos",
  },
];

const trustHighlights = [
  {
    icon: Truck,
    title: "Cobertura DANE en Colombia",
    description:
      "Cálculo real por municipio y modalidad de entrega disponible antes de confirmar tu compra.",
  },
  {
    icon: ShieldCheck,
    title: "Garantía y autenticidad",
    description:
      "Referencias verificadas con trazabilidad por serial o IMEI y comprobante de compra auditable.",
  },
  {
    icon: RotateCcw,
    title: "Retracto Ley 1480",
    description:
      "Cinco días hábiles tras la entrega y acompañamiento claro para cambios, devoluciones y PQR.",
  },
  storeConfig.modules.wholesale
    ? {
        icon: Building2,
        title: "Retail y mayorista B2B",
        description:
          "Escalas de precio por volumen y propuestas formales para empresas con cobertura verificada en checkout.",
      }
    : {
        icon: Sparkles,
        title: "Soporte y posventa clara",
        description:
          "Seguimiento de pedidos, comprobante verificable y atención de solicitudes desde tu cuenta o como invitado.",
      },
] as const;

const normalizeKeywordTarget = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export default async function HomePage() {
  "use cache";
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
  cacheTag("storefront:home");
  cacheTag("storefront:settings");
  cacheTag("storefront:reviews");
  cacheTag("reviews");
  cacheTag("catalog");
  cacheTag("storefront:catalog");
  cacheTag("catalog:inventory");
  cacheTag("cms");
  cacheTag("storefront:cms");

  const [latest, cmsPages, verifiedReviews, publicSettings, homePromo] = await Promise.all([
    searchCatalog({ pageSize: 4, sort: "newest" }),
    getPublicCmsPageLinks(),
    getHomeFeaturedReviews(6),
    getStorefrontPublicSettings(),
    getHomePromoBanner(),
  ]);
  const mediaOrigin = getPublicMediaOrigin();
  const featuredGuides = helpArticles.slice(0, 3);

  const promoSlug = publicSettings.promoBanner.cmsPageSlug?.trim() || null;
  const editorialPages = promoSlug ? cmsPages.filter((page) => page.slug !== promoSlug) : cmsPages;

  const usedCategorySlugs = new Set<string>();
  const resolvedVisualCategories = visualCategoryBlueprints.map((card) => {
    const matched = latest.facets.categories.find((cat) => {
      if (usedCategorySlugs.has(cat.slug)) return false;
      const slugNorm = normalizeKeywordTarget(cat.slug);
      const nameNorm = normalizeKeywordTarget(cat.name);
      return card.keywords.some((kw) => slugNorm.includes(kw) || nameNorm.includes(kw));
    });
    if (matched) {
      usedCategorySlugs.add(matched.slug);
      return {
        ...card,
        href: `/categoria/${matched.slug}`,
        count: matched.count,
        liveName: matched.name,
      };
    }
    return {
      ...card,
      href: card.fallbackHref,
      count: null as number | null,
      liveName: card.title,
    };
  });

  const liveBrands = latest.facets.brands.map((brand) => ({
    key: brand.slug,
    label: brand.name.toUpperCase(),
    href: `/marca/${brand.slug}`,
    count: brand.count,
  }));
  const useMarquee = liveBrands.length >= 4;

  return (
    <div className="space-y-12 sm:space-y-16 lg:space-y-20">
      {/* Flagship Solum Obsidian Hero */}
      <section aria-labelledby="hero-heading" className="space-y-6 sm:space-y-8">
        <div className="mnt-store-hero relative overflow-hidden rounded-[24px] border border-studio-frame-border px-5 py-6 text-brand-surface-foreground sm:rounded-[28px] sm:px-10 sm:py-12 lg:px-14 lg:py-14 short-landscape:py-5">
          <div className="relative grid items-center gap-6 sm:gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10">
            <div className="space-y-4 sm:space-y-6 short-landscape:space-y-3">
              <p className="inline-flex items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated/90 px-3 py-1 text-[11px] font-semibold tracking-wider text-brand-cyan uppercase sm:px-3.5 sm:py-1.5 sm:text-xs">
                <span
                  className="size-1.5 rounded-full bg-brand-cyan shadow-[0_0_8px_var(--brand-cyan)]"
                  aria-hidden="true"
                />
                Estudio tecnológico · Colombia
              </p>

              <h1
                id="hero-heading"
                className="max-w-xl text-3xl font-bold tracking-tight text-balance text-brand-surface-foreground sm:text-5xl lg:text-[3.75rem] lg:leading-[1.03] short-landscape:text-3xl"
              >
                Tecnología que conecta tu mundo.
              </h1>

              <p className="max-w-lg text-sm leading-6 text-brand-surface-muted sm:text-lg sm:leading-8">
                {storeConfig.description} Precios en pesos colombianos, inventario real y respaldo
                en
                {storeConfig.modules.wholesale
                  ? " cada compra retail o corporativa."
                  : " cada compra."}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5 sm:gap-3 sm:pt-1">
                <Link
                  href="/productos"
                  className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-cyan px-6 text-sm font-semibold text-brand-cyan-foreground shadow-md outline-hidden transition-all duration-150 hover:bg-brand-cyan/95 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface active:translate-y-0 sm:min-h-12 sm:px-7 hover-fine:hover:-translate-y-0.5"
                >
                  <span>Explorar tienda</span>
                  <ArrowRight
                    className="size-4 transition-transform duration-150 hover-fine:group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
                <Link
                  href="/comparar"
                  prefetch={false}
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-studio-frame-border bg-studio-frame-elevated/85 px-5 text-sm font-semibold text-brand-surface-foreground outline-hidden transition-all duration-150 hover:border-brand-cyan/70 hover:bg-studio-frame-elevated focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface active:translate-y-0 sm:min-h-12 sm:px-6 hover-fine:hover:-translate-y-0.5"
                >
                  Comparar productos
                </Link>
              </div>

              <dl className="grid max-w-lg grid-cols-3 gap-x-3 gap-y-2 border-t border-studio-frame-border/90 pt-4 text-[11px] sm:flex sm:flex-wrap sm:gap-x-8 sm:gap-y-4 sm:pt-6 sm:text-xs">
                <div className="flex flex-col justify-between">
                  <dt className="text-brand-surface-muted">Catálogo activo</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-brand-surface-foreground tabular-nums sm:mt-1 sm:text-sm">
                    {latest.total} {latest.total === 1 ? "referencia" : "referencias"}
                  </dd>
                </div>
                <div className="flex flex-col justify-between">
                  <dt className="text-brand-surface-muted">Moneda local</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-brand-cyan tabular-nums sm:mt-1 sm:text-sm">
                    Pesos ({storeConfig.currency})
                  </dd>
                </div>
                <div className="flex flex-col justify-between">
                  <dt className="text-brand-surface-muted">Despacho nacional</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-brand-surface-foreground sm:mt-1 sm:text-sm">
                    Toda Colombia
                  </dd>
                </div>
              </dl>
            </div>

            <div className="relative mx-auto hidden w-full max-w-xl sm:block short-landscape:hidden">
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[22px] border border-studio-frame-border bg-studio-frame-elevated shadow-2xl">
                <Image
                  src="/brand/hero-hardware.webp"
                  alt={`Selección de tecnología ${storeConfig.name}: audífonos inalámbricos ANC, cargador GaN de alta potencia y reloj inteligente de titanio`}
                  width={720}
                  height={450}
                  priority
                  fetchPriority="high"
                  unoptimized
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-medium text-brand-surface-muted">
                <span>Hardware seleccionado · Garantía verificada por serial</span>
                <span className="font-mono text-brand-cyan">Stock sincronizado</span>
              </div>
            </div>
          </div>
        </div>

        {/* Asymmetric KVIST Editorial Category Bento + Minimal Brand Strip */}
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-widest text-primary uppercase">
                Curaduría por especialidad
              </p>
              <h2
                id="home-discovery"
                className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl"
              >
                Categorías y marcas destacadas
              </h2>
            </div>
            <Link
              href="/productos"
              className="group inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/50 hover:bg-studio-canvas hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Ver todo el catálogo</span>
              <ArrowRight
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-12">
            {resolvedVisualCategories.map((category, index) => {
              const isLead = index === 0;
              const isWide = index === 1;
              const spanClass = isLead
                ? "col-span-2 lg:col-span-5 lg:row-span-2"
                : isWide
                  ? "col-span-2 lg:col-span-7"
                  : index === 2
                    ? "col-span-1 lg:col-span-3"
                    : "col-span-1 lg:col-span-4";

              if (isLead) {
                return (
                  <li key={category.id} className={spanClass}>
                    <Link
                      href={category.href}
                      className="mnt-obsidian-hero-card group flex h-full flex-col justify-between overflow-hidden rounded-[24px] border p-5 text-brand-surface-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-inset sm:rounded-[26px] sm:p-6 hover-fine:hover:-translate-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-[11px] font-semibold tracking-widest text-brand-cyan uppercase">
                            Destacado
                          </span>
                          <p className="mt-1 text-xl font-bold tracking-tight text-brand-surface-foreground sm:text-2xl">
                            {category.liveName}
                          </p>
                          <p className="mt-1 text-sm text-brand-surface-muted">
                            {category.subtitle}
                          </p>
                        </div>
                        {category.count !== null ? (
                          <span className="shrink-0 rounded-full border border-brand-cyan/45 bg-studio-frame px-2.5 py-0.5 font-mono text-xs font-bold text-brand-cyan tabular-nums">
                            {category.count}
                          </span>
                        ) : null}
                      </div>
                      <div className="relative mt-4 aspect-[4/3] w-full overflow-hidden rounded-[18px] border border-studio-frame-border bg-studio-canvas p-2 sm:mt-5 sm:rounded-[20px]">
                        <Image
                          src={category.image}
                          alt={category.alt}
                          width={480}
                          height={360}
                          unoptimized
                          className="h-full w-full rounded-[14px] object-contain transition-transform duration-300 motion-reduce:transition-none hover-fine:group-hover:scale-105"
                        />
                      </div>
                      <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-cyan sm:mt-5">
                        <span>Explorar línea</span>
                        <ArrowRight
                          className="size-4 transition-transform duration-200 hover-fine:group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </Link>
                  </li>
                );
              }

              if (isWide) {
                return (
                  <li key={category.id} className={spanClass}>
                    <Link
                      href={category.href}
                      className="mnt-store-surface group grid h-full grid-cols-[1fr_0.95fr] items-center gap-4 overflow-hidden rounded-[24px] border border-border/80 p-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[1fr_1.1fr] sm:gap-5 sm:rounded-[26px] sm:p-6 hover-fine:hover:-translate-y-0.5"
                    >
                      <div className="flex h-full flex-col justify-between gap-3 sm:gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold tracking-widest text-primary uppercase">
                              Potencia inteligente
                            </span>
                            {category.count !== null ? (
                              <span className="rounded-full bg-studio-canvas px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                                {category.count}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1.5 text-lg font-bold tracking-tight text-foreground sm:mt-2 sm:text-xl">
                            {category.liveName}
                          </p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm sm:leading-6">
                            {category.subtitle}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                          <span>Explorar</span>
                          <ArrowRight
                            className="size-3.5 transition-transform duration-200 hover-fine:group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </span>
                      </div>
                      <div className="mnt-store-stage relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border/60 p-1.5">
                        <Image
                          src={category.image}
                          alt={category.alt}
                          width={480}
                          height={360}
                          unoptimized
                          className="h-full w-full object-contain transition-transform duration-300 motion-reduce:transition-none hover-fine:group-hover:scale-105"
                        />
                      </div>
                    </Link>
                  </li>
                );
              }

              return (
                <li key={category.id} className={spanClass}>
                  <Link
                    href={category.href}
                    className="mnt-store-surface group flex h-full flex-col justify-between overflow-hidden rounded-[22px] border border-border/80 p-3.5 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:rounded-[26px] sm:p-5 hover-fine:hover:-translate-y-0.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold tracking-tight text-foreground sm:text-base">
                          {category.liveName}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground sm:text-xs">
                          {category.subtitle}
                        </p>
                      </div>
                      {category.count !== null ? (
                        <span className="shrink-0 rounded-full bg-studio-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground tabular-nums">
                          {category.count}
                        </span>
                      ) : null}
                    </div>
                    <div className="mnt-store-stage relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-xl border border-border/60 p-1.5 sm:mt-3.5 sm:rounded-2xl">
                      <Image
                        src={category.image}
                        alt={category.alt}
                        width={480}
                        height={360}
                        unoptimized
                        className="h-full w-full object-contain transition-transform duration-300 motion-reduce:transition-none hover-fine:group-hover:scale-105"
                      />
                    </div>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary sm:mt-3.5">
                      <span>Explorar</span>
                      <ArrowRight
                        className="size-3.5 transition-transform duration-200 hover-fine:group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Live Category Quick Pills + Minimal Brand Strip (DB-only, zero fabricated brands) */}
          {latest.facets.categories.length > 0 || liveBrands.length > 0 ? (
            <div className="space-y-4 rounded-[22px] border border-border/80 bg-studio-canvas p-4 sm:rounded-[24px] sm:p-5">
              {latest.facets.categories.length > 0 ? (
                <div className="mnt-scrollbar-none -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                  <span className="shrink-0 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Todas las categorías:
                  </span>
                  {latest.facets.categories.map((category) => (
                    <Link
                      key={category.slug}
                      href={`/categoria/${category.slug}`}
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1 text-xs font-medium text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 hover-fine:hover:-translate-y-px"
                    >
                      <span>{category.name}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {category.count}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}

              {liveBrands.length > 0 ? (
                <div
                  className={
                    latest.facets.categories.length > 0 ? "border-t border-border/70 pt-4" : ""
                  }
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Marcas disponibles en catálogo
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      Referencias verificadas con garantía
                    </span>
                  </div>
                  {useMarquee ? (
                    <div className="mnt-marquee mnt-scrollbar-none relative overflow-hidden py-1">
                      <div className="mnt-marquee-track items-center">
                        <ul className="flex shrink-0 items-center gap-3 pr-3">
                          {liveBrands.map((brand) => (
                            <li key={brand.key} className="shrink-0">
                              <Link
                                href={brand.href}
                                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border/90 bg-card px-5 py-1.5 text-xs font-bold tracking-widest text-foreground uppercase outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
                              >
                                <span>{brand.label}</span>
                                <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                                  ({brand.count})
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <ul
                          aria-hidden="true"
                          className="flex shrink-0 items-center gap-3 pr-3 motion-reduce:hidden"
                        >
                          {liveBrands.map((brand) => (
                            <li key={`dup-${brand.key}`} className="shrink-0">
                              <Link
                                href={brand.href}
                                tabIndex={-1}
                                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border/90 bg-card px-5 py-1.5 text-xs font-bold tracking-widest text-foreground uppercase outline-hidden transition-colors hover:border-primary hover:text-primary sm:min-h-10"
                              >
                                <span>{brand.label}</span>
                                <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                                  ({brand.count})
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    <ul className="flex flex-wrap items-center gap-2.5">
                      {liveBrands.map((brand) => (
                        <li key={brand.key}>
                          <Link
                            href={brand.href}
                            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border/90 bg-card px-5 py-1.5 text-xs font-bold tracking-widest text-foreground uppercase outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
                          >
                            <span>{brand.label}</span>
                            <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                              ({brand.count})
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* New Arrivals */}
      <FadeIn>
        <section aria-labelledby="latest-products" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
            <div>
              <p className="text-xs font-semibold tracking-widest text-primary uppercase">
                Catálogo actualizado
              </p>
              <h2
                id="latest-products"
                className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl"
              >
                Novedades del catálogo
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Productos activos con sus variantes, precios vigentes y disponibilidad actual.
              </p>
            </div>
            <Link
              href="/productos"
              className="group inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/50 hover:bg-studio-canvas hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span>Ver todo el catálogo</span>
              <ArrowRight
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>
          {latest.items.length ? (
            <div className="mnt-scrollbar-none -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-6 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
              {latest.items.map((product) => (
                <div
                  key={product.id}
                  className="w-[78vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:max-w-none"
                >
                  <ProductCard product={product} mediaOrigin={mediaOrigin} headingLevel={3} />
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-[22px] border border-border bg-card p-6 text-muted-foreground">
              El catálogo está disponible, pero aún no tiene productos activos.
            </p>
          )}
        </section>
      </FadeIn>

      {/* Colombia Trust Studio Band */}
      <FadeIn delay={0.04}>
        <section
          aria-labelledby="trust-strip-heading"
          className="space-y-6 rounded-[28px] border border-border/80 bg-studio-canvas p-6 sm:p-8 lg:p-10"
        >
          <div>
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              Respaldo verificable
            </p>
            <h2
              id="trust-strip-heading"
              className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl"
            >
              Compromisos de compra en Colombia
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {trustHighlights.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="mnt-store-surface h-full rounded-[20px] border border-border/80 p-4 text-card-foreground sm:rounded-[22px] sm:p-5 hover-fine:hover:-translate-y-0.5"
                >
                  <span className="inline-flex size-10 items-center justify-center rounded-2xl bg-studio-frame text-brand-cyan">
                    <Icon className="size-5" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      </FadeIn>

      {/* Verified Customer Reviews */}
      <FadeIn delay={0.05}>
        <VerifiedReviewsSection data={verifiedReviews} />
      </FadeIn>

      {/* Guides & Editorial Discovery */}
      <FadeIn delay={0.06}>
        <section aria-labelledby="home-guides" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
            <div>
              <p className="text-xs font-semibold tracking-widest text-primary uppercase">
                Acompañamiento claro
              </p>
              <h2 id="home-guides" className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
                Guías rápidas de compra y posventa
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Todo lo que necesitas saber sobre pagos, cobertura, garantías y derechos del
                consumidor.
              </p>
            </div>
            <Link
              href="/ayuda"
              prefetch={false}
              className="group inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/50 hover:bg-studio-canvas hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span>Ir al centro de ayuda</span>
              <ArrowRight
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>
          <ul className="mnt-scrollbar-none -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
            {featuredGuides.map((guide, index) => (
              <li
                key={guide.slug}
                className="w-[80vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:max-w-none"
              >
                <Link
                  href={`/ayuda/${guide.slug}`}
                  prefetch={false}
                  className="mnt-store-surface group flex h-full flex-col justify-between rounded-[22px] border border-border/80 p-5 text-card-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:rounded-[24px] sm:p-6 hover-fine:hover:-translate-y-0.5"
                >
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-studio-canvas px-3 py-1 font-mono text-xs font-semibold text-foreground tabular-nums">
                      <BookOpen className="size-3.5 text-primary" aria-hidden="true" />
                      Guía 0{index + 1}
                    </span>
                    <h3 className="mt-4 text-base font-semibold text-foreground">{guide.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">{guide.summary}</p>
                  </div>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <span>Leer guía</span>
                    <ArrowRight
                      className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </FadeIn>

      {editorialPages.length > 0 ? (
        <section aria-labelledby="editorial-pages" className="space-y-5">
          <div className="border-b border-border/80 pb-4">
            <h2 id="editorial-pages" className="text-2xl font-bold tracking-tight">
              Guías y contenido editorial
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Recomendaciones técnicas, comparativas y contenido preparado por nuestro equipo.
            </p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {editorialPages.map((page) => (
              <li key={page.slug}>
                <Link
                  href={`/pagina/${page.slug}`}
                  className="mnt-store-surface group flex h-full min-h-11 flex-col justify-between rounded-[22px] border border-border/80 p-5 text-card-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background hover-fine:hover:-translate-y-0.5"
                >
                  <span className="font-semibold text-foreground">{page.title}</span>
                  <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <span>Leer contenido</span>
                    <ArrowRight
                      className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Editorial Obsidian B2B Split Showcase */}
      {storeConfig.modules.wholesale ? (
        <SpotlightCard
          dark
          className="mnt-store-hero rounded-[28px] border border-studio-frame-border text-brand-surface-foreground"
        >
          <section
            aria-labelledby="b2b-callout"
            className="relative grid items-center gap-8 p-7 sm:p-10 lg:grid-cols-[1.2fr_minmax(19rem,0.8fr)] lg:p-12"
          >
            <div className="space-y-3.5">
              <p className="inline-flex items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1 text-xs font-semibold tracking-wider text-brand-cyan uppercase">
                <Building2 className="size-3.5" aria-hidden="true" />
                Canal corporativo y mayorista
              </p>
              <h2 id="b2b-callout" className="text-2xl font-bold tracking-tight sm:text-3xl">
                ¿Compras tecnología para tu empresa?
              </h2>
              <p className="max-w-2xl text-sm leading-7 text-brand-surface-muted sm:text-base">
                Solicita atención comercial, listas de precios por volumen, propuestas formales y
                trazabilidad completa para tu organización.
              </p>
            </div>
            <div className="flex flex-col items-start gap-5 rounded-[22px] border border-studio-frame-border bg-studio-frame-elevated/85 p-6 text-left">
              <ul className="space-y-2 text-xs leading-5 text-brand-surface-muted">
                <li className="flex items-center gap-2.5">
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-brand-cyan"
                    aria-hidden="true"
                  />
                  <span>Precios congelados por propuesta formal</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-brand-cyan"
                    aria-hidden="true"
                  />
                  <span>Cobertura DANE y despacho corporativo</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-brand-cyan"
                    aria-hidden="true"
                  />
                  <span>Trazabilidad documental y por serial</span>
                </li>
              </ul>
              <Link
                href="/empresas"
                className="group inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-cyan px-7 text-sm font-semibold text-brand-cyan-foreground shadow-md outline-hidden transition-all duration-150 hover:-translate-y-0.5 hover:bg-brand-cyan/95 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-studio-frame active:translate-y-0"
              >
                <span>Conocer canal empresarial</span>
                <ArrowRight
                  className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </section>
        </SpotlightCard>
      ) : null}

      {homePromo ? (
        <Suspense fallback={null}>
          <HomePromoBanner
            promo={homePromo}
            privacyPolicyVersion={publicSettings.privacyPolicyVersion}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
