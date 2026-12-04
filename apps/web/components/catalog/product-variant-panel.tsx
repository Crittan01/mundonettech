"use client";

import { formatCopCents } from "@mundonettech/core";
import type { CatalogMedia, CatalogVariant } from "@mundonettech/db";
import { GitCompareArrows } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { AddToCartForm } from "@/components/cart/add-to-cart-form";
import { BackInStockForm } from "@/components/catalog/back-in-stock-form";
import { ProductMediaGallery } from "@/components/catalog/product-media-gallery";
import { WishlistButton } from "@/components/catalog/wishlist-button";
import { computeCatalogSavings } from "@/lib/catalog-ui-helpers";

function VariantQueryInitializer({
  variants,
  onSelect,
}: {
  variants: readonly CatalogVariant[];
  onSelect: (variantId: string) => void;
}) {
  const searchParams = useSearchParams();
  const requestedVariant = searchParams.get("variant");
  const lastApplied = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedVariant || requestedVariant === lastApplied.current) return;
    lastApplied.current = requestedVariant;
    if (variants.some((variant) => variant.id === requestedVariant)) {
      onSelect(requestedVariant);
    }
  }, [onSelect, requestedVariant, variants]);
  return null;
}

function ProductVariantPanel({
  productSlug,
  productName,
  defaultVariantId,
  variants,
  selectedVariantId,
  onSelectVariant,
}: {
  productSlug: string;
  productName: string;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string) => void;
}) {
  const [internalSelectedId, setInternalSelectedId] = useState(defaultVariantId);
  const [syncedDefaultId, setSyncedDefaultId] = useState(defaultVariantId);
  if (syncedDefaultId !== defaultVariantId) {
    setSyncedDefaultId(defaultVariantId);
    setInternalSelectedId(defaultVariantId);
  }
  const selectedId = selectedVariantId ?? internalSelectedId;
  const setSelectedId = onSelectVariant ?? setInternalSelectedId;

  const selected = useMemo(
    () => variants.find((variant) => variant.id === selectedId) ?? variants[0]!,
    [selectedId, variants],
  );

  const optionAxes = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        displayType: "SELECT" | "SWATCH" | "PILL";
        values: Map<string, { value: string; label: string; hexColor: string | null }>;
      }
    >();
    for (const variant of variants) {
      for (const option of variant.options) {
        const axis = map.get(option.key) ?? {
          key: option.key,
          name: option.name,
          displayType: option.displayType,
          values: new Map(),
        };
        if (!axis.values.has(option.value)) {
          axis.values.set(option.value, {
            value: option.value,
            label: option.label,
            hexColor: option.hexColor,
          });
        }
        map.set(option.key, axis);
      }
    }
    return [...map.values()].map((axis) => ({
      ...axis,
      values: [...axis.values.values()],
    }));
  }, [variants]);

  const showSkuFallback = useMemo(() => {
    if (variants.length <= 1) return false;
    if (optionAxes.length === 0) return true;
    const signatures = new Set<string>();
    for (const variant of variants) {
      if (variant.options.length === 0) return true;
      const signature = [...variant.options]
        .sort((left, right) => left.key.localeCompare(right.key))
        .map((option) => `${option.key}=${option.value}`)
        .join("|");
      if (signatures.has(signature)) return true;
      signatures.add(signature);
    }
    return false;
  }, [optionAxes.length, variants]);

  function selectOptionValue(axisKey: string, optionValue: string): void {
    const currentChoices = new Map(selected.options.map((opt) => [opt.key, opt.value]));
    currentChoices.set(axisKey, optionValue);
    const exactMatch = variants.find((candidate) =>
      [...currentChoices.entries()].every(([key, val]) =>
        candidate.options.some((opt) => opt.key === key && opt.value === val),
      ),
    );
    const fallbackMatch = variants.find((candidate) =>
      candidate.options.some((opt) => opt.key === axisKey && opt.value === optionValue),
    );
    const next = exactMatch ?? fallbackMatch;
    if (next) setSelectedId(next.id);
  }

  const savings = computeCatalogSavings(selected.priceCents, selected.compareAtPriceCents);

  return (
    <div className="mnt-store-surface space-y-5 rounded-[24px] border border-border/80 p-6">
      {!onSelectVariant ? (
        <Suspense fallback={null}>
          <VariantQueryInitializer variants={variants} onSelect={setSelectedId} />
        </Suspense>
      ) : null}

      {optionAxes.length > 0 ? (
        <div className="space-y-4">
          {optionAxes.map((axis) => {
            const activeValue = selected.options.find((opt) => opt.key === axis.key)?.value;
            return (
              <div key={axis.key} className="space-y-2">
                <p className="text-sm font-semibold text-foreground">
                  {axis.name}
                  {activeValue ? (
                    <span className="ml-2 font-normal text-muted-foreground">
                      {axis.values.find((item) => item.value === activeValue)?.label}
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={axis.name}>
                  {axis.values.map((choice) => {
                    const isSelected = activeValue === choice.value;
                    return (
                      <button
                        key={choice.value}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => selectOptionValue(axis.key, choice.value)}
                        className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                          isSelected
                            ? "border-studio-frame bg-studio-frame text-brand-surface-foreground shadow-xs"
                            : "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
                        }`}
                      >
                        {axis.displayType === "SWATCH" &&
                        choice.hexColor &&
                        /^#[0-9A-Fa-f]{6}$/.test(choice.hexColor) ? (
                          <span
                            aria-hidden="true"
                            className="size-3.5 rounded-full border border-input"
                            style={{ backgroundColor: choice.hexColor }}
                          />
                        ) : null}
                        {choice.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {showSkuFallback ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">Selecciona una variante</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Variantes del producto">
            {variants.map((variant) => {
              const isSelected = variant.id === selected.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(variant.id)}
                  className={`inline-flex min-h-11 items-center rounded-full border px-3.5 py-1.5 font-mono text-xs outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                    isSelected
                      ? "border-studio-frame bg-studio-frame text-brand-surface-foreground shadow-xs"
                      : "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
                  }`}
                >
                  {variant.sku}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div
        aria-live="polite"
        aria-atomic="true"
        className="rounded-2xl border border-border/70 bg-studio-canvas p-5"
      >
        <div className="flex flex-wrap items-baseline gap-3">
          <p className="text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">
            {formatCopCents(selected.priceCents)}
          </p>
          {savings ? (
            <span
              data-testid="pdp-savings-badge"
              className="rounded-full bg-studio-frame px-3 py-1 font-mono text-xs font-bold text-brand-cyan tabular-nums"
            >
              Ahorras {formatCopCents(savings.savingsCents)} (-{savings.discountPercent}%)
            </span>
          ) : null}
        </div>
        {savings && selected.compareAtPriceCents ? (
          <p className="mt-1 text-sm text-muted-foreground tabular-nums">
            Antes <s>{formatCopCents(selected.compareAtPriceCents)}</s>
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p
            className={`inline-flex items-center gap-2 text-sm font-semibold ${
              selected.available > 0 ? "text-success" : "text-muted-foreground"
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${selected.available > 0 ? "bg-success" : "bg-muted-foreground"}`}
            />
            {selected.available > 0
              ? `${selected.available} ${selected.available === 1 ? "unidad disponible" : "unidades disponibles"} para compra`
              : "Sin unidades disponibles"}
          </p>
          {selected.available > 0 && selected.available <= 3 ? (
            <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning">
              Últimas unidades
            </span>
          ) : null}
        </div>
      </div>

      <dl className="grid gap-2 border-t border-border pt-4 text-xs text-muted-foreground sm:grid-cols-2">
        <div>
          <dt className="inline font-medium text-foreground">SKU: </dt>
          <dd className="inline font-mono">{selected.sku}</dd>
        </div>
        {selected.mpn ? (
          <div>
            <dt className="inline font-medium text-foreground">MPN: </dt>
            <dd className="inline font-mono">{selected.mpn}</dd>
          </div>
        ) : null}
        {selected.ean ? (
          <div>
            <dt className="inline font-medium text-foreground">EAN: </dt>
            <dd className="inline font-mono">{selected.ean}</dd>
          </div>
        ) : null}
        {selected.gtin ? (
          <div>
            <dt className="inline font-medium text-foreground">GTIN: </dt>
            <dd className="inline font-mono">{selected.gtin}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-medium text-foreground">Peso: </dt>
          <dd className="inline">{selected.weightGrams} g</dd>
        </div>
        <div>
          <dt className="inline font-medium text-foreground">Dimensiones: </dt>
          <dd className="inline">
            {selected.lengthMillimeters} × {selected.widthMillimeters} ×{" "}
            {selected.heightMillimeters} mm
          </dd>
        </div>
      </dl>

      {selected.available > 0 ? (
        <AddToCartForm key={selected.sku} variantId={selected.id} available={selected.available} />
      ) : (
        <BackInStockForm
          key={selected.id}
          variantId={selected.id}
          productName={productName}
          sku={selected.sku}
        />
      )}

      <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
        <WishlistButton
          variantId={selected.id}
          productName={productName}
          variant="button"
          testId="pdp-wishlist-button"
        />
        <Link
          href={`/comparar?productos=${encodeURIComponent(productSlug)}`}
          prefetch={false}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-studio-canvas px-4 py-2.5 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:bg-card hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GitCompareArrows className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>Comparar este producto</span>
        </Link>
      </div>
    </div>
  );
}

export function ProductShowcase({
  productSlug,
  productName,
  media,
  mediaOrigin,
  defaultVariantId,
  variants,
  header,
  footer,
}: {
  productSlug: string;
  productName: string;
  media: readonly CatalogMedia[];
  mediaOrigin: string | null;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  header: ReactNode;
  footer?: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState(defaultVariantId);
  const [syncedDefaultId, setSyncedDefaultId] = useState(defaultVariantId);
  if (syncedDefaultId !== defaultVariantId) {
    setSyncedDefaultId(defaultVariantId);
    setSelectedId(defaultVariantId);
  }
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
      <Suspense fallback={null}>
        <VariantQueryInitializer variants={variants} onSelect={setSelectedId} />
      </Suspense>
      <div className="lg:sticky lg:top-28">
        <ProductMediaGallery
          media={media}
          origin={mediaOrigin}
          productName={productName}
          selectedVariantId={selectedId}
        />
      </div>
      <section className="space-y-6">
        {header}
        <ProductVariantPanel
          productSlug={productSlug}
          productName={productName}
          defaultVariantId={defaultVariantId}
          variants={variants}
          selectedVariantId={selectedId}
          onSelectVariant={setSelectedId}
        />
        {footer}
      </section>
    </div>
  );
}
