import { hasAdminPermission } from "@mundonettech/core";
import { CatalogService } from "@mundonettech/db";
import { Boxes, Globe, Package } from "lucide-react";
import Link from "next/link";

import {
  CatalogViewSwitcher,
  type CatalogViewProductItem,
} from "@/components/admin/catalog-view-switcher";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  resolveProductStorefrontVisibility,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Administración del catálogo" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const numberFormatter = new Intl.NumberFormat("es-CO");

const taxGroupCodeLabels: Record<string, string> = {
  IVA_GENERAL: "IVA general 19 %",
  IVA_REDUCIDO: "IVA reducido 5 %",
  IVA_EXENTO: "Exento de IVA (0 %)",
  IVA_EXCLUIDO: "Excluido de IVA",
  COMPUTO_UVT: "Cómputo excluido hasta 50 UVT",
  MOVIL_UVT: "Móviles excluidos hasta 22 UVT",
};

function pageHref(q: string, status: string, page: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  params.set("page", String(page));
  return `/admin/catalogo?${params.toString()}`;
}

export default async function AdminCatalogPage({ searchParams }: PageProps<"/admin/catalogo">) {
  const session = await requireAdminPage("catalog:read");
  const raw = await searchParams;
  const q =
    typeof raw.q === "string"
      ? raw.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 100)
      : "";
  const status = ["DRAFT", "ACTIVE", "ARCHIVED"].includes(String(raw.status))
    ? (raw.status as "DRAFT" | "ACTIVE" | "ARCHIVED")
    : undefined;
  const rawPage = typeof raw.page === "string" ? raw.page.trim() : "";
  const requestedPage = /^[1-9][0-9]{0,4}$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const result = await new CatalogService(getDatabase()).adminList({
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    page: Math.min(10_000, Math.max(1, requestedPage)),
    pageSize: 20,
  });
  const canWrite = hasAdminPermission(session.profile.role, "catalog:write");
  const hasFilters = Boolean(q || status);

  const visibleOnPage = result.items.filter(
    (product) =>
      resolveProductStorefrontVisibility({
        status: product.status,
        activeVariantCount: product.activeVariantCount,
        availableStock: product.totalAvailableStock,
      }) === "LIVE",
  ).length;
  const stockOnPage = result.items.reduce((sum, product) => sum + product.totalAvailableStock, 0);

  const viewProducts: CatalogViewProductItem[] = result.items.map((product) => {
    const visibilityState = resolveProductStorefrontVisibility({
      status: product.status,
      activeVariantCount: product.activeVariantCount,
      availableStock: product.totalAvailableStock,
    });
    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand,
      category: product.category,
      taxLabel: taxGroupCodeLabels[product.taxGroup] ?? product.taxGroup,
      visibilityState,
      trackSerial: product.trackSerial,
      variantCount: product.variantCount,
      activeVariantCount: product.activeVariantCount,
      totalAvailableStock: product.totalAvailableStock,
      defaultSku: product.defaultVariantStock?.sku ?? null,
      defaultLocationName: product.defaultVariantStock?.locationName ?? null,
      defaultSafetyStock: product.defaultVariantStock?.safetyStock ?? 0,
      defaultCommitted: product.defaultVariantStock?.committed ?? 0,
      updatedAtMs: product.updatedAt.getTime(),
      updatedLabel: dateFormatter.format(product.updatedAt),
    };
  });

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        eyebrow="Catálogo"
        title="Catálogo"
        description="Productos, variantes, disponibilidad en tienda y barras de salud de inventario. Alterna entre vista de lista o tarjetas."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/admin/catalogo/nuevo">Crear producto</Link>
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Total en catálogo"
          value={numberFormatter.format(result.total)}
          icon={<Package className="size-4" strokeWidth={1.9} aria-hidden="true" />}
          footer={
            <>
              <span>{hasFilters ? "Coincidencias con el filtro" : "Productos registrados"}</span>
              <span className="font-mono text-brand-cyan">
                Pág. {result.page}/{Math.max(1, result.totalPages)}
              </span>
            </>
          }
        />
        <AdminKpiCard
          label="Visibles en página"
          value={`${visibleOnPage} / ${result.items.length}`}
          hint="Activos con variante y stock"
          tone={visibleOnPage > 0 ? "success" : "warning"}
          icon={<Globe className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Stock disponible en página"
          value={numberFormatter.format(stockOnPage)}
          hint="Unidades listas para venta"
          tone={stockOnPage > 0 ? "info" : "warning"}
          icon={<Boxes className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </div>

      <AdminFilterBar
        action="/admin/catalogo"
        formKey={`${q}|${status ?? ""}`}
        clearHref={hasFilters ? "/admin/catalogo" : undefined}
        summary={
          <>
            {numberFormatter.format(result.total)} {result.total === 1 ? "producto" : "productos"}
            {result.total > 0 ? ` · página ${result.page} de ${result.totalPages}` : ""}
          </>
        }
      >
        <div className="min-w-0 basis-full sm:min-w-64 sm:flex-1">
          <label htmlFor="admin-catalog-q" className="sr-only">
            Buscar en el catálogo
          </label>
          <Input
            id="admin-catalog-q"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Nombre, SKU, GTIN o MPN"
          />
        </div>
        <Select
          name="status"
          defaultValue={status ?? ""}
          aria-label="Filtrar por estado"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          <option value="ACTIVE">Activos</option>
          <option value="DRAFT">Borradores</option>
          <option value="ARCHIVED">Archivados</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {viewProducts.length > 0 ? (
        <CatalogViewSwitcher products={viewProducts} />
      ) : (
        <AdminEmptyState
          title="No hay productos con estos criterios"
          description="Cambia la búsqueda o crea un producto si tu rol lo permite."
          action={
            canWrite ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/catalogo/nuevo">Crear producto</Link>
              </Button>
            ) : undefined
          }
        />
      )}

      {result.total > 0 ? (
        <nav
          className="flex items-center justify-between border-t border-border/75 pt-4"
          aria-label="Paginación del catálogo administrativo"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(q, status ?? "", result.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(q, status ?? "", result.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
