import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/admin/ui/admin-status-badge", () => ({
  AdminStatusBadge: () => null,
}));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/ui/button", () => ({ Button: () => null }));
vi.mock("@/components/ui/input", () => ({ Input: () => null }));
vi.mock("@/components/ui/label", () => ({ Label: () => null }));
vi.mock("@/lib/action-state", () => ({ initialActionState: { status: "idle", message: "" } }));
vi.mock("@/lib/actions/admin-catalog", () => ({ adjustCatalogVariantStockAction: vi.fn() }));
vi.mock("@/lib/actions/admin-auth", () => ({ stepUpAdminAction: vi.fn() }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import * as core from "../../packages/core/dist/index.js";
import * as media from "../../packages/media/dist/index.js";
import {
  resolveAdminStatusTone,
  resolveProductStorefrontVisibility,
  sortAdminTableRows,
  type AdminDataTableRow,
} from "../../apps/web/components/admin/ui";
import {
  ADMIN_MFA_REAUTH_EVENT,
  requestAdminMfaReauth,
} from "../../apps/web/lib/admin-mfa-reauth-event";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader";

const root = path.resolve(process.cwd());

function walkAdminPages(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkAdminPages(fullPath);
      return entry.isFile() && entry.name === "page.tsx" ? [fullPath] : [];
    })
    .sort();
}

function walkFiles(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkFiles(fullPath);
      return entry.isFile() ? [fullPath] : [];
    })
    .sort();
}

describe("P5 admin design system primitives & structural coverage", () => {
  it("maps operational statuses to deterministic semantic tones", () => {
    expect(resolveAdminStatusTone("ACTIVE")).toBe("success");
    expect(resolveAdminStatusTone("paid")).toBe("success");
    expect(resolveAdminStatusTone("ACCEPTED")).toBe("success");
    expect(resolveAdminStatusTone("WITHIN_LIMIT")).toBe("success");
    expect(resolveAdminStatusTone("FULFILLED")).toBe("success");
    expect(resolveAdminStatusTone("PENDING")).toBe("warning");
    expect(resolveAdminStatusTone("PENDING_COLLECTION")).toBe("warning");
    expect(resolveAdminStatusTone("UNFULFILLED")).toBe("warning");
    expect(resolveAdminStatusTone("RECONCILE_REQUIRED")).toBe("warning");
    expect(resolveAdminStatusTone("FAILED")).toBe("destructive");
    expect(resolveAdminStatusTone("CANCELLED")).toBe("destructive");
    expect(resolveAdminStatusTone("SHIPPED")).toBe("info");
    expect(resolveAdminStatusTone("TRANSMITTING")).toBe("info");
    expect(resolveAdminStatusTone("AWAITING_RETURN")).toBe("info");
    expect(resolveAdminStatusTone("SOLD")).toBe("info");
    expect(resolveAdminStatusTone("UNKNOWN_STATE")).toBe("neutral");
  });

  it("resolves storefront visibility chips from product status, variants and available stock", () => {
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 2,
        availableStock: 5,
      }),
    ).toBe("LIVE");
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 1,
        availableStock: 0,
      }),
    ).toBe("OUT_OF_STOCK");
    expect(
      resolveProductStorefrontVisibility({
        status: "ACTIVE",
        activeVariantCount: 0,
        availableStock: 10,
      }),
    ).toBe("INACTIVE");
    expect(
      resolveProductStorefrontVisibility({
        status: "DRAFT",
        activeVariantCount: 1,
        availableStock: 10,
      }),
    ).toBe("DRAFT");
    expect(
      resolveProductStorefrontVisibility({
        status: "ARCHIVED",
        activeVariantCount: 0,
        availableStock: 0,
      }),
    ).toBe("ARCHIVED");
  });

  it("sorts AdminDataTable rows numerically and in es-CO locale preserving stability", () => {
    const rows: readonly AdminDataTableRow[] = [
      {
        id: "r1",
        mobileTitle: "Árbol",
        cells: { name: "Árbol", amount: "$20.000" },
        sortValues: { name: "Árbol", amount: 2_000_000 },
      },
      {
        id: "r2",
        mobileTitle: "Beta",
        cells: { name: "Beta", amount: "$5.000" },
        sortValues: { name: "Beta", amount: 500_000 },
      },
      {
        id: "r3",
        mobileTitle: "Alpha",
        cells: { name: "Alpha", amount: "$100.000" },
        sortValues: { name: "Alpha", amount: 10_000_000 },
      },
    ];

    expect(sortAdminTableRows(rows, null).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(sortAdminTableRows(rows, { key: "amount", direction: "asc" }).map((r) => r.id)).toEqual([
      "r2",
      "r1",
      "r3",
    ]);
    expect(sortAdminTableRows(rows, { key: "amount", direction: "desc" }).map((r) => r.id)).toEqual(
      ["r3", "r1", "r2"],
    );
    expect(sortAdminTableRows(rows, { key: "name", direction: "asc" }).map((r) => r.id)).toEqual([
      "r3",
      "r1",
      "r2",
    ]);
  });

  it("handles requestAdminMfaReauth safely in node and dispatches event in browser-like window", () => {
    expect(() => requestAdminMfaReauth()).not.toThrow();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    vi.stubGlobal(
      "CustomEvent",
      class MockCustomEvent {
        constructor(readonly type: string) {}
      },
    );
    try {
      requestAdminMfaReauth();
      expect(dispatchEvent).toHaveBeenCalledTimes(1);
      expect(dispatchEvent.mock.calls[0]?.[0]?.type).toBe(ADMIN_MFA_REAUTH_EVENT);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ensures 100 % of protected /admin routes import @/components/admin/ui and contain zero raw <table>", () => {
    const pages = walkAdminPages(path.join(root, "apps/web/app/admin/(protected)"));
    expect(pages.length).toBe(43);
    for (const file of pages) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(root, file);
      expect(content, `${rel} must import @/components/admin/ui`).toContain(
        "@/components/admin/ui",
      );
      expect(content, `${rel} must not contain raw <table>`).not.toMatch(/<table\b/i);
    }

    const uiFiles = walkFiles(path.join(root, "apps/web/components/admin/ui"));
    expect(uiFiles.length).toBeGreaterThanOrEqual(12);
    const forbiddenColorPattern =
      /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)\b|\b(?:bg|text)-(?:white|black)\b|#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(/;
    for (const file of uiFiles) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(root, file);
      expect(content, `${rel} must use semantic CSS tokens only`).not.toMatch(
        forbiddenColorPattern,
      );
    }

    const formMessageSource = readFileSync(
      path.join(root, "apps/web/components/auth/form-message.tsx"),
      "utf8",
    );
    expect(formMessageSource).toContain("@/lib/admin-mfa-reauth-event");
    expect(formMessageSource).not.toContain("@/components/admin/ui/admin-mfa-reauth");
  });
});

describe("P5 adjustCatalogVariantStockAction security, validation and cache invalidation", () => {
  const actorId = randomUUID();
  const productId = randomUUID();
  const variantId = randomUUID();
  const locationId = randomUUID();
  const ipHash = createHash("sha256").update("p5-stock-ip").digest();
  const userAgentHash = createHash("sha256").update("p5-stock-ua").digest();
  const previous: ActionState = { status: "idle", message: "" };

  class AdminAuthorizationError extends Error {
    constructor(readonly code: string) {
      super(code);
      this.name = "AdminAuthorizationError";
    }
  }
  class CatalogConflictError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
      this.name = "CatalogConflictError";
    }
  }
  class CatalogNotFoundError extends Error {}
  class CatalogQueryError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
      this.name = "CatalogQueryError";
    }
  }

  function makeForm(entries: Record<string, string>) {
    const data = new FormData();
    for (const [k, v] of Object.entries(entries)) data.append(k, v);
    return data;
  }

  function loadCatalogActions(overrides: {
    getAdminSession?: ReturnType<typeof vi.fn>;
    adjustVariantStock?: ReturnType<typeof vi.fn>;
  }) {
    const getAdminSession =
      overrides.getAdminSession ??
      vi.fn(async () => ({ profile: { id: actorId, role: "STORE_MANAGER" } }));
    const adjustVariantStock =
      overrides.adjustVariantStock ??
      vi.fn(async () => ({
        productId,
        slug: "laptop-pro",
        variantId,
        locationId,
        onHand: 12,
        committed: 2,
        safetyStock: 1,
        available: 9,
      }));
    const updateTag = vi.fn();
    const revalidatePath = vi.fn();

    class CatalogServiceMock {
      adjustVariantStock = adjustVariantStock;
    }

    const actions = loadActionModule<
      Record<string, (prev: ActionState, formData: FormData) => Promise<ActionState>>
    >("admin-catalog", {
      "@mundonettech/core": core,
      "@mundonettech/media": media,
      "@mundonettech/db": {
        AdminActorAuthorizationError: class AdminActorAuthorizationError extends Error {},
        CatalogConflictError,
        CatalogNotFoundError,
        CatalogQueryError,
        CatalogService: CatalogServiceMock,
      },
      "@/lib/action-state": {
        actionError,
        actionSuccess,
        closedFormObject,
        formSnapshot,
        formString,
      },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/security/admin-auth": { AdminAuthorizationError, getAdminSession },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => ({ ipHash, userAgentHash })),
      },
      "next/cache": { revalidatePath, updateTag },
      "next/navigation": { redirect: vi.fn() },
    });

    return { actions, getAdminSession, adjustVariantStock, updateTag, revalidatePath };
  }

  it("rejects stale MFA with mfaStale: true and unauthorized actors before touching DB", async () => {
    const stale = loadCatalogActions({
      getAdminSession: vi.fn().mockRejectedValue(new AdminAuthorizationError("MFA_STALE")),
    });
    const staleState = await stale.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "10",
        safetyStock: "2",
        note: "Conteo",
      }),
    );
    expect(staleState.status).toBe("error");
    expect(staleState.mfaStale).toBe(true);
    expect(staleState.values?.onHand).toBe("10");
    expect(stale.adjustVariantStock).not.toHaveBeenCalled();

    const forbidden = loadCatalogActions({
      getAdminSession: vi.fn().mockRejectedValue(new AdminAuthorizationError("FORBIDDEN")),
    });
    const forbiddenState = await forbidden.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "10",
        safetyStock: "2",
      }),
    );
    expect(forbiddenState.status).toBe("error");
    expect(forbiddenState.mfaStale).toBeUndefined();
    expect(forbidden.adjustVariantStock).not.toHaveBeenCalled();
  });

  it("rejects negative/non-integer/extra form fields and maps domain conflict errors", async () => {
    const invalid = loadCatalogActions({});
    const badQty = await invalid.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "-5",
        safetyStock: "1",
      }),
    );
    expect(badQty.status).toBe("error");
    expect(invalid.adjustVariantStock).not.toHaveBeenCalled();

    const extraField = await invalid.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "5",
        safetyStock: "1",
        injected: "bad",
      }),
    );
    expect(extraField.status).toBe("error");
    expect(invalid.adjustVariantStock).not.toHaveBeenCalled();

    const serialLocked = loadCatalogActions({
      adjustVariantStock: vi
        .fn()
        .mockRejectedValue(new CatalogConflictError("locked", "SERIAL_TRACKING_LOCKED")),
    });
    const serialResult = await serialLocked.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({ productId, variantId, locationId, onHand: "5", safetyStock: "0" }),
    );
    expect(serialResult.status).toBe("error");
    expect(serialResult.message).toContain("serial/IMEI");

    const belowCommitted = loadCatalogActions({
      adjustVariantStock: vi
        .fn()
        .mockRejectedValue(new CatalogConflictError("committed", "STOCK_BELOW_COMMITTED")),
    });
    const belowResult = await belowCommitted.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({ productId, variantId, locationId, onHand: "1", safetyStock: "0" }),
    );
    expect(belowResult.status).toBe("error");
    expect(belowResult.message).toContain("comprometidas");
  });

  it("persists stock adjustment and immediately invalidates catalog:inventory and product tags", async () => {
    const ok = loadCatalogActions({});
    const result = await ok.actions.adjustCatalogVariantStockAction!(
      previous,
      makeForm({
        productId,
        variantId,
        locationId,
        onHand: "12",
        safetyStock: "1",
        note: "Reposición bodega",
      }),
    );
    expect(result.status).toBe("success");
    expect(result.message).toContain("9 disponibles");
    expect(ok.adjustVariantStock).toHaveBeenCalledTimes(1);
    expect(ok.updateTag).toHaveBeenCalledWith("catalog:inventory");
    expect(ok.updateTag).toHaveBeenCalledWith("catalog:product:laptop-pro");
    expect(ok.revalidatePath).toHaveBeenCalledWith(`/admin/catalogo/${productId}`);
  });
});
