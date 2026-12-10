import { createHash, randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as core from "../../packages/core/dist/index.js";
import * as dbModule from "../../packages/db/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import * as numericUtils from "../../apps/web/components/forms/numeric-utils";
import {
  BankTransferConfirmationForm,
  BlockIdentityForm,
  calculateCodRemittancePreview,
  CodRemittanceForm,
  CompensationForm,
  isPositiveSerializedPaymentAmount,
  RefundExecutionForm,
  StoreCreditAdjustmentForm,
  UnblockIdentityForm,
  VoidPaymentForm,
} from "../../apps/web/components/admin/payment-operations-forms";
import { loadActionModule } from "./a2-action-loader";

vi.mock("@/components/admin/ui/admin-confirm-dialog", () => ({ AdminConfirmDialog: () => null }));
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
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-payments", () => ({
  adjustStoreCreditAction: vi.fn(),
  blockIdentityAction: vi.fn(),
  completeCompensationAction: vi.fn(),
  confirmBankTransferAction: vi.fn(),
  executeRefundAction: vi.fn(),
  reconcileCodAction: vi.fn(),
  unblockIdentityAction: vi.fn(),
  voidPaymentAction: vi.fn(),
}));

const paymentAttemptId = randomUUID();
const operationKey = `admin-credit:${randomUUID()}`;

function codMarkup(expectedCents = "5237400"): string {
  return renderToStaticMarkup(
    createElement(CodRemittanceForm, { paymentAttemptId, expectedCents }),
  );
}

describe("U3 payment currency serialization", () => {
  it("renders human COP inputs while preserving both exact COD field names and values", () => {
    const html = codMarkup();

    expect(html).toContain("Recaudado (COP)");
    expect(html).toContain("Remitido (COP)");
    expect(html.match(/value="52.374"/g)).toHaveLength(2);
    expect(html).toMatch(/type="hidden"[^>]*name="collectedCents" value="5237400"/);
    expect(html).toMatch(/type="hidden"[^>]*name="remittedCents" value="5237400"/);
    expect(html).toContain('name="paymentAttemptId"');
    expect(html).toContain('aria-label="Diferencia de conciliación en vivo"');
    expect(html).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
  });

  it("keeps the maximum signed INT8 exact in both COD hidden inputs", () => {
    const maximum = "9223372036854775807";
    const html = codMarkup(maximum);

    expect(html).toContain(`name="collectedCents" value="${maximum}"`);
    expect(html).toContain(`name="remittedCents" value="${maximum}"`);
    expect(html.match(/value="92.233.720.368.547.758,07"/g)).toHaveLength(2);
  });

  it.each(["-1", "1.5", "9223372036854775808"])(
    "renders accessible errors and empty serialization for an invalid COD default: %s",
    (expectedCents) => {
      const html = codMarkup(expectedCents);

      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('role="alert"');
      expect(html).toContain('name="collectedCents" value=""');
      expect(html).toContain('name="remittedCents" value=""');
      expect(html).toContain("Pendiente de calcular");
      expect(html).not.toMatch(/centavos/i);
    },
  );

  it("uses a COP control for store credit and keeps idempotency separate from the amount", () => {
    const html = renderToStaticMarkup(createElement(StoreCreditAdjustmentForm, { operationKey }));

    expect(html).toContain("Monto del ajuste (COP)");
    expect(html).toContain('id="credit-amount"');
    expect(html).toMatch(/type="hidden"[^>]*name="amountCents" value=""/);
    expect(html).toContain(`type="hidden" name="operationKey" value="${operationKey}"`);
    expect(html).toContain("Impacta en: ");
    expect(html).toContain("Saldo disponible del cliente y libro auditable de crédito de tienda");
    expect(html).toContain("0/500");
    expect(html).toContain('noValidate=""');
    expect(html).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
  });

  it("renders remaining payment forms with inline validation contracts and zero raw units", () => {
    const attemptId = randomUUID();
    const txId = randomUUID();
    const refundId = randomUUID();
    const blockedId = randomUUID();

    const bankHtml = renderToStaticMarkup(
      createElement(BankTransferConfirmationForm, { paymentAttemptId: attemptId }),
    );
    expect(bankHtml).toContain(`name="paymentAttemptId" value="${attemptId}"`);
    expect(bankHtml).toContain('name="externalReference"');
    expect(bankHtml).toContain('noValidate=""');

    const compHtml = renderToStaticMarkup(createElement(CompensationForm, { transactionId: txId }));
    expect(compHtml).toContain(`name="transactionId" value="${txId}"`);
    expect(compHtml).toContain('name="externalId"');

    const blockHtml = renderToStaticMarkup(createElement(BlockIdentityForm));
    expect(blockHtml).toContain('id="blocked-identity"');
    expect(blockHtml).toContain('name="identity"');
    expect(blockHtml).toContain("0/500");
    expect(blockHtml).toContain('noValidate=""');

    const refundHtml = renderToStaticMarkup(
      createElement(RefundExecutionForm, { refundId, requiresApproval: true }),
    );
    expect(refundHtml).toContain("Aprobar y ejecutar reembolso");

    const voidHtml = renderToStaticMarkup(
      createElement(VoidPaymentForm, { paymentAttemptId: attemptId }),
    );
    expect(voidHtml).toContain("Solicitar anulación");

    const unblockHtml = renderToStaticMarkup(
      createElement(UnblockIdentityForm, { blockedIdentityId: blockedId }),
    );
    expect(unblockHtml).toContain("Desactivar bloqueo");
  });
});

describe("U3 COD live difference and validators", () => {
  it("accepts an exact zero difference as reconciled only when both values match the order", () => {
    expect(calculateCodRemittancePreview("5237400", "5237400", "5237400")).toMatchObject({
      status: "reconciled",
      tone: "success",
      differenceCents: 0n,
      formattedDifference: "$ 0",
      matchesExpected: true,
    });
  });

  it("keeps a zero difference as a discrepancy when the amounts differ from the order", () => {
    const preview = calculateCodRemittancePreview("90000", "90000", "100000");

    expect(preview).toMatchObject({
      status: "balanced-discrepancy",
      tone: "warning",
      differenceCents: 0n,
      formattedDifference: "$ 0",
      matchesExpected: false,
    });
    expect(preview.guidance).toContain("no se acreditará el pago");
  });

  it("calculates a positive difference with exact decimal COP formatting", () => {
    expect(calculateCodRemittancePreview("123456", "100000", "100000")).toMatchObject({
      status: "positive",
      differenceCents: 23456n,
      formattedDifference: "$ 234,56",
      matchesExpected: false,
    });
  });

  it("calculates a negative difference without changing its financial meaning", () => {
    expect(calculateCodRemittancePreview("1", "5237401", "5237400")).toMatchObject({
      status: "negative",
      differenceCents: -5237400n,
      formattedDifference: "-$ 52.374",
      matchesExpected: false,
    });
  });

  it("supports the complete positive and negative INT8 difference range", () => {
    const maximum = "9223372036854775807";
    expect(calculateCodRemittancePreview(maximum, "0", maximum)).toMatchObject({
      status: "positive",
      differenceCents: 9223372036854775807n,
      formattedDifference: "$ 92.233.720.368.547.758,07",
    });
    expect(calculateCodRemittancePreview("0", maximum, maximum)).toMatchObject({
      status: "negative",
      differenceCents: -9223372036854775807n,
      formattedDifference: "-$ 92.233.720.368.547.758,07",
    });
  });

  it.each(["", "-1", "1.5", "1e3", "abc", "9223372036854775808"])(
    "does not calculate or throw for an invalid serialized amount: %s",
    (value) => {
      expect(calculateCodRemittancePreview(value, "100", "100")).toMatchObject({
        status: "incomplete",
        differenceCents: null,
        formattedDifference: null,
        matchesExpected: null,
      });
      expect(calculateCodRemittancePreview("100", value, "100").status).toBe("incomplete");
      expect(calculateCodRemittancePreview("100", "100", value).status).toBe("incomplete");
    },
  );

  it.each(["1", "100", "9223372036854775807"])(
    "accepts a positive store-credit amount: %s",
    (value) => {
      expect(isPositiveSerializedPaymentAmount(value)).toBe(true);
    },
  );

  it.each(["", "0", "-1", "0,01", "1.5", "1e3", "abc", "9223372036854775808"])(
    "rejects an invalid or zero store-credit amount: %s",
    (value) => {
      expect(isPositiveSerializedPaymentAmount(value)).toBe(false);
    },
  );
});

class TestAdminAuthorizationError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const reconcile = vi.fn(async () => ({ status: "RECONCILED" }));
const adjust = vi.fn(async () => ({ availableCents: "123456", heldCents: "0" }));
const revalidatePath = vi.fn();
const getAdminSession = vi.fn();
const getRequestSecurityContext = vi.fn();
const database = {
  paymentAttempt: {
    findUnique: vi.fn(async () => ({ orderId: randomUUID() })),
  },
  customer: {
    findFirst: vi.fn(async () => ({ id: randomUUID() })),
  },
};
const actions = loadActionModule<
  Record<string, (previous: ActionState, formData: FormData) => Promise<ActionState>>
>("admin-payments", {
  "@mundonettech/core": core,
  "@mundonettech/db": dbModule,
  "@mundonettech/integrations": integrations,
  "next/cache": { revalidatePath, updateTag: vi.fn() },
  "@/components/forms/numeric-utils": numericUtils,
  "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formSnapshot, formString },
  "@/lib/db": { getDatabase: () => database },
  "@/lib/integrations": {
    paymentService: () => ({ setCodEnabled: vi.fn() }),
    codReconciliationService: () => ({ reconcile }),
    paymentRefundService: () => ({}),
    storeCreditService: () => ({ adjust }),
    blockedIdentityService: () => ({}),
  },
  "@/lib/payment-identities": {
    documentIdentityHash: vi.fn(),
    emailIdentityHash: vi.fn(),
    phoneIdentityHash: vi.fn(),
  },
  "@/lib/security/admin-auth": {
    AdminAuthorizationError: TestAdminAuthorizationError,
    getAdminSession,
  },
  "@/lib/security/request-context": { getRequestSecurityContext },
});

function makeForm(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

function codForm(collectedCents: string, remittedCents: string): FormData {
  return makeForm({
    carrier: "Transportadora U3",
    reference: `REM-U3-${randomUUID()}`,
    paymentAttemptId,
    collectedCents,
    remittedCents,
    carrierReference: `GUIA-U3-${randomUUID()}`,
  });
}

function creditForm(amountCents: string): FormData {
  return makeForm({
    customerEmail: "cliente-u3@example.test",
    type: "GRANT",
    amountCents,
    operationKey,
    reason: "Abono de prueba unitaria U3",
  });
}

describe("U3 payment Server Action money boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAdminSession.mockResolvedValue({ profile: { id: randomUUID(), role: "SUPERADMIN" } });
    getRequestSecurityContext.mockResolvedValue({
      ipHash: createHash("sha256").update("u3-payments").digest(),
      userAgentHash: createHash("sha256").update("u3-payments-ua").digest(),
    });
    database.paymentAttempt.findUnique.mockResolvedValue({ orderId: randomUUID() });
    database.customer.findFirst.mockResolvedValue({ id: randomUUID() });
  });

  it("forwards exact COD bigint values, including zero, after RBAC and recent MFA", async () => {
    const result = await actions.reconcileCodAction!(
      { status: "idle", message: "" },
      codForm("123456", "0"),
    );

    expect(result.status).toBe("success");
    expect(getAdminSession).toHaveBeenCalledWith({
      permission: "payments:write",
      requireRecentMfa: true,
    });
    expect(reconcile).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [expect.objectContaining({ collectedCents: 123456n, remittedCents: 0n })],
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/admin/pagos");
  });

  it("forwards the exact store-credit bigint and operation key without float conversion", async () => {
    const result = await actions.adjustStoreCreditAction!(
      { status: "idle", message: "" },
      creditForm("123456"),
    );

    expect(result.status).toBe("success");
    expect(result.message).toBe("Saldo actualizado: $ 1.234,56 disponibles y $ 0 retenidos.");
    expect(adjust).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 123456n, operationKey, type: "GRANT" }),
    );
  });

  it("reports COD discrepancy without accrediting payment and propagates mfaStale", async () => {
    reconcile.mockResolvedValueOnce({ status: "DISCREPANCY" });
    const discrepancy = await actions.reconcileCodAction!(
      { status: "idle", message: "" },
      codForm("120000", "100000"),
    );
    expect(discrepancy.status).toBe("success");
    expect(discrepancy.message).toContain("discrepancia");

    getAdminSession.mockRejectedValueOnce(new TestAdminAuthorizationError("MFA_STALE"));
    const stale = await actions.reconcileCodAction!(
      { status: "idle", message: "" },
      codForm("120000", "100000"),
    );
    expect(stale.status).toBe("error");
    expect(stale.mfaStale).toBe(true);
  });

  it("rejects undeclared, duplicate and __proto__ fields in closed payment forms", async () => {
    const extra = creditForm("1000");
    extra.set("unexpected", "1");
    expect(
      (await actions.adjustStoreCreditAction!({ status: "idle", message: "" }, extra)).status,
    ).toBe("error");

    const duplicate = creditForm("1000");
    duplicate.append("amountCents", "2000");
    expect(
      (await actions.adjustStoreCreditAction!({ status: "idle", message: "" }, duplicate)).status,
    ).toBe("error");

    const proto = creditForm("1000");
    proto.set("__proto__", "polluted");
    expect(
      (await actions.adjustStoreCreditAction!({ status: "idle", message: "" }, proto)).status,
    ).toBe("error");
    expect(adjust).not.toHaveBeenCalled();
  });

  it.each(["0,01", "1.5", "1e3", "-1", "9223372036854775808"])(
    "rejects invalid serialized credit input before calling the service: %s",
    async (amountCents) => {
      const result = await actions.adjustStoreCreditAction!(
        { status: "idle", message: "" },
        creditForm(amountCents),
      );

      expect(result.status).toBe("error");
      expect(result.message).not.toMatch(/centavos|\bbps\b/i);
      expect(adjust).not.toHaveBeenCalled();
    },
  );

  it("preserves the positive-only store-credit domain rule and uses business language on failure", async () => {
    adjust.mockRejectedValueOnce(
      new integrations.PaymentValidationError("positive amount required"),
    );

    const result = await actions.adjustStoreCreditAction!(
      { status: "idle", message: "" },
      creditForm("0"),
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("importes en pesos colombianos");
    expect(result.message).not.toMatch(/centavos/i);
    expect(adjust).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 0n }));
  });
});
