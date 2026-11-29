import type { CatalogSearchResult } from "@mundonettech/db";
import { ChevronDown, Search } from "lucide-react";
import Link from "next/link";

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
  const showCategorySection = !fixedFilter || fixedFilter.kind !== "categoria";
  const showBrandSection = !fixedFilter || fixedFilter.kind !== "marca";

  return (
    <form
      id={formId}
      key={new URLSearchParams(params).toString()}
      action={basePath}
      role="search"
      aria-label="Filtros del catálogo"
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
            placeholder="Nombre, marca, SKU o MPN"
            className="pl-9"
          />
        </div>
      </div>

      <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 px-3.5 py-2 text-sm font-medium text-foreground">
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
          <summary className="flex list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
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
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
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
          <summary className="flex list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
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
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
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
        <summary className="flex list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span>Rango de precio (COP)</span>
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}min`} className="text-xs text-muted-foreground">
                Precio mínimo (COP)
              </Label>
              <Input
                id={`${idPrefix}min`}
                name="precioMin"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                placeholder="0"
                defaultValue={params.precioMin ?? ""}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}max`} className="text-xs text-muted-foreground">
                Precio máximo (COP)
              </Label>
              <Input
                id={`${idPrefix}max`}
                name="precioMax"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                placeholder="Sin límite"
                defaultValue={params.precioMax ?? ""}
              />
            </div>
          </div>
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
                  className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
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
          <summary className="flex list-none items-center justify-between rounded-sm text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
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
