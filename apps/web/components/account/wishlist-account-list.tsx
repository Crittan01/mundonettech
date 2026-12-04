"use client";

import { formatCopCents } from "@mundonettech/core";
import type { WishlistProductEntry } from "@mundonettech/db";
import { ArrowUpRight, Cpu, HeartOff, Trash2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useActionState, useEffect } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { AddToCartForm } from "@/components/cart/add-to-cart-form";
import { resolvePrimaryCatalogImage } from "@/components/catalog/media-url";
import { syncWishlistStore } from "@/components/catalog/wishlist-button";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { removeWishlistItemAction } from "@/lib/actions/account";

function RemoveWishlistForm({
  variantId,
  productName,
}: {
  readonly variantId: string;
  readonly productName: string;
}) {
  const [state, action, pending] = useActionState(removeWishlistItemAction, initialActionState);

  return (
    <form action={action} aria-busy={pending} className="space-y-2">
      <input type="hidden" name="variantId" value={variantId} />
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        disabled={pending}
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="size-4" aria-hidden="true" />
        <span>
          {pending ? "Quitando…" : "Quitar de favoritos"}
          <span className="sr-only">: {productName}</span>
        </span>
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}

export function WishlistAccountList({
  items,
  mediaOrigin,
}: {
  readonly items: readonly WishlistProductEntry[];
  readonly mediaOrigin: string | null;
}) {
  useEffect(() => {
    syncWishlistStore(items.map((item) => item.variantId));
  }, [items]);

  if (items.length === 0) {
    return (
      <section
        data-testid="account-wishlist-empty"
        className="mnt-store-surface rounded-[24px] border border-border/80 bg-studio-canvas p-10 text-center"
      >
        <div className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-studio-frame text-brand-cyan">
          <HeartOff className="size-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-xl font-semibold">Todavía no has guardado favoritos</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          Explora el catálogo y guarda tus productos y configuraciones favoritas para compararlos o
          retomar tu compra cuando quieras.
        </p>
        <div className="mt-6">
          <Button asChild>
            <Link href="/productos">Explorar catálogo</Link>
          </Button>
        </div>
      </section>
    );
  }

  return (
    <ul className="grid gap-6 md:grid-cols-2" data-testid="account-wishlist-grid">
      {items.map((item) => {
        const image = resolvePrimaryCatalogImage(
          item.product.media,
          item.product.name,
          mediaOrigin,
        );
        const productHref = `/producto/${item.product.slug}?variant=${encodeURIComponent(item.variantId)}`;
        const inStock = item.available > 0;
        const optionsLabel = item.options.map((opt) => `${opt.name}: ${opt.label}`).join(" · ");

        return (
          <li
            key={item.id}
            data-testid={`wishlist-item-${item.variantId}`}
            className="mnt-store-surface flex flex-col overflow-hidden rounded-[22px] border border-border/80"
          >
            <div className="grid gap-4 p-5 sm:grid-cols-[128px_minmax(0,1fr)]">
              <Link
                href={productHref}
                aria-label={`Ver ${item.product.name}`}
                className="mnt-store-stage relative flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-border/70 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {image ? (
                  <Image
                    src={image.src}
                    alt=""
                    fill
                    sizes="128px"
                    className="object-contain p-3"
                    unoptimized
                  />
                ) : (
                  <Cpu className="size-8 text-muted-foreground opacity-70" aria-hidden="true" />
                )}
              </Link>

              <div className="min-w-0 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/marca/${item.product.brand.slug}`}
                    className="inline-flex min-h-9 items-center rounded-sm text-xs font-semibold tracking-wider text-primary uppercase outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.product.brand.name}
                  </Link>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      inStock
                        ? "bg-success text-success-foreground"
                        : "border border-border bg-secondary text-muted-foreground"
                    }`}
                  >
                    {inStock ? `${item.available} disp.` : "Agotado"}
                  </span>
                </div>

                <h2 className="text-base leading-snug font-semibold text-foreground">
                  <Link
                    href={productHref}
                    className="inline-flex items-center gap-1 rounded-sm outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{item.product.name}</span>
                    <ArrowUpRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                  </Link>
                </h2>

                <p className="font-mono text-xs text-muted-foreground">
                  SKU: {item.sku}
                  {optionsLabel ? ` · ${optionsLabel}` : ""}
                </p>

                <div className="flex flex-wrap items-baseline gap-2 pt-1">
                  <p className="text-lg font-bold tracking-tight tabular-nums">
                    {formatCopCents(item.priceCents)}
                  </p>
                  {item.compareAtPriceCents ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Antes <s>{formatCopCents(item.compareAtPriceCents)}</s>
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-auto space-y-3 border-t border-border/80 bg-secondary/35 px-5 py-4">
              {inStock ? (
                <AddToCartForm
                  variantId={item.variantId}
                  available={item.available}
                  showTopBorder={false}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Sin unidades en este momento. Puedes activar un aviso de reposición en el
                    producto.
                  </p>
                  <Button asChild variant="outline" size="sm">
                    <Link href={productHref}>Ver producto</Link>
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <RemoveWishlistForm variantId={item.variantId} productName={item.product.name} />
                <Link
                  href={`/comparar?productos=${encodeURIComponent(item.product.slug)}`}
                  className="inline-flex min-h-9 items-center rounded-sm text-xs font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Comparar producto
                </Link>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
