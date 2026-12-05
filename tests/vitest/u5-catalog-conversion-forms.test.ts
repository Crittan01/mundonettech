import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CatalogSearchResult } from "../../packages/db/dist/index.js";

vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/identity-utils",
  async () => import("../../apps/web/components/forms/identity-utils"),
);
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/numeric-utils",
  async () => import("../../apps/web/components/forms/numeric-utils"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/layout/header-cart-badge", () => ({ dispatchCartUpdated: vi.fn() }));
vi.mock("@/lib/catalog-ui-helpers", async () => import("../../apps/web/lib/catalog-ui-helpers"));
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/postsale", () => ({ createReviewAction: vi.fn() }));
vi.mock("@/lib/actions/cart", () => ({
  addCartVariantAction: vi.fn(),
  applyCartCouponAction: vi.fn(),
  clearCartAction: vi.fn(),
  claimAssistedCartAction: vi.fn(),
  removeCartCouponAction: vi.fn(),
  removeCartItemAction: vi.fn(),
  updateCartQuantityAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("../../apps/web/node_modules/next/navigation.js", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import {
  BackInStockFeedback,
  BackInStockForm,
  backInStockFormError,
} from "../../apps/web/components/catalog/back-in-stock-form";
import {
  CatalogFiltersPanel,
  catalogPriceCentsToParam,
  catalogPriceParamToCents,
  catalogPriceRangeErrors,
  parseCatalogPriceParam,
} from "../../apps/web/components/catalog/catalog-filters-panel";
import { AddToCartForm } from "../../apps/web/components/cart/add-to-cart-form";
import {
  PdpReviewForm,
  pdpReviewFieldError,
  pdpReviewServerError,
  type PdpReviewField,
} from "../../apps/web/components/catalog/pdp-review-form";
import {
  CartQuantityForm,
  CouponForm,
  cartCouponCodeError,
} from "../../apps/web/components/cart/cart-forms";
import {
  NewsletterFeedback,
  NewsletterForm,
  newsletterFormError,
} from "../../apps/web/components/layout/newsletter-form";
import { normalizeEmail, validateEmail } from "../../apps/web/components/forms/identity-utils";
import {
  isCopCurrencyPasteValid,
  parseCopCurrency,
  sanitizeCopCurrencyInput,
} from "../../apps/web/components/forms/numeric-utils";
import { parseCatalogParams } from "../../apps/web/lib/catalog-params";
import { buildCatalogHref } from "../../apps/web/lib/catalog-ui-helpers";

const facets: CatalogSearchResult["facets"] = {
  brands: [{ slug: "sony", name: "Sony", count: 3 }],
  categories: [{ slug: "audio", name: "Audio", count: 4 }],
  attributes: [],
};

const eligibleReviewItem = {
  orderId: "5a95d37d-1a52-4a7f-a170-f53f408ffb0a",
  orderNumber: "MNT-2026-0001",
  orderItemId: "f3d5a5d5-4651-4e0c-baa7-75d3f0a0c94f",
  titleSnapshot: "Audífonos Pro",
  skuSnapshot: "AUD-PRO-001",
  deliveredAt: "2026-11-30T15:00:00.000Z",
} as const;

describe("U5 — rangos COP del catálogo", () => {
  it("convierte entre pesos enteros de la URL y la representación exacta del control", () => {
    expect(catalogPriceParamToCents("300000")).toBe("30000000");
    expect(catalogPriceParamToCents("000300000")).toBe("30000000");
    expect(catalogPriceParamToCents("0")).toBe("0");
    expect(catalogPriceParamToCents("")).toBe("");
    expect(catalogPriceParamToCents(undefined)).toBe("");
    expect(catalogPriceParamToCents("300000.50")).toBe("");
    expect(catalogPriceParamToCents("abc")).toBe("");
    expect(catalogPriceParamToCents("92233720368547758")).toBe("9223372036854775800");
    expect(catalogPriceParamToCents("92233720368547759")).toBe("");
    expect(catalogPriceParamToCents("92233720368547800")).toBe("");
    expect(parseCatalogPriceParam("92233720368547800")).toEqual({
      cents: "",
      error: "El monto en pesos supera el límite permitido.",
    });
    expect(parseCatalogPriceParam("300000.50")).toEqual({
      cents: "",
      error: "Usa pesos enteros, sin decimales.",
    });

    expect(catalogPriceCentsToParam("30000000")).toBe("300000");
    expect(catalogPriceCentsToParam("00030000000")).toBe("300000");
    expect(catalogPriceCentsToParam("0")).toBe("0");
    expect(catalogPriceCentsToParam("")).toBe("");
    expect(catalogPriceCentsToParam("30000050")).toBe("");
    expect(catalogPriceCentsToParam("1e3")).toBe("");
    expect(catalogPriceCentsToParam("-100")).toBe("");
  });

  it("valida decimales, vacíos, igualdad y orden mínimo-máximo sin aritmética flotante", () => {
    expect(catalogPriceRangeErrors("", "")).toEqual({});
    expect(catalogPriceRangeErrors("0", "0")).toEqual({});
    expect(catalogPriceRangeErrors("30000000", "30000000")).toEqual({});
    expect(catalogPriceRangeErrors("30000000", "150000000")).toEqual({});
    expect(catalogPriceRangeErrors("150000000", "30000000")).toEqual({
      max: "El precio máximo debe ser igual o mayor que el mínimo.",
    });
    expect(catalogPriceRangeErrors("30000050", "")).toEqual({
      min: "Usa pesos enteros, sin decimales.",
    });
    expect(catalogPriceRangeErrors("", "150000001")).toEqual({
      max: "Usa pesos enteros, sin decimales.",
    });
    expect(catalogPriceRangeErrors("200000000", "100000050")).toEqual({
      max: "Usa pesos enteros, sin decimales.",
    });
  });

  it("serializa URLs existentes y conserva la conversión autoritativa del servidor", () => {
    const href = buildCatalogHref(
      "/categoria/audio",
      { q: "sony", page: "4", precioMin: "300000", comparar: "audifonos-pro" },
      { precioMax: catalogPriceCentsToParam("150000000") },
    );
    expect(href).toBe(
      "/categoria/audio?q=sony&precioMin=300000&comparar=audifonos-pro&precioMax=1500000",
    );

    const valid = parseCatalogParams({ precioMin: "300000", precioMax: "1500000" });
    expect(valid.error).toBeUndefined();
    expect(valid.params).toMatchObject({ precioMin: "300000", precioMax: "1500000" });
    expect(valid.filters).toMatchObject({
      minPriceCents: "30000000",
      maxPriceCents: "150000000",
    });

    const reversed = parseCatalogParams({ precioMin: "1500000", precioMax: "300000" });
    expect(reversed.error).toContain("mínimo que no supere el máximo");
    expect(reversed.filters.minPriceCents).toBeUndefined();
    expect(reversed.filters.maxPriceCents).toBeUndefined();
    expect(parseCatalogParams({ precioMin: "1e3" }).error).toContain("pesos enteros");
  });

  it.each([
    ["/productos", undefined],
    ["/categoria/audio", { kind: "categoria", value: "audio" }],
    ["/marca/sony", { kind: "marca", value: "sony" }],
  ] as const)(
    "renderiza el control inteligente y parámetros únicos en %s",
    (basePath, fixedFilter) => {
      const html = renderToStaticMarkup(
        createElement(CatalogFiltersPanel, {
          idPrefix: "catalog-",
          basePath,
          params: { precioMin: "300000", precioMax: "1500000" },
          facets,
          compareSlugs: [],
          clearHref: basePath,
          ...(fixedFilter ? { fixedFilter } : {}),
        }),
      );

      expect(html).toContain(`action="${basePath}"`);
      expect(html).toContain('id="catalog-min"');
      expect(html).toContain('id="catalog-max"');
      expect(html).toContain('value="300.000"');
      expect(html).toContain('value="1.500.000"');
      expect(html).toContain('name="precioMin" value="300000"');
      expect(html).toContain('name="precioMax" value="1500000"');
      expect(html.match(/name="precioMin"/g)).toHaveLength(1);
      expect(html.match(/name="precioMax"/g)).toHaveLength(1);
      expect(html).toContain('name="" value="30000000"');
      expect(html).toContain('name="" value="150000000"');
      expect(html).toContain('inputMode="decimal"');
      expect(html).not.toMatch(/id="catalog-(?:min|max)"[^>]*type="number"/);
      expect(html).toContain("Rango de precio (COP)");
      expect(html).toContain("sin decimales");
      expect(html).not.toContain("centavos");
    },
  );

  it("renderiza el error de orden junto al máximo y conserva ambos valores", () => {
    const html = renderToStaticMarkup(
      createElement(CatalogFiltersPanel, {
        idPrefix: "catalog-",
        basePath: "/productos",
        params: { precioMin: "500000", precioMax: "100000" },
        facets,
        compareSlugs: [],
        clearHref: "/productos",
      }),
    );
    expect(html).toContain('id="catalog-max-error"');
    expect(html).toContain("El precio máximo debe ser igual o mayor que el mínimo.");
    expect(html).toContain('name="precioMin" value="500000"');
    expect(html).toContain('name="precioMax" value="100000"');
    expect(html).toContain('id="catalog-max-error" role="alert"');
    expect(html).toContain('aria-invalid="true"');
  });

  it("bloquea letras y pegados ambiguos mediante las guardas del control monetario", () => {
    expect(sanitizeCopCurrencyInput("12abc3e4")).toBe("1234");
    expect(sanitizeCopCurrencyInput("$ 1.234,56xyz")).toBe("1234,56");
    expect(isCopCurrencyPasteValid("$ 1.234")).toBe(true);
    expect(isCopCurrencyPasteValid("1e3")).toBe(false);
    expect(isCopCurrencyPasteValid("abc")).toBe(false);
    expect(isCopCurrencyPasteValid("12.34")).toBe(false);
    expect(parseCopCurrency("52.374")).toEqual({
      ok: true,
      serializedValue: "5237400",
      cents: 5237400n,
    });
  });
});

describe("U5 — reseñas verificadas", () => {
  it("valida mínimos, máximos, vacíos y espacios con las mismas longitudes del servidor", () => {
    const rules = [
      { field: "authorDisplayName", min: 2, max: 80 },
      { field: "title", min: 3, max: 120 },
      { field: "body", min: 20, max: 2000 },
    ] as const;

    for (const { field, min, max } of rules) {
      expect(pdpReviewFieldError(field, "")).toBeDefined();
      expect(pdpReviewFieldError(field, "   ")).toBeDefined();
      expect(pdpReviewFieldError(field, "x".repeat(min - 1))).toContain("al menos");
      expect(pdpReviewFieldError(field, "x".repeat(min))).toBeUndefined();
      expect(pdpReviewFieldError(field, `  ${"x".repeat(min)}  `)).toBeUndefined();
      expect(pdpReviewFieldError(field, "x".repeat(max))).toBeUndefined();
      expect(pdpReviewFieldError(field, "x".repeat(max + 1))).toContain("máximo");
    }

    const fields: readonly PdpReviewField[] = ["authorDisplayName", "title", "body"];
    expect(fields).toHaveLength(3);
  });

  it("conecta errores del servidor y los retira al editar el valor rechazado", () => {
    const state = {
      status: "error" as const,
      message: "Revisa la reseña.",
      values: { title: "borrador" },
      fieldErrors: { title: ["El título no es válido para esta compra."] },
    };
    expect(pdpReviewServerError(state, "title", "borrador")).toBe(
      "El título no es válido para esta compra.",
    );
    expect(pdpReviewServerError(state, "title", "título corregido")).toBeUndefined();
    expect(
      pdpReviewServerError(
        { status: "error", message: state.message, fieldErrors: state.fieldErrors },
        "body",
        "contenido",
      ),
    ).toBeUndefined();
  });

  it("renderiza contadores, nombres FormData, compra verificada y error inline", () => {
    const html = renderToStaticMarkup(
      createElement(PdpReviewForm, {
        eligibleItems: [eligibleReviewItem],
        defaultDisplayName: "A",
      }),
    );

    expect(html).toContain('data-testid="pdp-verified-review-form"');
    expect(html).toContain('name="orderId"');
    expect(html).toContain('name="orderItemId"');
    expect(html).toContain('name="idempotencyKey"');
    expect(html).toContain('name="rating"');
    expect(html).toContain('name="authorDisplayName"');
    expect(html).toContain('name="title"');
    expect(html).toContain('name="body"');
    expect(html).toContain("1/80 caracteres · mínimo 2");
    expect(html).toContain("0/120 caracteres · mínimo 3");
    expect(html).toContain("0/2000 caracteres · mínimo 20");
    expect(html).toContain('id="pdp-review-author-error"');
    expect(html).toContain("El nombre público debe tener al menos 2 caracteres.");
    expect(html).toContain('aria-describedby="pdp-review-author-count pdp-review-author-error"');
    expect(html.toLowerCase()).toContain("novalidate");
  });

  it("mantiene un estado vacío accesible cuando no quedan compras por calificar", () => {
    const html = renderToStaticMarkup(createElement(PdpReviewForm, { eligibleItems: [] }));
    expect(html).toContain('data-testid="pdp-review-submitted"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Ya enviaste tu reseña verificada");
  });
});

describe("U5 — avísame y newsletter", () => {
  it("normaliza correos y rechaza estructuras incompletas o ambiguas", () => {
    expect(normalizeEmail(" Cliente @Example.COM ")).toBe("cliente@example.com");
    expect(validateEmail(" Cliente@Example.COM ")).toBeUndefined();
    expect(validateEmail("cliente@example.com")).toBeUndefined();
    expect(validateEmail("cliente@exa mple.com")).toBeUndefined();
    for (const invalid of [
      "",
      "cliente",
      "cliente@",
      "@example.com",
      "cliente@example",
      "cliente@example.c",
      "cliente..doble@example.com",
      "cliente@example..com",
      "cliente@-example.com",
      "cliente@example.com.",
    ]) {
      expect(validateEmail(invalid), invalid).toBeDefined();
    }
  });

  it("exige correo válido y consentimiento antes de avísame o newsletter", () => {
    for (const validate of [backInStockFormError, newsletterFormError]) {
      expect(validate("", false)).toContain("correo");
      expect(validate("correo-invalido", true)).toContain("correo completo");
      expect(validate("cliente@example.com", false)?.toLowerCase()).toContain("autoriz");
      expect(validate(" Cliente@Example.COM ", true)).toBeUndefined();
    }
  });

  it("renderiza ambos formularios con ValidatedEmailInput, honeypot y sin errores prematuros", () => {
    const backInStockHtml = renderToStaticMarkup(
      createElement(BackInStockForm, {
        variantId: "c1b7c7f2-83e2-47dc-b29c-e54a0a12f18e",
        productName: "Audífonos Pro",
        sku: "AUD-PRO-001",
      }),
    );
    expect(backInStockHtml).toContain("Correo para aviso de reposición");
    expect(backInStockHtml).toContain('name="email"');
    expect(backInStockHtml).toContain('name="website"');
    expect(backInStockHtml).toContain('type="email"');
    expect(backInStockHtml).toContain("Avísame cuando vuelva");
    expect(backInStockHtml).not.toContain('role="alert"');

    const newsletterHtml = renderToStaticMarkup(
      createElement(NewsletterForm, { storeName: "MundoNetTech", source: "footer" }),
    );
    expect(newsletterHtml).toContain("Correo electrónico para el boletín");
    expect(newsletterHtml).toContain('name="email"');
    expect(newsletterHtml).toContain('name="website"');
    expect(newsletterHtml).toContain('name="consentAccepted"');
    expect(newsletterHtml).toContain('type="email"');
    expect(newsletterHtml).toContain("Suscripción al boletín de MundoNetTech");
    expect(newsletterHtml).not.toContain('role="alert"');
  });

  it("expone feedback positivo y negativo con regiones vivas y roles diferenciados", () => {
    const backSuccess = renderToStaticMarkup(
      createElement(BackInStockFeedback, {
        status: { kind: "success", text: "Listo. Te avisaremos cuando vuelva." },
      }),
    );
    expect(backSuccess).toContain('role="status"');
    expect(backSuccess).toContain('aria-live="polite"');
    expect(backSuccess).toContain('data-testid="back-in-stock-success"');

    const backError = renderToStaticMarkup(
      createElement(BackInStockFeedback, {
        status: { kind: "error", text: "No pudimos registrar tu aviso." },
      }),
    );
    expect(backError).toContain('role="alert"');
    expect(backError).toContain('data-testid="back-in-stock-error"');

    const newsletterSuccess = renderToStaticMarkup(
      createElement(NewsletterFeedback, {
        status: "success",
        message: "Suscripción registrada.",
        errorId: "newsletter-error",
      }),
    );
    expect(newsletterSuccess).toContain('role="status"');
    expect(newsletterSuccess).toContain('data-testid="newsletter-success"');

    const newsletterError = renderToStaticMarkup(
      createElement(NewsletterFeedback, {
        status: "error",
        message: "Inténtalo de nuevo.",
        errorId: "newsletter-error",
      }),
    );
    expect(newsletterError).toContain('id="newsletter-error"');
    expect(newsletterError).toContain('role="alert"');
    expect(newsletterError).toContain('data-testid="newsletter-error"');
  });
});

describe("U5 — entradas de conversión del carrito", () => {
  it("valida cupones con la misma sintaxis y normalización del dominio", () => {
    for (const valid of ["AB", "descuento-10", " CLIENTE_2026 ", "A1"]) {
      expect(cartCouponCodeError(valid), valid).toBeUndefined();
    }
    for (const invalid of ["", " ", "A", "A B", "-ABC", "ABC!", "A".repeat(65)]) {
      expect(cartCouponCodeError(invalid), invalid).toBeDefined();
    }
  });

  it("renderiza cantidad estricta y cupón con contador, sin inputs numéricos ambiguos", () => {
    const quantityHtml = renderToStaticMarkup(
      createElement(CartQuantityForm, {
        itemId: "47a5eb2c-d0c7-4cc0-a184-72f3db87a3e2",
        quantity: 2,
        available: 5,
        itemName: "Audífonos Pro",
      }),
    );
    expect(quantityHtml).toContain('name="quantity" value="2"');
    expect(quantityHtml).toContain('type="text"');
    expect(quantityHtml).toContain('inputMode="numeric"');
    expect(quantityHtml).toContain("Máx. 5 unidades disponibles.");
    expect(quantityHtml).not.toContain('type="number"');

    const zeroStockHtml = renderToStaticMarkup(
      createElement(CartQuantityForm, {
        itemId: "47a5eb2c-d0c7-4cc0-a184-72f3db87a3e3",
        quantity: 1,
        available: 0,
        itemName: "Audífonos Agotados",
      }),
    );
    expect(zeroStockHtml).toContain("Sin inventario disponible actualmente.");
    expect(zeroStockHtml).toContain("Ingresa un número entre 0 y 0.");

    const pdpAddHtml = renderToStaticMarkup(
      createElement(AddToCartForm, {
        variantId: "variant-pdp-1",
        available: 8,
      }),
    );
    expect(pdpAddHtml).not.toContain('type="number"');
    expect(pdpAddHtml).toContain('inputMode="numeric"');
    expect(pdpAddHtml).toContain('name="quantity" value="1"');

    const couponHtml = renderToStaticMarkup(createElement(CouponForm, { appliedCode: null }));
    expect(couponHtml).toContain('name="code"');
    expect(couponHtml).toContain("0/64 caracteres");
    expect(couponHtml).toContain('aria-describedby="coupon-code-count"');
    expect(couponHtml).not.toContain('role="alert"');
  });
});
