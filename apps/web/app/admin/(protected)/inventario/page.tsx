import { hasAdminPermission } from "@mundonettech/core";
import { CatalogService } from "@mundonettech/db";
import { AlertTriangle, Boxes, Lock, PackageCheck } from "lucide-react";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { InventoryProductList } from "@/components/admin/ui/inventory-product-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

import { inventoryPageHref, parseInventorySearchParams } from "./inventory-params";

export const metadata = { title: "Inventario" };

const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function AdminInventoryPage({ searchParams }: PageProps<"/admin/inventario">) {
  const [session, raw] = await Promise.all([requireAdminPage("catalog:read"), searchParams]);
  const filters = parseInventorySearchParams(raw);
  const result = await new CatalogService(getDatabase()).adminList({
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    page: filters.page,
    pageSize: 20,
  });
  const canWrite = hasAdminPermission(session.profile.role, "catalog:write");
  const hasFilters = Boolean(filters.q || filters.status);
  const stockOnPage = result.items.reduce((sum, product) => sum + product.totalAvailableStock, 0);
  const alertsOnPage = result.items.filter(
    (product) => product.status === "ACTIVE" && product.totalAvailableStock === 0,
  ).length;
  const committedOnDefaultVariants = result.items.reduce(
    (sum, product) => sum + (product.defaultVariantStock?.committed ?? 0),
    0,
  );

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        eyebrow="Comercial y catálogo"
        title="Inventario"
        description="Consulta existencias reales por producto y ajusta la variante principal en su bodega local. El disponible resta las unidades comprometidas y el colchón de seguridad."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/catalogo" prefetch={false}>
              Administrar catálogo
            </Link>
          </Button>
        }
      />

      <section
        aria-label="Resumen de inventario"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Productos"
          value={numberFormatter.format(result.total)}
          hint={hasFilters ? "Coincidencias con los filtros" : "Productos registrados"}
          icon={<Boxes className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Disponible en página"
          value={numberFormatter.format(stockOnPage)}
          hint="Unidades vendibles de variantes activas"
          tone={stockOnPage > 0 ? "success" : "warning"}
          icon={<PackageCheck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Alertas en página"
          value={numberFormatter.format(alertsOnPage)}
          hint="Productos activos sin unidades disponibles"
          tone={alertsOnPage > 0 ? "warning" : "success"}
          icon={<AlertTriangle className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Comprometido en página"
          value={numberFormatter.format(committedOnDefaultVariants)}
          hint="Reservas en las variantes principales visibles"
          tone="info"
          icon={<Lock className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      <AdminNoticeBanner tone="neutral">
        El ajuste rápido actúa sobre la variante principal desde el panel lateral. Usa «Variantes»
        para revisar otros SKU y sus bodegas. Los cambios exigen MFA reciente y quedan en el kardex
        y la auditoría.
      </AdminNoticeBanner>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="info" role="status">
          Tu rol permite consultar inventario, pero no modificarlo. Las cantidades se muestran en
          modo solo lectura.
        </AdminNoticeBanner>
      )}

      <AdminFilterBar
        action="/admin/inventario"
        formKey={`${filters.q}|${filters.status ?? ""}`}
        clearHref={hasFilters ? "/admin/inventario" : undefined}
        summary={
          <>
            {numberFormatter.format(result.total)} {result.total === 1 ? "producto" : "productos"}
            {result.total > 0 ? ` · página ${result.page} de ${result.totalPages}` : ""}
          </>
        }
      >
        <div className="min-w-0 basis-full sm:min-w-64 sm:flex-1">
          <label htmlFor="admin-inventory-q" className="sr-only">
            Buscar en inventario
          </label>
          <Input
            id="admin-inventory-q"
            name="q"
            defaultValue={filters.q}
            maxLength={100}
            placeholder="Producto, SKU, GTIN o MPN"
          />
        </div>
        <Select
          name="status"
          defaultValue={filters.status ?? ""}
          aria-label="Filtrar inventario por estado"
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

      <InventoryProductList products={result.items} canWrite={canWrite} hasFilters={hasFilters} />

      {result.total > 0 ? (
        <AdminPagination
          ariaLabel="Paginación del inventario"
          page={result.page}
          totalPages={result.totalPages}
          previousHref={result.page > 1 ? inventoryPageHref(filters, result.page - 1) : undefined}
          nextHref={
            result.page < result.totalPages
              ? inventoryPageHref(filters, result.page + 1)
              : undefined
          }
        />
      ) : null}
    </div>
  );
}
