import { describe, expect, it } from "vitest";

import {
  adminNavigation,
  adminRoles,
  hasAdminPermission,
  resolveAdminContextualHelp,
} from "../../packages/core/dist/index.js";

describe("U2 inventory navigation and contextual help", () => {
  it("exposes inventory exactly to roles with catalog read permission", () => {
    for (const role of adminRoles) {
      const canReadCatalog = hasAdminPermission(role, "catalog:read");
      const hrefs = adminNavigation(role).map((item) => item.href);
      expect(hrefs.includes("/admin/inventario")).toBe(canReadCatalog);
      expect(hrefs.includes("/admin/catalogo")).toBe(canReadCatalog);
    }
  });

  it("resolves operational guidance with the catalog permission and step-up requirement", () => {
    const help = resolveAdminContextualHelp("/admin/inventario");
    expect(help.title).toBe("Inventario y alertas de stock");
    expect(help.requiredPermission).toBe("catalog:read");
    expect(help.requiresStepUpMfa).toBe(true);
    expect(help.checklist.length).toBeGreaterThan(1);
  });
});
