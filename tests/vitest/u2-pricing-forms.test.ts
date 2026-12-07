import { createHash, randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import * as dbModule from "../../packages/db/dist/index.js";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { bogotaInputValue } from "../../apps/web/lib/admin-pricing-presenters";
import {
  BundleForm,
  CouponForm,
  WholesaleTierForm,
} from "../../apps/web/components/admin/pricing-forms";
import {
  bundleDiscountError,
  couponValidityError,
  couponValidityErrorMessage,
} from "../../apps/web/lib/admin-pricing-validation";
import { loadActionModule } from "./a2-action-loader";

vi.mock("@/components/admin/ui/admin-confirm-dialog", () => ({ AdminConfirmDialog: () => null }));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/components/forms", async () => {
  const { CopCurrencyInput, PercentageBpsInput, StrictIntegerInput } =
    await import("../../apps/web/components/forms/numeric-inputs");
  return { CopCurrencyInput, PercentageBpsInput, StrictIntegerInput };
});
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock(
  "@/lib/admin-pricing-validation",
  async () => import("../../apps/web/lib/admin-pricing-validation"),
);
vi.mock("@/lib/actions/admin-pricing", () => {
  const action = async () => ({ status: "success" as const, message: "" });
  return {
    archivePricingAction: action,
    saveBundleAction: action,
    saveCouponAction: action,
    saveWholesaleTierAction: action,
  };
});

const couponDefaults = {
  code: "VENTA15",
  name: "Venta de temporada",
  discountType: "PERCENTAGE",
  status: "DRAFT",
  percentageBps: "1550",
  amountCents: "123456",
  maximumDiscountCents: "5237400",
  minimumSubtotalCents: "100000",
  startsAt: "2026-12-01T10:00",
  endsAt: "2026-12-01T11:00",
  maximumUsages: "100",
  perCustomerUsages: "2",
  productSlugs: "",
  categorySlugs: "",
};

function couponMarkup(overrides: Partial<typeof couponDefaults> = {}): string {
  return renderToStaticMarkup(
    createElement(CouponForm, { defaults: { ...couponDefaults, ...overrides } }),
  );
}

describe("U2 pricing coupon conditional fields", () => {
  it("renders only the exact human percentage and its integer serialization", () => {
    const html = couponMarkup();

    expect(html).toContain('id="coupon-percentage"');
    expect(html).toContain('value="15,5"');
    expect(html).toContain('name="percentageBps" value="1550"');
    expect(html).not.toContain('id="coupon-amount"');
    expect(html).not.toContain('name="amountCents"');
    expect(html).toContain('name="maximumDiscountCents" value="5237400"');
    expect(html).toContain('name="minimumSubtotalCents" value="100000"');
    expect(html).toContain("52.374");
    expect(html).toContain("1.000");
  });

  it("renders only the exact human fixed amount and its integer serialization", () => {
    const html = couponMarkup({ discountType: "FIXED_AMOUNT" });

    expect(html).toContain('id="coupon-amount"');
    expect(html).toContain('value="1.234,56"');
    expect(html).toContain('name="amountCents" value="123456"');
    expect(html).not.toContain('id="coupon-percentage"');
    expect(html).not.toContain('name="percentageBps"');
    expect(html).toContain('name="maximumDiscountCents" value="5237400"');
    expect(html).toContain('name="minimumSubtotalCents" value="100000"');
  });

  it("does not expose backend storage units in operator-facing text", () => {
    const html = `${couponMarkup()}${couponMarkup({ discountType: "FIXED_AMOUNT" })}`;

    expect(html).not.toMatch(/centavos/i);
    expect(html).not.toMatch(/puntos básicos/i);
  });
});

describe("U2 pricing currency fields", () => {
  it("keeps the complete wholesale INT8 value exact in the hidden input", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleTierForm, {
        defaults: {
          scope: "GLOBAL",
          target: "",
          minimumQuantity: "10",
          unitPriceCents: "9223372036854775807",
          active: true,
        },
      }),
    );

    expect(html).toContain('name="unitPriceCents" value="9223372036854775807"');
    expect(html).toContain("92.233.720.368.547.758,07");
    expect(html).not.toMatch(/centavos/i);
    expect(html).toMatch(/id="wholesale-minimum"[^>]*type="text"/);
    expect(html).toMatch(/id="wholesale-minimum"[^>]*inputMode="numeric"/);
    expect(html).toMatch(/id="wholesale-minimum"[^>]*value="10"/);
    expect(html).toContain('name="minimumQuantity" value="10"');
    expect(html).not.toMatch(/id="wholesale-minimum"[^>]*type="number"/);
  });

  it("uses strict text-based integer controls for every coupon usage limit", () => {
    const html = couponMarkup();

    for (const id of ["coupon-total-limit", "coupon-customer-limit"]) {
      expect(html).toContain(`id="${id}"`);
      expect(html).toMatch(new RegExp(`id="${id}"[^>]*type="text"`));
      expect(html).toMatch(new RegExp(`id="${id}"[^>]*inputMode="numeric"`));
      expect(html).not.toMatch(new RegExp(`id="${id}"[^>]*type="number"`));
    }
  });

  it("serializes bundle base price and discount without changing their integer values", () => {
    const html = renderToStaticMarkup(
      createElement(BundleForm, {
        defaults: {
          slug: "combo-oficina",
          name: "Combo de oficina",
          description: "",
          status: "DRAFT",
          priceCents: "180000",
          discountCents: "10000",
          items: "SKU-001 | 1",
        },
      }),
    );

    expect(html).toContain('name="priceCents" value="180000"');
    expect(html).toContain('name="discountCents" value="10000"');
    expect(html).toContain('value="1.800"');
    expect(html).toContain('value="100"');
    expect(html).not.toMatch(/centavos/i);
  });
});

describe("U2 coupon validity", () => {
  it.each([
    ["", ""],
    ["2026-12-01T10:00", ""],
    ["", "2026-12-01T11:00"],
    ["2026-12-01T10:00", "2026-12-01T10:01"],
    ["2026-12-01T23:59", "2026-12-02T00:00"],
    ["2026-12-31T23:59", "2027-01-01T00:00"],
  ])("accepts open or strictly increasing vigencias: %s → %s", (startsAt, endsAt) => {
    expect(couponValidityError(startsAt, endsAt)).toBeNull();
  });

  it.each([
    ["2026-12-01T10:00", "2026-12-01T10:00"],
    ["2026-12-01T10:01", "2026-12-01T10:00"],
    ["2026-12-02T00:00", "2026-12-01T23:59"],
    ["2027-01-01T00:00", "2026-12-31T23:59"],
  ])("rejects equal or decreasing vigencias: %s → %s", (startsAt, endsAt) => {
    expect(couponValidityError(startsAt, endsAt)).toBe(couponValidityErrorMessage);
  });

  it("does not replace native date validation with the ordering check", () => {
    expect(couponValidityError("01/12/2026 10:00", "2026-12-01T09:00")).toBeNull();
    expect(couponValidityError("2026-12-01T10:00", "not-a-date")).toBeNull();
  });

  it("links a valid end field to its optional-vigencia help", () => {
    const html = couponMarkup();

    expect(html).toContain('aria-describedby="coupon-end-hint"');
    expect(html).toContain("Déjalo vacío para que el cupón no tenga fecha de fin.");
    expect(html).not.toContain('id="coupon-end-error"');
  });

  it.each([
    ["2026-12-01T10:00", "2026-12-01T10:00"],
    ["2026-12-01T10:00", "2026-12-01T09:59"],
  ])("renders an accessible inline error for %s → %s", (startsAt, endsAt) => {
    const html = couponMarkup({ startsAt, endsAt });

    expect(html).toContain('min="2026-12-01T10:00"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="coupon-end-error"');
    expect(html).toContain('id="coupon-end-error" role="alert"');
    expect(html).toContain(couponValidityErrorMessage);
  });

  it("blocks 0 % percentage coupons and invalid bundle discounts inline", () => {
    const zeroPctHtml = couponMarkup({ percentageBps: "0" });
    expect(zeroPctHtml).toContain("El porcentaje debe ser mayor que 0 %.");
    expect(zeroPctHtml).toContain('name="percentageBps" value=""');

    expect(bundleDiscountError("", "0")).toBeUndefined();
    expect(bundleDiscountError("", "100")).toContain("definir un precio base");
    expect(bundleDiscountError("10000", "10001")).toContain("no puede superar el precio base");
    expect(bundleDiscountError("10000", "10000")).toBeUndefined();

    const badBundleHtml = renderToStaticMarkup(
      createElement(BundleForm, {
        defaults: {
          slug: "pack-invalido",
          name: "Pack inválido",
          description: "",
          status: "DRAFT",
          priceCents: "10000",
          discountCents: "20000",
          items: "SKU-001 | 1",
        },
      }),
    );
    expect(badBundleHtml).toContain("El descuento no puede superar el precio base del paquete.");
    expect(badBundleHtml).toContain('aria-invalid="true"');
  });

  it("rejects endsAt <= startsAt and opposing discount fields on the server and revalidates layout", async () => {
    const upsertCoupon = vi.fn(async () => ({ id: randomUUID() }));
    const revalidatePath = vi.fn();
    const updateTag = vi.fn();
    class FakePricingService {
      upsertCoupon = upsertCoupon;
    }
    const actions = loadActionModule<
      Record<string, (previous: ActionState, formData: FormData) => Promise<ActionState>>
    >("admin-pricing", {
      "@mundonettech/db": { ...dbModule, PricingService: FakePricingService },
      "@/lib/action-state": {
        actionError,
        actionSuccess,
        closedFormObject,
        formSnapshot,
        formString,
      },
      "@/lib/admin-pricing-presenters": { bogotaInputValue },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/security/admin-auth": {
        AdminAuthorizationError: class extends Error {},
        getAdminSession: vi.fn(async () => ({ profile: { id: randomUUID() } })),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => ({
          ipHash: createHash("sha256").update("u2-pricing").digest(),
          userAgentHash: createHash("sha256").update("u2-pricing-ua").digest(),
        })),
      },
      "next/cache": { revalidatePath, updateTag },
      "next/navigation": { redirect: vi.fn() },
    });

    const idle: ActionState = { status: "idle", message: "" };
    const makeForm = (entries: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(entries)) data.append(key, value);
      return data;
    };

    for (const endsAt of ["2027-01-02T10:00", "2027-01-02T09:00"]) {
      const invalidRange = await actions.saveCouponAction!(
        idle,
        makeForm({
          code: "RANGE1",
          name: "Rango inválido",
          discountType: "PERCENTAGE",
          status: "DRAFT",
          percentageBps: "1000",
          startsAt: "2027-01-02T10:00",
          endsAt,
        }),
      );
      expect(invalidRange.status).toBe("error");
      expect(invalidRange.message).toBe(couponValidityErrorMessage);
    }

    const mixedFixed = await actions.saveCouponAction!(
      idle,
      makeForm({
        code: "MIX1",
        name: "Mixto",
        discountType: "FIXED_AMOUNT",
        status: "DRAFT",
        percentageBps: "1000",
        amountCents: "50000",
      }),
    );
    expect(mixedFixed.status).toBe("error");

    const mixedPct = await actions.saveCouponAction!(
      idle,
      makeForm({
        code: "MIX2",
        name: "Mixto",
        discountType: "PERCENTAGE",
        status: "DRAFT",
        percentageBps: "1000",
        amountCents: "50000",
      }),
    );
    expect(mixedPct.status).toBe("error");
    expect(upsertCoupon).not.toHaveBeenCalled();

    const updated = await actions.saveCouponAction!(
      idle,
      makeForm({
        id: randomUUID(),
        code: "VALIDO10",
        name: "Válido",
        discountType: "PERCENTAGE",
        status: "DRAFT",
        percentageBps: "1000",
        startsAt: "2027-01-02T10:00",
        endsAt: "2027-01-03T10:00",
      }),
    );
    expect(updated.status).toBe("success");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/cupones", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/mayorista", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/paquetes", "layout");
  });
});
