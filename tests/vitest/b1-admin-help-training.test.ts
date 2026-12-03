import { describe, expect, it } from "vitest";

import {
  adminKeyboardShortcuts,
  adminModuleGuides,
  adminNavigation,
  adminQuickRules,
  adminRoleOnboardings,
  adminRolePlaybooks,
  adminRoles,
  buildInteractiveSteps,
  canRoleWriteModule,
  getConsolidatedGlossaryForRole,
  getHelpGuideMaxStepForRole,
  getHelpGuideVersion,
  getModuleGuideById,
  getModuleGuideByPathname,
  getModuleGuidesForRole,
  getModuleProceduresForRole,
  getOnboardingForRole,
  getPlaybookById,
  getPlaybooksForRole,
  getQuickRulesForRole,
  getRoleDetailMatrix,
  isValidHelpGuideId,
} from "../../packages/core/dist/index.js";
import { findLanguageViolations } from "../../scripts/check-language.mjs";

describe("Bloque B: 8-role RBAC Help & Training Engine", () => {
  it("maps 1:1 every canonical route in adminNavigation('SUPERADMIN') (39/39) with unique ids and routes", () => {
    const navItems = adminNavigation("SUPERADMIN");
    expect(navItems.length).toBeGreaterThanOrEqual(39);
    expect(adminModuleGuides).toHaveLength(navItems.length);

    const idSet = new Set<string>();
    const routeSet = new Set<string>();
    for (const guide of adminModuleGuides) {
      expect(idSet.has(guide.id)).toBe(false);
      expect(routeSet.has(guide.route)).toBe(false);
      idSet.add(guide.id);
      routeSet.add(guide.route);
      expect(guide.summary.length).toBeGreaterThan(15);
      expect(guide.purpose.length).toBeGreaterThan(25);
      expect(guide.whenToUse.length).toBeGreaterThan(0);
      expect(guide.checklist.length).toBeGreaterThan(0);
      expect(guide.dontTouch.length).toBeGreaterThan(0);
      expect(guide.procedures.length).toBeGreaterThan(0);
      expect(isValidHelpGuideId(guide.id)).toBe(true);
      expect(getHelpGuideVersion(guide.id)).toBeGreaterThanOrEqual(1);
    }

    for (const navItem of navItems) {
      expect(routeSet.has(navItem.href)).toBe(true);
      const byPath = getModuleGuideByPathname(navItem.href, "SUPERADMIN");
      expect(byPath?.route).toBe(navItem.href);
    }
  });

  it("provides a complete Day 1 onboarding and authorized routine blocks for all 8 roles", () => {
    const onboardingIds = new Set<string>();
    for (const role of adminRoles) {
      const onboarding = getOnboardingForRole(role);
      expect(onboarding.role).toBe(role);
      expect(onboardingIds.has(onboarding.id)).toBe(false);
      onboardingIds.add(onboarding.id);
      expect(onboarding.mission.length).toBeGreaterThan(20);
      expect(onboarding.steps.length).toBeGreaterThanOrEqual(3);
      expect(onboarding.routineBlocks.length).toBeGreaterThanOrEqual(3);
      expect(onboarding.dontTouch.length).toBeGreaterThan(0);
      expect(onboarding.escalateWhen.length).toBeGreaterThan(0);
      expect(isValidHelpGuideId(onboarding.id)).toBe(true);

      const allowedRoutes = new Set<string>(adminNavigation(role).map((item) => item.href));
      for (const block of onboarding.routineBlocks) {
        for (const item of block.items) {
          expect(allowedRoutes.has(item.route)).toBe(true);
        }
      }
      for (const step of onboarding.steps) {
        if (step.href) {
          const basePath = step.href.split("?")[0] ?? step.href;
          expect(allowedRoutes.has(basePath)).toBe(true);
        }
      }
    }
  });

  it("strictly enforces RBAC boundaries on module guides, playbooks, procedures and step bounds", () => {
    for (const role of adminRoles) {
      const allowedRoutes = new Set<string>(adminNavigation(role).map((item) => item.href));
      const guides = getModuleGuidesForRole(role);
      expect(guides.length).toBe(allowedRoutes.size);
      for (const guide of guides) {
        expect(allowedRoutes.has(guide.route)).toBe(true);
      }

      const playbooks = getPlaybooksForRole(role);
      expect(playbooks.length).toBeGreaterThan(0);
      for (const pb of playbooks) {
        expect(pb.roles).toContain(role);
        expect(getPlaybookById(pb.id, role)?.id).toBe(pb.id);
      }

      expect(getQuickRulesForRole(role).length).toBeGreaterThan(0);
      expect(getConsolidatedGlossaryForRole(role).length).toBeGreaterThan(0);
    }

    // Negative RBAC assertions: CMS_EDITOR cannot access users, finance, audit or config guides
    expect(getModuleGuideById("mod-usuarios", "CMS_EDITOR")).toBeNull();
    expect(getModuleGuideById("mod-finanzas", "CMS_EDITOR")).toBeNull();
    expect(getModuleGuideById("mod-auditoria", "CMS_EDITOR")).toBeNull();
    expect(getModuleGuideById("mod-configuracion", "CMS_EDITOR")).toBeNull();
    expect(getModuleGuideById("mod-seguridad", "CMS_EDITOR")).not.toBeNull();
    expect(getHelpGuideMaxStepForRole("mod-usuarios", "CMS_EDITOR")).toBeNull();
    expect(
      getHelpGuideMaxStepForRole("flujo-finanzas-uvt-y-facturacion-dian", "CMS_EDITOR"),
    ).toBeNull();

    // Positive + read-only distinction: CUSTOMER_SUPPORT writes soporte, reads pagos, never touches usuarios
    const supportSoporte = getModuleGuideById("mod-soporte", "CUSTOMER_SUPPORT");
    const supportPagos = getModuleGuideById("mod-pagos", "CUSTOMER_SUPPORT");
    expect(supportSoporte).not.toBeNull();
    expect(supportPagos).not.toBeNull();
    expect(canRoleWriteModule(supportSoporte!, "CUSTOMER_SUPPORT")).toBe(true);
    expect(canRoleWriteModule(supportPagos!, "CUSTOMER_SUPPORT")).toBe(false);
    expect(getModuleGuideById("mod-usuarios", "CUSTOMER_SUPPORT")).toBeNull();

    // mod-pedidos write procedures match payments:write (FINANCE_ANALYST yes, FULFILLMENT read-only)
    const financePedidos = getModuleGuideById("mod-pedidos", "FINANCE_ANALYST");
    const fulfillmentPedidos = getModuleGuideById("mod-pedidos", "FULFILLMENT");
    expect(financePedidos).not.toBeNull();
    expect(fulfillmentPedidos).not.toBeNull();
    expect(canRoleWriteModule(financePedidos!, "FINANCE_ANALYST")).toBe(true);
    expect(canRoleWriteModule(fulfillmentPedidos!, "FULFILLMENT")).toBe(false);

    // mod-finanzas surfaces Step-up MFA badge even with writePermission === null (CSV export gate)
    const financeMod = getModuleGuideById("mod-finanzas", "FINANCE_ANALYST");
    expect(financeMod).not.toBeNull();
    expect(buildInteractiveSteps(financeMod!, "FINANCE_ANALYST")[0]?.gateBadge).toContain("MFA");

    // Read-only role falls back to safe read procedure without write-only procedures
    const readOnlyProcs = getModuleProceduresForRole(supportPagos!, "CUSTOMER_SUPPORT");
    expect(readOnlyProcs.length).toBeGreaterThan(0);
    expect(readOnlyProcs.every((proc) => !proc.requiresWrite)).toBe(true);

    // Interactive steps match getHelpGuideMaxStepForRole (0-based max index) for onboarding, playbook, and module
    const supportOnboarding = getOnboardingForRole("CUSTOMER_SUPPORT");
    expect(getHelpGuideMaxStepForRole(supportOnboarding.id, "CUSTOMER_SUPPORT")).toBe(
      buildInteractiveSteps(supportOnboarding, "CUSTOMER_SUPPORT").length - 1,
    );
    expect(getHelpGuideMaxStepForRole("mod-soporte", "CUSTOMER_SUPPORT")).toBe(
      buildInteractiveSteps(supportSoporte!, "CUSTOMER_SUPPORT").length - 1,
    );

    const firstPlaybook = getPlaybooksForRole("FULFILLMENT")[0];
    expect(firstPlaybook).toBeDefined();
    expect(getHelpGuideMaxStepForRole(firstPlaybook!.id, "FULFILLMENT")).toBe(
      buildInteractiveSteps(firstPlaybook!, "FULFILLMENT").length - 1,
    );

    // Role detail matrix has all 8 roles
    const matrix = getRoleDetailMatrix();
    expect(matrix).toHaveLength(adminRoles.length);
    expect(adminKeyboardShortcuts.length).toBeGreaterThanOrEqual(4);
    expect(adminRolePlaybooks).toHaveLength(10);
  });

  it("enforces strict es-CO tuteo (zero language violations) across all help & training content", () => {
    const serialized = JSON.stringify({
      modules: adminModuleGuides,
      playbooks: adminRolePlaybooks,
      onboardings: adminRoleOnboardings,
      rules: adminQuickRules,
      shortcuts: adminKeyboardShortcuts,
      matrix: getRoleDetailMatrix(),
    });
    const violations = findLanguageViolations("packages/core/src/admin-help", serialized);
    expect(violations).toEqual([]);
  });
});
