import {
  calculateMercadoLibreOfferPrice,
  ChannelPricingError,
  maxSignedBigInt,
  mercadoLibreCopDeadZoneEndCents,
  mercadoLibreCopFreeShippingThresholdCents,
  type ChannelOfferPricingModeValue,
  type ChannelPricingResult,
} from "@mundonettech/core";

export interface ChannelPricingPreviewInput {
  readonly pricingMode: ChannelOfferPricingModeValue;
  readonly targetNetCents: string;
  readonly manualPriceCents: string;
  readonly commissionBps: string;
  readonly fixedFeeCents: string;
  readonly shippingCostCents: string;
}

export type ChannelPricingPreview =
  | {
      readonly status: "incomplete";
      readonly message: string;
    }
  | {
      readonly status: "error";
      readonly field: "commission" | "manualPrice" | null;
      readonly message: string;
    }
  | {
      readonly status: "success";
      readonly result: ChannelPricingResult;
      readonly commissionPercentage: string;
      readonly targetNetCents: bigint | null;
    };

type ParsedInteger =
  | { readonly ok: true; readonly value: bigint | null }
  | { readonly ok: false; readonly message: string };

function parseSerializedInteger(value: string, message: string): ParsedInteger {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^[0-9]+$/.test(trimmed)) return { ok: false, message };
  const parsed = BigInt(trimmed);
  if (parsed > maxSignedBigInt) {
    return { ok: false, message: "El valor supera el máximo permitido." };
  }
  return { ok: true, value: parsed };
}

export function formatChannelCopCents(value: bigint): string {
  if (value < 0n || value > maxSignedBigInt) {
    throw new RangeError("Channel COP value must fit a non-negative signed INT8.");
  }
  const whole = (value / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = (value % 100n).toString().padStart(2, "0");
  return `$ ${whole}${fraction === "00" ? "" : `,${fraction}`}`;
}

export function formatChannelPercentage(value: number | bigint): string {
  if (typeof value === "number" && !Number.isInteger(value)) {
    throw new RangeError("Channel percentage must be an integer.");
  }
  const bps = BigInt(value);
  if (bps < 0n || bps > 10_000n) {
    throw new RangeError("Channel percentage must be between 0 and 100.");
  }
  const whole = (bps / 100n).toString();
  const fraction = (bps % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `,${fraction}` : ""} %`;
}

function previewError(
  error: ChannelPricingError,
  input: ChannelPricingPreviewInput,
  commissionBps: bigint,
  fixedFeeCents: bigint,
  shippingCostCents: bigint,
): Extract<ChannelPricingPreview, { status: "error" }> {
  if (error.code === "PRICE_DEAD_ZONE") {
    const deadZoneEndCents = mercadoLibreCopDeadZoneEndCents({
      commissionBps: Number(commissionBps),
      fixedFeeCents,
      shippingCostCents,
    });
    return {
      status: "error",
      field: "manualPrice",
      message: `Este precio reduciría tu neto al cruzar ${formatChannelCopCents(mercadoLibreCopFreeShippingThresholdCents)}. Usa ${formatChannelCopCents(mercadoLibreCopFreeShippingThresholdCents - 100n)} o menos, o ${formatChannelCopCents(deadZoneEndCents)} o más.`,
    };
  }
  if (error.code === "NEGATIVE_NET") {
    return {
      status: "error",
      field: input.pricingMode === "MANUAL" ? "manualPrice" : null,
      message: "El precio no cubre la comisión ni las tarifas. Auméntalo o reduce los cargos.",
    };
  }
  return {
    status: "error",
    field: null,
    message:
      error.code === "MONEY_OVERFLOW"
        ? "Los valores superan el máximo que se puede calcular. Reduce el neto o las tarifas."
        : "Revisa el precio, la comisión y las tarifas para calcular la oferta.",
  };
}

export function calculateChannelPricingPreview(
  input: ChannelPricingPreviewInput,
): ChannelPricingPreview {
  const commission = parseSerializedInteger(input.commissionBps, "Ingresa una comisión válida.");
  if (!commission.ok) {
    return { status: "error", field: "commission", message: commission.message };
  }
  if (commission.value !== null && commission.value > 5_000n) {
    return {
      status: "error",
      field: "commission",
      message: "La comisión no puede superar 50 %.",
    };
  }
  const fixedFee = parseSerializedInteger(input.fixedFeeCents, "Ingresa un cargo fijo válido.");
  if (!fixedFee.ok) return { status: "error", field: null, message: fixedFee.message };
  const shipping = parseSerializedInteger(input.shippingCostCents, "Ingresa un flete válido.");
  if (!shipping.ok) return { status: "error", field: null, message: shipping.message };
  let targetNetValue: bigint | null = null;
  let manualPriceValue: bigint | null = null;
  if (input.pricingMode === "FORMULA") {
    const targetNet = parseSerializedInteger(
      input.targetNetCents,
      "Ingresa un neto objetivo válido.",
    );
    if (!targetNet.ok) return { status: "error", field: null, message: targetNet.message };
    targetNetValue = targetNet.value;
  } else {
    const manualPrice = parseSerializedInteger(
      input.manualPriceCents,
      "Ingresa un precio de venta válido.",
    );
    if (!manualPrice.ok) {
      return { status: "error", field: "manualPrice", message: manualPrice.message };
    }
    manualPriceValue = manualPrice.value;
  }

  const relevantAmount = input.pricingMode === "FORMULA" ? targetNetValue : manualPriceValue;
  if (
    commission.value === null ||
    fixedFee.value === null ||
    shipping.value === null ||
    relevantAmount === null
  ) {
    return {
      status: "incomplete",
      message: "Completa los campos para ver el precio, las tarifas y el neto estimado.",
    };
  }
  if (input.pricingMode === "MANUAL" && manualPriceValue !== null) {
    if (manualPriceValue <= 0n) {
      return {
        status: "error",
        field: "manualPrice",
        message: "El precio de venta debe ser mayor que $ 0.",
      };
    }
    if (manualPriceValue % 100n !== 0n) {
      return {
        status: "error",
        field: "manualPrice",
        message: "El precio de venta debe estar en pesos enteros, sin decimales.",
      };
    }
  }

  try {
    const result = calculateMercadoLibreOfferPrice({
      mode: input.pricingMode,
      targetNetCents: input.pricingMode === "FORMULA" ? targetNetValue : null,
      manualPriceCents: input.pricingMode === "MANUAL" ? manualPriceValue : null,
      commissionBps: Number(commission.value),
      fixedFeeCents: fixedFee.value,
      shippingCostCents: shipping.value,
    });
    return {
      status: "success",
      result,
      commissionPercentage: formatChannelPercentage(commission.value),
      targetNetCents: input.pricingMode === "FORMULA" ? targetNetValue : null,
    };
  } catch (error) {
    if (error instanceof ChannelPricingError) {
      return previewError(error, input, commission.value, fixedFee.value, shipping.value);
    }
    throw error;
  }
}
