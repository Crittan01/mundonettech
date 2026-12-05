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
import { PdpAccordionList, PdpAccordionSection } from "@/components/catalog/pdp-accordion";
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
  microTrustLine,
  ctaAnchorRef,
}: {
  productSlug: string;
  productName: string;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string) => void;
  showWholesaleTiers?: boolean;
  microTrustLine?: string | undefined;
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
    <div className="space-y-4">
      {!onSelectVariant ? (
        <Suspense fallback={null}>
          <VariantQueryInitializer variants={variants} onSelect={handleSelectVariant} />
        </Suspense>
      ) : null}

      <div aria-live="polite" aria-atomic="true" className="space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <p className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
            {formatCopCents(selected.priceCents)}
          </p>
          {savings && selected.compareAtPriceCents ? (
            <s className="text-sm font-medium text-muted-foreground tabular-nums">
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
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <p
            data-testid="pdp-stock-status"
            className={`inline-flex items-center gap-1.5 font-semibold ${
              selected.available > 0 ? "text-success" : "text-muted-foreground"
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${selected.available > 0 ? "bg-success" : "bg-muted-foreground"}`}
            />
            <span>
              {selected.available > 0
                ? `${selected.available} ${selected.available === 1 ? "disponible" : "disponibles"}`
                : "Agotada"}
            </span>
          </p>
          {selected.available > 0 && selected.available <= 3 ? (
            <span className="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">
              Últimas unidades
            </span>
          ) : null}
        </div>
      </div>

      {optionAxes.length > 0 ? (
        <div className="space-y-3">
          {optionAxes.map((axis) => {
            const activeValue = selected.options.find((opt) => opt.key === axis.key)?.value;
            return (
              <div key={axis.key} className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">
                  {axis.name}
                  {activeValue ? (
                    <span className="ml-1.5 font-normal text-muted-foreground">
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
                        className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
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
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-foreground">Opción</p>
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
          className="space-y-2 rounded-xl border border-border/80 bg-studio-canvas/70 px-3 py-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <p className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Layers className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>Volumen</span>
            </p>
            <Link
              href="/empresas"
              prefetch={false}
              className="font-semibold text-primary underline underline-offset-4"
            >
              Cotizar B2B
            </Link>
          </div>
          <div className="flex flex-wrap gap-1.5">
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
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 text-xs outline-hidden transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="font-semibold text-foreground tabular-nums">
                    Desde {tier.minimumQuantity} uds
                  </span>
                  <span className="font-mono font-bold text-primary tabular-nums">
                    {formatCopCents(tier.unitPriceCents)}
                  </span>
                  <span className="text-[11px] font-semibold text-success">
                    (-{tier.savingsPercent}%)
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <div ref={ctaAnchorRef} data-testid="pdp-primary-cta-anchor" className="space-y-3">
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

      {microTrustLine ? (
        <p data-testid="pdp-micro-trust" className="text-xs leading-5 text-muted-foreground">
          {microTrustLine}
        </p>
      ) : null}

      <div className="flex items-center">
        <Link
          href={`/comparar?productos=${encodeURIComponent(productSlug)}`}
          prefetch={false}
          data-testid="pdp-compare-link"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 outline-hidden transition-colors hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GitCompareArrows className="size-3.5 shrink-0" aria-hidden="true" />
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
  microTrustLine,
  shippingConfig,
  showWholesaleTiers = false,
  descriptionContent,
  specsContent,
  shippingPolicyContent,
}: {
  productSlug: string;
  productName: string;
  media: readonly CatalogMedia[];
  mediaOrigin: string | null;
  defaultVariantId: string;
  variants: readonly CatalogVariant[];
  header: ReactNode;
  microTrustLine?: string;
  shippingConfig?: PublicShippingEstimateConfig;
  showWholesaleTiers?: boolean;
  descriptionContent?: ReactNode;
  specsContent?: ReactNode;
  shippingPolicyContent?: ReactNode;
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
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-10 short-landscape:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] short-landscape:gap-5">
        <Suspense fallback={null}>
          <VariantQueryInitializer variants={variants} onSelect={setSelectedId} />
        </Suspense>
        <div className="lg:col-start-1 lg:row-start-1">
          <ProductMediaGallery
            media={media}
            origin={mediaOrigin}
            productName={productName}
            selectedVariantId={selectedId}
            topRightAction={
              <WishlistButton
                variantId={selectedVariant.id}
                productName={productName}
                variant="icon"
                size="lg"
                testId="pdp-wishlist-button"
                className="mnt-store-glass-bar border-border/90"
              />
            }
          />
        </div>
        <section
          data-testid="pdp-buy-box-column"
          className="space-y-4 lg:sticky lg:top-28 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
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
            microTrustLine={microTrustLine}
            ctaAnchorRef={ctaAnchorRef}
          />
        </section>
        <div className="lg:col-start-1 lg:row-start-2 short-landscape:col-span-2">
          <PdpAccordionList>
            <PdpAccordionSection
              id="description-title"
              title="Descripción"
              testId="pdp-accordion-description"
            >
              {descriptionContent ?? (
                <p className="text-sm text-muted-foreground">
                  Información editorial del producto verificada por nuestro equipo técnico.
                </p>
              )}
            </PdpAccordionSection>

            <PdpAccordionSection
              id="specs-title"
              title="Especificaciones y medidas"
              testId="pdp-accordion-specs"
            >
              <div className="space-y-5">
                <dl
                  data-testid="pdp-variant-metadata"
                  className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2"
                >
                  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                    <dt className="text-xs font-medium text-muted-foreground">SKU:</dt>
                    <dd className="font-mono text-xs font-semibold text-foreground">
                      {selectedVariant.sku}
                    </dd>
                  </div>
                  {selectedVariant.mpn ? (
                    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                      <dt className="text-xs font-medium text-muted-foreground">MPN:</dt>
                      <dd className="font-mono text-xs font-semibold text-foreground">
                        {selectedVariant.mpn}
                      </dd>
                    </div>
                  ) : null}
                  {selectedVariant.ean ? (
                    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                      <dt className="text-xs font-medium text-muted-foreground">EAN:</dt>
                      <dd className="font-mono text-xs font-semibold text-foreground">
                        {selectedVariant.ean}
                      </dd>
                    </div>
                  ) : null}
                  {selectedVariant.gtin ? (
                    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                      <dt className="text-xs font-medium text-muted-foreground">GTIN:</dt>
                      <dd className="font-mono text-xs font-semibold text-foreground">
                        {selectedVariant.gtin}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                    <dt className="text-xs font-medium text-muted-foreground">Peso:</dt>
                    <dd className="text-xs font-semibold text-foreground tabular-nums">
                      {selectedVariant.weightGrams} g
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                    <dt className="text-xs font-medium text-muted-foreground">Dimensiones:</dt>
                    <dd className="text-xs font-semibold text-foreground tabular-nums">
                      {selectedVariant.lengthMillimeters} × {selectedVariant.widthMillimeters} ×{" "}
                      {selectedVariant.heightMillimeters} mm
                    </dd>
                  </div>
                </dl>
                {specsContent}
              </div>
            </PdpAccordionSection>

            <PdpAccordionSection
              id="shipping-policy-title"
              title="Envíos y entrega · Calcula tu ciudad"
              testId="pdp-accordion-shipping"
            >
              <div className="space-y-5">
                {shippingConfig ? (
                  <ProductShippingEstimator
                    config={shippingConfig}
                    itemPriceCents={selectedVariant.priceCents}
                    embedded
                  />
                ) : null}
                {shippingPolicyContent}
              </div>
            </PdpAccordionSection>
          </PdpAccordionList>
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
