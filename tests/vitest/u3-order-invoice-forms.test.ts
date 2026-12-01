import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/numeric-utils",
  async () => import("../../apps/web/components/forms/numeric-utils"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/admin-presenters", async () => import("../../apps/web/lib/admin-presenters"));
vi.mock("@/lib/actions/admin-logistics", () => ({
  assignShipmentSerialsAction: vi.fn(),
  dispatchShipmentAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-operations", () => ({
  requestOrderRefundAction: vi.fn(),
  transitionOrderRefundAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-payments", () => ({ completeCompensationAction: vi.fn() }));
vi.mock("@/lib/actions/admin-invoices", () => ({
  prepareCreditNoteAction: vi.fn(),
  prepareInvoiceAction: vi.fn(),
  transmitCreditNoteAction: vi.fn(),
  transmitInvoiceAction: vi.fn(),
}));

import {
  FiscalOperationForm,
  fiscalOperationIdError,
} from "../../apps/web/components/admin/fiscal-operation-forms";
import {
  OrderCompensationForm,
  OrderDispatchShipmentForm,
  RefundTransitionForm,
  RequestRefundForm,
  compensationExternalIdError,
  dispatchDriverNameError,
  parseRefundQuantity,
  refundNoteError,
  refundShippingError,
  serialIdentityError,
} from "../../apps/web/components/admin/order-operations-forms";

const validImei = "353915105440111";

describe("U3 serial and IMEI validation", () => {
  it("accepts a printable serial and an IMEI with a valid Luhn check digit", () => {
    expect(serialIdentityError("SN-PORTATIL-0001.A", validImei)).toBeUndefined();
    expect(serialIdentityError("SERIAL-SIN-IMEI", null)).toBeUndefined();
  });

  it.each(["", " SERIAL-1", "SERIAL-1 ", "SERIAL\n1", "x".repeat(121)])(
    "rejects a serial outside the persisted domain: %j",
    (serial) => {
      expect(serialIdentityError(serial, null)).toMatch(/serial/i);
    },
  );

  it.each(["353915105440112", "35391510544011", "35391510544011A", "000000000000000"])(
    "rejects an invalid IMEI before assignment: %s",
    (imei) => {
      expect(serialIdentityError("SERIAL-VALIDO", imei)).toMatch(/15 dígitos.*Luhn/);
    },
  );

  it("links an invalid IMEI to its checkbox and blocks submission in SSR", () => {
    const shipmentId = randomUUID();
    const variantId = randomUUID();
    const invalidUnitId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(OrderDispatchShipmentForm, {
        shipmentId,
        flex: false,
        items: [{ variantId, title: "Equipo serializado", quantity: 1, trackSerial: true }],
        serialUnits: [
          {
            id: invalidUnitId,
            serial: "SERIAL-VALIDO",
            imei: "353915105440112",
            variantId,
            shipmentId,
          },
        ],
      }),
    );

    expect(html).toContain(`id="serial-unit-${invalidUnitId}-error"`);
    expect(html).toContain(`aria-describedby="serial-unit-${invalidUnitId}-error"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Guardar asignación de seriales");
    expect(html).toMatch(/disabled=""[^>]*>Guardar asignación de seriales<\/button>/);
    expect(html).toContain(
      "El IMEI debe tener 15 dígitos y un dígito de verificación Luhn válido.",
    );
  });

  it("flags duplicate serials/IMEIs, per-variant coverage mismatches and flex driver fields", () => {
    expect(dispatchDriverNameError("Ana Pérez")).toBeUndefined();
    expect(dispatchDriverNameError("   ")).toMatch(/nombre verificado/);
    expect(dispatchDriverNameError("A")).toMatch(/2 y 200/);
    expect(dispatchDriverNameError("Ana\nPérez")).toMatch(/caracteres de control/);

    const shipmentId = randomUUID();
    const variantId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(OrderDispatchShipmentForm, {
        shipmentId,
        flex: true,
        items: [{ variantId, title: "Teléfono Pro", quantity: 1, trackSerial: true }],
        serialUnits: [
          { id: randomUUID(), serial: "SN-DUP", imei: validImei, variantId, shipmentId },
          { id: randomUUID(), serial: "SN-DUP", imei: validImei, variantId, shipmentId },
        ],
      }),
    );

    expect(html).toContain("Seleccionadas 2 de 1 unidad.");
    expect(html).toContain("Este serial está duplicado en la selección del envío.");
    expect(html).toContain("Teléfono del conductor");
    expect(html).toContain("+57");
    expect(html).toMatch(/disabled=""[^>]*>Asignar seriales y despachar entrega propia<\/button>/);
  });

  it("serializes only a complete valid preassignment without changing shipment or unit IDs", () => {
    const shipmentId = randomUUID();
    const variantId = randomUUID();
    const unitId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(OrderDispatchShipmentForm, {
        shipmentId,
        flex: false,
        items: [{ variantId, title: "Equipo serializado", quantity: 1, trackSerial: true }],
        serialUnits: [
          { id: unitId, serial: "SERIAL-VALIDO", imei: validImei, variantId, shipmentId },
        ],
      }),
    );

    expect(html).toContain(`name="shipmentId" value="${shipmentId}"`);
    expect(html).toContain(`name="serialUnitIds" value="[&quot;${unitId}&quot;]"`);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain("El IMEI debe tener");
  });
});

describe("U3 refund validation", () => {
  it("parses only safe integers within the exact remaining quantity", () => {
    expect(parseRefundQuantity(undefined, 2)).toBe(0);
    expect(parseRefundQuantity("0", 2)).toBe(0);
    expect(parseRefundQuantity("2", 2)).toBe(2);
    for (const value of ["", "3", "-1", "1,5", "1e2", "abc"]) {
      expect(parseRefundQuantity(value, 2), value).toBeNull();
    }
    expect(parseRefundQuantity("1", -1)).toBeNull();
  });

  it("allows shipping only with the complete remaining refund", () => {
    expect(refundShippingError(1, 2, false)).toBeUndefined();
    expect(refundShippingError(2, 2, true)).toBeUndefined();
    expect(refundShippingError(1, 2, true)).toMatch(/todas las unidades pendientes/);
    expect(refundShippingError(0, 0, true)).toMatch(/todas las unidades pendientes/);
  });

  it("validates note boundaries without exposing storage units", () => {
    expect(refundNoteError("")).toBeUndefined();
    expect(refundNoteError("Nota auditable")).toBeUndefined();
    expect(refundNoteError("x".repeat(500))).toBeUndefined();
    expect(refundNoteError("x".repeat(501))).toMatch(/500 caracteres/);
    expect(refundNoteError("Primera línea\nSegunda línea")).toMatch(/una sola línea/);
  });

  it("keeps manual compensation identifiers trimmed and bounded", () => {
    expect(compensationExternalIdError("ABC-123")).toBeUndefined();
    expect(compensationExternalIdError("  ABC-123  ")).toBeUndefined();
    expect(compensationExternalIdError("ab")).toMatch(/3 y 128/);
    expect(compensationExternalIdError("x".repeat(129))).toMatch(/3 y 128/);
    expect(compensationExternalIdError("ABC\n123")).toMatch(/caracteres de control/);
  });

  it("renders strict quantities, exact selection payload and note counters", () => {
    const orderId = randomUUID();
    const itemId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(RequestRefundForm, {
        orderId,
        idempotencyKey: "admin-refund:test-key",
        items: [{ id: itemId, title: "Equipo", quantity: 3, refundedQuantity: 1 }],
      }),
    );

    expect(html).toContain(`id="refund-quantity-${itemId}"`);
    expect(html).toMatch(new RegExp(`id="refund-quantity-${itemId}"[^>]*type="number"`));
    expect(html).toMatch(new RegExp(`id="refund-quantity-${itemId}"[^>]*inputMode="numeric"`));
    expect(html).toMatch(new RegExp(`id="refund-quantity-${itemId}"[^>]*min="0"`));
    expect(html).toMatch(new RegExp(`id="refund-quantity-${itemId}"[^>]*max="2"`));
    expect(html).toMatch(new RegExp(`id="refund-quantity-${itemId}"[^>]*step="1"`));
    expect(html).toContain('name="items" value="[]"');
    expect(html).toContain('name="idempotencyKey" value="admin-refund:test-key"');
    expect(html).toContain("0/500");
    expect(html).toContain('aria-describedby="refund-note-');
    expect(html).toContain("El importe se calcula en el servidor");
    expect(html).not.toMatch(/centavos|amountCents/);
  });

  it("adds counters to resolution notes and preserves transition identifiers", () => {
    const orderId = randomUUID();
    const refundId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(RefundTransitionForm, { orderId, refundId, transition: "reject" }),
    );

    expect(html).toContain(`name="orderId" value="${orderId}"`);
    expect(html).toContain(`name="refundId" value="${refundId}"`);
    expect(html).toContain('name="transition" value="reject"');
    expect(html).toContain("Nota de rechazo");
    expect(html).toContain("0/500");
  });

  it("renders the manual compensation contract with accessible help", () => {
    const transactionId = randomUUID();
    const html = renderToStaticMarkup(createElement(OrderCompensationForm, { transactionId }));

    expect(html).toContain(`name="transactionId" value="${transactionId}"`);
    expect(html).toContain(`id="external-${transactionId}-hint"`);
    expect(html).toContain(`aria-describedby="external-${transactionId}-hint"`);
    expect(html).toContain('maxLength="128"');
    expect(html).toContain('disabled=""');
  });
});

describe("U3 fiscal operation contracts", () => {
  it.each([
    ["prepare-invoice", "orderId", "Preparar factura"],
    ["transmit-invoice", "invoiceId", "Transmitir"],
    ["prepare-credit-note", "refundId", "Preparar nota crédito"],
    ["transmit-credit-note", "creditNoteId", "Conciliar"],
  ] as const)("preserves %s without inventing editable fiscal fields", (kind, field, label) => {
    const id = randomUUID();
    const html = renderToStaticMarkup(createElement(FiscalOperationForm, { kind, id, label }));

    expect(fiscalOperationIdError(id)).toBeUndefined();
    expect(html).toContain(`data-fiscal-operation="${kind}"`);
    expect(html).toMatch(new RegExp(`<input type="hidden"[^>]*name="${field}"[^>]*value="${id}"`));
    expect(html).toContain(label);
    expect(html).not.toContain('type="text"');
    expect(html).not.toContain("<textarea");
    expect(html).not.toMatch(/amountCents|centavos/);
  });

  it("blocks an invalid fiscal identifier inline before calling the action", () => {
    expect(fiscalOperationIdError("not-a-uuid")).toMatch(/Recarga la página/);
    const html = renderToStaticMarkup(
      createElement(FiscalOperationForm, {
        kind: "transmit-invoice",
        id: "not-a-uuid",
        label: "Conciliar",
      }),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("El identificador fiscal no es válido");
    expect(html).toContain('disabled=""');
    expect(html).toContain('name="invoiceId" value="not-a-uuid"');
  });
});
