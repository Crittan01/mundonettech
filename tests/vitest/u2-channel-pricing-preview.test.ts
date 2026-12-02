import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock("@/lib/actions/admin-channels", () => ({
  startMercadoLibreConnectionAction: vi.fn(),
}));
vi.mock("@/lib/use-hydrated", async () => import("../../apps/web/lib/use-hydrated"));

import {
  ChannelConnectionForm,
  channelClientIdWithInsertedText,
  sanitizeChannelClientIdDigits,
} from "../../apps/web/components/admin/channel-connection-form";
import {
  calculateChannelPricingPreview,
  formatChannelCopCents,
  formatChannelPercentage,
  type ChannelPricingPreview,
  type ChannelPricingPreviewInput,
} from "../../apps/web/lib/channel-pricing-preview";

function input(overrides: Partial<ChannelPricingPreviewInput> = {}): ChannelPricingPreviewInput {
  return {
    pricingMode: "FORMULA",
    targetNetCents: "100000",
    manualPriceCents: "",
    commissionBps: "1000",
    fixedFeeCents: "50000",
    shippingCostCents: "900000",
    ...overrides,
  };
}

function success(
  preview: ChannelPricingPreview,
): Extract<ChannelPricingPreview, { status: "success" }> {
  expect(preview.status).toBe("success");
  if (preview.status !== "success") throw new Error("Expected a successful channel preview.");
  return preview;
}

function error(
  preview: ChannelPricingPreview,
): Extract<ChannelPricingPreview, { status: "error" }> {
  expect(preview.status).toBe("error");
  if (preview.status !== "error") throw new Error("Expected a channel preview error.");
  expect(preview.message).not.toMatch(/centavos|bps|puntos básicos/i);
  return preview;
}

describe("U2 channel pricing preview", () => {
  it("calculates a formula below the threshold with exact integer amounts", () => {
    const preview = success(calculateChannelPricingPreview(input()));
    expect(preview.result).toMatchObject({
      priceCents: 166_700n,
      commissionAmountCents: 16_670n,
      fixedFeeAppliedCents: 50_000n,
      shippingAppliedCents: 0n,
      netProceedsCents: 100_030n,
      deadZoneAdjustmentCents: 0n,
    });
    expect(preview.commissionPercentage).toBe("10 %");
    expect(preview.targetNetCents).toBe(100_000n);
  });

  it("switches from the fixed fee to shipping at the existing threshold", () => {
    const preview = success(calculateChannelPricingPreview(input({ targetNetCents: "5400000" })));
    expect(preview.result).toMatchObject({
      priceCents: 7_000_000n,
      commissionAmountCents: 700_000n,
      fixedFeeAppliedCents: 0n,
      shippingAppliedCents: 900_000n,
      netProceedsCents: 5_400_000n,
    });
  });

  it("moves to the exact dead-zone boundary when the lower branch cannot preserve net", () => {
    const preview = success(calculateChannelPricingPreview(input({ targetNetCents: "5349911" })));
    expect(preview.result).toMatchObject({
      priceCents: 6_944_400n,
      commissionAmountCents: 694_440n,
      fixedFeeAppliedCents: 0n,
      shippingAppliedCents: 900_000n,
      netProceedsCents: 5_349_960n,
      deadZoneAdjustmentCents: 0n,
    });
    expect(preview.result.netProceedsCents).toBeGreaterThanOrEqual(5_349_911n);
  });

  it("uses exact human percentages with two decimals in manual mode", () => {
    const preview = success(
      calculateChannelPricingPreview(
        input({
          pricingMode: "MANUAL",
          targetNetCents: "",
          manualPriceCents: "100000",
          commissionBps: "1550",
          fixedFeeCents: "5000",
        }),
      ),
    );
    expect(preview.result).toMatchObject({
      priceCents: 100_000n,
      commissionAmountCents: 15_500n,
      fixedFeeAppliedCents: 5_000n,
      shippingAppliedCents: 0n,
      netProceedsCents: 79_500n,
    });
    expect(preview.commissionPercentage).toBe("15,5 %");
    expect(preview.targetNetCents).toBeNull();
  });

  it("accepts the 50 percent domain boundary without floating point arithmetic", () => {
    const preview = success(
      calculateChannelPricingPreview(
        input({
          targetNetCents: "100000",
          commissionBps: "5000",
          fixedFeeCents: "0",
          shippingCostCents: "0",
        }),
      ),
    );
    expect(preview.result.priceCents).toBe(200_000n);
    expect(preview.result.commissionAmountCents).toBe(100_000n);
    expect(preview.result.netProceedsCents).toBe(100_000n);
    expect(preview.commissionPercentage).toBe("50 %");
  });

  it("rejects a commission above 50 percent and malformed percentages inline", () => {
    expect(error(calculateChannelPricingPreview(input({ commissionBps: "5001" })))).toMatchObject({
      field: "commission",
      message: "La comisión no puede superar 50 %.",
    });
    expect(error(calculateChannelPricingPreview(input({ commissionBps: "10.5" })))).toMatchObject({
      field: "commission",
    });
  });

  it("requires complete real form values before calculating", () => {
    expect(calculateChannelPricingPreview(input({ commissionBps: "" }))).toEqual({
      status: "incomplete",
      message: "Completa los campos para ver el precio, las tarifas y el neto estimado.",
    });
    expect(calculateChannelPricingPreview(input({ targetNetCents: "" })).status).toBe("incomplete");
  });

  it.each(["12345", "0"])("rejects an invalid manual price: %s", (manualPriceCents) => {
    const preview = error(
      calculateChannelPricingPreview(
        input({ pricingMode: "MANUAL", targetNetCents: "", manualPriceCents }),
      ),
    );
    expect(preview.field).toBe("manualPrice");
  });

  it("rejects negative net and explains both sides of the manual dead zone", () => {
    const negative = error(
      calculateChannelPricingPreview(
        input({ pricingMode: "MANUAL", targetNetCents: "", manualPriceCents: "10000" }),
      ),
    );
    expect(negative).toMatchObject({
      field: "manualPrice",
      message: "El precio no cubre la comisión ni las tarifas. Auméntalo o reduce los cargos.",
    });

    const deadZone = error(
      calculateChannelPricingPreview(
        input({ pricingMode: "MANUAL", targetNetCents: "", manualPriceCents: "6000000" }),
      ),
    );
    expect(deadZone.field).toBe("manualPrice");
    expect(deadZone.message).toContain("$ 59.999");
    expect(deadZone.message).toContain("$ 69.444");
  });

  it("rejects malformed fees and formula arithmetic overflow", () => {
    expect(error(calculateChannelPricingPreview(input({ fixedFeeCents: "-1" }))).field).toBeNull();
    expect(
      error(
        calculateChannelPricingPreview(
          input({
            targetNetCents: "9223372036854775807",
            fixedFeeCents: "0",
            shippingCostCents: "0",
          }),
        ),
      ).message,
    ).toBe("Los valores superan el máximo que se puede calcular. Reduce el neto o las tarifas.");
  });

  it("ignores malformed values belonging to the inactive pricing mode", () => {
    const formulaOk = calculateChannelPricingPreview(
      input({ pricingMode: "FORMULA", manualPriceCents: "not-a-number" }),
    );
    expect(formulaOk.status).toBe("success");

    const manualOk = calculateChannelPricingPreview(
      input({
        pricingMode: "MANUAL",
        targetNetCents: "not-a-number",
        manualPriceCents: "1500000",
      }),
    );
    expect(manualOk.status).toBe("success");
  });

  it("formats COP and percentages without losing exact decimal values", () => {
    expect(formatChannelCopCents(123_456n)).toBe("$ 1.234,56");
    expect(formatChannelCopCents(100_050n)).toBe("$ 1.000,50");
    expect(formatChannelCopCents(100n)).toBe("$ 1");
    expect(formatChannelPercentage(1)).toBe("0,01 %");
    expect(formatChannelPercentage(1051n)).toBe("10,51 %");
    expect(formatChannelPercentage(10_000)).toBe("100 %");
    expect(() => formatChannelPercentage(0.5)).toThrow(RangeError);
    expect(() => formatChannelCopCents(-1n)).toThrow(RangeError);
  });
});

describe("U2 channel connection numeric defenses", () => {
  function textInput(
    value: string,
    selectionStart = value.length,
    selectionEnd = selectionStart,
  ): HTMLInputElement {
    return { value, selectionStart, selectionEnd } as HTMLInputElement;
  }

  it("renders Client ID as numeric text without changing credentials or redirect data", () => {
    const redirectUri = "https://mundonettech.co/admin/canales/mercado-libre/callback";
    const html = renderToStaticMarkup(
      createElement(ChannelConnectionForm, { environment: "LOCAL", redirectUri }),
    );
    const clientId = html.match(/<input[^>]*id="channel-client-id-new"[^>]*>/)?.[0];

    expect(clientId).toContain('type="text"');
    expect(clientId).toContain('inputMode="numeric"');
    expect(clientId).toContain('pattern="[0-9]{5,64}"');
    expect(clientId).toContain('minLength="5"');
    expect(clientId).toContain('maxLength="64"');
    expect(html).toContain('name="clientSecret"');
    expect(html).toContain('type="password"');
    expect(html).toContain(redirectUri);
  });

  it("sanitizes fallback changes and caps Client ID at 64 ASCII digits", () => {
    expect(sanitizeChannelClientIdDigits(" 123456789 ")).toBe("123456789");
    expect(sanitizeChannelClientIdDigits("12a-34.5")).toBe("12345");
    expect(sanitizeChannelClientIdDigits("１２3٤5")).toBe("35");
    expect(sanitizeChannelClientIdDigits("9".repeat(70))).toHaveLength(64);
  });

  it("accepts valid pasted or dropped digits at the caret and when replacing a selection", () => {
    expect(channelClientIdWithInsertedText(textInput("123"), " 456 ")).toBe("123456");
    expect(channelClientIdWithInsertedText(textInput("99999", 0, 5), "12345")).toBe("12345");
    expect(channelClientIdWithInsertedText(textInput(""), "9".repeat(64))).toHaveLength(64);
  });

  it.each(["12A45", "-12345", "12.345", "１２３４５", ""])(
    "rejects an invalid Client ID insertion: %s",
    (inserted) => {
      expect(channelClientIdWithInsertedText(textInput(""), inserted)).toBeNull();
    },
  );

  it("rejects Client ID insertions that exceed 64 digits", () => {
    expect(channelClientIdWithInsertedText(textInput(""), "9".repeat(65))).toBeNull();
    expect(channelClientIdWithInsertedText(textInput("9".repeat(64)), "0")).toBeNull();
  });
});
