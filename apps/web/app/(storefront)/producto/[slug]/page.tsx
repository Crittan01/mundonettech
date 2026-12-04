import { buildWhatsAppUrl, formatProductWhatsAppMessage } from "@mundonettech/cms";
import { formatCopCents } from "@mundonettech/core";
import { PostSaleError } from "@mundonettech/db";
import { Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { AddBundleToCartForm } from "@/components/cart/add-to-cart-form";
import { ProductCard } from "@/components/catalog/product-card";
import { ProductColombiaCard } from "@/components/catalog/product-colombia-card";
import { ProductReviews } from "@/components/catalog/product-reviews";
import { ProductShowcase } from "@/components/catalog/product-variant-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { postSaleService } from "@/lib/account";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getCatalogProduct, searchCatalog } from "@/lib/catalog";
import { authenticityLabels } from "@/lib/catalog-presenters";
import { getOptionalAuthenticatedCustomer } from "@/lib/engagement";
import { getPublicMediaOrigin } from "@/lib/env";
import { getPublicReviews } from "@/lib/reviews";
import { getProductImageUrls, getProductStructuredData, productUrl } from "@/lib/product-seo";
import { getStorefrontPublicSettings } from "@/lib/storefront";

const retractLabels = {
  STANDARD: "Retracto estándar (Ley 1480)",
  LEGAL_EXCEPTION_REVIEW: "Sujeto a revisión de excepción legal",
} as const;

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

export default async function ProductPage({ params, searchParams }: PageProps<"/producto/[slug]">) {
  const { slug } = await params;
  const product = await getCatalogProduct(slug);
  if (!product) notFound();
  let related;
  let reviews;
  let storefrontSettings;
  try {
    [related, reviews, storefrontSettings] = await Promise.all([
      searchCatalog({
        categorySlug: product.category.slug,
        excludeProductId: product.id,
        pageSize: 3,
        sort: "newest",
      }),
      getPublicReviews(product.slug),
      getStorefrontPublicSettings(),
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
  const whatsappProductHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    formatProductWhatsAppMessage(storefrontSettings.whatsapp.productMessageTemplate, product.name),
  );
  return (
    <div className="space-y-12" data-whatsapp-product-name={product.name}>
      <JsonLd data={getProductStructuredData(product, mediaOrigin, reviewSummary)} />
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
          {product.categoryBreadcrumbs.map((crumb) => (
            <li key={crumb.slug} className="flex gap-2">
              <span aria-hidden="true">/</span>
              <Link
                href={`/categoria/${crumb.slug}`}
                className="rounded-sm outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {crumb.name}
              </Link>
            </li>
          ))}
          <li className="flex gap-2">
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-foreground">
              {product.name}
            </span>
          </li>
        </ol>
      </nav>
      <ProductShowcase
        productSlug={product.slug}
        productName={product.name}
        media={product.media}
        mediaOrigin={mediaOrigin}
        defaultVariantId={product.defaultVariantId}
        variants={product.variants}
        header={
          <>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/marca/${product.brand.slug}`}
                  className="inline-flex items-center rounded-full border border-border bg-studio-canvas px-3 py-1 text-xs font-semibold tracking-wider text-primary uppercase outline-hidden transition-colors hover:border-primary/60 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {product.brand.name}
                </Link>
                {reviewSummary ? (
                  <a
                    href="#resenas"
                    className="inline-flex items-center gap-1.5 rounded-full border border-studio-frame-border bg-studio-frame px-3 py-1 text-xs font-medium text-brand-surface-foreground outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    <Star className="size-3.5 fill-current text-brand-cyan" aria-hidden="true" />
                    <span className="font-mono font-semibold tabular-nums">
                      {reviewSummary.averageRating.toFixed(1)}
                    </span>
                    <span className="text-brand-surface-muted tabular-nums">
                      ({reviewSummary.count}{" "}
                      {reviewSummary.count === 1 ? "reseña verificada" : "reseñas verificadas"})
                    </span>
                  </a>
                ) : null}
              </div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{product.name}</h1>
              <p className="text-sm text-muted-foreground">
                {authenticityLabels[product.authenticity]} · Garantía: {product.warrantyMonths}{" "}
                {product.warrantyMonths === 1 ? "mes" : "meses"}
                {" · "}
                {retractLabels[product.retractPolicy]}
                {product.trackSerial ? " · Control por serial/IMEI" : ""}
              </p>
            </div>
            {product.shortDescription ? (
              <p className="text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                {product.shortDescription}
              </p>
            ) : null}
          </>
        }
        footer={
          <div className="space-y-5">
            {product.description ? <p className="leading-7">{product.description}</p> : null}
            <ProductColombiaCard
              authenticityLabel={authenticityLabels[product.authenticity]}
              warrantyMonths={product.warrantyMonths}
              retractPolicy={product.retractPolicy}
              trackSerial={product.trackSerial}
              paymentMethods={storefrontSettings.paymentMethods}
              codEnabled={storefrontSettings.codEnabled}
              daneCoverageText={storefrontSettings.footer.daneCoverageText}
              deliveryPromiseText={storefrontSettings.policies.deliveryPromiseText}
              whatsappProductHref={whatsappProductHref}
            />
          </div>
        }
      />

      <section aria-labelledby="variants-title">
        <div className="border-b border-border/80 pb-4">
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">
            Disponibilidad en vivo
          </p>
          <h2 id="variants-title" className="mt-1 text-2xl font-bold tracking-tight">
            Variantes y disponibilidad
          </h2>
        </div>
        <div
          role="region"
          aria-label="Tabla de variantes y disponibilidad"
          tabIndex={0}
          className="mnt-store-surface mt-5 overflow-x-auto rounded-[22px] border border-border/80 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">
              Variantes activas, identificadores, precio y unidades disponibles
            </caption>
            <thead className="bg-studio-canvas text-xs tracking-wider text-muted-foreground uppercase">
              <tr>
                <th scope="col" className="p-4">
                  SKU
                </th>
                <th scope="col" className="p-4">
                  Opciones
                </th>
                <th scope="col" className="p-4">
                  Precio
                </th>
                <th scope="col" className="p-4">
                  Disponibilidad
                </th>
              </tr>
            </thead>
            <tbody>
              {product.variants.map((variant) => (
                <tr
                  key={variant.id}
                  className="border-t border-border/80 transition-colors hover:bg-studio-canvas/70"
                >
                  <th scope="row" className="p-4 font-mono text-xs">
                    {variant.sku}
                    {variant.isDefault ? (
                      <span className="ml-2 rounded-full bg-studio-canvas px-2 py-0.5 font-sans text-[11px] font-semibold text-primary">
                        Principal
                      </span>
                    ) : null}
                  </th>
                  <td className="p-4">
                    {variant.options.length
                      ? variant.options.map((option) => option.label).join(" · ")
                      : "Configuración única"}
                  </td>
                  <td className="p-4 font-semibold tabular-nums">
                    {formatCopCents(variant.priceCents)}
                  </td>
                  <td className="p-4">
                    {variant.available > 0
                      ? `${variant.available} ${variant.available === 1 ? "disponible" : "disponibles"}`
                      : "Agotada"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          La disponibilidad descuenta unidades comprometidas y stock de seguridad.
        </p>
      </section>

      {product.attributes.length ? (
        <section aria-labelledby="specs-title">
          <div className="border-b border-border/80 pb-4">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              Arquitectura del equipo
            </p>
            <h2 id="specs-title" className="mt-1 text-2xl font-bold tracking-tight">
              Ficha técnica
            </h2>
          </div>
          <dl className="mnt-store-surface mt-5 grid overflow-hidden rounded-[22px] border border-border/80 sm:grid-cols-2">
            {product.attributes.map((attribute, index) => (
              <div
                key={`${attribute.key}-${attribute.normalizedValue}`}
                className={`grid gap-1 p-4 sm:p-5 ${index % 2 ? "sm:border-l" : ""} border-t border-border/80 first:border-t-0 sm:[&:nth-child(2)]:border-t-0`}
              >
                <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  {attribute.name}
                  {attribute.unit ? ` (${attribute.unit})` : ""}
                </dt>
                <dd className="text-sm font-semibold break-words text-foreground">
                  {attribute.valueType === "URL" && /^https?:\/\//i.test(attribute.value) ? (
                    <a
                      href={attribute.value}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4"
                    >
                      {attribute.value}
                      <span className="sr-only"> (se abre en una nueva pestaña)</span>
                    </a>
                  ) : (
                    attribute.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {product.compatibility.length ? (
        <section aria-labelledby="compatibility-title">
          <div className="border-b border-border/80 pb-4">
            <h2 id="compatibility-title" className="text-2xl font-bold tracking-tight">
              Compatibilidad verificada
            </h2>
          </div>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {product.compatibility.map((device) => (
              <li
                key={device.slug}
                className="mnt-store-surface rounded-[20px] border border-border/80 p-4"
              >
                <p className="font-semibold">
                  {device.brand} {device.model}
                  {device.generation ? ` (${device.generation})` : ""}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {device.fit === "EXACT"
                    ? "Compatibilidad directa"
                    : device.fit === "ADAPTER"
                      ? "Requiere adaptador"
                      : "No compatible"}
                  {device.notes ? ` · ${device.notes}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {product.bundles.length ? (
        <section aria-labelledby="bundles-title">
          <div className="border-b border-border/80 pb-4">
            <h2 id="bundles-title" className="text-2xl font-bold tracking-tight">
              Paquetes disponibles
            </h2>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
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
          <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm">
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
        <section aria-labelledby="related-title">
          <h2 id="related-title" className="text-2xl font-bold">
            También en {product.category.name}
          </h2>
          <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {related.items.map((item) => (
              <ProductCard
                key={item.id}
                product={item}
                mediaOrigin={mediaOrigin}
                headingLevel={3}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
