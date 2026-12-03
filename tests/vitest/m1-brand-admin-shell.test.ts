import { describe, expect, it } from "vitest";

import {
  getAdminNavMetadata,
  groupAdminNavigation,
  isAdminNavItemActive,
  normalizeAdminSearch,
  resolveActiveAdminNavGroupId,
  resolveAdminBreadcrumb,
  splitAdminNavigation,
} from "../../apps/web/components/admin/admin-nav-groups.js";
import { buildDashboardInsights } from "../../apps/web/lib/admin-dashboard-insights.js";
import { adminNavigation, adminRoles } from "../../packages/core/dist/index.js";
import { findLanguageViolations } from "../../scripts/check-language.mjs";

describe("M1 — Admin grouped sidebar, breadcrumb, RBAC filtering and search normalization", () => {
  it("groups every adminNavigation route without losing items or leaking unauthorized routes across roles", () => {
    for (const role of adminRoles) {
      const items = adminNavigation(role);
      const groups = groupAdminNavigation(items);
      const groupedHrefs = groups.flatMap((group) => group.items.map((item) => item.href));

      expect(groupedHrefs.length, `total grouped items for ${role}`).toBe(items.length);
      expect(new Set(groupedHrefs), `exact RBAC href parity for ${role}`).toEqual(
        new Set(items.map((item) => item.href)),
      );
      expect(
        groups.every((group) => group.items.length > 0),
        `no empty groups for ${role}`,
      ).toBe(true);

      for (const group of groups) {
        expect(findLanguageViolations("admin-nav-groups.ts", group.title)).toEqual([]);
        for (const item of group.items) {
          const meta = getAdminNavMetadata(item.href);
          expect(meta.description.length).toBeGreaterThan(10);
          expect(findLanguageViolations("admin-nav-groups.ts", meta.description)).toEqual([]);
        }
      }
    }

    const cmsGroups = groupAdminNavigation(adminNavigation("CMS_EDITOR"));
    expect(cmsGroups.map((group) => group.id)).not.toContain("marketing");
    expect(cmsGroups.map((group) => group.id)).not.toContain("finanzas");
    expect(cmsGroups.find((group) => group.id === "catalogo")?.items.map((i) => i.href)).toEqual([
      "/admin/catalogo",
      "/admin/inventario",
      "/admin/categorias",
    ]);
    expect(cmsGroups.map((group) => group.id)).toContain("contenido");

    const fulfillmentGroups = groupAdminNavigation(adminNavigation("FULFILLMENT")).map(
      (group) => group.id,
    );
    expect(fulfillmentGroups).not.toContain("catalogo");
    expect(fulfillmentGroups).not.toContain("finanzas");
    expect(fulfillmentGroups).not.toContain("marketing");
    expect(fulfillmentGroups).toContain("logistica");
    expect(fulfillmentGroups).toContain("servicio");

    const supportHrefs = groupAdminNavigation(adminNavigation("CUSTOMER_SUPPORT")).flatMap((g) =>
      g.items.map((item) => item.href),
    );
    expect(supportHrefs).not.toContain("/admin/usuarios");
    expect(supportHrefs).not.toContain("/admin/integraciones");
  });

  it("matches longest active route and resolves breadcrumbs accurately for nested routes", () => {
    const items = adminNavigation("SUPERADMIN");
    const allHrefs = items.map((item) => item.href);

    expect(isAdminNavItemActive("/admin", "/admin", allHrefs)).toBe(true);
    expect(isAdminNavItemActive("/admin/", "/admin", allHrefs)).toBe(true);
    expect(isAdminNavItemActive("/admin/pedidos/", "/admin/pedidos", allHrefs)).toBe(true);
    expect(isAdminNavItemActive("/admin/hoy", "/admin", allHrefs)).toBe(false);
    expect(isAdminNavItemActive("/admin/medios", "/admin/paginas", allHrefs)).toBe(false);
    expect(isAdminNavItemActive("/admin/medios", "/admin/medios", allHrefs)).toBe(true);
    expect(isAdminNavItemActive("/admin/paginas/123", "/admin/paginas", allHrefs)).toBe(true);

    expect(resolveAdminBreadcrumb(null, items)).toEqual({
      groupTitle: null,
      itemLabel: "Dashboard",
      itemHref: "/admin",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin", items)).toEqual({
      groupTitle: null,
      itemLabel: "Dashboard",
      itemHref: "/admin",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin/", items)).toEqual({
      groupTitle: null,
      itemLabel: "Dashboard",
      itemHref: "/admin",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin/hoy", items)).toEqual({
      groupTitle: null,
      itemLabel: "Bandeja de hoy",
      itemHref: "/admin/hoy",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin/notificaciones", items)).toEqual({
      groupTitle: null,
      itemLabel: "Notificaciones",
      itemHref: "/admin/notificaciones",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin/catalogo/nuevo", items)).toEqual({
      groupTitle: "Catálogo",
      itemLabel: "Productos",
      itemHref: "/admin/catalogo",
      subLabel: "Nuevo registro",
    });
    expect(resolveAdminBreadcrumb("/admin/categorias", items)).toEqual({
      groupTitle: "Catálogo",
      itemLabel: "Categorías y marcas",
      itemHref: "/admin/categorias",
      subLabel: null,
    });
    expect(resolveAdminBreadcrumb("/admin/pedidos/12345/", items)).toEqual({
      groupTitle: "Ventas",
      itemLabel: "Pedidos",
      itemHref: "/admin/pedidos",
      subLabel: "Detalle",
    });
    expect(resolveAdminBreadcrumb("/admin/cupones/abc", items)).toEqual({
      groupTitle: "Promociones",
      itemLabel: "Cupones",
      itemHref: "/admin/cupones",
      subLabel: "Detalle",
    });
    expect(resolveAdminBreadcrumb("/admin/mayorista/nuevo", items)).toEqual({
      groupTitle: "Promociones",
      itemLabel: "Escalas mayoristas",
      itemHref: "/admin/mayorista",
      subLabel: "Nuevo registro",
    });
    expect(resolveAdminBreadcrumb("/admin/paquetes/abc", items)).toEqual({
      groupTitle: "Promociones",
      itemLabel: "Paquetes y bundles",
      itemHref: "/admin/paquetes",
      subLabel: "Detalle",
    });
    expect(resolveAdminBreadcrumb("/admin/paginas/abc", items)).toEqual({
      groupTitle: "Contenido",
      itemLabel: "Páginas CMS",
      itemHref: "/admin/paginas",
      subLabel: "Detalle",
    });
    expect(resolveAdminBreadcrumb("/admin/ruta-no-autorizada", items)).toEqual({
      groupTitle: "Administración",
      itemLabel: "Sección",
      itemHref: null,
      subLabel: null,
    });

    const groupedWithUnknown = groupAdminNavigation([
      ...items,
      { href: "/admin/modulo-experimental", label: "Experimental" },
    ]);
    expect(groupedWithUnknown.at(-1)).toEqual({
      id: "otros",
      title: "Otros módulos",
      items: [{ href: "/admin/modulo-experimental", label: "Experimental" }],
    });
  });

  it("normalizes accents and case for Cmd+K quick palette queries", () => {
    expect(normalizeAdminSearch("  Facturación DIAN  ")).toBe("facturacion dian");
    expect(normalizeAdminSearch("Logística & Envíos")).toBe("logistica & envios");
    expect(normalizeAdminSearch("Reseñas")).toBe("resenas");
  });

  it("pins Dashboard, Bandeja de hoy and Notificaciones above the 9 collapsible accordion groups", () => {
    for (const role of adminRoles) {
      const items = adminNavigation(role);
      const { pinned, groups } = splitAdminNavigation(items);

      expect(pinned.map((item) => item.href)).toEqual([
        "/admin",
        "/admin/hoy",
        "/admin/notificaciones",
      ]);
      expect(pinned.map((item) => item.label)).toEqual([
        "Dashboard",
        "Bandeja de hoy",
        "Notificaciones",
      ]);
      expect(groups.some((group) => group.id === "operacion" || group.id === "principal")).toBe(
        false,
      );
      for (const group of groups) {
        expect(findLanguageViolations("admin-nav-groups.ts", group.title)).toEqual([]);
        for (const item of group.items) {
          expect(findLanguageViolations("admin-nav-groups.ts", item.label)).toEqual([]);
          const meta = getAdminNavMetadata(item.href);
          expect(meta.description.length).toBeGreaterThan(10);
          expect(findLanguageViolations("admin-nav-groups.ts", meta.description)).toEqual([]);
        }
      }
    }

    const superItems = adminNavigation("SUPERADMIN");
    const superSplit = splitAdminNavigation(superItems);
    expect(superSplit.groups.map((group) => group.id)).toEqual([
      "ventas",
      "servicio",
      "catalogo",
      "promociones",
      "marketing",
      "logistica",
      "finanzas",
      "contenido",
      "sistema",
    ]);
    expect(superSplit.groups.find((g) => g.id === "servicio")?.items.map((i) => i.label)).toEqual([
      "Soporte y PQR",
      "Retractos y cambios",
      "Garantías por serial",
      "Reseñas",
    ]);
    expect(
      superSplit.groups.find((g) => g.id === "promociones")?.items.map((i) => i.label),
    ).toEqual(["Cupones", "Escalas mayoristas", "Paquetes y bundles", "Fidelización"]);
    expect(
      superSplit.groups.find((g) => g.id === "marketing")?.items.map((i) => i.label),
    ).toContain("Carritos abandonados");

    const allSuperHrefs = superItems.map((i) => i.href);
    expect(allSuperHrefs.every((href) => !href.includes("?"))).toBe(true);
    expect(isAdminNavItemActive("/admin/cupones", "/admin/cupones", allSuperHrefs)).toBe(true);
    expect(isAdminNavItemActive("/admin/cupones/nuevo", "/admin/cupones", allSuperHrefs)).toBe(
      true,
    );
    expect(isAdminNavItemActive("/admin/cupones", "/admin/paquetes", allSuperHrefs)).toBe(false);
    expect(
      isAdminNavItemActive(
        "/admin/carritos-abandonados",
        "/admin/carritos-abandonados",
        allSuperHrefs,
      ),
    ).toBe(true);
    expect(
      isAdminNavItemActive("/admin/carritos-abandonados", "/admin/fidelizacion", allSuperHrefs),
    ).toBe(false);

    expect(resolveActiveAdminNavGroupId("/admin", superItems)).toBeNull();
    expect(resolveActiveAdminNavGroupId("/admin/hoy", superItems)).toBeNull();
    expect(resolveActiveAdminNavGroupId("/admin/notificaciones", superItems)).toBeNull();
    expect(resolveActiveAdminNavGroupId("/admin/catalogo", superItems)).toBe("catalogo");
    expect(resolveActiveAdminNavGroupId("/admin/categorias", superItems)).toBe("catalogo");
    expect(resolveActiveAdminNavGroupId("/admin/pedidos/123", superItems)).toBe("ventas");
    expect(resolveActiveAdminNavGroupId("/admin/crm", superItems)).toBe("ventas");
    expect(resolveActiveAdminNavGroupId("/admin/retractos", superItems)).toBe("servicio");
    expect(resolveActiveAdminNavGroupId("/admin/soporte", superItems)).toBe("servicio");
    expect(resolveActiveAdminNavGroupId("/admin/garantias", superItems)).toBe("servicio");
    expect(resolveActiveAdminNavGroupId("/admin/resenas", superItems)).toBe("servicio");
    expect(resolveActiveAdminNavGroupId("/admin/cupones", superItems)).toBe("promociones");
    expect(resolveActiveAdminNavGroupId("/admin/mayorista/nuevo", superItems)).toBe("promociones");
    expect(resolveActiveAdminNavGroupId("/admin/paquetes/123", superItems)).toBe("promociones");
    expect(resolveActiveAdminNavGroupId("/admin/fidelizacion", superItems)).toBe("promociones");
    expect(resolveActiveAdminNavGroupId("/admin/carritos-abandonados", superItems)).toBe(
      "marketing",
    );
    expect(resolveActiveAdminNavGroupId("/admin/logistica", superItems)).toBe("logistica");
    expect(resolveActiveAdminNavGroupId("/admin/finanzas", superItems)).toBe("finanzas");
    expect(resolveActiveAdminNavGroupId("/admin/paginas", superItems)).toBe("contenido");
    expect(resolveActiveAdminNavGroupId("/admin/medios", superItems)).toBe("contenido");
    expect(resolveActiveAdminNavGroupId("/admin/redirecciones", superItems)).toBe("contenido");
    expect(resolveActiveAdminNavGroupId("/admin/ayuda", superItems)).toBe("sistema");
  });

  it("builds prioritized RBAC-scoped dashboard insights with BigInt COP accuracy", () => {
    const emptyFunnel = {
      days: [],
      totals: {
        pageViews: "0",
        productViews: "0",
        cartAdditions: "0",
        checkoutStarts: "0",
        ordersConfirmed: "0",
        ordersPaid: "0",
      },
      productToCartBps: null,
      checkoutToOrderBps: null,
      orderToPaidBps: null,
      unreadNotifications: 0,
    };
    const calmOperations = {
      permissions: { orders: false, payments: false, finance: false, audit: false },
      pendingOrders: [],
      lateShipments: [],
      pendingPayments: [],
      pendingRefunds: [],
      failedOutbox: 0,
      notifications: [],
      totals: {
        pendingOrders: 0,
        lateShipments: 0,
        pendingPayments: 0,
        pendingRefunds: 0,
        notifications: 0,
        unreadNotifications: 0,
      },
      notificationsPagination: { page: 1, pageSize: 1, total: 0, totalPages: 1 },
    };

    const calmInsights = buildDashboardInsights({
      days: 30,
      funnel: emptyFunnel,
      operations: calmOperations,
    });
    expect(calmInsights).toHaveLength(1);
    expect(calmInsights[0]?.id).toBe("all-clear");
    expect(calmInsights[0]?.tone).toBe("success");

    const criticalInsights = buildDashboardInsights({
      days: 30,
      funnel: {
        ...emptyFunnel,
        totals: {
          ...emptyFunnel.totals,
          productViews: "120",
          cartAdditions: "20",
          ordersConfirmed: "10",
          ordersPaid: "4",
        },
        productToCartBps: 1666,
        orderToPaidBps: 4000,
      },
      operations: {
        ...calmOperations,
        permissions: { orders: true, payments: true, finance: true, audit: true },
        failedOutbox: 2,
        totals: {
          ...calmOperations.totals,
          pendingOrders: 5,
          lateShipments: 3,
          pendingPayments: 2,
          pendingRefunds: 1,
          unreadNotifications: 4,
        },
      },
      financeSummary: {
        orderCount: 4,
        capturedCents: "250000000",
        voidedCents: "0",
        grossCapturedCents: "250000000",
        refundedCents: "0",
        netRevenueCents: "250000000",
        wacCostCents: "225000000",
        marginCents: "25000000",
        marginBps: 1000,
      },
      fiscalWatch: {
        id: "fw-1",
        fiscalYear: 2026,
        snapshotDate: "2026-12-02",
        uvtYear: 2026,
        uvtValueCents: "5237400",
        thresholdUvt: 3500,
        thresholdCents: "18330900000",
        grossCapturedCents: "15500000000",
        refundedCents: "0",
        netRevenueCents: "15500000000",
        refundExcessCents: "0",
        remainingCents: "2830900000",
        status: "APPROACHING_LIMIT",
        thresholdReachedAt: null,
      },
      canReadCatalog: true,
      canReadOrders: true,
      canReadPayments: true,
      canReadFinance: true,
    });

    expect(criticalInsights).toHaveLength(4);
    expect(criticalInsights.map((item) => item.id)).toEqual([
      "failed-outbox",
      "late-shipments",
      "fiscal-threshold-approaching",
      "pending-orders",
    ]);
    for (const insight of criticalInsights) {
      expect(findLanguageViolations("admin-dashboard-insights.ts", insight.title)).toEqual([]);
      expect(findLanguageViolations("admin-dashboard-insights.ts", insight.summary)).toEqual([]);
    }
  });
});
