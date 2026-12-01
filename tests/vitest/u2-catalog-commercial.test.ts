import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import * as core from "../../packages/core/dist/index.js";
import * as dbModule from "../../packages/db/dist/index.js";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import {
  calculateCatalogCommercialMetrics,
  catalogGs1Error,
  centimetersToMillimeters,
  formatCatalogCopCents,
  formatCatalogMarginPercentage,
  dimensionPartsToMillimeters,
  millimetersToDimensionParts,
  normalizeCatalogGs1Input,
} from "../../apps/web/components/admin/catalog-form-utils";
import { loadActionModule } from "./a2-action-loader";

describe("U2 — validación GS1 de catálogo", () => {
  it.each(["96385074", "012345678905", "5901234123457", "00123456789012", "123456789012345675"])(
    "acepta GTIN con longitud y dígito de control válidos: %s",
    (code) => {
      expect(catalogGs1Error(code, "gtin")).toBeUndefined();
    },
  );

  it("acepta EAN-8 y EAN-13 válidos y normaliza separadores", () => {
    expect(catalogGs1Error("96385074", "ean")).toBeUndefined();
    expect(catalogGs1Error("5901-2341-23457", "ean")).toBeUndefined();
    expect(normalizeCatalogGs1Input(" 5901-2341-23457 ")).toBe("5901234123457");
    const withInvalidCharacters = normalizeCatalogGs1Input("5901abc2341x23457");
    expect(withInvalidCharacters).toBe("5901abc2341x23457");
    expect(catalogGs1Error(withInvalidCharacters, "ean")).toContain("únicamente dígitos");
  });

  it.each([
    ["5901234123458", "gtin", "dígito de control"],
    ["96385075", "ean", "dígito de control"],
    ["123", "gtin", "8, 12, 13, 14 o 18"],
    ["012345678905", "ean", "8 o 13"],
    ["00000000", "gtin", "solo por ceros"],
    ["59012341234A7", "gtin", "únicamente dígitos"],
  ])("rejects %s for %s with an inline explanation", (value, kind, message) => {
    expect(catalogGs1Error(value, kind as "gtin" | "ean")).toContain(message);
  });

  it("permite campos opcionales vacíos pero no trunca códigos de longitud inválida", () => {
    expect(catalogGs1Error("", "gtin")).toBeUndefined();
    expect(catalogGs1Error("   ", "ean")).toBeUndefined();
    const ean14 = "00123456789012";
    expect(normalizeCatalogGs1Input(ean14)).toBe(ean14);
    expect(catalogGs1Error(normalizeCatalogGs1Input(ean14), "ean")).toContain("8 o 13");
  });
});

describe("U2 — margen y ganancia exactos de catálogo", () => {
  it("calcula margen bruto y ganancia con BigInt", () => {
    expect(calculateCatalogCommercialMetrics("100000", "70000")).toEqual({
      priceCents: 100_000n,
      costCents: 70_000n,
      grossProfitCents: 30_000n,
      grossMarginBps: 3_000n,
    });
    expect(formatCatalogCopCents(30_000n)).toBe("$ 300");
    expect(formatCatalogMarginPercentage(3_000n)).toBe("30 %");
  });

  it("redondea a dos decimales de porcentaje sin floats, también con pérdidas", () => {
    expect(calculateCatalogCommercialMetrics("3", "2").grossMarginBps).toBe(3_333n);
    expect(calculateCatalogCommercialMetrics("3", "4").grossMarginBps).toBe(-3_333n);
    expect(calculateCatalogCommercialMetrics("3", "4").grossProfitCents).toBe(-1n);
    expect(formatCatalogMarginPercentage(3_333n)).toBe("33,33 %");
    expect(formatCatalogMarginPercentage(-3_333n)).toBe("-33,33 %");
    expect(formatCatalogMarginPercentage(50n)).toBe("0,5 %");
  });

  it("muestra la ganancia cuando el precio es cero y deja el margen indefinido", () => {
    expect(calculateCatalogCommercialMetrics("0", "125")).toEqual({
      priceCents: 0n,
      costCents: 125n,
      grossProfitCents: -125n,
      grossMarginBps: null,
    });
    expect(formatCatalogCopCents(-125n)).toBe("-$ 1,25");
  });

  it("conserva decimales de pesos y admite todo el rango financiero sin Number", () => {
    expect(formatCatalogCopCents(123_456n)).toBe("$ 1.234,56");
    expect(formatCatalogCopCents(1n)).toBe("$ 0,01");
    const maximum = 9_223_372_036_854_775_807n;
    expect(calculateCatalogCommercialMetrics(maximum.toString(), "0")).toEqual({
      priceCents: maximum,
      costCents: 0n,
      grossProfitCents: maximum,
      grossMarginBps: 10_000n,
    });
  });

  it.each(["", "-1", "1,5", "1.5", "1e3", "abc", "9223372036854775808"])(
    "no calcula con valores serializados inválidos: %s",
    (value) => {
      expect(calculateCatalogCommercialMetrics(value, "100")).toMatchObject({
        priceCents: null,
        grossProfitCents: null,
        grossMarginBps: null,
      });
      expect(calculateCatalogCommercialMetrics("100", value)).toMatchObject({
        costCents: null,
        grossProfitCents: null,
        grossMarginBps: null,
      });
    },
  );
});

describe("U2 — conversión entera entre centímetros y milímetros", () => {
  it.each([
    ["0", "0"],
    ["1", "10"],
    ["12", "120"],
    ["00012", "120"],
    ["200", "2000"],
    ["214748364", "2147483640"],
  ])("convierte %s cm a %s mm sin decimales", (centimeters, millimeters) => {
    expect(centimetersToMillimeters(centimeters)).toBe(millimeters);
  });

  it.each(["214748365", "999999999999999999999", "-1", "4,5", "4.5", "1e2", "abc", ""])(
    "rechaza una conversión a milímetros inválida o insegura: %s",
    (value) => {
      expect(centimetersToMillimeters(value)).toBeNull();
    },
  );

  it.each([
    ["0", "0", "0"],
    ["10", "1", "0"],
    ["2000", "200", "0"],
    ["45", "4", "5"],
    ["5", "0", "5"],
    ["2147483647", "214748364", "7"],
  ])(
    "descompone %s mm en centímetros y milímetros exactos",
    (millimeters, centimeters, millimeterRemainder) => {
      expect(millimetersToDimensionParts(millimeters)).toEqual({
        centimeters,
        millimeterRemainder,
      });
    },
  );

  it.each([
    ["0", "1", "1"],
    ["1", "0", "10"],
    ["4", "5", "45"],
    ["0", "5", "5"],
    ["200", "0", "2000"],
    ["214748364", "7", "2147483647"],
  ])("combina %s cm + %s mm sin perder precisión", (centimeters, remainder, expected) => {
    expect(dimensionPartsToMillimeters(centimeters, remainder)).toBe(expected);
  });

  it.each(["2147483648", "-1", "1.5", "abc", ""])(
    "rechaza milímetros iniciales inválidos: %s",
    (value) => {
      expect(millimetersToDimensionParts(value)).toBeNull();
    },
  );

  it.each([
    ["0", "0"],
    ["214748364", "8"],
    ["214748365", "0"],
    ["4", "10"],
    ["4", "-1"],
    ["4,5", "0"],
    ["", "0"],
    ["1", "a"],
  ])("rechaza una combinación dimensional inválida: %s cm + %s mm", (centimeters, remainder) => {
    expect(dimensionPartsToMillimeters(centimeters, remainder)).toBeNull();
  });
});

describe("U2 — validación server-side GS1, closedFormObject y revalidación de /admin/inventario", () => {
  it("normaliza EAN con guiones, devuelve errores específicos GS1/EAN, rechaza campos extra y revalida /admin/inventario", async () => {
    const upsertVariant = vi.fn(async () => ({ slug: "producto-u2" }));
    const revalidatePath = vi.fn();
    const updateTag = vi.fn();
    class FakeCatalogService {
      upsertVariant = upsertVariant;
    }
    const actions = loadActionModule<
      Record<string, (previous: ActionState, formData: FormData) => Promise<ActionState>>
    >("admin-catalog", {
      "@mundonettech/core": core,
      "@mundonettech/db": { ...dbModule, CatalogService: FakeCatalogService },
      "@mundonettech/media": {
        ProductMediaNotFoundError: class extends Error {},
        ProductMediaService: class {},
        ProductMediaValidationError: class extends Error {},
      },
      "@/lib/action-state": {
        actionError,
        actionSuccess,
        closedFormObject,
        formSnapshot,
        formString,
      },
      "@/lib/db": {
        getDatabase: () => ({
          product: { findUnique: vi.fn(async () => null) },
          category: { findUnique: vi.fn(async () => null) },
          brand: { findUnique: vi.fn(async () => null) },
        }),
      },
      "@/lib/security/admin-auth": {
        AdminAuthorizationError: class extends Error {},
        getAdminSession: vi.fn(async () => ({ profile: { id: randomUUID() } })),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => ({
          ipHash: createHash("sha256").update("u2-cat").digest(),
          userAgentHash: createHash("sha256").update("u2-cat-ua").digest(),
        })),
      },
      "next/cache": { revalidatePath, updateTag },
      "next/navigation": { redirect: vi.fn() },
    });

    const idle: ActionState = { status: "idle", message: "" };
    const productId = randomUUID();
    const baseVariant = {
      productId,
      sku: "SKU-U2-GS1",
      priceCents: "100000",
      costCents: "70000",
      compareAtPriceCents: "120000",
      gtin: "",
      ean: "5901-2341-23457",
      mpn: "MPN-1",
      weightGrams: "250",
      lengthMillimeters: "200",
      widthMillimeters: "100",
      heightMillimeters: "50",
      status: "ACTIVE",
      isDefault: "true",
    };
    const makeForm = (entries: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(entries)) data.append(key, value);
      return data;
    };

    const badGtin = await actions.upsertCatalogVariantAction!(
      idle,
      makeForm({ ...baseVariant, gtin: "5901234123458" }),
    );
    expect(badGtin.status).toBe("error");
    expect(badGtin.message).toContain("GTIN");

    const badEan = await actions.upsertCatalogVariantAction!(
      idle,
      makeForm({ ...baseVariant, ean: "12345" }),
    );
    expect(badEan.status).toBe("error");
    expect(badEan.message).toContain("EAN");

    const unknownField = await actions.upsertCatalogVariantAction!(
      idle,
      makeForm({ ...baseVariant, lengthCentimeters: "20" }),
    );
    expect(unknownField.status).toBe("error");
    expect(upsertVariant).not.toHaveBeenCalled();

    const saved = await actions.upsertCatalogVariantAction!(idle, makeForm(baseVariant));
    expect(saved.status).toBe("success");
    expect(upsertVariant).toHaveBeenCalledWith(
      productId,
      expect.objectContaining({ ean: "5901234123457" }),
      expect.any(Object),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/admin/inventario");
  });
});
