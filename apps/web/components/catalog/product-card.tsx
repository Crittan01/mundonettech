import { formatCopCents } from "@mundonettech/core";
import type { CatalogProductSummary } from "@mundonettech/db";
import { ArrowUpRight, Cpu, GitCompareArrows, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import {
  buildFramedVisualStyle,
  resolveCatalogCardImages,
  resolveMediaFraming,
  resolveResponsiveImageSources,
} from "@/components/catalog/media-url";
import { WishlistButton } from "@/components/catalog/wishlist-button";
import { computeCatalogSavings } from "@/lib/catalog-ui-helpers";

function buildCompareHref(
  nextSlugs: readonly string[],
  extraParams?: Readonly<Record<string, string>>,
): string {
  const parts: string[] = [];
  if (nextSlugs.length > 0) {
    parts.push(`productos=${encodeURIComponent(nextSlugs.join(","))}`);
  }
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (value && key !== "productos") {
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
      }
    }
  }
  return parts.length > 0 ? `/comparar?${parts.join("&")}` : "/comparar";
}

const defaultCardImageSizes = "(min-width: 1280px) 25vw, (min-width: 640px) 48vw, 100vw";

export function ProductCard({
  product,
  mediaOrigin,
  compareSlugs = [],
  compareExtraParams,
  headingLevel = 2,
  priority = false,
  eager = false,
  imageSizes = defaultCardImageSizes,
}: {
  product: CatalogProductSummary;
  mediaOrigin: string | null;
  compareSlugs?: readonly string[];
  compareExtraParams?: Readonly<Record<string, string>>;
  headingLevel?: 2 | 3 | 4;
  priority?: boolean;
  eager?: boolean;
  imageSizes?: string;
}) {
  const { primary: image, secondary: secondaryImage } = resolveCatalogCardImages(
    product.media,
    product.name,
    mediaOrigin,
  );
  const primaryPicture = image
    ? resolveResponsiveImageSources(image.media, mediaOrigin, imageSizes)
    : null;
  const secondaryPicture = secondaryImage
    ? resolveResponsiveImageSources(secondaryImage.media, mediaOrigin, imageSizes)
    : null;
  const primaryFraming = image ? resolveMediaFraming(image.media) : null;
  const primaryStyle = primaryFraming ? buildFramedVisualStyle(primaryFraming) : undefined;
  const primaryFitClass =
    primaryFraming?.displayFit === "COVER" ? "object-cover" : "object-contain p-4";
  const secondaryFraming = secondaryImage ? resolveMediaFraming(secondaryImage.media) : null;
  const secondaryStyle = secondaryFraming ? buildFramedVisualStyle(secondaryFraming) : undefined;
  const secondaryFitClass =
    secondaryFraming?.displayFit === "COVER" ? "object-cover" : "object-contain p-4";
  const shouldLoadEager = priority || eager;
  const Heading = headingLevel === 4 ? "h4" : headingLevel === 3 ? "h3" : "h2";
  const compared = compareSlugs.includes(product.slug);
  const nextSlugs = compared
    ? compareSlugs.filter((slug) => slug !== product.slug)
    : [...compareSlugs, product.slug];
  const compareHref = buildCompareHref(nextSlugs, compareExtraParams);
  const savings = computeCatalogSavings(product.priceCents, product.compareAtPriceCents);
  const hasCompareAtDiscount = savings !== null;
  const discountPct = savings?.discountPercent ?? null;
  const inStock = product.available > 0;

  return (
    <article
      className={`mnt-store-surface group flex h-full flex-col overflow-hidden rounded-[22px] border border-border/80 text-card-foreground hover-fine:hover:-translate-y-0.5 ${
        shouldLoadEager ? "" : "[contain-intrinsic-size:auto_420px] [content-visibility:auto]"
      }`}
    >
      <div className="mnt-store-stage relative aspect-[4/3] overflow-hidden border-b border-border/60">
        <Link
          href={`/producto/${product.slug}`}
          prefetch={false}
          className="relative block h-full w-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          aria-label={`${image ? "" : "Imagen no disponible. "}Ver ${product.name}`}
        >
          {image ? (
            <>
              <span
                className={`absolute inset-0 block transition-[opacity,transform] duration-300 motion-reduce:transition-none hover-fine:group-hover:scale-[1.03] ${
                  secondaryImage
                    ? "hover-fine:group-focus-within:opacity-0 hover-fine:group-hover:opacity-0"
                    : ""
                }`}
              >
                {primaryPicture ? (
                  <picture className="relative block h-full w-full">
                    {primaryPicture.sources.map((source) => (
                      <source
                        key={source.type}
                        type={source.type}
                        srcSet={source.srcSet}
                        {...(source.sizes ? { sizes: source.sizes } : {})}
                      />
                    ))}
                    <Image
                      src={image.src}
                      alt={image.alt}
                      fill
                      sizes={imageSizes}
                      loading={shouldLoadEager ? "eager" : "lazy"}
                      fetchPriority={priority ? "high" : "auto"}
                      style={primaryStyle}
                      className={`${primaryFitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                      unoptimized
                    />
                  </picture>
                ) : (
                  <Image
                    src={image.src}
                    alt={image.alt}
                    fill
                    sizes={imageSizes}
                    loading={shouldLoadEager ? "eager" : "lazy"}
                    fetchPriority={priority ? "high" : "auto"}
                    style={primaryStyle}
                    className={`${primaryFitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                    unoptimized
                  />
                )}
              </span>
              {secondaryImage ? (
                <span
                  aria-hidden="true"
                  data-testid="product-card-secondary-image"
                  className="pointer-events-none absolute inset-0 hidden opacity-0 transition-[opacity,transform] duration-300 motion-reduce:transition-none hover-fine:block hover-fine:group-focus-within:opacity-100 hover-fine:group-hover:scale-[1.03] hover-fine:group-hover:opacity-100"
                >
                  {secondaryPicture ? (
                    <picture className="relative block h-full w-full">
                      {secondaryPicture.sources.map((source) => (
                        <source
                          key={source.type}
                          type={source.type}
                          srcSet={source.srcSet}
                          {...(source.sizes ? { sizes: source.sizes } : {})}
                        />
                      ))}
                      <Image
                        src={secondaryImage.src}
                        alt=""
                        fill
                        sizes={imageSizes}
                        loading="lazy"
                        decoding="async"
                        style={secondaryStyle}
                        className={`${secondaryFitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                        unoptimized
                      />
                    </picture>
                  ) : (
                    <Image
                      src={secondaryImage.src}
                      alt=""
                      fill
                      sizes={imageSizes}
                      loading="lazy"
                      decoding="async"
                      style={secondaryStyle}
                      className={`${secondaryFitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                      unoptimized
                    />
                  )}
                </span>
              ) : null}
            </>
          ) : (
            <span
              aria-hidden="true"
              className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs font-medium text-muted-foreground"
            >
              <span className="inline-flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-xs">
                <Cpu className="size-6 opacity-75" strokeWidth={1.6} />
              </span>
              <span>Imagen no disponible</span>
            </span>
          )}
        </Link>
        {!inStock ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground shadow-xs"
          >
            <span className="size-1.5 rounded-full bg-muted-foreground" />
            Sin unidades
          </span>
        ) : null}
        {discountPct ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3 right-3 rounded-full bg-studio-frame px-2.5 py-0.5 font-mono text-[11px] font-bold text-brand-cyan tabular-nums shadow-xs"
          >
            -{discountPct}%
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <Link
              href={`/marca/${product.brand.slug}`}
              prefetch={false}
              className="inline-flex min-h-10 items-center rounded-sm py-1 text-[11px] font-semibold tracking-widest text-primary uppercase outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7"
            >
              {product.brand.name}
            </Link>
            <ArrowUpRight
              className="size-4 text-muted-foreground transition-transform duration-200 hover-fine:group-hover:translate-x-0.5 hover-fine:group-hover:-translate-y-0.5 hover-fine:group-hover:text-primary"
              aria-hidden="true"
            />
          </div>
          <Heading className="mt-0.5 line-clamp-2 text-base leading-snug font-semibold text-foreground">
            <Link
              href={`/producto/${product.slug}`}
              prefetch={false}
              className="rounded-sm outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              {product.name}
            </Link>
          </Heading>
          {product.reviewCount > 0 && product.averageRating !== null ? (
            <div
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs"
              data-testid="product-card-rating"
            >
              <span className="sr-only">
                Calificación promedio {product.averageRating.toFixed(1)} de 5 con{" "}
                {product.reviewCount}{" "}
                {product.reviewCount === 1 ? "reseña verificada" : "reseñas verificadas"}
              </span>
              <span className="inline-flex items-center gap-0.5 text-warning" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((index) => (
                  <Star
                    key={index}
                    className={`size-3.5 ${index <= Math.round(product.averageRating ?? 0) ? "fill-current" : "text-border"}`}
                    strokeWidth={1.8}
                  />
                ))}
              </span>
              <span
                aria-hidden="true"
                className="font-mono font-semibold text-foreground tabular-nums"
              >
                {product.averageRating.toFixed(1)}
              </span>
              <span aria-hidden="true" className="text-muted-foreground tabular-nums">
                ({product.reviewCount})
              </span>
            </div>
          ) : null}
        </div>

        {product.shortDescription ? (
          <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">
            {product.shortDescription}
          </p>
        ) : null}

        <div className="mt-auto space-y-2.5 border-t border-border/70 pt-3.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <p className="text-xl font-bold tracking-tight text-foreground tabular-nums">
              {product.priceCents === product.maxPriceCents
                ? formatCopCents(product.priceCents)
                : `Desde ${formatCopCents(product.priceCents)}`}
            </p>
            {hasCompareAtDiscount && product.compareAtPriceCents ? (
              <p className="text-xs text-muted-foreground tabular-nums">
                Antes <s>{formatCopCents(product.compareAtPriceCents)}</s>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={
                inStock
                  ? "inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold whitespace-nowrap text-success"
                  : "shrink-0 text-xs font-medium whitespace-nowrap text-muted-foreground"
              }
            >
              {inStock ? (
                <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
              ) : null}
              {inStock ? "Disponible" : "Sin unidades disponibles"}
            </p>
            <div className="flex shrink-0 items-center gap-1">
              {compareSlugs.length < 4 || compared ? (
                <Link
                  href={compareHref}
                  prefetch={false}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:bg-studio-canvas focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:px-2.5"
                >
                  <GitCompareArrows className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{compared ? "Quitar del comparador" : "Añadir al comparador"}</span>
                  <span className="sr-only">: {product.name}</span>
                </Link>
              ) : null}
              <WishlistButton
                variantId={product.defaultVariantId}
                productName={product.name}
                variant="icon"
              />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
