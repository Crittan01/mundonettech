"use client";

import { useRouter } from "next/navigation";

import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { buildCatalogHref } from "@/lib/catalog-ui-helpers";

export function CatalogSortBar({
  basePath,
  params,
}: {
  readonly basePath: string;
  readonly params: Readonly<Record<string, string>>;
}) {
  const router = useRouter();
  const currentSort = params.orden ?? "";

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial">
      <Label
        htmlFor="catalog-sort"
        className="sr-only shrink-0 text-sm text-muted-foreground sm:not-sr-only"
      >
        Ordenar por
      </Label>
      <Select
        id="catalog-sort"
        value={currentSort}
        onChange={(event) => {
          const nextSort = event.target.value;
          router.push(buildCatalogHref(basePath, params, { orden: nextSort || null }));
        }}
        className="w-full max-w-full min-w-0 sm:w-auto sm:min-w-44"
      >
        <option value="">Automático</option>
        <option value="newest">Más recientes</option>
        <option value="relevance">Relevancia</option>
        <option value="price_asc">Menor precio</option>
        <option value="price_desc">Mayor precio</option>
        <option value="name">Nombre</option>
      </Select>
    </div>
  );
}
