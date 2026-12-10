import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/lib/action-state", () => ({ initialActionState: { status: "idle", message: "" } }));
vi.mock("@/lib/actions/admin-catalog", () => ({ adjustCatalogVariantStockAction: vi.fn() }));
vi.mock("@/lib/actions/admin-auth", () => ({ stepUpAdminAction: vi.fn() }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import { CompactStockEditor } from "../../apps/web/components/admin/ui/compact-stock-editor";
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
      ["/admin/catalogo", "/admin/inventario", "/admin/categorias"].includes(item.href),
    );
    expect(items.map((item) => item.href)).toEqual([
      "/admin/catalogo",
      "/admin/inventario",
      "/admin/categorias",
    ]);
    expect(getAdminNavMetadata("/admin/inventario").groupId).toBe("catalogo");
    expect(groupAdminNavigation(items)[0]?.items).toEqual(items);
    expect(resolveAdminBreadcrumb("/admin/inventario", items)).toEqual({
      groupTitle: "Catálogo",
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
  it("renders AdminDataTable inventory rows with drawer trigger and CompactStockEditor StrictIntegerInput", () => {
    const product = makeProduct();
    const listHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [product],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(listHtml).toContain("Teclado Inventario");
    expect(listHtml).toContain("TEC-INV-001");
    expect(listHtml).toContain("7 disponibles");
    expect(listHtml).toContain(`data-testid="inventory-adjust-${product.id}"`);
    expect(listHtml).toContain("Ajustar stock");
    expect(listHtml).toContain(`href="/admin/catalogo/${product.id}"`);

    const stock = product.defaultVariantStock;
    expect(stock).not.toBeNull();
    const editorHtml = renderToStaticMarkup(
      createElement(CompactStockEditor, {
        productId: product.id,
        variantId: stock!.variantId,
        sku: stock!.sku,
        trackSerial: product.trackSerial,
        archived: false,
        locationId: stock!.locationId,
        locationName: stock!.locationName,
        onHand: stock!.onHand,
        committed: stock!.committed,
        safetyStock: stock!.safetyStock,
        canWrite: true,
      }),
    );
    expect(editorHtml).toContain('name="onHand"');
    expect(editorHtml).toContain('name="safetyStock"');
    expect(editorHtml).toContain('value="12"');
    expect(editorHtml).toContain('value="3"');
    expect(editorHtml).toContain('type="text"');
    expect(editorHtml).toContain('inputMode="numeric"');
    expect(editorHtml).toContain('pattern="[0-9]*"');
    expect(editorHtml).toContain("unidades");
    expect(editorHtml).toContain("No puedes bajar de 2 unidades comprometidas");

    const singularHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [makeProduct({ totalAvailableStock: 1 })],
        canWrite: true,
        hasFilters: false,
      }),
    );
    expect(singularHtml).toContain("1 disponible");
    expect(singularHtml).not.toContain("1 disponibles");
  });

  it("keeps read-only, serialized, archived, draft and missing-location states accurate", () => {
    const product = makeProduct();
    const readOnlyHtml = renderToStaticMarkup(
      createElement(InventoryProductList, {
        products: [product],
        canWrite: false,
        hasFilters: false,
      }),
    );
    expect(readOnlyHtml).not.toContain("<form");
    expect(readOnlyHtml).not.toContain("Ajustar stock");
    expect(readOnlyHtml).toContain(`href="/admin/catalogo/${product.id}?tab=variantes"`);

    const readOnlyEditorHtml = renderToStaticMarkup(
      createElement(CompactStockEditor, {
        productId: product.id,
        variantId: product.defaultVariantStock!.variantId,
        sku: product.defaultVariantStock!.sku,
        trackSerial: false,
        archived: false,
        locationId: product.defaultVariantStock!.locationId,
        locationName: product.defaultVariantStock!.locationName,
        onHand: 12,
        committed: 2,
        safetyStock: 3,
        canWrite: false,
      }),
    );
    expect(readOnlyEditorHtml).not.toContain("<form");
    expect(readOnlyEditorHtml).toContain("Reservado 2");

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
    expect(archivedHtml).not.toContain("Ajustar stock");
    expect(archivedHtml).toContain("Archivado");

    const archivedEditorHtml = renderToStaticMarkup(
      createElement(CompactStockEditor, {
        productId: product.id,
        variantId: product.defaultVariantStock!.variantId,
        sku: product.defaultVariantStock!.sku,
        trackSerial: false,
        archived: true,
        locationId: product.defaultVariantStock!.locationId,
        locationName: product.defaultVariantStock!.locationName,
        onHand: 0,
        committed: 0,
        safetyStock: 0,
        canWrite: true,
      }),
    );
    expect(archivedEditorHtml).not.toContain("<form");
    expect(archivedEditorHtml).toContain("Producto archivado");
    expect(archivedEditorHtml).toContain("Los productos archivados no admiten ajustes directos");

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
    expect(missingLocationHtml).not.toContain("Ajustar stock");
    expect(missingLocationHtml).toContain("Sin bodega activa");

    const missingLocationEditorHtml = renderToStaticMarkup(
      createElement(CompactStockEditor, {
        productId: product.id,
        variantId: product.defaultVariantStock!.variantId,
        sku: product.defaultVariantStock!.sku,
        trackSerial: false,
        archived: false,
        locationId: null,
        locationName: null,
        onHand: 0,
        committed: 0,
        safetyStock: 0,
        canWrite: true,
      }),
    );
    expect(missingLocationEditorHtml).not.toContain("<form");
    expect(missingLocationEditorHtml).toContain("Sin bodega activa");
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
