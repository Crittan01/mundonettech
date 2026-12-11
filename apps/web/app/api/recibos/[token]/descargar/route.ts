import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents } from "@mundonettech/core";
import {
  consumeOperationRateLimit,
  OperationRateLimitError,
  ReceiptBalanceError,
  type OrderStatus,
  type PaymentStatus,
} from "@mundonettech/db";

import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { hashCartToken } from "@/lib/cart-token";
import { orderService } from "@/lib/checkout";
import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const privateNoIndexHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
} as const;

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "En validación",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  COMPLETED: "Completado",
};

const paymentStatusLabels: Record<PaymentStatus, string> = {
  UNPAID: "Pago pendiente",
  PARTIALLY_PAID: "Pago parcial",
  PAID: "Pagado",
  PARTIALLY_REFUNDED: "Reembolso parcial",
  REFUNDED: "Reembolsado",
  FAILED: "Pago fallido",
};

const fulfillmentMethodLabels: Record<string, string> = {
  HOME_DELIVERY: "Envío nacional a domicilio",
  LOCAL_DELIVERY: "Entrega propia en Bogotá",
  CLICK_COLLECT: "Recogida en sede",
};

const taxRegimeLabels: Record<string, string> = {
  NO_RESPONSABLE_IVA: "No responsable de IVA",
  RESPONSABLE_IVA: "Responsable de IVA",
};

const taxRuleLabels: Record<string, string> = {
  NOT_RESPONSABLE: "Régimen no responsable de IVA",
  STANDARD: "Tarifa general",
  EXEMPT: "Exento (0 %)",
  EXCLUDED: "Excluido",
  UVT_EXCLUDED_WITHIN_LIMIT: "Excluido por tope UVT",
  UVT_STANDARD_ABOVE_LIMIT: "Gravado sobre tope UVT",
};

const bogotaDateTimeFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

function formatBogotaTimestamp(value: string | Date): string {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return singleLine(String(value));
  return `${bogotaDateTimeFormatter.format(parsed)} (hora de Colombia)`;
}

function formatRatePercent(bps: number): string {
  return formatPercentageBps(BigInt(bps));
}

function formatDestinationCity(municipality: string, department: string): string {
  const m = singleLine(municipality).trim();
  const d = singleLine(department).trim();
  if (!d || m.toLocaleLowerCase("es-CO") === d.toLocaleLowerCase("es-CO")) return m;
  return `${m}, ${d}`;
}

function singleLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ");
}

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...privateNoIndexHeaders, Allow: "GET" } },
  );
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/recibos/[token]/descargar">,
) {
  const { token } = await params;
  let tokenHash: Uint8Array;
  try {
    tokenHash = hashCartToken(token);
  } catch (error) {
    if (error instanceof TypeError) {
      return Response.json(
        { error: "Comprobante no encontrado." },
        { status: 404, headers: privateNoIndexHeaders },
      );
    }
    throw error;
  }
  try {
    const { ipHash } = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "receipt.download.ip",
      subject: { type: "IP" },
      ipHash,
      limit: 60,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return Response.json(
        { error: "Demasiadas solicitudes. Intenta nuevamente en un momento." },
        {
          status: 429,
          headers: { ...privateNoIndexHeaders, "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    return Response.json(
      { error: "Descarga del comprobante no disponible temporalmente." },
      { status: 503, headers: privateNoIndexHeaders },
    );
  }
  let receipt;
  try {
    receipt = await orderService().getReceiptByToken(tokenHash);
  } catch (error) {
    if (error instanceof ReceiptBalanceError) {
      return Response.json(
        { error: "La verificación del comprobante falló y quedó en revisión operativa." },
        { status: 409, headers: privateNoIndexHeaders },
      );
    }
    return Response.json(
      { error: "Descarga del comprobante no disponible temporalmente." },
      { status: 500, headers: privateNoIndexHeaders },
    );
  }
  if (!receipt) {
    return Response.json(
      { error: "Comprobante no encontrado." },
      { status: 404, headers: privateNoIndexHeaders },
    );
  }
  const regimeLabel = Object.hasOwn(taxRegimeLabels, receipt.taxRegime)
    ? taxRegimeLabels[receipt.taxRegime]!
    : singleLine(receipt.taxRegime);
  const orderStatusLabel = Object.hasOwn(orderStatusLabels, receipt.orderStatus)
    ? orderStatusLabels[receipt.orderStatus]
    : singleLine(receipt.orderStatus);
  const paymentStatusLabel = Object.hasOwn(paymentStatusLabels, receipt.paymentStatus)
    ? paymentStatusLabels[receipt.paymentStatus]
    : singleLine(receipt.paymentStatus);
  const fulfillmentLabel = Object.hasOwn(fulfillmentMethodLabels, receipt.fulfillmentMethod)
    ? fulfillmentMethodLabels[receipt.fulfillmentMethod]!
    : singleLine(receipt.fulfillmentMethod);
  const destinationParts = [
    receipt.pickupLocationName ? `Sede: ${singleLine(receipt.pickupLocationName)}` : null,
    receipt.addressLine1Snapshot ? singleLine(receipt.addressLine1Snapshot) : null,
    receipt.addressLine2Snapshot ? singleLine(receipt.addressLine2Snapshot) : null,
    receipt.neighborhoodSnapshot ? `Barrio ${singleLine(receipt.neighborhoodSnapshot)}` : null,
    formatDestinationCity(receipt.municipalityNameSnapshot, receipt.departmentNameSnapshot),
    receipt.postalCodeSnapshot ? `CP ${singleLine(receipt.postalCodeSnapshot)}` : null,
  ].filter((part): part is string => Boolean(part && part.trim().length > 0));
  const hasDiscount = BigInt(receipt.discountCents) > 0n;
  const lines = [
    `COMPROBANTE DE COMPRA NO FISCAL — ${singleLine(storeConfig.name)} (${singleLine(storeConfig.domain)})`,
    `${singleLine(receipt.receiptNumber)} · Pedido ${singleLine(receipt.orderNumber)}`,
    `Emitido: ${formatBogotaTimestamp(receipt.issuedAt)}`,
    `Estado del pedido: ${orderStatusLabel}`,
    `Estado del pago: ${paymentStatusLabel}`,
    `Modalidad de entrega: ${fulfillmentLabel}`,
    `Régimen tributario: ${regimeLabel}`,
    "",
    `Cliente: ${singleLine(receipt.recipientNameSnapshot)}`,
    `Correo: ${singleLine(receipt.emailSnapshot)}`,
    `Teléfono: ${singleLine(receipt.phoneE164Snapshot)}`,
    `Destino: ${destinationParts.join(", ")}`,
    ...(receipt.deliveryNotesSnapshot
      ? [`Notas de entrega: ${singleLine(receipt.deliveryNotesSnapshot)}`]
      : []),
    `Promesa de entrega: ${formatBogotaTimestamp(receipt.deliveryPromiseAt)}`,
    "",
    "PRODUCTOS",
    ...receipt.items.flatMap((item) => [
      `${singleLine(item.titleSnapshot)} · Ref. ${singleLine(item.skuSnapshot)}`,
      `${item.quantity} x ${formatCopCents(item.unitPriceCents)} · descuento ${formatCopCents(item.discountCents)} · IVA ${formatCopCents(item.taxCents)} · total ${formatCopCents(item.totalCents)}`,
      ...item.taxLines.map(
        (tax) =>
          `  ${singleLine(tax.taxGroupName || tax.taxGroupCode)} · regla ${Object.hasOwn(taxRuleLabels, tax.rule) ? taxRuleLabels[tax.rule]! : singleLine(tax.rule)} · tarifa ${formatRatePercent(tax.appliedRateBps)} · base ${formatCopCents(tax.taxableBaseCents)} · IVA ${formatCopCents(tax.taxCents)}`,
      ),
    ]),
    "",
    `Subtotal: ${formatCopCents(receipt.subtotalCents)}`,
    ...(hasDiscount
      ? [
          `Descuentos${receipt.couponCodeSnapshot ? ` (${singleLine(receipt.couponCodeSnapshot)})` : ""}: -${formatCopCents(receipt.discountCents)}`,
        ]
      : [`Descuentos: ${formatCopCents(receipt.discountCents)}`]),
    `IVA: ${formatCopCents(receipt.taxCents)}`,
    `Entrega: ${formatCopCents(receipt.shippingCents)}`,
    `TOTAL: ${formatCopCents(receipt.totalCents)}`,
    "",
    "Este documento no es factura electrónica ni acredita recaudo cuando el estado del pago figura pendiente.",
  ];
  const safeFilename =
    receipt.receiptNumber.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 128) || "comprobante";
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      ...privateNoIndexHeaders,
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename}.txt"`,
    },
  });
}

export const HEAD = methodNotAllowed;
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
