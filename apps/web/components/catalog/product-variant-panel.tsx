"use client";

import { formatCopCents } from "@mundonettech/core";
import type { CatalogMedia, CatalogVariant } from "@mundonettech/db";
import { GitCompareArrows, Layers, Sparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { AddToCartForm } from "@/components/cart/add-to-cart-form";
import { BackInStockForm } from "@/components/catalog/back-in-stock-form";
import { ProductMediaGallery } from "@/components/catalog/product-media-gallery";
import { ProductShippingEstimator } from "@/components/catalog/product-shipping-estimator";
import { ProductStickyBar } from "@/components/catalog/product-sticky-bar";
import { WishlistButton } from "@/components/catalog/wishlist-button";
import { computeCatalogSavings } from "@/lib/catalog-ui-helpers";
import {
  findAlternativeAvailableVariants,
  formatVariantShortLabel,
  isOptionChoiceAvailable,
} from "@/lib/pdp-cro-helpers";
import type { PublicShippingEstimateConfig } from "@/lib/storefront";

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
  showWholesaleTiers = false,
  ctaAnchorRef,
}: {
  productSlug: string;
  productName: string;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string) => void;
  showWholesaleTiers?: boolean;
  ctaAnchorRef?: RefObject<HTMLDivElement | null>;
}) {
  const [internalSelectedId, setInternalSelectedId] = useState(defaultVariantId);
  const [syncedDefaultId, setSyncedDefaultId] = useState(defaultVariantId);
  const [prefilledQuantity, setPrefilledQuantity] = useState(1);
  const [quantityResetKey, setQuantityResetKey] = useState(0);

  if (syncedDefaultId !== defaultVariantId) {
    setSyncedDefaultId(defaultVariantId);
    setInternalSelectedId(defaultVariantId);
    setPrefilledQuantity(1);
    setQuantityResetKey((current) => current + 1);
  }
  const selectedId = selectedVariantId ?? internalSelectedId;
  const setSelectedId = onSelectVariant ?? setInternalSelectedId;

  const selected = useMemo(
    () => variants.find((variant) => variant.id === selectedId) ?? variants[0]!,
    [selectedId, variants],
  );

  const selectedOptionsMap = useMemo(
    () => new Map(selected.options.map((opt) => [opt.key, opt.value])),
    [selected.options],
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

  function handleSelectVariant(nextVariantId: string): void {
    setSelectedId(nextVariantId);
    setPrefilledQuantity(1);
    setQuantityResetKey((current) => current + 1);
  }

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
    if (next) handleSelectVariant(next.id);
  }

  const savings = computeCatalogSavings(selected.priceCents, selected.compareAtPriceCents);
  const wholesaleTiers = showWholesaleTiers ? (selected.wholesaleTiers ?? []) : [];
  const alternativeAvailableVariants = useMemo(
    () => (selected.available === 0 ? findAlternativeAvailableVariants(variants, selected.id) : []),
    [selected.available, selected.id, variants],
  );

  return (
    <div className="mnt-store-surface space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6">
      {!onSelectVariant ? (
        <Suspense fallback={null}>
          <VariantQueryInitializer variants={variants} onSelect={handleSelectVariant} />
        </Suspense>
      ) : null}

      <div
        aria-live="polite"
        aria-atomic="true"
        className="rounded-2xl border border-border/70 bg-studio-canvas p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-baseline gap-2.5">
          <p className="text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">
            {formatCopCents(selected.priceCents)}
          </p>
          {savings && selected.compareAtPriceCents ? (
            <s className="text-base font-medium text-muted-foreground tabular-nums">
              {formatCopCents(selected.compareAtPriceCents)}
            </s>
          ) : null}
          {savings ? (
            <span
              data-testid="pdp-savings-badge"
              className="rounded-full bg-studio-frame px-2.5 py-0.5 font-mono text-xs font-bold text-brand-cyan tabular-nums"
            >
              -{savings.discountPercent}%
            </span>
          ) : null}
        </div>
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
                    const choiceAvailable = isOptionChoiceAvailable(
                      variants,
                      selectedOptionsMap,
                      axis.key,
                      choice.value,
                    );
                    return (
                      <button
                        key={choice.value}
                        type="button"
                        aria-pressed={isSelected}
                        data-available={choiceAvailable ? "1" : "0"}
                        onClick={() => selectOptionValue(axis.key, choice.value)}
                        className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                          isSelected
                            ? "border-studio-frame bg-studio-frame text-brand-surface-foreground shadow-xs"
                            : choiceAvailable
                              ? "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
                              : "border-dashed border-border bg-studio-canvas/60 text-muted-foreground hover:border-primary/50"
                        }`}
                      >
                        {axis.displayType === "SWATCH" &&
                        choice.hexColor &&
                        /^#[0-9A-Fa-f]{6}$/.test(choice.hexColor) ? (
                          <span
                            aria-hidden="true"
                            className={`size-3.5 rounded-full border border-input ${choiceAvailable ? "" : "opacity-50"}`}
                            style={{ backgroundColor: choice.hexColor }}
                          />
                        ) : null}
                        <span className={choiceAvailable ? undefined : "line-through"}>
                          {choice.label}
                        </span>
                        {!choiceAvailable ? (
                          <span className="text-[11px] font-semibold">
                            <span className="sr-only"> — </span>Agotada
                          </span>
                        ) : null}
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
              const isAvailable = variant.available > 0;
              return (
                <button
                  key={variant.id}
                  type="button"
                  aria-pressed={isSelected}
                  aria-description={isAvailable ? undefined : "Agotada"}
                  data-available={isAvailable ? "1" : "0"}
                  onClick={() => handleSelectVariant(variant.id)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-xs outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                    isSelected
                      ? "border-studio-frame bg-studio-frame text-brand-surface-foreground shadow-xs"
                      : isAvailable
                        ? "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
                        : "border-dashed border-border bg-studio-canvas/60 text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <span className={isAvailable ? undefined : "line-through"}>{variant.sku}</span>
                  {!isAvailable ? (
                    <span aria-hidden="true" className="font-sans text-[11px] font-semibold">
                      Agotada
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {wholesaleTiers.length > 0 && selected.available > 0 ? (
        <section
          data-testid="pdp-wholesale-tiers"
          aria-label="Precios mayoristas por volumen"
          className="space-y-2.5 rounded-2xl border border-primary/25 bg-accent/45 p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-foreground uppercase">
              <Layers className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>Precios por volumen</span>
            </p>
            <Link
              href="/empresas"
              prefetch={false}
              className="text-xs font-semibold text-primary underline underline-offset-4"
            >
              Cotizar B2B
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {wholesaleTiers.map((tier) => {
              const canApply = tier.minimumQuantity <= selected.available;
              return (
                <button
                  key={tier.minimumQuantity}
                  type="button"
                  disabled={!canApply}
                  onClick={() => {
                    setPrefilledQuantity(tier.minimumQuantity);
                    setQuantityResetKey((current) => current + 1);
                  }}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3 py-2 text-left text-xs outline-hidden transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="font-semibold text-foreground tabular-nums">
                    Desde {tier.minimumQuantity} uds
                  </span>
                  <span className="text-right font-mono font-bold text-primary tabular-nums">
                    {formatCopCents(tier.unitPriceCents)}
                    <span className="ml-1 text-[11px] text-success">(-{tier.savingsPercent}%)</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <div ref={ctaAnchorRef} data-testid="pdp-primary-cta-anchor" className="space-y-4">
        {selected.available > 0 ? (
          <AddToCartForm
            key={selected.sku}
            variantId={selected.id}
            available={selected.available}
            defaultQuantity={prefilledQuantity}
            quantityResetKey={quantityResetKey}
          />
        ) : (
          <div className="space-y-4">
            {alternativeAvailableVariants.length > 0 ? (
              <div
                data-testid="pdp-oos-alternatives"
                className="space-y-2.5 rounded-2xl border border-success/35 bg-studio-canvas p-4"
              >
                <p className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Sparkles className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                  <span>Disponible ahora en otra opción:</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {alternativeAvailableVariants.map((candidate) => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => handleSelectVariant(candidate.id)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10"
                    >
                      <span>{formatVariantShortLabel(candidate)}</span>
                      <span className="font-mono text-primary tabular-nums">
                        {formatCopCents(candidate.priceCents)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <BackInStockForm
              key={selected.id}
              variantId={selected.id}
              productName={productName}
              sku={selected.sku}
            />
          </div>
        )}
      </div>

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
  trustCard,
  shippingConfig,
  showWholesaleTiers = false,
  footer,
}: {
  productSlug: string;
  productName: string;
  media: readonly CatalogMedia[];
  mediaOrigin: string | null;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  header: ReactNode;
  trustCard?: ReactNode;
  shippingConfig?: PublicShippingEstimateConfig;
  showWholesaleTiers?: boolean;
  footer?: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState(defaultVariantId);
  const [syncedDefaultId, setSyncedDefaultId] = useState(defaultVariantId);
  const ctaAnchorRef = useRef<HTMLDivElement | null>(null);

  if (syncedDefaultId !== defaultVariantId) {
    setSyncedDefaultId(defaultVariantId);
    setSelectedId(defaultVariantId);
  }

  const selectedVariant = useMemo(
    () => variants.find((variant) => variant.id === selectedId) ?? variants[0]!,
    [selectedId, variants],
  );

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-10">
        <Suspense fallback={null}>
          <VariantQueryInitializer variants={variants} onSelect={setSelectedId} />
        </Suspense>
        <div className="lg:col-start-1 lg:row-start-1">
          <ProductMediaGallery
            media={media}
            origin={mediaOrigin}
            productName={productName}
            selectedVariantId={selectedId}
          />
        </div>
        <section
          data-testid="pdp-buy-box-column"
          className="space-y-5 lg:sticky lg:top-28 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
        >
          {header}
          <ProductVariantPanel
            productSlug={productSlug}
            productName={productName}
            defaultVariantId={defaultVariantId}
            variants={variants}
            selectedVariantId={selectedId}
            onSelectVariant={setSelectedId}
            showWholesaleTiers={showWholesaleTiers}
            ctaAnchorRef={ctaAnchorRef}
          />
        </section>
        <div className="space-y-5 lg:col-start-1 lg:row-start-2">
          {trustCard}
          {shippingConfig ? (
            <ProductShippingEstimator
              config={shippingConfig}
              itemPriceCents={selectedVariant.priceCents}
            />
          ) : null}
          {footer}
        </div>
      </div>
      <ProductStickyBar
        key={selectedVariant.id}
        variant={selectedVariant}
        ctaAnchorRef={ctaAnchorRef}
      />
    </>
  );
}
