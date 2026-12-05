import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents } from "@mundonettech/core";
import { PostSaleError } from "@mundonettech/db";
import { ArrowLeft, Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { AddBundleToCartForm } from "@/components/cart/add-to-cart-form";
import { ProductCompactCard } from "@/components/catalog/product-compact-card";
import { ProductReviews } from "@/components/catalog/product-reviews";
import { ProductShowcase } from "@/components/catalog/product-variant-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { postSaleService } from "@/lib/account";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getCatalogProduct, getComplementaryCatalogProducts, searchCatalog } from "@/lib/catalog";
import { authenticityLabels } from "@/lib/catalog-presenters";
import { getOptionalAuthenticatedCustomer } from "@/lib/engagement";
import { getPublicMediaOrigin } from "@/lib/env";
import {
  buildBuyBoxKeyFacts,
  buildShippingCoverageLine,
  extractProductColorAttribute,
  filterNonRedundantSpecAttributes,
  parseProductDescriptionBlocks,
} from "@/lib/pdp-cro-helpers";
import { getProductImageUrls, getProductStructuredData, productUrl } from "@/lib/product-seo";
import { getPublicReviews } from "@/lib/reviews";
import { getPublicShippingEstimateConfig, getStorefrontPublicSettings } from "@/lib/storefront";

// ADR-036: htmlLimitedBots resolves per-slug generateMetadata synchronously in <head>,
// while generateStaticParams and <Suspense> keep prerendering and streaming intact.
export const instant = false;

export async function generateStaticParams() {
  const result = await searchCatalog({ pageSize: 48, sort: "newest" });
  if (result.items.length === 0) {
    return [{ slug: "__empty_catalog__" }];
  }
  return result.items.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({ params }: PageProps<"/producto/[slug]">) {
  const { slug } = await params;
  const product = await getCatalogProduct(slug);
  if (!product) {
    return { title: "Producto no encontrado", robots: { index: false, follow: false } };
  }
  const description = product.seoDescription ?? product.shortDescription ?? product.description;
  const images = getProductImageUrls(product, getPublicMediaOrigin());
  const ogImages = images.length > 0 ? images : [defaultSocialImage];
  const twitterImages = images.length > 0 ? images : [defaultSocialImage.url];
  const canonical = productUrl(product);
  return {
    title: product.seoTitle ?? product.name,
    description: description ?? undefined,
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "es_CO",
      url: canonical,
      title: product.seoTitle ?? product.name,
      description: description ?? undefined,
      images: ogImages,
    },
    twitter: {
      card: "summary_large_image",
      title: product.seoTitle ?? product.name,
      description: description ?? undefined,
      images: twitterImages,
    },
  };
}

async function ProductReviewsSlot({
  productId,
  slug,
  initialReviews,
  searchParams,
  variantIds,
}: {
  readonly productId: string;
  readonly slug: string;
  readonly initialReviews: Awaited<ReturnType<typeof getPublicReviews>>;
  readonly searchParams: PageProps<"/producto/[slug]">["searchParams"];
  readonly variantIds: readonly string[];
}) {
  const query = await searchParams;
  const rawVariantId = Array.isArray(query.variant) ? query.variant[0] : query.variant;
  const variantId =
    typeof rawVariantId === "string" && variantIds.includes(rawVariantId)
      ? rawVariantId
      : undefined;
  const rawReviewCursor = Array.isArray(query.reviewCursor)
    ? query.reviewCursor[0]
    : query.reviewCursor;
  const parsedReviewCursor = z
    .string()
    .uuid()
    .safeParse(typeof rawReviewCursor === "string" ? rawReviewCursor : undefined);
  const hasActiveCursor = parsedReviewCursor.success;
  let reviews = initialReviews;
  if (hasActiveCursor) {
    try {
      reviews = await getPublicReviews(slug, parsedReviewCursor.data);
    } catch (error) {
      if (error instanceof PostSaleError && error.code === "NOT_FOUND") notFound();
      throw error;
    }
  }
  await connection();
  const customer = await getOptionalAuthenticatedCustomer();
  const eligibility = customer
    ? await postSaleService()
        .eligibleReviewItemsForProduct(customer.id, productId)
        .catch(() => null)
    : null;
  return (
    <ProductReviews
      slug={slug}
      reviews={reviews}
      variantId={variantId}
      hasActiveCursor={hasActiveCursor}
      eligibleItems={eligibility?.eligibleItems ?? []}
      alreadyReviewedCount={eligibility?.alreadyReviewedCount ?? 0}
      isAuthenticated={customer !== null}
      customerDisplayName={customer?.givenName ?? ""}
    />
  );
}

function ProductPageSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="-mt-8 -mb-4 space-y-7 pt-0.5 pb-0 lg:-mt-10 lg:mb-0 lg:space-y-10 lg:pt-4 short-landscape:pt-1"
    >
      <span className="sr-only">Cargando detalles del producto…</span>
      <div className="space-y-2.5">
        <div className="h-5 w-44 rounded bg-secondary" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(21rem,0.92fr)] lg:gap-10">
          <div className="mnt-shimmer aspect-square w-full rounded-[24px] border border-border/70 bg-studio-canvas" />
          <div className="space-y-4 rounded-[24px] border border-border/70 bg-card p-6">
            <div className="h-4 w-24 rounded bg-secondary" />
            <div className="h-8 w-4/5 rounded bg-secondary" />
            <div className="h-9 w-40 rounded bg-secondary" />
            <div className="h-12 w-full rounded-full bg-secondary" />
          </div>
        </div>
      </div>
    </div>
  );
}

async function ProductPageContent({ params, searchParams }: PageProps<"/producto/[slug]">) {
  const { slug } = await params;
  const product = await getCatalogProduct(slug);
  if (!product) notFound();
  let related;
  let reviews;
  let storefrontSettings;
  let shippingConfig;
  try {
    [related, reviews, storefrontSettings, shippingConfig] = await Promise.all([
      getComplementaryCatalogProducts(product.id, product.category.slug, 4),
      getPublicReviews(product.slug),
      getStorefrontPublicSettings(),
      getPublicShippingEstimateConfig(),
    ]);
  } catch (error) {
    if (error instanceof PostSaleError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const mediaOrigin = getPublicMediaOrigin();
  const reviewSummary =
    reviews.count > 0 && reviews.averageRating !== null
      ? { count: reviews.count, averageRating: reviews.averageRating }
      : undefined;

  const descriptionBlocks = parseProductDescriptionBlocks(product.description);
  const productColor = extractProductColorAttribute(product.attributes);
  const buyBoxOptionKeys = new Set(
    product.variants.flatMap((variant) => variant.options.map((opt) => opt.key.toLowerCase())),
  );
  if (productColor) buyBoxOptionKeys.add("color");
  const specAttributes = filterNonRedundantSpecAttributes(product.attributes, buyBoxOptionKeys);
  const desktopKeyFacts = buildBuyBoxKeyFacts({
    shortDescription: product.shortDescription,
    specAttributes,
    compatibility: product.compatibility,
    authenticityLabel: authenticityLabels[product.authenticity],
    warrantyMonths: product.warrantyMonths,
    trackSerial: product.trackSerial,
    limit: 5,
  });
  const shippingCoverageLine = buildShippingCoverageLine(
    storefrontSettings.policies.deliveryPromiseText,
  );

  const mobileBackCategory =
    product.categoryBreadcrumbs[product.categoryBreadcrumbs.length - 1] ?? product.category;

  const relatedHeading =
    related.mode === "complementary"
      ? "Complementos compatibles"
      : related.mode === "mixed"
        ? "Complementos y recomendados"
        : `También en ${product.category.name}`;

  const descriptionContent =
    product.shortDescription || descriptionBlocks.length > 0 ? (
      <div data-testid="pdp-description-blocks" className="space-y-4 text-sm leading-6">
        {product.shortDescription ? (
          <p className="text-[15px] leading-6 font-medium text-foreground">
            {product.shortDescription}
          </p>
        ) : null}
        {descriptionBlocks.map((block, index) =>
          block.kind === "heading" ? (
            <h3
              key={`h-${index}`}
              className="pt-1 text-sm font-semibold tracking-tight text-foreground"
            >
              {block.text}
            </h3>
          ) : block.kind === "paragraph" ? (
            <p key={`p-${index}`} className="text-muted-foreground">
              {block.text}
            </p>
          ) : (
            <ul key={`ul-${index}`} className="list-disc space-y-1.5 pl-5 text-muted-foreground">
              {block.items.map((item, itemIndex) => (
                <li key={`li-${index}-${itemIndex}`}>{item}</li>
              ))}
            </ul>
          ),
        )}
      </div>
    ) : undefined;

  const shippingPolicyContent = (
    <div
      data-testid="pdp-shipping-policies"
      className="space-y-2.5 border-t border-border/70 pt-3.5 text-xs leading-5 text-muted-foreground sm:text-sm sm:leading-6"
    >
      <p data-testid="pdp-shipping-coverage-line" className="text-foreground">
        {shippingCoverageLine}
      </p>
      <div className="space-y-1.5 border-t border-border/60 pt-2.5">
        <p data-testid="pdp-warranty-line">
          <strong className="font-semibold text-foreground">Garantía:</strong>{" "}
          {product.warrantyMonths} {product.warrantyMonths === 1 ? "mes" : "meses"}
          {product.trackSerial
            ? " con trazabilidad"
            : ` · ${authenticityLabels[product.authenticity]}`}
          {" · "}
          <Link
            href="/legal/garantias"
            className="font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ver condiciones
          </Link>
        </p>
        <p data-testid="pdp-returns-line">
          <strong className="font-semibold text-foreground">Cambios y retracto:</strong>{" "}
          {product.retractPolicy === "STANDARD"
            ? "5 días hábiles"
            : "sujeto a revisión de excepción legal"}
          {" · "}
          <Link
            href="/legal/retracto-y-devoluciones"
            className="font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ver política
          </Link>
        </p>
      </div>
    </div>
  );

  return (
    <div
      data-testid="pdp-page-shell"
      className="-mt-8 -mb-4 space-y-7 pt-0.5 pb-0 lg:-mt-10 lg:mb-0 lg:space-y-10 lg:pt-4 short-landscape:pt-1"
      data-whatsapp-product-name={product.name}
    >
      <JsonLd data={getProductStructuredData(product, mediaOrigin, reviewSummary)} />

      <div className="space-y-0 md:space-y-2.5">
        <nav
          aria-label="Migas de pan"
          data-testid="pdp-breadcrumb"
          className="-my-1 text-xs text-muted-foreground sm:text-sm md:my-0"
        >
          <div className="flex items-center md:hidden">
            <Link
              href={`/categoria/${mobileBackCategory.slug}`}
              className="inline-flex min-h-11 max-w-full items-center gap-1.5 truncate rounded-sm font-medium text-foreground outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{mobileBackCategory.name}</span>
            </Link>
          </div>
          <ol className="hidden flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap md:flex">
            <li className="shrink-0">
              <Link
                href="/productos"
                className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Catálogo
              </Link>
            </li>
            {product.categoryBreadcrumbs.map((crumb, index) => {
              const isLast = index === product.categoryBreadcrumbs.length - 1;
              return (
                <li
                  key={crumb.slug}
                  className={`flex items-center gap-1.5 ${isLast ? "min-w-0" : "shrink-0"}`}
                >
                  <span aria-hidden="true">/</span>
                  <Link
                    href={`/categoria/${crumb.slug}`}
                    className={`rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${
                      isLast ? "truncate font-medium text-foreground" : ""
                    }`}
                  >
                    {crumb.name}
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>

        <ProductShowcase
          productSlug={product.slug}
          productName={product.name}
          media={product.media}
          mediaOrigin={mediaOrigin}
          defaultVariantId={product.defaultVariantId}
          variants={product.variants}
          productColor={productColor}
          paymentMethods={storefrontSettings.paymentMethods}
          codEnabled={storefrontSettings.codEnabled}
          desktopKeyFacts={desktopKeyFacts}
          shippingConfig={shippingConfig}
          showWholesaleTiers={storeConfig.modules.wholesale}
          header={
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/marca/${product.brand.slug}`}
                  className="inline-flex min-h-7 items-center rounded-sm text-xs font-semibold tracking-wider text-primary uppercase outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {product.brand.name}
                </Link>
                {reviewSummary ? (
                  <a
                    href="#resenas"
                    data-testid="pdp-rating-anchor"
                    className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-foreground outline-hidden transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className="inline-flex items-center gap-0.5 text-warning"
                      aria-hidden="true"
                    >
                      {[1, 2, 3, 4, 5].map((index) => (
                        <Star
                          key={index}
                          className={`size-3.5 ${index <= Math.round(reviewSummary.averageRating) ? "fill-current" : "text-border"}`}
                          strokeWidth={1.8}
                        />
                      ))}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {reviewSummary.averageRating.toFixed(1)}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      ({reviewSummary.count})
                    </span>
                  </a>
                ) : null}
              </div>
              <h1 className="text-2xl leading-tight font-bold tracking-tight sm:text-3xl">
                {product.name}
              </h1>
            </div>
          }
          descriptionContent={descriptionContent}
          specAttributes={specAttributes}
          compatibility={product.compatibility}
          shippingPolicyContent={shippingPolicyContent}
        />
      </div>

      {product.bundles.length ? (
        <section aria-labelledby="bundles-title" className="space-y-4">
          <h2 id="bundles-title" className="text-xl font-bold tracking-tight sm:text-2xl">
            Paquetes disponibles
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {product.bundles.map((bundle) => (
              <article
                key={bundle.slug}
                className="mnt-store-surface rounded-[22px] border border-border/80 p-5"
              >
                <h3 className="font-semibold">{bundle.name}</h3>
                {bundle.description ? (
                  <p className="mt-1 text-sm text-muted-foreground">{bundle.description}</p>
                ) : null}
                <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                  {bundle.items.map((item) => (
                    <li key={item.variantId}>
                      {item.quantity} ×{" "}
                      <Link
                        href={`/producto/${item.productSlug}`}
                        className="text-foreground underline underline-offset-4 hover:text-primary"
                      >
                        {item.productName}
                      </Link>{" "}
                      <span className="font-mono text-xs">({item.sku})</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-lg font-bold">
                  {formatCopCents(bundle.effectivePriceCents)}
                </p>
                {BigInt(bundle.savingsCents) > 0n ? (
                  <p className="text-xs font-medium text-success">
                    Ahorras {formatCopCents(bundle.savingsCents)}
                  </p>
                ) : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  {bundle.available}{" "}
                  {bundle.available === 1 ? "paquete disponible" : "paquetes disponibles"}
                </p>
                <AddBundleToCartForm bundleId={bundle.id} bundleName={bundle.name} />
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <Suspense
        fallback={
          <p role="status" className="border-t border-border py-4 text-sm text-muted-foreground">
            Cargando reseñas verificadas…
          </p>
        }
      >
        <ProductReviewsSlot
          productId={product.id}
          slug={product.slug}
          initialReviews={reviews}
          searchParams={searchParams}
          variantIds={product.variants.map((variant) => variant.id)}
        />
      </Suspense>

      {related.items.length ? (
        <section
          aria-labelledby="related-title"
          data-testid="pdp-related-section"
          className="space-y-4"
        >
          <h2 id="related-title" className="text-xl font-bold tracking-tight sm:text-2xl">
            {relatedHeading}
          </h2>
          <div
            data-testid="pdp-related-track"
            role="region"
            aria-label={relatedHeading}
            tabIndex={0}
            className="flex w-full max-w-full min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:grid lg:grid-cols-3 lg:gap-5 lg:overflow-visible lg:pb-0 xl:grid-cols-4"
          >
            {related.items.map((item) => (
              <div key={item.id} className="w-[180px] shrink-0 snap-start sm:w-[190px] lg:w-auto">
                <ProductCompactCard product={item} mediaOrigin={mediaOrigin} headingLevel={3} />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function ProductPage({ params, searchParams }: PageProps<"/producto/[slug]">) {
  return (
    <Suspense fallback={<ProductPageSkeleton />}>
      <ProductPageContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
