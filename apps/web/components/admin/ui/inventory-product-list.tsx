"use client";

import type { AdminCatalogProduct } from "@mundonettech/db";
import { ArrowRight, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";

import {
  AdminDataTable,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "./admin-data-table";
import { AdminEmptyState } from "./admin-empty-state";
import { AdminSlideOver } from "./admin-slide-over";
import { AdminStatusBadge } from "./admin-status-badge";
import { CompactStockEditor } from "./compact-stock-editor";

const numberFormatter = new Intl.NumberFormat("es-CO");

const columns: readonly AdminDataTableColumn[] = [
  { key: "product", header: "Producto y SKU", sortable: true, hideOnMobile: true },
  { key: "location", header: "Bodega principal", sortable: true },
  { key: "onHand", header: "Físico", align: "right", sortable: true, mono: true },
  { key: "committed", header: "Comprometido", align: "right", sortable: true, mono: true },
  { key: "safety", header: "Colchón", align: "right", sortable: true, mono: true },
  { key: "available", header: "Disponible", align: "right", sortable: true, mono: true },
  { key: "status", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "actions", header: "Gestión", align: "right", hideOnMobile: true },
];

export function InventoryProductList({
  products,
  canWrite,
  hasFilters,
}: {
  readonly products: readonly AdminCatalogProduct[];
  readonly canWrite: boolean;
  readonly hasFilters: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedProduct = useMemo(
    () => (selectedId ? (products.find((item) => item.id === selectedId) ?? null) : null),
    [products, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      products.map((product) => {
        const stock = product.defaultVariantStock;
        const isActive = product.status === "ACTIVE";
        const withoutAvailable = isActive && product.totalAvailableStock === 0;
        const availableLabel =
          product.totalAvailableStock === 1
            ? "1 disponible"
            : `${numberFormatter.format(product.totalAvailableStock)} disponibles`;
        const statusBadgeLabel =
          product.status === "ARCHIVED"
            ? "Archivado"
            : product.status === "DRAFT"
              ? "Borrador"
              : withoutAvailable
                ? "Alerta: sin disponible"
                : availableLabel;
        const statusBadgeTone = !isActive ? "neutral" : withoutAvailable ? "warning" : "success";
        const canAdjust =
          canWrite &&
          Boolean(stock?.locationId) &&
          !product.trackSerial &&
          product.status !== "ARCHIVED";

        return {
          id: product.id,
          testId: `inventory-product-${product.id}`,
          cells: {
            product: (
              <div className="min-w-0">
                <Link
                  href={`/admin/catalogo/${product.id}`}
                  prefetch={false}
                  className="font-semibold break-words text-foreground underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring hover-fine:text-primary hover-fine:underline"
                >
                  {product.name}
                </Link>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {stock ? <span className="font-mono">{stock.sku}</span> : "Sin SKU"} ·{" "}
                  {product.brand} · {product.activeVariantCount}/{product.variantCount} vars.
                  {product.trackSerial ? " · Control por serial/IMEI" : ""}
                </p>
              </div>
            ),
            location: (
              <span className="text-xs text-muted-foreground">
                {stock?.locationName ?? "Sin bodega activa"}
              </span>
            ),
            onHand: stock ? numberFormatter.format(stock.onHand) : "—",
            committed: stock ? numberFormatter.format(stock.committed) : "—",
            safety: stock ? numberFormatter.format(stock.safetyStock) : "—",
            available: (
              <span
                className={`font-semibold ${withoutAvailable ? "text-warning" : "text-foreground"}`}
              >
                {numberFormatter.format(product.totalAvailableStock)}
              </span>
            ),
            status: <AdminStatusBadge label={statusBadgeLabel} tone={statusBadgeTone} dot />,
            actions: (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {canAdjust ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`inventory-adjust-${product.id}`}
                    onClick={() => setSelectedId(product.id)}
                  >
                    <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                    <span>Ajustar stock</span>
                  </Button>
                ) : product.trackSerial ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href="/admin/logistica" prefetch={false}>
                      <span>Seriales</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/catalogo/${product.id}?tab=variantes`} prefetch={false}>
                      <span>Variantes</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </div>
            ),
          },
          sortValues: {
            product: product.name,
            location: stock?.locationName ?? "zzz",
            onHand: stock?.onHand ?? -1,
            committed: stock?.committed ?? -1,
            safety: stock?.safetyStock ?? -1,
            available: product.totalAvailableStock,
            status: statusBadgeLabel,
          },
          mobileTitle: (
            <Link
              href={`/admin/catalogo/${product.id}`}
              prefetch={false}
              className="text-foreground underline-offset-4 hover-fine:text-primary hover-fine:underline"
            >
              {product.name}
            </Link>
          ),
          mobileSubtitle: `${stock?.sku ?? "Sin SKU"} · ${product.brand} · ${product.category}`,
          mobileBadge: <AdminStatusBadge label={statusBadgeLabel} tone={statusBadgeTone} dot />,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href={`/admin/catalogo/${product.id}?tab=variantes`}
                prefetch={false}
                className="text-xs font-medium text-primary underline-offset-4 hover-fine:underline"
              >
                Ver todas las variantes
              </Link>
              {canAdjust ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`inventory-adjust-mobile-${product.id}`}
                  onClick={() => setSelectedId(product.id)}
                >
                  <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                  <span>Ajustar stock</span>
                </Button>
              ) : null}
            </div>
          ),
        };
      }),
    [canWrite, products],
  );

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

  const selectedStock = selectedProduct?.defaultVariantStock ?? null;

  return (
    <>
      <AdminDataTable
        caption="Existencias de inventario por producto y bodega principal"
        ariaLabel="Tabla de inventario por producto"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[960px]"
      />

      <AdminSlideOver
        open={selectedProduct !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Ajuste rápido de existencias"
        title={selectedProduct ? selectedProduct.name : ""}
        subtitle={
          selectedProduct && selectedStock
            ? `${selectedStock.sku} · ${selectedProduct.brand} · ${selectedStock.locationName ?? "Sin bodega"}`
            : undefined
        }
        testId="inventory-stock-drawer"
        closeLabel="Cerrar ajuste de stock"
        footer={
          selectedProduct ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/catalogo/${selectedProduct.id}?tab=variantes`} prefetch={false}>
                  <span>Ver todas las variantes</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedId(null)}>
                Cerrar
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedProduct ? (
          selectedStock ? (
            <CompactStockEditor
              key={`${selectedProduct.id}-${selectedStock.variantId}`}
              productId={selectedProduct.id}
              variantId={selectedStock.variantId}
              sku={selectedStock.sku}
              trackSerial={selectedProduct.trackSerial}
              archived={selectedProduct.status === "ARCHIVED"}
              locationId={selectedStock.locationId}
              locationName={selectedStock.locationName}
              onHand={selectedStock.onHand}
              committed={selectedStock.committed}
              safetyStock={selectedStock.safetyStock}
              canWrite={canWrite}
            />
          ) : (
            <div className="rounded-xl border border-border bg-secondary/45 p-4 text-sm text-muted-foreground">
              No existe una bodega principal o de recogida activa para ajustar la variante
              principal. Revisa las bodegas y los niveles desde la ficha del producto.
            </div>
          )
        ) : null}
      </AdminSlideOver>
    </>
  );
}
