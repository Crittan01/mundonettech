import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/lib/action-state", () => ({ initialActionState: { status: "idle", message: "" } }));
vi.mock("@/lib/actions/admin-catalog", () => ({ adjustCatalogVariantStockAction: vi.fn() }));
vi.mock("@/lib/actions/admin-auth", () => ({ stepUpAdminAction: vi.fn() }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import { InventoryProductList } from "../../apps/web/components/admin/ui/inventory-product-list";
import {
  inventoryPageHref,
  parseInventorySearchParams,
} from "../../apps/web/app/admin/(protected)/inventario/inventory-params";
import {
  getAdminNavMetadata,
  groupAdminNavigation,
  resolveAdminBreadcrumb,
} from "../../apps/web/components/admin/admin-nav-groups";
import {
  MAX_STOCK_QUANTITY,
  parseStockAdjustmentDraft,
} from "../../apps/web/components/admin/ui/stock-adjustment";
import {
  adminHelpGuides,
  adminNavigation,
  adminRoles,
  hasAdminPermission,
  resolveAdminContextualHelp,
} from "../../packages/core/dist/index.js";
import type { AdminCatalogProduct } from "../../packages/db/dist/index.js";

function makeProduct(overrides: Partial<AdminCatalogProduct> = {}): AdminCatalogProduct {
  return {
    id: randomUUID(),
    slug: "teclado-inventario",
    name: "Teclado Inventario",
    status: "ACTIVE",
    brand: "Marca real",
    category: "Periféricos",
    taxGroup: "IVA_GENERAL",
    trackSerial: false,
    variantCount: 2,
    activeVariantCount: 2,
    totalAvailableStock: 7,
    defaultVariantStock: {
      variantId: randomUUID(),
      sku: "TEC-INV-001",
      locationId: randomUUID(),
      locationName: "Bodega principal",
      locationType: "LOCAL_MAIN",
      onHand: 12,
      committed: 2,
      safetyStock: 3,
      available: 7,
    },
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("U2 inventory stock draft validation", () => {
  it("accepts canonical integers and preserves committed/safetyStock in the projection", () => {
    expect(parseStockAdjustmentDraft("00012", "03", 2)).toEqual({
      onHand: 12,
      safetyStock: 3,
      available: 7,
    });
    expect(parseStockAdjustmentDraft("2", "0", 2)).toEqual({
      onHand: 2,
      safetyStock: 0,
      available: 0,
    });
    expect(parseStockAdjustmentDraft("5", "10", 2)).toEqual({
      onHand: 5,
      safetyStock: 10,
      available: 0,
    });
    expect(
      parseStockAdjustmentDraft(String(MAX_STOCK_QUANTITY), String(MAX_STOCK_QUANTITY), 0),
    ).toEqual({ onHand: MAX_STOCK_QUANTITY, safetyStock: MAX_STOCK_QUANTITY, available: 0 });
  });

  it.each([
    ["abc", "1", 0],
    ["1.5", "1", 0],
    ["1e2", "1", 0],
    ["-1", "1", 0],
    ["", "1", 0],
    ["1", "1", 2],
    ["1000001", "0", 0],
    ["10", "1000001", 0],
    ["1000005", "0", 1_000_005],
  ])(
    "rejects invalid quantities: onHand=%s safetyStock=%s committed=%s",
    (onHand, safety, committed) => {
      expect(parseStockAdjustmentDraft(onHand, safety, committed)).toBeNull();
    },
  );
});

describe("U2 inventory query and navigation contracts", () => {
  it("sanitizes filters and rejects malformed pagination", () => {
    expect(
      parseInventorySearchParams({ q: "  teclado\u0000  ", status: "ACTIVE", page: "2" }),
    ).toEqual({ q: "teclado", status: "ACTIVE", page: 2 });
    for (const page of ["2abc", "-2", "1.5", ["2"]]) {
      expect(parseInventorySearchParams({ page }).page).toBe(1);
    }
    expect(parseInventorySearchParams({ page: "0" }).page).toBe(1);
    expect(parseInventorySearchParams({ page: "999999999999999999999" }).page).toBe(10_000);
    expect(parseInventorySearchParams({ status: "INVALID" }).status).toBeUndefined();
    expect(inventoryPageHref({ q: "teclado inalámbrico", status: "ACTIVE", page: 1 }, 3)).toBe(
      "/admin/inventario?q=teclado+inal%C3%A1mbrico&status=ACTIVE&page=3",
    );
  });

  it("exposes inventory only with catalog:read and keeps commercial metadata", () => {
    for (const role of adminRoles) {
      const items = adminNavigation(role);
      expect(items.some((item) => item.href === "/admin/inventario")).toBe(
        hasAdminPermission(role, "catalog:read"),
      );
      expect(items.filter((item) => item.href === "/admin/inventario")).toHaveLength(
        hasAdminPermission(role, "catalog:read") ? 1 : 0,
      );
    }

    const items = adminNavigation("STORE_MANAGER").filter((item) =>
      ["/admin/catalogo", "/admin/inventario", "/admin/precios"].includes(item.href),
    );
    expect(items.map((item) => item.href)).toEqual([
      "/admin/catalogo",
      "/admin/inventario",
      "/admin/precios",
    ]);
    expect(getAdminNavMetadata("/admin/inventario").groupId).toBe("comercial");
    expect(groupAdminNavigation(items)[0]?.items).toEqual(items);
    expect(resolveAdminBreadcrumb("/admin/inventario", items)).toEqual({
      groupTitle: "Comercial y catálogo",
      itemLabel: "Inventario",
      itemHref: "/admin/inventario",
      subLabel: null,
    });

    const help = resolveAdminContextualHelp("/admin/inventario");
    expect(help.title).toBe("Inventario y alertas de stock");
    expect(help.requiredPermission).toBe("catalog:read");
    expect(help.requiresStepUpMfa).toBe(true);
    const playbook = adminHelpGuides.find((guide) => guide.id === "playbook-catalogo-stock-wac");
    expect(playbook?.keywords).toContain("inventario");
    expect(playbook?.steps.some((step) => step.includes("/admin/inventario"))).toBe(true);
  });
});

describe("U2 inventory real DTO rendering states", () => {
  it("renders StrictIntegerInput with unit suffixes and current server quantities", () => {
    const product = makeProduct();
    const html = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [product],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(html).toContain("Teclado Inventario");
    expect(html).toContain("7 unidades disponibles en total");
    expect(html).toContain('name="onHand"');
    expect(html).toContain('name="safetyStock"');
    expect(html).toContain('value="12"');
    expect(html).toContain('value="3"');
    expect(html).toContain('type="text"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('pattern="[0-9]*"');
    expect(html).toContain("unidades");
    expect(html).toContain("No puedes bajar de 2 unidades comprometidas");
    expect(html).toContain(`href="/admin/catalogo/${product.id}?tab=variantes"`);

    const singularHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ totalAvailableStock: 1 })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(singularHtml).toContain("1 disponible");
    expect(singularHtml).toContain("1 unidad disponible en total");
    expect(singularHtml).not.toContain("1 disponibles");
  });

  it("keeps read-only, serialized, archived, draft and missing-location states accurate", () => {
    const readOnlyHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct()],
        canWrite: false,
        hasFilters: false,
      }),
    );
    expect(readOnlyHtml).not.toContain("<form");
    expect(readOnlyHtml).toContain("Reservado 2");

    const serializedHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ trackSerial: true })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(serializedHtml).not.toContain("<form");
    expect(serializedHtml).toContain("Control por serial/IMEI");
    expect(serializedHtml).toContain('href="/admin/logistica"');

    const archivedHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ status: "ARCHIVED", totalAvailableStock: 0 })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(archivedHtml).not.toContain("<form");
    expect(archivedHtml).toContain("Producto archivado");
    expect(archivedHtml).toContain("Los productos archivados no admiten ajustes directos");

    const draftHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ status: "DRAFT", totalAvailableStock: 0 })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(draftHtml).toContain("Borrador");
    expect(draftHtml).not.toContain("0 disponibles");

    const missingLocationHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ defaultVariantStock: null })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(missingLocationHtml).not.toContain("<form");
    expect(missingLocationHtml).toContain("No existe una bodega principal o de recogida activa");
  });

  it("renders actionable empty states for filtered and unfiltered inventories", () => {
    const filteredHtml = renderToStaticMarkup(
      createElement(InventoryProductList, { products: [], canWrite: true, hasFilters: true }),
    );
    expect(filteredHtml).toContain("No hay inventario con estos criterios");
    expect(filteredHtml).toContain('href="/admin/inventario"');
    expect(filteredHtml).toContain("Limpiar filtros");

    const emptyHtml = renderToStaticMarkup(
      createElement(InventoryProductList, { products: [], canWrite: true, hasFilters: false }),
    );
    expect(emptyHtml).toContain("No hay productos para inventario");
    expect(emptyHtml).toContain('href="/admin/catalogo"');
  });
});
