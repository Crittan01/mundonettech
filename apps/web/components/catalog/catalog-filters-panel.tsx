"use client";

import type { CatalogSearchResult } from "@mundonettech/db";
import { parseWholeCopToCents } from "@mundonettech/core";
import { ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CopCurrencyInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { buildCatalogHref } from "@/lib/catalog-ui-helpers";

const pricePresets = [
  { label: "Hasta $300.000", precioMin: null, precioMax: "300000" },
  { label: "$300.000 – $1.500.000", precioMin: "300000", precioMax: "1500000" },
  { label: "Más de $1.500.000", precioMin: "1500000", precioMax: null },
] as const;

export interface ParsedCatalogPriceParam {
  readonly cents: string;
  readonly error?: string;
}

export function parseCatalogPriceParam(raw: string | undefined): ParsedCatalogPriceParam {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return { cents: "" };
  try {
    return { cents: parseWholeCopToCents(trimmed) };
  } catch (error) {
    if (error instanceof RangeError) {
      return { cents: "", error: "El monto en pesos supera el límite permitido." };
    }
    return { cents: "", error: "Usa pesos enteros, sin decimales." };
  }
}

export function catalogPriceParamToCents(raw: string | undefined): string {
  return parseCatalogPriceParam(raw).cents;
}

export function catalogPriceCentsToParam(serializedCents: string): string {
  if (!/^\d+$/.test(serializedCents)) return "";
  const cents = BigInt(serializedCents);
  if (cents % 100n !== 0n) return "";
  return (cents / 100n).toString();
}

export function catalogPriceRangeErrors(
  minCents: string,
  maxCents: string,
): { readonly min?: string; readonly max?: string } {
  const min = /^\d+$/.test(minCents) ? BigInt(minCents) : null;
  const max = /^\d+$/.test(maxCents) ? BigInt(maxCents) : null;
  const minHasDecimals = min !== null && min % 100n !== 0n;
  const maxHasDecimals = max !== null && max % 100n !== 0n;
  return {
    ...(minHasDecimals ? { min: "Usa pesos enteros, sin decimales." } : {}),
    ...(maxHasDecimals
      ? { max: "Usa pesos enteros, sin decimales." }
      : min !== null && max !== null && !minHasDecimals && min > max
        ? { max: "El precio máximo debe ser igual o mayor que el mínimo." }
        : {}),
  };
}

export function CatalogFiltersPanel({
  idPrefix,
  formId,
  basePath,
  params,
  facets,
  compareSlugs,
  fixedFilter,
  clearHref,
  showFooterButtons = true,
  onNavigate,
  onFormChange,
}: {
  readonly idPrefix: string;
  readonly formId?: string;
  readonly basePath: string;
  readonly params: Readonly<Record<string, string>>;
  readonly facets: CatalogSearchResult["facets"];
  readonly compareSlugs: readonly string[];
  readonly fixedFilter?: { readonly kind: "categoria" | "marca"; readonly value: string };
  readonly clearHref: string;
  readonly showFooterButtons?: boolean;
  readonly onNavigate?: () => void;
  readonly onFormChange?: () => void;
}) {
  const router = useRouter();
  const showCategorySection = !fixedFilter || fixedFilter.kind !== "categoria";
  const showBrandSection = !fixedFilter || fixedFilter.kind !== "marca";
  const paramsKey = new URLSearchParams(params).toString();
  const parsedMinParam = parseCatalogPriceParam(params.precioMin);
  const parsedMaxParam = parseCatalogPriceParam(params.precioMax);
  const [trackedParamsKey, setTrackedParamsKey] = useState(paramsKey);
  const [minPriceCents, setMinPriceCents] = useState(parsedMinParam.cents);
  const [maxPriceCents, setMaxPriceCents] = useState(parsedMaxParam.cents);
  const [minParamError, setMinParamError] = useState<string | undefined>(parsedMinParam.error);
  const [maxParamError, setMaxParamError] = useState<string | undefined>(parsedMaxParam.error);

  if (trackedParamsKey !== paramsKey) {
    setTrackedParamsKey(paramsKey);
    setMinPriceCents(parsedMinParam.cents);
    setMaxPriceCents(parsedMaxParam.cents);
    setMinParamError(parsedMinParam.error);
    setMaxParamError(parsedMaxParam.error);
  }

  const rangeErrors = catalogPriceRangeErrors(minPriceCents, maxPriceCents);
  const priceErrors = {
    min: minParamError ?? rangeErrors.min,
    max: maxParamError ?? rangeErrors.max,
  };

  return (
    <form
      id={formId}
      key={paramsKey}
      action={basePath}
      role="search"
      aria-label="Filtros del catálogo"
      onSubmit={(event) => {
        if (priceErrors.min || priceErrors.max) {
          event.preventDefault();
          document.getElementById(priceErrors.min ? `${idPrefix}min` : `${idPrefix}max`)?.focus();
          return;
        }
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const query = new URLSearchParams();
        for (const [key, rawValue] of formData.entries()) {
          if (typeof rawValue !== "string") continue;
          const trimmed = rawValue.trim();
          if (!key || !trimmed) continue;
          query.append(key, trimmed);
        }
        const serialized = query.toString();
        onNavigate?.();
        router.push(serialized ? `${basePath}?${serialized}` : basePath);
      }}
      {...(onFormChange ? { onChange: onFormChange, onInput: onFormChange } : {})}
      className="space-y-5"
    >
      {compareSlugs.length > 0 ? (
        <input type="hidden" name="comparar" value={compareSlugs.join(",")} />
      ) : null}
      {params.orden ? <input type="hidden" name="orden" value={params.orden} /> : null}

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}q`}>Buscar productos</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id={`${idPrefix}q`}
            name="q"
            defaultValue={params.q ?? ""}
            maxLength={100}
            placeholder="Nombre, marca o referencia"
            className="pl-9"
          />
        </div>
      </div>

      <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border/80 bg-studio-canvas px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary/45">
        <span>Solo disponibles</span>
        <input
          type="checkbox"
          name="stock"
          value="1"
          defaultChecked={params.stock === "1"}
          className="size-4 accent-primary"
        />
      </label>

      {showCategorySection ? (
        <details open className="group border-t border-border pt-4">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 [&::-webkit-details-marker]:hidden">
            <span>Categoría</span>
            <ChevronDown
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 space-y-2.5">
            <Label htmlFor={`${idPrefix}category`} className="sr-only">
              Categoría
            </Label>
            <Select
              id={`${idPrefix}category`}
              name="categoria"
              defaultValue={params.categoria ?? ""}
            >
              <option value="">Todas las categorías</option>
              {facets.categories.map((category) => (
                <option key={category.slug} value={category.slug}>
                  {category.name} ({category.count})
                </option>
              ))}
            </Select>
            {facets.categories.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {facets.categories.slice(0, 6).map((category) => {
                  const selected = params.categoria === category.slug;
                  return (
                    <Link
                      key={category.slug}
                      href={buildCatalogHref(basePath, params, {
                        categoria: selected ? null : category.slug,
                      })}
                      prefetch={false}
                      aria-current={selected ? "true" : undefined}
                      {...(onNavigate ? { onClick: onNavigate } : {})}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7 ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-secondary/60 text-foreground hover:border-primary hover:bg-accent"
                      }`}
                    >
                      <span>{category.name}</span>
                      <span
                        className={`tabular-nums ${selected ? "text-primary-foreground" : "text-muted-foreground"}`}
                      >
                        ({category.count})
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {showBrandSection ? (
        <details open className="group border-t border-border pt-4">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 [&::-webkit-details-marker]:hidden">
            <span>Marca</span>
            <ChevronDown
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 space-y-2.5">
            <Label htmlFor={`${idPrefix}brand`} className="sr-only">
              Marca
            </Label>
            <Select id={`${idPrefix}brand`} name="marca" defaultValue={params.marca ?? ""}>
              <option value="">Todas las marcas</option>
              {facets.brands.map((brand) => (
                <option key={brand.slug} value={brand.slug}>
                  {brand.name} ({brand.count})
                </option>
              ))}
            </Select>
            {facets.brands.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {facets.brands.slice(0, 6).map((brand) => {
                  const selected = params.marca === brand.slug;
                  return (
                    <Link
                      key={brand.slug}
                      href={buildCatalogHref(basePath, params, {
                        marca: selected ? null : brand.slug,
                      })}
                      prefetch={false}
                      aria-current={selected ? "true" : undefined}
                      {...(onNavigate ? { onClick: onNavigate } : {})}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7 ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-secondary/60 text-foreground hover:border-primary hover:bg-accent"
                      }`}
                    >
                      <span>{brand.name}</span>
                      <span
                        className={`tabular-nums ${selected ? "text-primary-foreground" : "text-muted-foreground"}`}
                      >
                        ({brand.count})
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      <details open className="group border-t border-border pt-4">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 [&::-webkit-details-marker]:hidden">
          <span>Rango de precio (COP)</span>
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">
            Escribe valores en pesos colombianos, sin decimales.
          </p>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <CopCurrencyInput
              id={`${idPrefix}min`}
              name=""
              label="Precio mínimo (COP)"
              defaultValue={parsedMinParam.cents}
              optional
              minCents={0n}
              error={priceErrors.min}
              onValueChange={(nextValue) => {
                setMinParamError(undefined);
                setMinPriceCents(nextValue);
              }}
            />
            <CopCurrencyInput
              id={`${idPrefix}max`}
              name=""
              label="Precio máximo (COP)"
              defaultValue={parsedMaxParam.cents}
              optional
              minCents={0n}
              error={priceErrors.max}
              onValueChange={(nextValue) => {
                setMaxParamError(undefined);
                setMaxPriceCents(nextValue);
              }}
            />
          </div>
          <input
            type="hidden"
            name="precioMin"
            value={catalogPriceCentsToParam(minPriceCents)}
            readOnly
          />
          <input
            type="hidden"
            name="precioMax"
            value={catalogPriceCentsToParam(maxPriceCents)}
            readOnly
          />
          <div className="flex flex-wrap gap-1.5">
            {pricePresets.map((preset) => {
              const isSelected =
                (params.precioMin ?? null) === preset.precioMin &&
                (params.precioMax ?? null) === preset.precioMax;
              return (
                <Link
                  key={preset.label}
                  href={buildCatalogHref(basePath, params, {
                    precioMin: isSelected ? null : preset.precioMin,
                    precioMax: isSelected ? null : preset.precioMax,
                  })}
                  prefetch={false}
                  aria-current={isSelected ? "true" : undefined}
                  {...(onNavigate ? { onClick: onNavigate } : {})}
                  className={`inline-flex min-h-9 items-center rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7 ${
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-secondary/60 text-foreground hover:border-primary hover:bg-accent"
                  }`}
                >
                  {preset.label}
                </Link>
              );
            })}
          </div>
        </div>
      </details>

      {facets.attributes.length > 0 ? (
        <details open className="group border-t border-border pt-4">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 [&::-webkit-details-marker]:hidden">
            <span>Especificaciones técnicas</span>
            <ChevronDown
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 space-y-3">
            {facets.attributes.map((facet) => (
              <div className="space-y-1.5" key={facet.key}>
                <Label htmlFor={`${idPrefix}${facet.key}`} className="text-xs font-medium">
                  {facet.name}
                  {facet.unit ? ` (${facet.unit})` : ""}
                </Label>
                <Select
                  id={`${idPrefix}${facet.key}`}
                  name={`attr_${facet.key}`}
                  defaultValue={params[`attr_${facet.key}`] ?? ""}
                >
                  <option value="">Todos</option>
                  {facet.values.map((option) => (
                    <option key={option.value} value={option.value}>
                      {facet.valueType === "BOOLEAN"
                        ? option.value === "true"
                          ? "Sí"
                          : "No"
                        : option.label}{" "}
                      ({option.count})
                    </option>
                  ))}
                </Select>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      {showFooterButtons ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <Button type="submit" className="w-full">
            Aplicar filtros
          </Button>
          <Button asChild variant="ghost" className="w-full">
            <Link href={clearHref} prefetch={false}>
              Limpiar filtros
            </Link>
          </Button>
        </div>
      ) : null}
    </form>
  );
}
