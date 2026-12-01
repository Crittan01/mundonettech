import type { AdminCatalogProduct } from "@mundonettech/db";
import Link from "next/link";

import { Button } from "@/components/ui/button";

import { AdminCard } from "./admin-card";
import { AdminEmptyState } from "./admin-empty-state";
import { AdminStatusBadge } from "./admin-status-badge";
import { CompactStockEditor } from "./compact-stock-editor";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function InventoryProductList({
  products,
  canWrite,
  hasFilters,
}: {
  readonly products: readonly AdminCatalogProduct[];
  readonly canWrite: boolean;
  readonly hasFilters: boolean;
}) {
  if (products.length === 0) {
    return (
      <AdminEmptyState
        title={
          hasFilters ? "No hay inventario con estos criterios" : "No hay productos para inventario"
        }
        description={
          hasFilters
            ? "Cambia la búsqueda o limpia los filtros para consultar otras existencias."
            : "Registra un producto y su variante desde el catálogo para comenzar a controlar existencias."
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={hasFilters ? "/admin/inventario" : "/admin/catalogo"} prefetch={false}>
              {hasFilters ? "Limpiar filtros" : "Ir al catálogo"}
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      {products.map((product) => {
        const stock = product.defaultVariantStock;
        const isActive = product.status === "ACTIVE";
        const withoutAvailable = isActive && product.totalAvailableStock === 0;
        const availableLabel =
          product.totalAvailableStock === 1
            ? "1 disponible"
            : `${numberFormatter.format(product.totalAvailableStock)} disponibles`;
        const totalUnitsLabel =
          product.totalAvailableStock === 1
            ? "1 unidad disponible en total"
            : `${numberFormatter.format(product.totalAvailableStock)} unidades disponibles en total`;
        const statusBadgeLabel =
          product.status === "ARCHIVED"
            ? "Archivado"
            : product.status === "DRAFT"
              ? "Borrador"
              : withoutAvailable
                ? "Alerta: sin disponible"
                : availableLabel;
        const statusBadgeTone = !isActive ? "neutral" : withoutAvailable ? "warning" : "success";
        return (
          <AdminCard
            key={product.id}
            as="article"
            headingId={`inventory-product-${product.id}`}
            data-testid={`inventory-product-${product.id}`}
            title={
              <Link
                href={`/admin/catalogo/${product.id}`}
                prefetch={false}
                className="break-words underline-offset-4 outline-hidden hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {product.name}
              </Link>
            }
            badge={<AdminStatusBadge label={statusBadgeLabel} tone={statusBadgeTone} dot />}
            description={
              <>
                {product.brand} · {product.category} · {product.activeVariantCount}/
                {product.variantCount} variantes activas ·{" "}
                <strong className="text-foreground">{totalUnitsLabel}</strong>
              </>
            }
            actions={
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/catalogo/${product.id}?tab=variantes`} prefetch={false}>
                  Ver todas las variantes
                </Link>
              </Button>
            }
          >
            {stock ? (
              <CompactStockEditor
                productId={product.id}
                variantId={stock.variantId}
                sku={stock.sku}
                trackSerial={product.trackSerial}
                archived={product.status === "ARCHIVED"}
                locationId={stock.locationId}
                locationName={stock.locationName}
                onHand={stock.onHand}
                committed={stock.committed}
                safetyStock={stock.safetyStock}
                canWrite={canWrite}
              />
            ) : (
              <div className="rounded-xl border border-border bg-secondary/45 p-4 text-sm text-muted-foreground">
                No existe una bodega principal o de recogida activa para ajustar la variante
                principal. Revisa las bodegas y los niveles desde la ficha del producto.
              </div>
            )}
          </AdminCard>
        );
      })}
    </div>
  );
}
