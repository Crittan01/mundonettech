import { buildWhatsAppUrl, formatProductWhatsAppMessage } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents } from "@mundonettech/core";
import { PostSaleError } from "@mundonettech/db";
import { Check, Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { AddBundleToCartForm } from "@/components/cart/add-to-cart-form";
import { PdpAccordionSection } from "@/components/catalog/pdp-accordion";
import { ProductCard } from "@/components/catalog/product-card";
import { ProductColombiaCard } from "@/components/catalog/product-colombia-card";
import { ProductReviews } from "@/components/catalog/product-reviews";
import { ProductShowcase } from "@/components/catalog/product-variant-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { postSaleService } from "@/lib/account";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getCatalogProduct, getComplementaryCatalogProducts, searchCatalog } from "@/lib/catalog";
import { authenticityLabels } from "@/lib/catalog-presenters";
import { getOptionalAuthenticatedCustomer } from "@/lib/engagement";
import { getPublicMediaOrigin } from "@/lib/env";
import { buildProductHighlights, parseProductDescriptionBlocks } from "@/lib/pdp-cro-helpers";
import { getProductImageUrls, getProductStructuredData, productUrl } from "@/lib/product-seo";
import { getPublicReviews } from "@/lib/reviews";
import { getPublicShippingEstimateConfig, getStorefrontPublicSettings } from "@/lib/storefront";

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
  let shippingConfig;
  try {
    [related, reviews, storefrontSettings, shippingConfig] = await Promise.all([
      getComplementaryCatalogProducts(product.id, product.category.slug, 3),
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
  const whatsappProductHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    formatProductWhatsAppMessage(storefrontSettings.whatsapp.productMessageTemplate, product.name),
  );
  const highlightBullets = buildProductHighlights(product.attributes, 4);
  const descriptionBlocks = parseProductDescriptionBlocks(product.description);
  const relatedHeading =
    related.mode === "complementary"
      ? "Complementos compatibles"
      : related.mode === "mixed"
        ? "Complementos y recomendados"
        : `También en ${product.category.name}`;
  return (
    <div className="space-y-12 pb-20 lg:pb-0" data-whatsapp-product-name={product.name}>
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
        shippingConfig={shippingConfig}
        showWholesaleTiers={storeConfig.modules.wholesale}
        header={
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/marca/${product.brand.slug}`}
                className="inline-flex items-center rounded-full border border-border bg-studio-canvas px-3 py-1 text-xs font-semibold tracking-wider text-primary uppercase outline-hidden transition-colors hover:border-primary/60 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              >
                {product.brand.name}
              </Link>
              <span className="text-xs font-medium text-muted-foreground">
                {authenticityLabels[product.authenticity]} · Garantía {product.warrantyMonths}{" "}
                {product.warrantyMonths === 1 ? "mes" : "meses"}
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{product.name}</h1>
            {reviewSummary ? (
              <div>
                <a
                  href="#resenas"
                  data-testid="pdp-rating-anchor"
                  className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-studio-canvas px-3 py-1 text-xs font-medium text-foreground outline-hidden transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring"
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
                    ({reviewSummary.count}{" "}
                    {reviewSummary.count === 1 ? "reseña verificada" : "reseñas verificadas"})
                  </span>
                </a>
              </div>
            ) : null}
            {product.shortDescription ? (
              <p className="text-base leading-7 text-muted-foreground">
                {product.shortDescription}
              </p>
            ) : null}
            {highlightBullets.length > 0 ? (
              <ul
                data-testid="pdp-highlight-bullets"
                aria-label="Características principales"
                className="grid gap-1.5 text-sm text-foreground sm:grid-cols-2"
              >
                {highlightBullets.map((bullet) => (
                  <li key={bullet} className="flex items-start gap-2">
                    <Check
                      className="mt-1 size-3.5 shrink-0 text-primary"
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 text-xs leading-5 break-words sm:text-sm">
                      {bullet}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        }
        trustCard={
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
        }
        footer={
          descriptionBlocks.length > 0 ? (
            <div data-testid="pdp-description-blocks" className="space-y-3 text-sm leading-7">
              {descriptionBlocks.map((block, index) =>
                block.kind === "paragraph" ? (
                  <p key={`p-${index}`} className="text-foreground">
                    {block.text}
                  </p>
                ) : (
                  <ul key={`ul-${index}`} className="list-disc space-y-1.5 pl-5 text-foreground">
                    {block.items.map((item, itemIndex) => (
                      <li key={`li-${index}-${itemIndex}`}>{item}</li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          ) : null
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

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start" data-testid="pdp-accordions">
        {product.attributes.length ? (
          <PdpAccordionSection
            id="specs-title"
            eyebrow="Arquitectura del equipo"
            title="Ficha técnica"
            summary={`${product.attributes.length} ${product.attributes.length === 1 ? "especificación verificada" : "especificaciones verificadas"}`}
            testId="pdp-accordion-specs"
          >
            <dl className="grid overflow-hidden rounded-2xl border border-border/80 sm:grid-cols-2">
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
          </PdpAccordionSection>
        ) : null}

        {product.compatibility.length ? (
          <PdpAccordionSection
            id="compatibility-title"
            eyebrow="Integración"
            title="Compatibilidad verificada"
            summary={`${product.compatibility.length} ${product.compatibility.length === 1 ? "dispositivo validado" : "dispositivos validados"}`}
            testId="pdp-accordion-compatibility"
          >
            <ul className="grid gap-3 sm:grid-cols-2">
              {product.compatibility.map((device) => (
                <li
                  key={device.slug}
                  className="rounded-2xl border border-border/80 bg-studio-canvas p-4"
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
          </PdpAccordionSection>
        ) : null}

        <PdpAccordionSection
          id="shipping-policy-title"
          eyebrow="Logística DANE"
          title="Envíos y cobertura"
          summary={storefrontSettings.footer.daneCoverageText}
          testId="pdp-accordion-shipping"
        >
          <div className="space-y-3 text-sm leading-6 text-muted-foreground">
            <p className="text-foreground">{storefrontSettings.footer.daneCoverageText}.</p>
            {storefrontSettings.policies.deliveryPromiseText ? (
              <p>{storefrontSettings.policies.deliveryPromiseText}</p>
            ) : null}
            <p>
              Plazo máximo legal de entrega configurado: {storefrontSettings.deliveryPromiseDays}{" "}
              días calendario. Puedes consultar el valor estimado por municipio en el calculador
              superior o confirmar la dirección exacta en el checkout.
            </p>
          </div>
        </PdpAccordionSection>

        <PdpAccordionSection
          id="warranty-policy-title"
          eyebrow="Ley 1480 de 2011"
          title="Garantía y cambios"
          summary={`${authenticityLabels[product.authenticity]} · ${product.warrantyMonths} ${product.warrantyMonths === 1 ? "mes" : "meses"} · ${retractLabels[product.retractPolicy]}`}
          testId="pdp-accordion-warranty"
        >
          <div className="space-y-3 text-sm leading-6 text-muted-foreground">
            <p>
              <strong className="font-semibold text-foreground">
                {authenticityLabels[product.authenticity]}:
              </strong>{" "}
              garantía de {product.warrantyMonths} {product.warrantyMonths === 1 ? "mes" : "meses"}.{" "}
              {storefrontSettings.policies.warrantySummary}
            </p>
            <p>
              <strong className="font-semibold text-foreground">Derecho de retracto:</strong>{" "}
              {retractLabels[product.retractPolicy]}.
              {product.trackSerial
                ? " Cada unidad se registra con su Serial / IMEI en el recibo para agilizar validaciones."
                : ""}
            </p>
            <div className="flex flex-wrap gap-4 pt-1 text-xs font-semibold">
              <Link href="/legal/garantias" className="text-primary underline underline-offset-4">
                Consultar condiciones de garantía
              </Link>
              <Link
                href="/legal/retracto-y-devoluciones"
                className="text-primary underline underline-offset-4"
              >
                Consultar política de retracto y devoluciones
              </Link>
            </div>
          </div>
        </PdpAccordionSection>
      </div>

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
        <section aria-labelledby="related-title" data-testid="pdp-related-section">
          <h2 id="related-title" className="text-2xl font-bold">
            {relatedHeading}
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
