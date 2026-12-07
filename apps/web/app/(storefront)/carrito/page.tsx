import { formatCopCents } from "@mundonettech/core";
import type { CartPricingIssue } from "@mundonettech/core";
import type { CartLineSnapshot, CatalogProductSummary } from "@mundonettech/db";
import { ArrowRight, Package, ShieldCheck, Sparkles, Tag, Truck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";

import {
  CartBadgeServerSync,
  CartCrossSellAddButton,
  CartQuantityForm,
  ClearCartForm,
  CouponForm,
  RemoveCartItemForm,
} from "@/components/cart/cart-forms";
import {
  buildFramedVisualStyle,
  resolveCatalogCardImages,
  resolveCatalogThumbnailUrl,
  resolveMediaFraming,
  resolveResponsiveImageSources,
} from "@/components/catalog/media-url";
import { PaymentMethodBadges } from "@/components/layout/payment-method-badges";
import { readCart } from "@/lib/cart";
import { getCatalogProductsBySlugs, searchCatalog } from "@/lib/catalog";
import { computeCatalogSavings } from "@/lib/catalog-ui-helpers";
import { getPublicMediaOrigin } from "@/lib/env";
import { getStorefrontPublicSettings } from "@/lib/storefront";

export const metadata = { title: "Tu carrito", robots: { index: false, follow: false } };

const issueLabels: Record<CartPricingIssue["code"], string> = {
  CART_EMPTY: "Tu carrito no tiene productos.",
  PRODUCT_UNAVAILABLE: "Un producto o variante ya no está disponible; elimínalo o reemplázalo.",
  STOCK_INSUFFICIENT: "La cantidad solicitada supera el stock efectivo disponible.",
  BUNDLE_UNAVAILABLE: "Un paquete o alguno de sus componentes ya no está disponible.",
  BUNDLE_CHANGED: "La composición de un paquete cambió; elimínalo y añade la versión vigente.",
  BUNDLE_PRICE_INVALID: "Un paquete requiere corrección comercial antes de continuar.",
  COUPON_INVALID:
    "El cupón anterior ya no es vigente o no tiene productos elegibles y se retiró su descuento.",
  COUPON_MINIMUM_NOT_MET:
    "El subtotal actual no alcanza el mínimo del cupón; el cupón queda guardado sin descuento.",
  PRICE_CHANGED: "Un precio cambió desde tu última visita; el carrito ya muestra el valor vigente.",
  MONEY_OVERFLOW: "El total excede los límites monetarios soportados; reduce las cantidades.",
};

function issueText(issue: CartPricingIssue): string {
  const base = issueLabels[issue.code];
  return issue.code === "STOCK_INSUFFICIENT" && issue.available !== undefined
    ? `${base} Disponibles: ${issue.available}; solicitadas: ${issue.requested ?? 0}.`
    : base;
}

function linePrice(line: CartLineSnapshot): string {
  return formatCopCents(line.lineTotalCents);
}

const safeSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function bundleAvailableSets(items: readonly CartLineSnapshot[], bundleId: string): number {
  const bundleLines = items.filter((item) => item.bundle?.id === bundleId);
  if (bundleLines.length === 0) return 0;
  let maxSets = Number.POSITIVE_INFINITY;
  for (const line of bundleLines) {
    const bundleQty = Math.max(1, line.bundle?.quantity ?? 1);
    const unitsPerBundle = Math.max(1, Math.floor(line.quantity / bundleQty));
    const otherLinesQty = items
      .filter(
        (candidate) => candidate.variantId === line.variantId && candidate.bundle?.id !== bundleId,
      )
      .reduce((sum, candidate) => sum + candidate.quantity, 0);
    const effectiveAvailable = Math.max(0, line.available - otherLinesQty);
    const setsForLine = Math.floor(effectiveAvailable / unitsPerBundle);
    if (setsForLine < maxSets) maxSets = setsForLine;
  }
  return Number.isFinite(maxSets) ? maxSets : 0;
}

function standaloneAvailableUnits(
  items: readonly CartLineSnapshot[],
  line: CartLineSnapshot,
): number {
  const otherLinesQty = items
    .filter((candidate) => candidate.variantId === line.variantId && candidate.id !== line.id)
    .reduce((sum, candidate) => sum + candidate.quantity, 0);
  return Math.max(0, line.available - otherLinesQty);
}

async function resolveCrossSellProducts(
  cartProductIds: ReadonlySet<string>,
  primaryCategorySlug?: string,
): Promise<readonly CatalogProductSummary[]> {
  const [categoryResult, globalResult] = await Promise.all([
    primaryCategorySlug
      ? searchCatalog({
          inStock: true,
          categorySlug: primaryCategorySlug,
          pageSize: 12,
          sort: "newest",
        })
      : Promise.resolve(null),
    searchCatalog({ inStock: true, pageSize: 16, sort: "newest" }),
  ]);

  const candidates: CatalogProductSummary[] = [];
  const seen = new Set<string>();
  for (const source of [categoryResult?.items ?? [], globalResult.items]) {
    for (const product of source) {
      if (
        seen.has(product.id) ||
        cartProductIds.has(product.id) ||
        product.available <= 0 ||
        !product.defaultVariantId
      ) {
        continue;
      }
      seen.add(product.id);
      candidates.push(product);
      if (candidates.length >= 4) return candidates;
    }
  }
  return candidates;
}

export default async function CartPage({ searchParams }: PageProps<"/carrito">) {
  await connection();
  const [cart, query, publicSettings] = await Promise.all([
    readCart(),
    searchParams,
    getStorefrontPublicSettings(),
  ]);
  const mediaOrigin = getPublicMediaOrigin();
  const cartItemCount = cart ? cart.items.reduce((sum, item) => sum + item.quantity, 0) : 0;

  const uniqueSlugs = cart
    ? [
        ...new Set(
          cart.items
            .map((item) => item.productSlug)
            .filter((slug) => slug.length <= 160 && safeSlugPattern.test(slug)),
        ),
      ].slice(0, 24)
    : [];
  const cartProducts = uniqueSlugs.length > 0 ? await getCatalogProductsBySlugs(uniqueSlugs) : [];
  const productBySlug = new Map(cartProducts.map((product) => [product.slug, product]));
  const cartProductIds = new Set((cart?.items ?? []).map((item) => item.productId));
  const primaryCategorySlug = cartProducts[0]?.category.slug;
  const crossSellProducts = await resolveCrossSellProducts(cartProductIds, primaryCategorySlug);

  const wholesaleDiscount = BigInt(cart?.wholesaleDiscountCents ?? "0");
  const bundleDiscount = BigInt(cart?.bundleDiscountCents ?? "0");
  const couponDiscount = BigInt(cart?.couponDiscountCents ?? "0");
  const totalSavings = wholesaleDiscount + bundleDiscount + couponDiscount;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-10">
      <CartBadgeServerSync itemCount={cartItemCount} />
      <header className="mnt-store-hero rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 short-landscape:p-4">
        <div className="space-y-2 short-landscape:space-y-1">
          <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
            Compra protegida · COP
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl short-landscape:text-2xl">
            Tu carrito
          </h1>
          <p className="text-sm text-brand-surface-muted sm:text-base short-landscape:hidden">
            Revisa tus productos, aplica tu cupón y confirma tu pedido con precios y stock
            actualizados.
          </p>
        </div>
      </header>

      {query["venta-asistida"] === "aceptada" ? (
        <p
          role="status"
          className="rounded-xl border border-primary/30 bg-card p-4 text-sm font-medium text-foreground"
        >
          La venta asistida quedó en tu carrito. El enlace anterior ya no puede reutilizarse.
        </p>
      ) : null}

      {!cart || cart.items.length === 0 ? (
        <section className="mnt-store-surface rounded-[26px] border border-border/80 bg-studio-canvas p-10 text-center sm:p-12">
          <span className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-studio-frame text-brand-cyan shadow-sm">
            <Package className="size-7" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-xl font-bold tracking-tight">Tu carrito está vacío</h2>
          <p className="mx-auto mt-2.5 max-w-md text-sm leading-6 text-muted-foreground">
            Explora el catálogo y añade variantes o paquetes para ver el detalle de tu compra.
          </p>
          <Link
            href="/productos"
            className="mnt-btn-primary mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0 hover-fine:-translate-y-0.5 hover-fine:bg-primary/90"
          >
            Explorar productos
          </Link>
        </section>
      ) : (
        <>
          {cart.issues.length ? (
            <section
              aria-labelledby="cart-issues"
              className="rounded-xl border border-warning bg-card p-5"
            >
              <h2 id="cart-issues" className="font-semibold">
                Revisa estos cambios
              </h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {cart.issues.map((issue, index) => (
                  <li key={`${issue.code}-${issue.variantId ?? issue.bundleId ?? index}`}>
                    {issueText(issue)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]">
            <section aria-labelledby="cart-items-title" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="cart-items-title" className="text-lg font-semibold">
                  Productos en tu carrito ({cartItemCount}{" "}
                  {cartItemCount === 1 ? "unidad" : "unidades"})
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href="/productos"
                    className="inline-flex min-h-11 items-center text-sm font-medium text-primary sm:min-h-0 hover-fine:underline"
                  >
                    Seguir comprando
                  </Link>
                  <ClearCartForm />
                </div>
              </div>
              {cart.items.map((line, index) => {
                const firstBundleLine =
                  line.bundle !== null &&
                  cart.items.findIndex((item) => item.bundle?.id === line.bundle?.id) === index;
                const summary = productBySlug.get(line.productSlug);
                const image = summary
                  ? resolveCatalogCardImages(summary.media, line.productName, mediaOrigin).primary
                  : null;
                const thumbSrc = image ? resolveCatalogThumbnailUrl(image, mediaOrigin) : null;
                const thumbFraming = image ? resolveMediaFraming(image.media) : null;
                const thumbStyle = thumbFraming ? buildFramedVisualStyle(thumbFraming) : undefined;
                const bundleSetsAvailable = line.bundle
                  ? bundleAvailableSets(cart.items, line.bundle.id)
                  : undefined;

                return (
                  <article
                    key={line.id}
                    className="mnt-store-surface rounded-[22px] border border-border/80 p-5"
                  >
                    {line.bundle && firstBundleLine ? (
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
                            <Package className="size-3.5" aria-hidden="true" />
                            <span>Paquete promocional</span>
                          </span>
                          <h3 className="text-base font-semibold">{line.bundle.name}</h3>
                          <p className="text-sm text-muted-foreground tabular-nums">
                            {line.bundle.quantity}{" "}
                            {line.bundle.quantity === 1 ? "paquete" : "paquetes"} en el carrito
                          </p>
                        </div>
                        <div className="flex flex-wrap items-start gap-3">
                          <CartQuantityForm
                            itemId={line.id}
                            bundleId={line.bundle.id}
                            quantity={line.bundle.quantity}
                            available={bundleSetsAvailable}
                            itemName={line.bundle.name}
                          />
                          <RemoveCartItemForm itemId={line.id} bundle itemName={line.bundle.name} />
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-4">
                        <Link
                          href={`/producto/${line.productSlug}?variant=${line.variantId}`}
                          aria-label={`Ver ${line.productName}`}
                          className="mnt-store-stage relative flex size-22 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border/70"
                        >
                          {image && thumbSrc && thumbFraming ? (
                            <Image
                              src={thumbSrc}
                              alt={image.alt}
                              fill
                              sizes="88px"
                              style={thumbStyle}
                              className={
                                thumbFraming.displayFit === "COVER"
                                  ? "object-cover"
                                  : "object-contain p-1.5"
                              }
                              unoptimized
                            />
                          ) : (
                            <Package className="size-7 text-muted-foreground" aria-hidden="true" />
                          )}
                        </Link>
                        <div className="min-w-0 space-y-1">
                          {line.bundle ? (
                            <p className="text-xs font-medium text-muted-foreground">
                              Componente de {line.bundle.name}
                            </p>
                          ) : null}
                          <h3 className="font-semibold">
                            <Link
                              href={`/producto/${line.productSlug}?variant=${line.variantId}`}
                              className="hover-fine:text-primary hover-fine:underline"
                            >
                              {line.productName}
                            </Link>
                          </h3>
                          <p className="font-mono text-xs text-muted-foreground">Ref. {line.sku}</p>
                          <p className="text-sm text-muted-foreground tabular-nums">
                            {line.quantity} × {formatCopCents(line.unitPriceCents)} ·{" "}
                            <span
                              className={
                                line.available > 0
                                  ? "text-foreground"
                                  : "font-medium text-destructive"
                              }
                            >
                              {line.available} disponibles
                            </span>
                          </p>
                          {BigInt(line.wholesaleDiscountCents) > 0n ? (
                            <p className="text-xs font-medium text-success tabular-nums">
                              Descuento mayorista: −{formatCopCents(line.wholesaleDiscountCents)}
                            </p>
                          ) : null}
                          {BigInt(line.bundleDiscountCents) > 0n ? (
                            <p className="text-xs font-medium text-success tabular-nums">
                              Descuento de paquete: −{formatCopCents(line.bundleDiscountCents)}
                            </p>
                          ) : null}
                          {BigInt(line.couponDiscountCents) > 0n ? (
                            <p className="text-xs font-medium text-success tabular-nums">
                              Cupón distribuido: −{formatCopCents(line.couponDiscountCents)}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-col gap-3 sm:items-end">
                        <p className="text-lg font-bold tabular-nums sm:text-right">
                          {linePrice(line)}
                        </p>
                        {!line.bundle ? (
                          <div className="space-y-2 text-left sm:flex sm:flex-col sm:items-end">
                            <CartQuantityForm
                              itemId={line.id}
                              quantity={line.quantity}
                              available={standaloneAvailableUnits(cart.items, line)}
                              itemName={line.productName}
                            />
                            <RemoveCartItemForm itemId={line.id} itemName={line.productName} />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            <aside className="mnt-store-surface space-y-5 rounded-[24px] border border-border/80 p-6 lg:sticky lg:top-24">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold">Resumen</h2>
                {totalSavings > 0n ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-background px-2.5 py-1 text-xs font-semibold text-success tabular-nums">
                    <Tag className="size-3.5" aria-hidden="true" />
                    <span>Ahorras {formatCopCents(totalSavings)}</span>
                  </span>
                ) : null}
              </div>
              <dl className="space-y-3 text-sm tabular-nums">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="font-medium">{formatCopCents(cart.subtotalCents)}</dd>
                </div>
                {wholesaleDiscount > 0n ? (
                  <div className="flex justify-between gap-4 text-success">
                    <dt>Mayorista</dt>
                    <dd>−{formatCopCents(wholesaleDiscount)}</dd>
                  </div>
                ) : null}
                {bundleDiscount > 0n ? (
                  <div className="flex justify-between gap-4 text-success">
                    <dt>Paquetes</dt>
                    <dd>−{formatCopCents(bundleDiscount)}</dd>
                  </div>
                ) : null}
                {couponDiscount > 0n ? (
                  <div className="flex justify-between gap-4 text-success">
                    <dt>Cupón</dt>
                    <dd>−{formatCopCents(couponDiscount)}</dd>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-lg font-bold">
                  <dt>
                    {publicSettings.taxRegime === "RESPONSABLE_IVA" ? "Subtotal estimado" : "Total"}
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap tabular-nums">
                    {formatCopCents(cart.totalCents)}
                  </dd>
                </div>
              </dl>

              <CouponForm appliedCode={cart.coupon?.code ?? null} />

              {cart.canContinue ? (
                <a
                  href="/checkout"
                  className="mnt-btn-primary inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden active:translate-y-0 hover-fine:-translate-y-0.5 hover-fine:bg-primary/90"
                >
                  <span>Finalizar compra</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              ) : null}

              <div className="space-y-2.5 rounded-xl border border-border bg-secondary/40 p-3.5 text-xs leading-5 text-muted-foreground">
                <p className="flex items-start gap-2">
                  <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {publicSettings.taxRegime === "RESPONSABLE_IVA"
                      ? "El IVA aplicable y el costo de envío (nacional o entrega propia en Bogotá) se calculan al finalizar tu compra."
                      : "El costo de envío nacional o entrega propia en Bogotá se calcula en el paso de entrega."}
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    Compra protegida por Ley 1480 de 2011 (derecho de retracto en 5 días hábiles
                    tras la entrega).
                  </span>
                </p>
              </div>

              <div className="border-t border-border pt-4">
                <PaymentMethodBadges
                  methods={publicSettings.paymentMethods}
                  codEnabled={publicSettings.codEnabled}
                  daneCoverageText={publicSettings.footer.daneCoverageText}
                  variant="on-light"
                  testId="cart-payment-methods"
                />
              </div>
            </aside>
          </div>
        </>
      )}

      {crossSellProducts.length > 0 ? (
        <section
          aria-labelledby="cart-cross-sell-heading"
          data-testid="cart-cross-sell"
          className="space-y-5 border-t border-border pt-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-primary uppercase">
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>Recomendados disponibles</span>
              </p>
              <h2 id="cart-cross-sell-heading" className="text-xl font-bold tracking-tight">
                {cart && cart.items.length > 0
                  ? "Completa tu compra"
                  : "Productos recomendados para empezar"}
              </h2>
            </div>
            <Link
              href="/productos"
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary sm:min-h-0 hover-fine:underline"
            >
              Ver catálogo completo
            </Link>
          </div>

          <div className="-mx-4 flex snap-x snap-mandatory [scrollbar-width:none] gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4 [&::-webkit-scrollbar]:hidden">
            {crossSellProducts.map((product) => {
              const image = resolveCatalogCardImages(
                product.media,
                product.name,
                mediaOrigin,
              ).primary;
              const framing = image ? resolveMediaFraming(image.media) : null;
              const imageStyle = framing ? buildFramedVisualStyle(framing) : undefined;
              const picture = image
                ? resolveResponsiveImageSources(
                    image.media,
                    mediaOrigin,
                    "(max-width: 640px) 74vw, (max-width: 1024px) 50vw, 25vw",
                  )
                : null;
              const savings = computeCatalogSavings(
                product.priceCents,
                product.compareAtPriceCents,
              );
              return (
                <article
                  key={product.id}
                  data-testid={`cart-cross-sell-card-${product.slug}`}
                  className="mnt-store-surface flex w-[74vw] max-w-[280px] shrink-0 snap-start flex-col justify-between gap-4 rounded-[22px] border border-border/80 p-4 transition-transform duration-150 sm:w-auto sm:max-w-none hover-fine:-translate-y-0.5"
                >
                  <div className="space-y-3">
                    <Link
                      href={`/producto/${product.slug}`}
                      aria-label={`Ver ${product.name}`}
                      className="mnt-store-stage block overflow-hidden rounded-2xl border border-border/70"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden">
                        {image && framing ? (
                          picture ? (
                            <picture className="relative block size-full">
                              {picture.sources.map((source) => (
                                <source
                                  key={source.type}
                                  type={source.type}
                                  srcSet={source.srcSet}
                                  {...(source.sizes ? { sizes: source.sizes } : {})}
                                />
                              ))}
                              <Image
                                src={resolveCatalogThumbnailUrl(image, mediaOrigin)}
                                alt={image.alt}
                                fill
                                sizes="(max-width: 640px) 74vw, (max-width: 1024px) 50vw, 25vw"
                                loading="lazy"
                                style={imageStyle}
                                className={
                                  framing.displayFit === "COVER"
                                    ? "object-cover"
                                    : "object-contain p-2.5"
                                }
                                unoptimized
                              />
                            </picture>
                          ) : (
                            <Image
                              src={resolveCatalogThumbnailUrl(image, mediaOrigin)}
                              alt={image.alt}
                              fill
                              sizes="(max-width: 640px) 74vw, (max-width: 1024px) 50vw, 25vw"
                              style={imageStyle}
                              className={
                                framing.displayFit === "COVER"
                                  ? "object-cover"
                                  : "object-contain p-2.5"
                              }
                              unoptimized
                            />
                          )
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <Package className="size-8" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                    </Link>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">
                        {product.brand.name}
                      </p>
                      <h3 className="line-clamp-2 text-sm leading-snug font-semibold">
                        <Link
                          href={`/producto/${product.slug}`}
                          className="hover-fine:text-primary hover-fine:underline"
                        >
                          {product.name}
                        </Link>
                      </h3>
                      <div className="flex flex-wrap items-baseline gap-2 pt-1 tabular-nums">
                        <span className="text-base font-bold whitespace-nowrap">
                          {formatCopCents(product.priceCents)}
                        </span>
                        {savings && product.compareAtPriceCents ? (
                          <span className="text-xs whitespace-nowrap text-muted-foreground line-through">
                            {formatCopCents(product.compareAtPriceCents)}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-success tabular-nums">
                        {product.available} en stock
                      </p>
                    </div>
                  </div>
                  {product.variantCount === 1 ? (
                    <CartCrossSellAddButton
                      variantId={product.defaultVariantId}
                      productName={product.name}
                      disabled={product.available <= 0}
                    />
                  ) : (
                    <Link
                      href={`/producto/${product.slug}`}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-input bg-background px-3 text-sm font-medium text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-9 hover-fine:bg-accent"
                    >
                      <span>Elegir variante</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
