import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/admin/ui", () => ({ AdminConfirmDialog: () => null }));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-catalog", () => ({
  createCatalogProductAction: vi.fn(),
  removeCatalogAttributeAction: vi.fn(),
  removeCatalogCompatibilityAction: vi.fn(),
  updateCatalogProductAction: vi.fn(),
  upsertCatalogAttributeAction: vi.fn(),
  upsertCatalogCompatibilityAction: vi.fn(),
  upsertCatalogVariantAction: vi.fn(),
}));

import {
  CatalogProductForm,
  CatalogVariantForm,
} from "../../apps/web/components/admin/catalog-forms";

const validVariant = {
  id: randomUUID(),
  sku: "SKU-U2-001",
  priceCents: "100000",
  costCents: "70000",
  compareAtPriceCents: "120000",
  gtin: "5901234123457",
  ean: "96385074",
  mpn: "MPN-U2",
  weightGrams: 250,
  lengthMillimeters: 200,
  widthMillimeters: 100,
  heightMillimeters: 50,
  isDefault: true,
  status: "ACTIVE" as const,
};

describe("U2 — render de formularios comerciales de catálogo", () => {
  it("renderiza COP, margen, GS1 y dimensiones convertidas en la edición de variante", () => {
    const html = renderToStaticMarkup(
      createElement(CatalogVariantForm, { productId: randomUUID(), variant: validVariant }),
    );

    expect(html).toContain("Precio de venta (COP)");
    expect(html).toContain("Costo unitario (COP)");
    expect(html).toContain("Precio anterior (COP)");
    expect(html).toContain('name="priceCents" value="100000"');
    expect(html).toContain('name="costCents" value="70000"');
    expect(html).toContain('name="compareAtPriceCents" value="120000"');
    expect(html).toContain('value="1.000"');
    expect(html).toContain('value="700"');
    expect(html).toContain("30 %");
    expect(html).toContain("$ 300");
    expect(html).toContain("Dígito de control GS1 válido.");
    expect(html).toContain(`id="${validVariant.id}-length"`);
    expect(html).toMatch(new RegExp(`id="${validVariant.id}-length"[^>]*value="20"`));
    expect(html).toContain('name="lengthMillimeters" value="200"');
    expect(html).toMatch(new RegExp(`id="${validVariant.id}-length-remainder"[^>]*value="0"`));
    expect(html).toMatch(new RegExp(`id="${validVariant.id}-width"[^>]*value="10"`));
    expect(html).toMatch(new RegExp(`id="${validVariant.id}-height"[^>]*value="5"`));
    expect(html).not.toContain('name="lengthCentimeters"');
    expect(html).not.toContain('name="lengthMillimetersRemainder"');
    expect(html).toContain(">cm</span>");
    expect(html).toContain(">g</span>");
    expect(html).not.toContain("centavos");
    expect(html).not.toMatch(/>bps</i);
  });

  it("conserva medidas fraccionadas exactas sin errores de conversión al abrir", () => {
    const variantId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(CatalogVariantForm, {
        productId: randomUUID(),
        variant: {
          ...validVariant,
          id: variantId,
          gtin: "5901234123458",
          lengthMillimeters: 45,
        },
      }),
    );

    expect(html).toContain("El dígito de control GS1 no coincide.");
    expect(html).toContain('value="5901234123458"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(new RegExp(`id="${variantId}-length"[^>]*value="4"`));
    expect(html).toMatch(new RegExp(`id="${variantId}-length-remainder"[^>]*value="5"`));
    expect(html).toContain('name="lengthMillimeters" value="45"');
    expect(html).not.toContain("La medida registrada no equivale");
    expect(html).not.toMatch(/id="[^"]*length"[^>]*aria-invalid="true"/);
  });

  it("renderiza alerta de margen negativo y estado de precio cero en rentabilidad en vivo", () => {
    const negativeHtml = renderToStaticMarkup(
      createElement(CatalogVariantForm, {
        productId: randomUUID(),
        variant: {
          ...validVariant,
          id: randomUUID(),
          priceCents: "50000",
          costCents: "75000",
        },
      }),
    );
    expect(negativeHtml).toContain(
      "El costo supera el precio de venta. Revisa los valores antes de guardar.",
    );
    expect(negativeHtml).toContain("-$ 250");
    expect(negativeHtml).toContain("-50 %");

    const zeroPriceHtml = renderToStaticMarkup(
      createElement(CatalogVariantForm, {
        productId: randomUUID(),
        variant: {
          ...validVariant,
          id: randomUUID(),
          priceCents: "0",
          costCents: "75000",
        },
      }),
    );
    expect(zeroPriceHtml).toContain("No definido con precio $ 0");
    expect(zeroPriceHtml).toContain("-$ 750");
  });

  it("usa el mismo contrato en nuevo producto y muestra la garantía en meses", () => {
    const referenceId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(CatalogProductForm, {
        references: {
          brands: [{ id: referenceId, name: "Marca U2" }],
          categories: [{ id: referenceId, name: "Categoría U2", depth: 0 }],
          taxGroups: [{ id: referenceId, code: "IVA_GENERAL", name: "IVA general 19 %" }],
        },
      }),
    );

    expect(html).toContain("Precio de venta (COP)");
    expect(html).toContain("Ingresa un precio y un costo válidos para calcular la rentabilidad.");
    expect(html).toContain('name="warrantyMonths" value="12"');
    expect(html).toContain(">meses</span>");
    expect(html).toContain("IVA general 19 %");
    expect(html).not.toContain("IVA_GENERAL");
    expect(html).not.toContain("centavos");
  });
});
