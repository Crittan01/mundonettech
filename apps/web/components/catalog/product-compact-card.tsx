import { formatCopCents } from "@mundonettech/core";
import type { CatalogProductSummary } from "@mundonettech/db";
import { Cpu } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import {
  buildFramedVisualStyle,
  resolveCatalogCardImages,
  resolveMediaFraming,
  resolveResponsiveImageSources,
} from "@/components/catalog/media-url";
import { QuickAddToCartButton } from "@/components/catalog/quick-add-button";

const compactCardImageSizes = "(min-width: 1280px) 22vw, (min-width: 1024px) 30vw, 190px";

export function ProductCompactCard({
  product,
  mediaOrigin,
  headingLevel = 3,
}: {
  readonly product: CatalogProductSummary;
  readonly mediaOrigin: string | null;
  readonly headingLevel?: 2 | 3 | 4;
}) {
  const { primary: image } = resolveCatalogCardImages(product.media, product.name, mediaOrigin);
  const primaryPicture = image
    ? resolveResponsiveImageSources(image.media, mediaOrigin, compactCardImageSizes)
    : null;
  const framing = image ? resolveMediaFraming(image.media) : null;
  const framedStyle = framing ? buildFramedVisualStyle(framing) : undefined;
  const fitClass = framing?.displayFit === "COVER" ? "object-cover" : "object-contain p-3";
  const Heading = headingLevel === 4 ? "h4" : headingLevel === 3 ? "h3" : "h2";
  const inStock = product.available > 0;

  return (
    <article
      data-testid="pdp-compact-complement-card"
      className="mnt-store-surface group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 text-card-foreground"
    >
      <div className="mnt-store-stage relative aspect-square overflow-hidden border-b border-border/60">
        <Link
          href={`/producto/${product.slug}`}
          prefetch={false}
          className="relative block h-full w-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          aria-label={`${image ? "" : "Imagen no disponible. "}Ver ${product.name}`}
        >
          {image ? (
            <span className="absolute inset-0 block transition-transform duration-300 motion-reduce:transition-none hover-fine:group-hover:scale-[1.03]">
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
                    sizes={compactCardImageSizes}
                    loading="lazy"
                    style={framedStyle}
                    className={`${fitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                    unoptimized
                  />
                </picture>
              ) : (
                <Image
                  src={image.src}
                  alt={image.alt}
                  fill
                  sizes={compactCardImageSizes}
                  loading="lazy"
                  style={framedStyle}
                  className={`${fitClass} ${inStock ? "" : "opacity-65 grayscale"}`}
                  unoptimized
                />
              )}
            </span>
          ) : (
            <span
              aria-hidden="true"
              className="flex h-full items-center justify-center p-4 text-muted-foreground"
            >
              <span className="inline-flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
                <Cpu className="size-5 opacity-75" strokeWidth={1.6} />
              </span>
            </span>
          )}
        </Link>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <Heading className="line-clamp-2 text-xs leading-snug font-semibold text-foreground sm:text-sm">
          <Link
            href={`/producto/${product.slug}`}
            prefetch={false}
            className="rounded-sm outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {product.name}
          </Link>
        </Heading>

        <p className="mt-auto text-sm font-bold tracking-tight text-foreground tabular-nums sm:text-base">
          {product.priceCents === product.maxPriceCents
            ? formatCopCents(product.priceCents)
            : `Desde ${formatCopCents(product.priceCents)}`}
        </p>

        <QuickAddToCartButton
          variantId={product.defaultVariantId}
          productName={product.name}
          available={product.available}
        />
      </div>
    </article>
  );
}
