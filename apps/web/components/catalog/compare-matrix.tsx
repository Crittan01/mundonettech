"use client";

import { formatCopCents } from "@mundonettech/core";
import type { CatalogComparison, CatalogProductDetail } from "@mundonettech/db";
import { Cpu, ShoppingBag, Sparkles, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import {
  buildFramedVisualStyle,
  resolveCatalogCardImages,
  resolveCatalogThumbnailUrl,
  resolveMediaFraming,
} from "@/components/catalog/media-url";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { addCartVariantAction } from "@/lib/actions/cart";
import { authenticityLabels } from "@/lib/catalog-presenters";
import { buildCompareHighlights } from "@/lib/catalog-ui-helpers";
import { useHydrated } from "@/lib/use-hydrated";

const retractLabels = {
  STANDARD: "Estándar (Ley 1480)",
  LEGAL_EXCEPTION_REVIEW: "Revisión de excepción legal",
} as const;

function CompareAddToCartButton({
  variantId,
  productName,
  available,
  slug,
}: {
  readonly variantId: string;
  readonly productName: string;
  readonly available: number;
  readonly slug: string;
}) {
  const [state, action, pending] = useActionState(addCartVariantAction, initialActionState);
  const hydrated = useHydrated();

  useEffect(() => {
    if (state.status === "success") {
      window.dispatchEvent(new Event("store:cart-add"));
    }
  }, [state]);

  if (available < 1) {
    return (
      <Button asChild variant="outline" size="sm" className="min-h-11 w-full sm:min-h-9">
        <Link href={`/producto/${slug}`}>Ver opciones</Link>
      </Button>
    );
  }

  return (
    <form action={action} aria-busy={pending} className="space-y-1">
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="quantity" value="1" />
      <Button
        type="submit"
        size="sm"
        disabled={!hydrated || pending}
        className="min-h-11 w-full sm:min-h-9"
      >
        <ShoppingBag className="size-3.5 shrink-0" aria-hidden="true" />
        <span>
          {pending ? "Añadiendo…" : state.status === "success" ? "Añadido" : "Añadir al carrito"}{" "}
          <span className="sr-only">{productName}</span>
        </span>
      </Button>
      {state.status === "success" ? (
        <p role="status" className="sr-only">
          {productName} añadido al carrito.
        </p>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="text-[11px] text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

function removeCompareHref(
  products: readonly CatalogProductDetail[],
  targetSlug: string,
  candidateQuery: string,
): string {
  const next = products.map((item) => item.slug).filter((slug) => slug !== targetSlug);
  const query = new URLSearchParams();
  if (next.length > 0) query.set("productos", next.join(","));
  if (candidateQuery) query.set("q", candidateQuery);
  const serialized = query.toString();
  return serialized ? `/comparar?${serialized}` : "/comparar";
}

export function CompareMatrix({
  products,
  rows,
  mediaOrigin,
  candidateQuery,
}: {
  readonly products: readonly CatalogProductDetail[];
  readonly rows: CatalogComparison["rows"];
  readonly mediaOrigin: string | null;
  readonly candidateQuery: string;
}) {
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const highlights = buildCompareHighlights(products, rows);

  const builtInRows = [
    {
      key: "brand",
      label: "Marca",
      hasDifference: highlights.builtInDifferences.brand,
      cells: products.map((product) => product.brand.name),
    },
    {
      key: "category",
      label: "Categoría",
      hasDifference: highlights.builtInDifferences.category,
      cells: products.map((product) => product.category.name),
    },
    {
      key: "price",
      label: "Precio",
      hasDifference: highlights.builtInDifferences.price,
      cells: products.map((product) =>
        product.priceCents === product.maxPriceCents
          ? formatCopCents(product.priceCents)
          : `Desde ${formatCopCents(product.priceCents)} – ${formatCopCents(product.maxPriceCents)}`,
      ),
    },
    {
      key: "available",
      label: "Disponibilidad",
      hasDifference: highlights.builtInDifferences.available,
      cells: products.map((product) =>
        product.available > 0
          ? `${product.available} ${product.available === 1 ? "unidad" : "unidades"}`
          : "Sin unidades",
      ),
    },
    {
      key: "authenticity",
      label: "Autenticidad",
      hasDifference: highlights.builtInDifferences.authenticity,
      cells: products.map((product) => authenticityLabels[product.authenticity]),
    },
    {
      key: "warranty",
      label: "Garantía",
      hasDifference: highlights.builtInDifferences.warranty,
      cells: products.map(
        (product) => `${product.warrantyMonths} ${product.warrantyMonths === 1 ? "mes" : "meses"}`,
      ),
    },
    {
      key: "retract",
      label: "Política de retracto",
      hasDifference: highlights.builtInDifferences.retract,
      cells: products.map((product) => retractLabels[product.retractPolicy]),
    },
  ] as const;

  const visibleBuiltIn = onlyDifferences
    ? builtInRows.filter((row) => row.hasDifference)
    : builtInRows;
  const visibleDynamicRows = onlyDifferences
    ? highlights.rows.filter((row) => row.hasDifference)
    : highlights.rows;
  const totalRowCount = builtInRows.length + highlights.rows.length;
  const visibleRowCount = visibleBuiltIn.length + visibleDynamicRows.length;

  return (
    <div className="space-y-4">
      <div className="mnt-store-surface flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border/80 px-5 py-3.5">
        <div className="space-y-0.5">
          <h2 id="comparison-table-title" className="text-base font-bold tracking-tight">
            Comparación de {products.length} productos
          </h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            Mostrando {visibleRowCount} de {totalRowCount} características
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={onlyDifferences}
          data-testid="compare-only-differences"
          onClick={() => setOnlyDifferences((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-2.5 rounded-full border px-4 py-1.5 text-xs font-semibold outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10 ${
            onlyDifferences
              ? "border-studio-frame bg-studio-frame text-brand-surface-foreground"
              : "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block size-2.5 rounded-full ${
              onlyDifferences ? "bg-brand-cyan" : "bg-muted-foreground"
            }`}
          />
          <span>Solo diferencias</span>
        </button>
      </div>

      <section
        tabIndex={0}
        aria-labelledby="comparison-table-title"
        className="mnt-store-surface overflow-x-auto rounded-[24px] border border-border/80 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Comparación de {products.length} productos</caption>
          <thead>
            <tr className="bg-studio-canvas">
              <th
                scope="col"
                className="sticky top-0 left-0 z-30 w-32 border-r border-b border-border bg-studio-canvas p-3 align-bottom text-xs font-bold tracking-widest text-muted-foreground uppercase sm:w-52 sm:p-4"
              >
                Característica
              </th>
              {products.map((product) => {
                const { primary: image } = resolveCatalogCardImages(
                  product.media,
                  product.name,
                  mediaOrigin,
                );
                const thumbSrc = image ? resolveCatalogThumbnailUrl(image, mediaOrigin) : null;
                const framing = image ? resolveMediaFraming(image.media) : null;
                const framedStyle = framing ? buildFramedVisualStyle(framing) : undefined;
                const fitClass =
                  framing?.displayFit === "COVER" ? "object-cover" : "object-contain p-1.5";
                const isBestPrice = highlights.bestPriceProductIds.includes(product.id);
                const isBestAvail = highlights.bestAvailabilityProductIds.includes(product.id);
                const isLongestWarranty = highlights.longestWarrantyProductIds.includes(product.id);
                const defaultVariant =
                  product.variants.find((variant) => variant.id === product.defaultVariantId) ??
                  product.variants[0];
                const defaultVariantAvailable = defaultVariant?.available ?? 0;
                const defaultVariantPriceCents = defaultVariant?.priceCents ?? product.priceCents;
                const defaultVariantLabel =
                  product.variants.length > 1 && defaultVariant
                    ? defaultVariant.options.length > 0
                      ? defaultVariant.options.map((option) => option.label).join(" · ")
                      : defaultVariant.sku
                    : null;
                const hasLowerVariant = defaultVariantPriceCents !== product.priceCents;

                return (
                  <th
                    key={product.id}
                    scope="col"
                    className="min-w-52 border-b border-l border-border bg-secondary/95 p-4 align-top"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/producto/${product.slug}`}
                          aria-label={`Ver ${product.name}`}
                          className="mnt-store-stage relative flex aspect-[4/3] w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border"
                        >
                          {image && thumbSrc ? (
                            <Image
                              src={thumbSrc}
                              alt={image.alt}
                              fill
                              sizes="96px"
                              style={framedStyle}
                              className={fitClass}
                              unoptimized
                            />
                          ) : (
                            <Cpu
                              className="size-6 text-muted-foreground opacity-70"
                              aria-hidden="true"
                            />
                          )}
                        </Link>
                        <Link
                          href={removeCompareHref(products, product.slug, candidateQuery)}
                          aria-label={`Quitar ${product.name} del comparador`}
                          className="inline-flex size-11 items-center justify-center rounded-full border border-input bg-background text-muted-foreground outline-hidden hover:border-destructive hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring sm:size-8"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </Link>
                      </div>

                      <div>
                        <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">
                          {product.brand.name}
                        </p>
                        <Link
                          href={`/producto/${product.slug}`}
                          className="mt-0.5 line-clamp-2 block text-sm font-bold text-foreground outline-hidden hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {product.name}
                        </Link>
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-bold text-foreground tabular-nums">
                            {formatCopCents(defaultVariantPriceCents)}
                          </span>
                          {isBestPrice ? (
                            <span
                              data-testid={`compare-best-price-${product.slug}`}
                              className="inline-flex items-center gap-1 rounded-full bg-success px-2 py-0.5 text-[10px] font-bold text-success-foreground"
                            >
                              <Sparkles className="size-3" aria-hidden="true" />
                              Mejor precio
                            </span>
                          ) : null}
                          {isBestAvail ? (
                            <span
                              data-testid={`compare-best-stock-${product.slug}`}
                              className="rounded-full bg-brand-surface px-2 py-0.5 text-[10px] font-bold text-brand-cyan"
                            >
                              Mayor disponibilidad
                            </span>
                          ) : null}
                          {isLongestWarranty ? (
                            <span className="rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-semibold text-foreground">
                              Mayor garantía
                            </span>
                          ) : null}
                        </div>
                        {defaultVariantLabel || hasLowerVariant ? (
                          <p className="text-[11px] font-normal text-muted-foreground tabular-nums">
                            {defaultVariantLabel ? `Opción base: ${defaultVariantLabel}` : null}
                            {defaultVariantLabel && hasLowerVariant ? " · " : null}
                            {hasLowerVariant
                              ? `Otras desde ${formatCopCents(product.priceCents)}`
                              : null}
                          </p>
                        ) : null}
                      </div>

                      <CompareAddToCartButton
                        variantId={product.defaultVariantId}
                        productName={product.name}
                        available={defaultVariantAvailable}
                        slug={product.slug}
                      />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleBuiltIn.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-r border-b border-border bg-card p-3 font-semibold text-foreground sm:p-4"
                >
                  {row.label}
                </th>
                {row.cells.map((cell, index) => {
                  const product = products[index]!;
                  const highlightCell =
                    (row.key === "price" && highlights.bestPriceProductIds.includes(product.id)) ||
                    (row.key === "available" &&
                      highlights.bestAvailabilityProductIds.includes(product.id)) ||
                    (row.key === "warranty" &&
                      highlights.longestWarrantyProductIds.includes(product.id));
                  return (
                    <td
                      key={product.id}
                      className={`border-b border-l border-border p-4 tabular-nums ${
                        highlightCell ? "bg-accent/35 font-semibold text-foreground" : ""
                      }`}
                    >
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}

            {visibleDynamicRows.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-r border-b border-border bg-card p-3 font-semibold text-foreground sm:p-4"
                >
                  {row.name}
                </th>
                {row.values.map((value, index) => (
                  <td
                    key={products[index]?.id ?? index}
                    className={`border-b border-l border-border p-4 ${
                      value === null ? "text-muted-foreground" : ""
                    }`}
                  >
                    {value ?? "No registrado"}
                  </td>
                ))}
              </tr>
            ))}

            {visibleRowCount === 0 ? (
              <tr className="border-t border-border">
                <td
                  colSpan={products.length + 1}
                  role="status"
                  className="p-6 text-center text-sm text-muted-foreground"
                >
                  Los productos seleccionados comparten exactamente los mismos valores en todas las
                  características evaluadas. Desactiva «Solo diferencias» para ver la tabla
                  completa.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
