import { createHash, createHmac, randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  normalizePhoneE164,
  optionalTrimmedText,
  phoneInputPattern,
} from "../../apps/web/lib/form-validation";

import { storeConfig } from "../../config/dist/store.config.js";
import * as core from "../../packages/core/dist/index.js";
import {
  IntegrationEnvironment,
  OperationRateLimitError,
  PaymentProvider,
} from "../../packages/db/dist/index.js";
import {
  computePackedPackage,
  InvoiceService,
  PaymentConflictError,
  PaymentNotFoundError,
  PaymentProviderError,
  PaymentValidationError,
  ShippingConflictError,
  ShippingProviderError,
  ShippingService,
} from "../../packages/integrations/dist/index.js";
import * as shippingOffers from "../../apps/web/lib/shipping-offers";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader";

const mocks = {
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
  redirect: vi.fn((path: string): never => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${path}` });
  }),
  checkout: vi.fn(),
  hasActiveCheckoutReplay: vi.fn(),
  getReceiptByToken: vi.fn(),
  localDeliveryQuotes: vi.fn(),
  prepareShippingQuoteContext: vi.fn(),
  quoteAveonlineRates: vi.fn(),
  paymentStart: vi.fn(),
  resumeWompiCheckout: vi.fn(),
  synchronize: vi.fn(),
  creditGet: vi.fn(),
  isBlocked: vi.fn(),
  optionalCustomerId: vi.fn(),
  clearCartAccessToken: vi.fn(),
  existingCartReference: vi.fn(),
  orderFindUnique: vi.fn(),
  cartFindUnique: vi.fn(),
  daneMunicipalityFindFirst: vi.fn(),
  storeSettingsFindUnique: vi.fn(),
  attemptFindMany: vi.fn(),
  transactionFindFirst: vi.fn(),
  attemptFindFirst: vi.fn(),
  listCredentials: vi.fn(),
  consumeRateLimit: vi.fn(),
  getRequestSecurityContext: vi.fn(),
  verifyTurnstileToken: vi.fn(),
  recordSecurityEvent: vi.fn(),
};

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;
const testShippingSecret = new Uint8Array(32).fill(11);
const moduleMocks: Record<string, unknown> = {
  "@mundonettech/config/store": { storeConfig },
  "@mundonettech/core": core,
  "@mundonettech/db": {
    OperationRateLimitError,
    PaymentProvider,
    consumeOperationRateLimit: mocks.consumeRateLimit,
  },
  "@mundonettech/integrations": {
    computePackedPackage,
    PaymentConflictError,
    PaymentNotFoundError,
    PaymentProviderError,
    PaymentValidationError,
    ShippingConflictError,
    ShippingProviderError,
  },
  "next/cache": { revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag },
  "next/navigation": { redirect: mocks.redirect },
  "@/lib/action-state": { actionError, closedFormObject, formSnapshot, formString },
  "@/lib/database-clock": { getDatabaseClock: async () => new Date() },
  "@/lib/cart": {
    clearCartAccessToken: mocks.clearCartAccessToken,
    existingCartReference: mocks.existingCartReference,
    optionalCustomerId: mocks.optionalCustomerId,
  },
  "@/lib/cart-token": { hashCartToken: () => new Uint8Array(32).fill(3) },
  "@/lib/checkout": {
    orderService: () => ({
      checkout: mocks.checkout,
      hasActiveCheckoutReplay: mocks.hasActiveCheckoutReplay,
      getReceiptByToken: mocks.getReceiptByToken,
      localDeliveryQuotes: mocks.localDeliveryQuotes,
      prepareShippingQuoteContext: mocks.prepareShippingQuoteContext,
    }),
    readCheckoutCartReference: async () =>
      (await mocks.existingCartReference()) ?? { accessTokenHash: new Uint8Array(32).fill(2) },
    receiptTokenForSubmission: () => "r".repeat(43),
  },
  "@/lib/checkout-errors": { checkoutMutationMessage: () => "No pudimos confirmar el pedido." },
  "@/lib/db": {
    getDatabase: () => ({
      order: { findUnique: mocks.orderFindUnique },
      cart: { findUnique: mocks.cartFindUnique },
      daneMunicipality: { findFirst: mocks.daneMunicipalityFindFirst },
      orderFulfillment: { findFirst: vi.fn(async () => null) },
      paymentAttempt: { findMany: mocks.attemptFindMany, findFirst: mocks.attemptFindFirst },
      paymentTransaction: { findFirst: mocks.transactionFindFirst },
      shipment: { findFirst: vi.fn(async () => null) },
      shipmentPackage: { findFirst: vi.fn(async () => null) },
      storeSettings: { findUnique: mocks.storeSettingsFindUnique },
    }),
  },
  "@/lib/env": { getSecurityEventPepper: () => new Uint8Array(32).fill(9) },
  "@/lib/form-validation": {
    normalizePhoneE164,
    optionalTrimmedText,
    phoneInputPattern,
  },
  "@/lib/integrations": {
    blockedIdentityService: () => ({ isBlocked: mocks.isBlocked }),
    getBankTransferInstructions: () => "Transferencia bancaria de prueba configurada",
    getIntegrationCredentialVault: () => ({
      list: mocks.listCredentials,
      forSystemProvider: () => ({ list: mocks.listCredentials }),
    }),
    getIntegrationEnvironment: () => "LOCAL",
    getPublicSiteUrl: () => "https://mundonettech.co",
    paymentService: () => ({
      start: mocks.paymentStart,
      resumeWompiCheckout: mocks.resumeWompiCheckout,
    }),
    shippingService: () => ({
      quoteAveonlineRates: mocks.quoteAveonlineRates,
    }),
    storeCreditService: () => ({ get: mocks.creditGet }),
    wompiWebhookService: () => ({ synchronize: mocks.synchronize }),
  },
  "@/lib/legal": {
    getConfiguredLegalDocument: (slug: string) => ({ slug, version: "2026-01", content: "legal" }),
  },
  "@/lib/payment-identities": {
    documentIdentityHash: (document: string) => documentHash(document),
    emailIdentityHash: () => new Uint8Array(32).fill(4),
    phoneIdentityHash: () => new Uint8Array(32).fill(5),
  },
  "@/lib/security/request-context": {
    getRequestSecurityContext: mocks.getRequestSecurityContext,
    recordSecurityEvent: mocks.recordSecurityEvent,
  },
  "@/lib/security/turnstile": {
    verifyTurnstileToken: mocks.verifyTurnstileToken,
  },
  "@/lib/shipping-offers": {
    ...shippingOffers,
    signShippingOffersToken: (
      input: Parameters<typeof shippingOffers.signShippingOffersToken>[0],
    ) => shippingOffers.signShippingOffersToken(input, testShippingSecret),
    verifyShippingOffersToken: (
      value: string,
      expected: Parameters<typeof shippingOffers.verifyShippingOffersToken>[1],
    ) => shippingOffers.verifyShippingOffersToken(value, expected, testShippingSecret),
  },
};
const checkoutActions = loadActionModule<Record<string, ServerAction>>("checkout", moduleMocks);
const paymentActions = loadActionModule<Record<string, ServerAction>>("payments", moduleMocks);

function requiredAction(registry: Record<string, ServerAction>, name: string): ServerAction {
  const action = registry[name];
  if (!action) throw new TypeError(`Missing Server Action export: ${name}`);
  return action;
}

const confirmCheckoutAction = requiredAction(checkoutActions, "confirmCheckoutAction");
const quoteLocalDeliveryAction = requiredAction(
  checkoutActions,
  "quoteLocalDeliveryAction",
) as unknown as (
  previous: ActionState,
  formData: FormData,
) => Promise<{
  status: string;
  message: string;
  quotes: readonly unknown[];
  retryAfterSeconds?: number;
}>;
const quoteCheckoutShippingAction = requiredAction(
  checkoutActions,
  "quoteCheckoutShippingAction",
) as unknown as (
  previous: ActionState,
  formData: FormData,
) => Promise<{
  status: string;
  message: string;
  offers: readonly shippingOffers.SerializedShippingOffer[];
  offersToken: string;
  estimated: boolean;
  retryAfterSeconds?: number;
}>;
const resumeWompiPaymentAction = requiredAction(paymentActions, "resumeWompiPaymentAction");
const startReceiptPaymentAction = requiredAction(paymentActions, "startReceiptPaymentAction");
const verifyWompiPaymentAction = requiredAction(paymentActions, "verifyWompiPaymentAction");

const idle: ActionState = { status: "idle", message: "" };
const orderId = "11111111-1111-4111-8111-111111111111";
const customerId = "22222222-2222-4222-8222-222222222222";
const otherCustomerId = "33333333-3333-4333-8333-333333333333";
const operationId = "44444444-4444-4444-8444-444444444444";
const submissionId = "55555555-5555-4555-8555-555555555555";
const paymentAttemptId = "66666666-6666-4666-8666-666666666666";
const credentialId = "77777777-7777-4777-8777-777777777777";
const token = "t".repeat(43);

function documentHash(document: string): Uint8Array {
  return Uint8Array.from(
    createHmac("sha256", new Uint8Array(32).fill(9))
      .update(`DOCUMENT:${document.toUpperCase()}`, "utf8")
      .digest(),
  );
}

function validShippingOffersToken(
  options: {
    readonly cartId?: string;
    readonly municipalityCode?: string;
    readonly nowMs?: number;
    readonly standard?: boolean;
  } = {},
): string {
  const standard = options.standard === true;
  return shippingOffers.signShippingOffersToken(
    {
      cartId: options.cartId ?? "cart-checkout-test",
      municipalityCode: options.municipalityCode ?? "05001",
      localityCode: "",
      offers: [
        {
          quoteId: standard ? core.STANDARD_CARRIER_CODE : "aveonline:1009",
          carrierCode: standard ? core.STANDARD_CARRIER_CODE : "coordinadora-mercantil",
          carrierName: standard ? "Envío estándar nacional" : "Coordinadora Mercantil",
          carrierId: standard ? core.STANDARD_CARRIER_CODE : "1009",
          ...(standard
            ? {}
            : {
                originLocationId: operationId,
                originMunicipalityCode: "11001",
                credentialId,
                credentialVersion: 1,
              }),
          shippingCents: "1450000",
          totalCents: "1590000",
          deliveryDays: 2,
          deliveryPromiseAt: new Date(Date.now() + 172_800_000).toISOString(),
          codEligible: !standard,
          isOwnCarrier: false,
          estimated: false,
          cutoffHour: null,
          note: null,
          reviewFingerprint: "a".repeat(64),
          ...(standard
            ? {}
            : {
                codTerms: {
                  quoteId: "aveonline:1009:cod:1590000",
                  shippingCents: "1450000",
                  totalCents: "1590000",
                  deliveryPromiseAt: new Date(Date.now() + 172_800_000).toISOString(),
                  reviewFingerprint: "a".repeat(64),
                },
              }),
        },
      ],
      ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    },
    testShippingSecret,
  );
}

function checkoutForm(document = "abc", documentType = "22"): FormData {
  const form = new FormData();
  form.set("submissionId", submissionId);
  form.set("turnstileToken", "valid-checkout-captcha");
  form.set("reviewFingerprint", "a".repeat(64));
  form.set("fulfillmentMethod", "HOME_DELIVERY");
  form.set("paymentMethod", "COD");
  form.set("wompiCredentialId", "");
  form.set("email", "cliente@example.co");
  form.set("givenName", "Nombre");
  form.set("familyName", "Apellido");
  form.set("recipientName", "Nombre Apellido");
  form.set("phoneE164", "+573001234567");
  form.set("buyerDocumentType", documentType);
  form.set("buyerDocumentNumber", document);
  form.set("buyerTaxRegime", "");
  form.set("departmentCode", "05");
  form.set("municipalityCode", "05001");
  form.set("addressLine1", "Calle 123 # 45-67");
  form.set("addressLine2", "");
  form.set("neighborhood", "");
  form.set("postalCode", "");
  form.set("clickCollectLocationId", "");
  form.set("localDeliveryZoneId", "");
  form.set("deliveryLatitude", "");
  form.set("deliveryLongitude", "");
  form.set("deliveryNotes", "");
  form.set("shippingOffersToken", validShippingOffersToken());
  form.set("selectedShippingQuoteId", "aveonline:1009");
  form.set("termsAccepted", "true");
  form.set("dataProcessingAccepted", "true");
  return form;
}

function receiptPaymentForm(paymentMethod: string): FormData {
  const form = new FormData();
  form.set("token", token);
  form.set("operationId", operationId);
  form.set("paymentMethod", paymentMethod);
  form.set("wompiCredentialId", "");
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.checkout.mockResolvedValue({
    orderId,
    orderNumber: "MNT-2026-0001",
    receiptNumber: "R-MNT-2026-0001",
    totalCents: "10000",
    paymentStatus: "UNPAID",
    replayed: false,
  });
  mocks.paymentStart.mockResolvedValue({ checkoutUrl: null, replayed: false });
  mocks.isBlocked.mockResolvedValue(false);
  mocks.hasActiveCheckoutReplay.mockResolvedValue(false);
  mocks.existingCartReference.mockResolvedValue({
    accessTokenHash: new Uint8Array(32).fill(2),
  });
  mocks.getReceiptByToken.mockResolvedValue({
    orderId,
    orderStatus: "CONFIRMED",
    paymentStatus: "UNPAID",
    totalCents: "10000",
    emailSnapshot: "cliente@example.co",
    phoneE164Snapshot: "+573001234567",
  });
  mocks.orderFindUnique.mockResolvedValue({ customerId, buyerDocumentNumberSnapshot: "abc" });
  mocks.cartFindUnique.mockResolvedValue({ id: "cart-checkout-test" });
  mocks.daneMunicipalityFindFirst.mockResolvedValue({
    code: "05001",
    name: "Medellín",
    department: { code: "05", name: "Antioquia" },
  });
  mocks.prepareShippingQuoteContext.mockResolvedValue({
    cartId: "cart-checkout-test",
    kind: "STOREFRONT",
    merchandiseTotalCents: 35_000_000n,
    standardShippingCents: 0n,
    deliveryPromiseDays: 3,
    timeZone: "America/Bogota",
    codEnabled: true,
    shippingConfigRaw: {},
    now: new Date("2026-12-10T15:00:00.000Z"),
    items: [
      {
        sku: "SSD-1TB",
        title: "SSD NVMe 1TB",
        quantity: 1,
        weightGrams: 300,
        lengthMillimeters: 180,
        widthMillimeters: 120,
        heightMillimeters: 40,
        unitDeclaredValueCents: 35_000_000n,
      },
    ],
    standardOfferFingerprint: "a".repeat(64),
    fingerprintForOffer: () => "a".repeat(64),
  });
  mocks.quoteAveonlineRates.mockResolvedValue({ configured: false, result: null });
  mocks.storeSettingsFindUnique.mockResolvedValue({ codEnabled: true });
  mocks.attemptFindMany.mockResolvedValue([]);
  mocks.optionalCustomerId.mockResolvedValue(customerId);
  mocks.creditGet.mockResolvedValue({ active: true, availableCents: "5000" });
  mocks.resumeWompiCheckout.mockResolvedValue({ checkoutUrl: "https://checkout.wompi.co/abc" });
  mocks.synchronize.mockResolvedValue({ status: "PROCESSED" });
  mocks.consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0, remaining: 1 });
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32).fill(6),
    userAgentHash: new Uint8Array(32).fill(7),
  });
  mocks.verifyTurnstileToken.mockImplementation(async (value: string) => {
    if (!value) throw new Error("Invalid security challenge.");
  });
  mocks.recordSecurityEvent.mockResolvedValue(undefined);
});

describe("MNT-SEC-001/002 — exploits de confirmación pública", () => {
  beforeEach(() => {
    mocks.getReceiptByToken.mockResolvedValue(null);
  });

  it("rechaza HOME_DELIVERY sin cotización aunque el fingerprint gratuito sea válido", async () => {
    const form = checkoutForm();
    form.set("shippingOffersToken", "");
    form.set("selectedShippingQuoteId", "");

    const result = await confirmCheckoutAction(idle, form).catch((error: unknown) => {
      if (error instanceof Error && error.message === "NEXT_REDIRECT") return null;
      throw error;
    });

    expect(result).toMatchObject({ status: "error" });
    expect(result?.message).toContain("cotización");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("rechaza una confirmación sin CAPTCHA antes de crear la orden COD", async () => {
    const form = checkoutForm();
    form.delete("turnstileToken");
    form.set("fulfillmentMethod", "CLICK_COLLECT");
    form.set("clickCollectLocationId", operationId);

    const result = await confirmCheckoutAction(idle, form).catch((error: unknown) => {
      if (error instanceof Error && error.message === "NEXT_REDIRECT") return null;
      throw error;
    });

    expect(result).toMatchObject({ status: "error" });
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith("", {
      expectedAction: "checkout_confirm",
    });
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("registra CAPTCHA inválido sin PII y no ejecuta efectos", async () => {
    mocks.verifyTurnstileToken.mockRejectedValueOnce(new Error("wrong action or hostname"));
    const form = checkoutForm();
    form.set("turnstileToken", "invalid-captcha");
    form.set("fulfillmentMethod", "CLICK_COLLECT");
    form.set("clickCollectLocationId", operationId);

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
    expect(mocks.recordSecurityEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventType: "CHECKOUT_CONFIRM_CAPTCHA_FAILED" }),
    );
    expect(JSON.stringify(mocks.recordSecurityEvent.mock.calls)).not.toContain(
      "cliente@example.co",
    );
    expect(JSON.stringify(mocks.recordSecurityEvent.mock.calls)).not.toContain("invalid-captcha");
  });

  it("mantiene el replay activo con cuota propia aunque CAPTCHA y cotización efímeros ya no sean válidos", async () => {
    mocks.hasActiveCheckoutReplay.mockResolvedValueOnce(true);
    mocks.checkout.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0001",
      receiptNumber: "R-MNT-2026-0001",
      totalCents: "10000",
      paymentStatus: "UNPAID",
      replayed: true,
    });
    mocks.attemptFindFirst.mockResolvedValueOnce({
      id: paymentAttemptId,
      provider: PaymentProvider.COD,
      status: "PENDING",
      amountCents: 10000n,
    });
    const form = checkoutForm();
    form.set("turnstileToken", "");
    form.set("shippingOffersToken", "expired-offer");

    await expect(confirmCheckoutAction(idle, form)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.consumeRateLimit).toHaveBeenCalledTimes(2);
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "checkout.confirm.replay.ip" }),
    );
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "checkout.confirm.replay.subject" }),
    );
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("limita replays repetidos antes de tocar checkout o reanudar pagos", async () => {
    mocks.hasActiveCheckoutReplay.mockResolvedValueOnce(true);
    mocks.consumeRateLimit.mockResolvedValueOnce({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 19,
    });
    mocks.consumeRateLimit.mockRejectedValueOnce(new OperationRateLimitError(53, 0));
    const form = checkoutForm();
    form.set("turnstileToken", "");
    form.set("shippingOffersToken", "expired-offer");

    const result = (await confirmCheckoutAction(idle, form)) as ActionState & {
      retryAfterSeconds?: number;
    };

    expect(result).toMatchObject({ status: "error", retryAfterSeconds: 53 });
    expect(mocks.recordSecurityEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: "CHECKOUT_CONFIRM_RATE_LIMITED",
        metadata: { operation: "checkout_confirm_replay" },
      }),
    );
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
    expect(mocks.resumeWompiCheckout).not.toHaveBeenCalled();
  });

  it("exige cuota completa y Turnstile cuando la clave de idempotencia expiró aunque exista comprobante", async () => {
    mocks.hasActiveCheckoutReplay.mockResolvedValueOnce(false);
    mocks.getReceiptByToken.mockResolvedValueOnce({ orderId });
    const form = checkoutForm();
    form.set("turnstileToken", "");
    form.set("fulfillmentMethod", "CLICK_COLLECT");
    form.set("clickCollectLocationId", operationId);

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "checkout.confirm.ip" }),
    );
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith("", {
      expectedAction: "checkout_confirm",
    });
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it("delega al dominio el rechazo de un replay con payload distinto sin crear otro pago", async () => {
    mocks.hasActiveCheckoutReplay.mockResolvedValueOnce(true);
    mocks.checkout.mockRejectedValueOnce(new Error("IDEMPOTENCY_CONFLICT"));
    const form = checkoutForm();
    form.set("email", "otro-cliente@example.co");
    form.set("turnstileToken", "");
    form.set("shippingOffersToken", "expired-offer");

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "checkout.confirm.replay.subject" }),
    );
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("rechaza cambio de carrito sobre oferta own_carrier gratuita aunque el cliente recalcule reviewFingerprint", async () => {
    const sealedFingerprint = "1".repeat(64);
    const recalculatedCartFingerprint = "2".repeat(64);
    const ownFreeToken = shippingOffers.signShippingOffersToken(
      {
        cartId: "cart-checkout-test",
        municipalityCode: "11001",
        localityCode: "chapinero",
        offers: [
          {
            quoteId: core.OWN_CARRIER_CODE,
            carrierCode: core.OWN_CARRIER_CODE,
            carrierName: "Envío propio",
            carrierId: core.OWN_CARRIER_CODE,
            shippingCents: "0",
            totalCents: "25000000",
            deliveryDays: 1,
            deliveryPromiseAt: new Date(Date.now() + 86_400_000).toISOString(),
            codEligible: true,
            isOwnCarrier: true,
            estimated: false,
            cutoffHour: 14,
            note: null,
            reviewFingerprint: sealedFingerprint,
          },
        ],
      },
      testShippingSecret,
    );
    const form = checkoutForm();
    form.set("departmentCode", "11");
    form.set("municipalityCode", "11001");
    form.set("localityCode", "chapinero");
    form.set("paymentMethod", "BANK_TRANSFER");
    form.set("shippingOffersToken", ownFreeToken);
    form.set("selectedShippingQuoteId", core.OWN_CARRIER_CODE);
    form.set("reviewFingerprint", recalculatedCartFingerprint);

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(result.fieldErrors?.selectedShippingQuoteId?.[0]).toContain("Vuelve a cotizar");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("exige el reviewFingerprint sellado en codTerms y reenvía codCollectionCents a checkout", async () => {
    const prepaidFingerprint = "a".repeat(64);
    const codFingerprint = "b".repeat(64);
    const tokenWithDistinctCod = shippingOffers.signShippingOffersToken(
      {
        cartId: "cart-checkout-test",
        municipalityCode: "05001",
        localityCode: "",
        offers: [
          {
            quoteId: "aveonline:1009",
            carrierCode: "coordinadora-mercantil",
            carrierName: "Coordinadora Mercantil",
            carrierId: "1009",
            originLocationId: operationId,
            originMunicipalityCode: "11001",
            credentialId,
            credentialVersion: 1,
            shippingCents: "1300000",
            totalCents: "6300000",
            deliveryDays: 2,
            deliveryPromiseAt: new Date(Date.now() + 172_800_000).toISOString(),
            codEligible: true,
            isOwnCarrier: false,
            estimated: false,
            cutoffHour: null,
            note: null,
            reviewFingerprint: prepaidFingerprint,
            codTerms: {
              quoteId: "aveonline:1009:cod:6300000",
              shippingCents: "1300000",
              totalCents: "6300000",
              deliveryPromiseAt: new Date(Date.now() + 172_800_000).toISOString(),
              reviewFingerprint: codFingerprint,
            },
          },
        ],
      },
      testShippingSecret,
    );

    const mismatched = checkoutForm();
    mismatched.set("shippingOffersToken", tokenWithDistinctCod);
    mismatched.set("reviewFingerprint", prepaidFingerprint);
    const rejected = await confirmCheckoutAction(idle, mismatched);
    expect(rejected.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();

    const matching = checkoutForm();
    matching.set("shippingOffersToken", tokenWithDistinctCod);
    matching.set("reviewFingerprint", codFingerprint);
    await expect(confirmCheckoutAction(idle, matching)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewFingerprint: codFingerprint,
        fulfillment: expect.objectContaining({
          quotedShipping: expect.objectContaining({
            quoteId: "aveonline:1009:cod:6300000",
            codEligible: true,
            codCollectionCents: 6_300_000n,
          }),
        }),
      }),
    );
  });

  it("aplica la cuota IP de quoteLocalDeliveryAction antes de leer el carrito", async () => {
    mocks.consumeRateLimit.mockRejectedValueOnce(new OperationRateLimitError(19, 0));
    const form = new FormData();
    form.set("municipalityCode", "11001");
    form.set("deliveryLatitude", "4.65");
    form.set("deliveryLongitude", "-74.05");

    const result = await quoteLocalDeliveryAction(idle, form);

    expect(result).toMatchObject({ status: "error", quotes: [], retryAfterSeconds: 19 });
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "checkout.local-delivery.quote.ip" }),
    );
    expect(mocks.existingCartReference).not.toHaveBeenCalled();
    expect(mocks.localDeliveryQuotes).not.toHaveBeenCalled();
  });

  it("rechaza un token de ofertas inválido antes de checkout", async () => {
    const form = checkoutForm();
    form.set("shippingOffersToken", "invalid-offer");

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "vencido",
      token: () => validShippingOffersToken({ nowMs: Date.now() - 16 * 60_000 }),
    },
    {
      name: "de otro carrito",
      token: () => validShippingOffersToken({ cartId: "another-cart" }),
    },
    {
      name: "de otro destino",
      token: () => validShippingOffersToken({ municipalityCode: "11001" }),
    },
    {
      name: "alterado",
      token: () => {
        const [encoded, signature] = validShippingOffersToken().split(".");
        const tampered = Buffer.from(
          Buffer.from(encoded!, "base64url").toString("utf8").replace("1450000", "0"),
          "utf8",
        ).toString("base64url");
        return `${tampered}.${signature}`;
      },
    },
  ])("rechaza un token $name sin ejecutar efectos", async ({ token }) => {
    const form = checkoutForm();
    form.set("shippingOffersToken", token());

    const result = await confirmCheckoutAction(idle, form);

    expect(result.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("usa la tarifa estándar solo cuando el servidor la seleccionó explícitamente", async () => {
    const form = checkoutForm();
    form.set("paymentMethod", "BANK_TRANSFER");
    form.set("shippingOffersToken", validShippingOffersToken({ standard: true }));
    form.set("selectedShippingQuoteId", core.STANDARD_CARRIER_CODE);

    await expect(confirmCheckoutAction(idle, form)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        fulfillment: expect.objectContaining({
          method: "HOME_DELIVERY",
          useConfiguredStandardShipping: true,
          configuredStandardCodEligible: false,
        }),
      }),
    );
    expect(mocks.checkout.mock.calls[0]?.[0].fulfillment).not.toHaveProperty("quotedShipping");
  });

  it("sella el importe prepagado exacto de la oferta elegida", async () => {
    mocks.listCredentials.mockResolvedValueOnce({
      items: [{ id: credentialId, provider: "wompi", revokedAt: null }],
    });
    const form = checkoutForm();
    form.set("paymentMethod", "WOMPI");
    form.set("wompiCredentialId", credentialId);

    await expect(confirmCheckoutAction(idle, form)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        fulfillment: expect.objectContaining({
          quotedShipping: expect.objectContaining({
            quoteId: "aveonline:1009",
            shippingCents: 1_450_000n,
            codEligible: false,
          }),
        }),
      }),
    );
  });

  it("limita identificadores y carritos nuevos del mismo sujeto antes de checkout", async () => {
    let confirmations = 0;
    mocks.consumeRateLimit.mockImplementation(
      async (_db: unknown, options: { operation: string }) => {
        if (options.operation === "checkout.confirm.ip") {
          confirmations += 1;
          if (confirmations > 2) throw new OperationRateLimitError(37, 0);
        }
        return { allowed: true, retryAfterSeconds: 0, remaining: 1 };
      },
    );
    const outcomes: Array<ActionState | null> = [];
    for (let index = 0; index < 6; index += 1) {
      const form = checkoutForm();
      form.set("submissionId", randomUUID());
      form.set("fulfillmentMethod", "CLICK_COLLECT");
      form.set("clickCollectLocationId", operationId);
      const result = await confirmCheckoutAction(idle, form).catch((error: unknown) => {
        if (error instanceof Error && error.message === "NEXT_REDIRECT") return null;
        throw error;
      });
      outcomes.push(result);
    }

    expect(mocks.checkout).toHaveBeenCalledTimes(2);
    expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(2);
    const limited = outcomes.filter(
      (outcome): outcome is ActionState & { retryAfterSeconds?: number } => outcome !== null,
    );
    expect(limited).toHaveLength(4);
    expect(limited.every((outcome) => outcome.status === "error")).toBe(true);
    expect(limited.some((outcome) => outcome.retryAfterSeconds === 37)).toBe(true);
  });

  it("MNT-SEC-002: tres CAPTCHA inválidos no agotan checkout.confirm.cart ni identity para la cuarta solicitud legítima", async () => {
    const counts = new Map<string, number>();
    mocks.consumeRateLimit.mockImplementation(
      async (
        _db: unknown,
        options: {
          operation: string;
          limit: number;
          subject: { type: "IP" } | { type: "SUBJECT"; subjectHash: Uint8Array };
          ipHash: Uint8Array;
        },
      ) => {
        const subjectKey =
          options.subject.type === "IP"
            ? Buffer.from(options.ipHash).toString("hex")
            : Buffer.from(options.subject.subjectHash).toString("hex");
        const bucketKey = `${options.operation}:${subjectKey}`;
        const next = (counts.get(bucketKey) ?? 0) + 1;
        counts.set(bucketKey, next);
        if (next > options.limit) throw new OperationRateLimitError(366, 0);
        return { allowed: true, retryAfterSeconds: 0, remaining: options.limit - next };
      },
    );
    mocks.verifyTurnstileToken.mockImplementation(async (token: string) => {
      if (token === "valid-turnstile-token") return { success: true };
      throw new Error("CAPTCHA_INVALID");
    });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const form = checkoutForm();
      form.set("submissionId", randomUUID());
      form.set("fulfillmentMethod", "CLICK_COLLECT");
      form.set("clickCollectLocationId", operationId);
      form.set("turnstileToken", `bad-token-${attempt}`);
      const rejected = await confirmCheckoutAction(idle, form);
      expect(rejected.status).toBe("error");
      expect(rejected).not.toHaveProperty("retryAfterSeconds");
    }

    const legitimate = checkoutForm();
    legitimate.set("submissionId", randomUUID());
    legitimate.set("fulfillmentMethod", "CLICK_COLLECT");
    legitimate.set("clickCollectLocationId", operationId);
    legitimate.set("turnstileToken", "valid-turnstile-token");

    await expect(confirmCheckoutAction(idle, legitimate)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledTimes(4);
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    const cartCalls = mocks.consumeRateLimit.mock.calls.filter(
      (call) => (call[1] as { operation?: string }).operation === "checkout.confirm.cart",
    );
    const identityCalls = mocks.consumeRateLimit.mock.calls.filter(
      (call) => (call[1] as { operation?: string }).operation === "checkout.confirm.identity",
    );
    expect(cartCalls).toHaveLength(1);
    expect(identityCalls).toHaveLength(1);
  });

  it("MNT-SEC-002: cuatro CAPTCHA inválidos desde IPs y carritos externos no bloquean el correo de la víctima", async () => {
    const counts = new Map<string, number>();
    mocks.consumeRateLimit.mockImplementation(
      async (
        _db: unknown,
        options: {
          operation: string;
          limit: number;
          subject: { type: "IP" } | { type: "SUBJECT"; subjectHash: Uint8Array };
          ipHash: Uint8Array;
        },
      ) => {
        const subjectKey =
          options.subject.type === "IP"
            ? Buffer.from(options.ipHash).toString("hex")
            : Buffer.from(options.subject.subjectHash).toString("hex");
        const bucketKey = `${options.operation}:${subjectKey}`;
        const next = (counts.get(bucketKey) ?? 0) + 1;
        counts.set(bucketKey, next);
        if (next > options.limit) throw new OperationRateLimitError(366, 0);
        return { allowed: true, retryAfterSeconds: 0, remaining: options.limit - next };
      },
    );
    mocks.verifyTurnstileToken.mockImplementation(async (token: string) => {
      if (token === "victim-valid-token") return { success: true };
      throw new Error("CAPTCHA_INVALID");
    });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      mocks.existingCartReference.mockResolvedValueOnce({
        accessTokenHash: new Uint8Array(32).fill(20 + attempt),
      });
      mocks.getRequestSecurityContext.mockResolvedValueOnce({
        ipHash: Uint8Array.from({ length: 32 }, (_, idx) => (attempt + 10 + idx) & 255),
        userAgentHash: new Uint8Array(32).fill(7),
        ip: `203.0.113.${attempt + 1}`,
      });
      const attackerForm = checkoutForm();
      attackerForm.set("submissionId", randomUUID());
      attackerForm.set("fulfillmentMethod", "CLICK_COLLECT");
      attackerForm.set("clickCollectLocationId", operationId);
      attackerForm.set("turnstileToken", "forged");
      const res = await confirmCheckoutAction(idle, attackerForm);
      expect(res.status).toBe("error");
      expect(res).not.toHaveProperty("retryAfterSeconds");
    }

    mocks.existingCartReference.mockResolvedValueOnce({
      accessTokenHash: new Uint8Array(32).fill(88),
    });
    mocks.getRequestSecurityContext.mockResolvedValueOnce({
      ipHash: new Uint8Array(32).fill(99),
      userAgentHash: new Uint8Array(32).fill(7),
      ip: "198.51.100.42",
    });
    const victimForm = checkoutForm();
    victimForm.set("submissionId", randomUUID());
    victimForm.set("fulfillmentMethod", "CLICK_COLLECT");
    victimForm.set("clickCollectLocationId", operationId);
    victimForm.set("turnstileToken", "victim-valid-token");

    await expect(confirmCheckoutAction(idle, victimForm)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
  });
});

describe("MNT-SEC-006 — elegibilidad COD en la acción de cotización", () => {
  function quoteForm(): FormData {
    const form = new FormData();
    form.set("departmentCode", "05");
    form.set("municipalityCode", "05001");
    form.set("localityCode", "");
    return form;
  }

  function mockQuoteResponses(codEvidence: boolean): void {
    mocks.quoteAveonlineRates.mockImplementation(
      async (input: {
        cashOnDelivery: boolean;
        cashOnDeliveryCents?: bigint;
        carrierId?: string;
      }) => ({
        configured: true,
        credentialId,
        credentialVersion: 1,
        originLocationId: operationId,
        originMunicipalityCode: "11001",
        result: {
          estimated: false,
          packed: computePackedPackage([
            {
              sku: "SSD-1TB",
              title: "SSD NVMe 1TB",
              quantity: 1,
              weightGrams: 300,
              lengthMillimeters: 180,
              widthMillimeters: 120,
              heightMillimeters: 40,
              unitDeclaredValueCents: 35_000_000n,
            },
          ]),
          quotes: [
            {
              carrierCode: "coordinadora-mercantil",
              carrierName: "COORDINADORA MERCANTIL",
              carrierId: "1009",
              quoteId: input.cashOnDelivery ? "aveonline:1009:cod:36450000" : "aveonline:1009",
              shippingCents: 1_450_000n,
              deliveryDays: 2,
              codEligible:
                input.cashOnDelivery && codEvidence && input.cashOnDeliveryCents === 36_450_000n,
              isOwnCarrier: false,
              estimated: false,
            },
          ],
        },
      }),
    );
  }

  it("no reintroduce elegibilidad desde el toggle global cuando el proveedor la niega", async () => {
    mockQuoteResponses(false);

    const result = await quoteCheckoutShippingAction(idle, quoteForm());

    expect(result.status).toBe("success");
    expect(result.offers[0]).toMatchObject({ carrierId: "1009", codEligible: false });
    expect(result.offers[0]?.codTerms).toBeUndefined();
    expect(mocks.quoteAveonlineRates).toHaveBeenCalledWith(
      expect.objectContaining({ cashOnDelivery: true, cashOnDeliveryCents: 36_450_000n }),
    );
  });

  it("sella términos COD exactos cuando el proveedor confirma cobertura e importe", async () => {
    mockQuoteResponses(true);

    const result = await quoteCheckoutShippingAction(idle, quoteForm());

    expect(result.status).toBe("success");
    expect(result.offers[0]).toMatchObject({ carrierId: "1009", codEligible: true });
    expect(result.offers[0]?.codTerms).toMatchObject({
      quoteId: "aveonline:1009:cod:36450000",
      shippingCents: "1450000",
      totalCents: "36450000",
      reviewFingerprint: "a".repeat(64),
    });
  });

  it("falla cerrado sin emitir tarifa estándar $0 cuando Aveonline rechaza cobertura o falla con estándar en $0", async () => {
    mocks.quoteAveonlineRates.mockRejectedValueOnce(
      new ShippingProviderError("Sin cobertura para el destino", "REJECTED"),
    );
    const rejected = await quoteCheckoutShippingAction(idle, quoteForm());
    expect(rejected).toMatchObject({ status: "error", offers: [], offersToken: "" });

    mocks.quoteAveonlineRates.mockRejectedValueOnce(
      new ShippingProviderError("Tiempo de espera agotado", "NETWORK_UNCERTAIN"),
    );
    const uncertainZeroStandard = await quoteCheckoutShippingAction(idle, quoteForm());
    expect(uncertainZeroStandard).toMatchObject({ status: "error", offers: [], offersToken: "" });

    mocks.prepareShippingQuoteContext.mockResolvedValueOnce({
      cartId: "cart-checkout-test",
      kind: "STOREFRONT",
      merchandiseTotalCents: 35_000_000n,
      standardShippingCents: 1_500_000n,
      deliveryPromiseDays: 3,
      timeZone: "America/Bogota",
      codEnabled: true,
      shippingConfigRaw: {},
      now: new Date("2026-12-10T15:00:00.000Z"),
      items: [
        {
          sku: "SSD-1TB",
          title: "SSD NVMe 1TB",
          quantity: 1,
          weightGrams: 300,
          lengthMillimeters: 180,
          widthMillimeters: 120,
          heightMillimeters: 40,
          unitDeclaredValueCents: 35_000_000n,
        },
      ],
      standardOfferFingerprint: "a".repeat(64),
      fingerprintForOffer: () => "a".repeat(64),
    });
    mocks.quoteAveonlineRates.mockRejectedValueOnce(
      new ShippingProviderError("Tiempo de espera agotado", "NETWORK_UNCERTAIN"),
    );
    const contingency = await quoteCheckoutShippingAction(idle, quoteForm());
    expect(contingency.status).toBe("success");
    expect(contingency.estimated).toBe(true);
    expect(contingency.offers).toHaveLength(1);
    expect(contingency.offers[0]).toMatchObject({
      quoteId: core.STANDARD_CARRIER_CODE,
      carrierCode: core.STANDARD_CARRIER_CODE,
      shippingCents: "1500000",
      codEligible: false,
      estimated: true,
    });
  });

  it("MNT-SEC-006: limita el fan-out de cotizaciones COD aunque Aveonline devuelva 25 transportadoras", async () => {
    mocks.prepareShippingQuoteContext.mockResolvedValue({
      cartId: "cart-fanout",
      kind: "STOREFRONT",
      merchandiseTotalCents: 10_000_000n,
      standardShippingCents: 0n,
      deliveryPromiseDays: 2,
      timeZone: "America/Bogota",
      codEnabled: true,
      shippingConfigRaw: {},
      now: new Date("2026-12-12T06:00:00.000Z"),
      originLocation: {
        id: operationId,
        code: "MAIN",
        municipalityCode: "11001",
        municipalityName: "Bogotá, D.C.",
        departmentName: "Bogotá, D.C.",
      },
      items: [
        {
          sku: "SKU-FANOUT",
          title: "Producto fanout",
          quantity: 1,
          weightGrams: 500,
          lengthMillimeters: 200,
          widthMillimeters: 150,
          heightMillimeters: 100,
          unitDeclaredValueCents: 10_000_000n,
        },
      ],
      standardOfferFingerprint: "f".repeat(64),
      fingerprintForOffer: () => "f".repeat(64),
    });
    const twentyFiveQuotes = Array.from({ length: 25 }, (_, index) => ({
      quoteId: `aveonline:${2000 + index}`,
      carrierCode: `carrier-${index}`,
      carrierName: `Transportadora ${index}`,
      carrierId: String(2000 + index),
      shippingCents: BigInt(1_000_000 + index * 100_000),
      deliveryDays: 2,
      codEligible: false,
      estimated: false,
      note: null,
    }));
    let iteration = 0;
    mocks.quoteAveonlineRates.mockImplementation(
      async (request: { cashOnDelivery: boolean; carrierId?: string }) => {
        if (!request.cashOnDelivery) {
          return {
            configured: true,
            credentialId,
            credentialVersion: 1,
            originLocationId: operationId,
            originMunicipalityCode: "11001",
            result: {
              estimated: false,
              quotes: twentyFiveQuotes,
              packed: {
                weightKg: 0.5,
                lengthCm: 20,
                widthCm: 15,
                heightCm: 10,
                declaredValuePesos: 100_000,
              },
            },
          };
        }
        iteration += 1;
        return {
          configured: true,
          credentialId,
          credentialVersion: 1,
          originLocationId: operationId,
          originMunicipalityCode: "11001",
          result: {
            estimated: false,
            quotes: [
              {
                quoteId: `aveonline:${request.carrierId}:cod:${10_000_000 + iteration * 10_000}`,
                carrierCode: `carrier-${request.carrierId}`,
                carrierName: `Transportadora ${request.carrierId}`,
                carrierId: request.carrierId ?? "2000",
                shippingCents: BigInt(1_000_000 + iteration * 10_000),
                deliveryDays: 2,
                codEligible: true,
                estimated: false,
                note: null,
              },
            ],
          },
        };
      },
    );

    const response = await quoteCheckoutShippingAction(idle, quoteForm());

    expect(response.status).toBe("success");
    expect(mocks.quoteAveonlineRates.mock.calls.length).toBeLessThanOrEqual(12);
    expect(response.offers.length).toBeLessThanOrEqual(8);
  });

  it("MNT-SEC-006 A/B: acota el total real de llamadas HTTP salientes (auth + cotizarDoble + reintentos) a <= 13 con 25 transportadoras", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.${"s".repeat(48)}`;
    const encodedCred = new TextEncoder().encode(
      JSON.stringify({
        username: "budget-user",
        password: "budget-password-123",
        companyId: "88001",
        companyCode: "COMP88",
        companyDocument: "900123456",
        originLegalName: "Bodega Test",
        originEmail: "envios@example.test",
        agentId: "77",
        carrierId: "29",
        authUrl: "http://127.0.0.1:4199/auth",
        labelsUrl: "http://127.0.0.1:4199/labels",
        lookupUrl: "http://127.0.0.1:4199/lookup/{requestKey}",
      }),
    );

    const makeFetchSpy = (injectPrepaidTransient503: boolean) => {
      let authCalls = 0;
      let quoteCalls = 0;
      let codIteration = 0;
      let failedOnce = false;
      const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (body.tipo === "auth") {
          authCalls += 1;
          return new Response(
            JSON.stringify({ status: "ok", token: jwt, cuentas: [{ usuarios: [{ id: 88001 }] }] }),
            { status: 200 },
          );
        }
        quoteCalls += 1;
        if (injectPrepaidTransient503 && !failedOnce && Number(body.valorrecaudo ?? 0) === 0) {
          failedOnce = true;
          return new Response(JSON.stringify({ status: "error" }), { status: 503 });
        }
        if (Number(body.valorrecaudo ?? 0) === 0) {
          return new Response(
            JSON.stringify({
              status: "ok",
              cotizaciones: Array.from({ length: 25 }, (_, index) => ({
                numbererror: "-0-",
                codTransportadora: String(2000 + index),
                nombreTransportadora: `Transportadora ${index}`,
                total: 10_000 + index * 1_000,
                diasentrega: 2,
              })),
            }),
            { status: 200 },
          );
        }
        codIteration += 1;
        return new Response(
          JSON.stringify({
            status: "ok",
            cotizaciones: [
              {
                numbererror: "-0-",
                codTransportadora: String(body.idtransportador ?? "2000"),
                nombreTransportadora: `Transportadora ${String(body.idtransportador ?? "2000")}`,
                total: 10_000 + codIteration * 100,
                valorTotal: 10_000 + codIteration * 100,
                valorOtrosRecaudos: 0,
                valoracion: 100_000,
                contraentrega: true,
                valorrecaudo: String(body.valorrecaudo),
                diasentrega: 2,
              },
            ],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch;
      return {
        fetchImpl,
        counts: () => ({ authCalls, quoteCalls, total: authCalls + quoteCalls }),
      };
    };

    const fakeDb = {
      integrationCredential: {
        findFirst: vi.fn(async () => ({ id: credentialId, secretVersion: 1 })),
      },
      stockLocation: {
        findFirst: vi.fn(async () => ({
          id: operationId,
          code: "MAIN",
          type: "LOCAL_MAIN",
          municipalityCode: "11001",
          municipality: { name: "Bogotá, D.C.", department: { name: "Bogotá, D.C." } },
        })),
      },
    };
    const fakeVault = {
      list: vi.fn(async () => ({
        items: [{ id: credentialId, provider: "aveonline", revokedAt: null, secretVersion: 1 }],
      })),
      reveal: vi.fn(async () => new Uint8Array(encodedCred)),
    };

    const destination = {
      municipalityCode: "05001",
      municipalityName: "Medellín",
      departmentName: "Antioquia",
    };
    const items = [
      {
        sku: "SKU-BUDGET",
        title: "Producto presupuesto",
        quantity: 1,
        weightGrams: 500,
        lengthMillimeters: 200,
        widthMillimeters: 150,
        heightMillimeters: 100,
        unitDeclaredValueCents: 10_000_000n,
        lineDeclaredValueCents: 10_000_000n,
      },
    ];

    for (const inject503 of [false, true]) {
      const spy = makeFetchSpy(inject503);
      const realShipping = new ShippingService(fakeDb as never, {
        vault: fakeVault,
        environment: IntegrationEnvironment.LOCAL,
        fetchImpl: spy.fetchImpl,
      });
      const session = await realShipping.openAveonlineQuoteSession({
        originLocationId: operationId,
        maxHttpRequests: 13,
      });
      const prepaid = await realShipping.quoteAveonlineRates({
        destination,
        items,
        cashOnDelivery: false,
        session,
      });
      expect(prepaid.result?.quotes.length).toBe(25);
      const carriers = (prepaid.result?.quotes ?? []).slice(0, 6);
      for (const carrier of carriers) {
        let candidateShipping = carrier.shippingCents;
        for (let attempt = 0; attempt < 3 && session.remainingHttpRequests() > 0; attempt += 1) {
          const cod = await realShipping.quoteAveonlineRates({
            destination,
            items,
            cashOnDelivery: true,
            cashOnDeliveryCents: 10_000_000n + candidateShipping,
            merchandiseTotalCents: 10_000_000n,
            carrierId: carrier.carrierId,
            session,
          });
          const next = cod.result?.quotes[0];
          if (!next || next.shippingCents === candidateShipping) break;
          candidateShipping = next.shippingCents;
        }
      }
      // Single authentication across the entire quote session and strict <= 13 total HTTP calls even with 503 retry!
      expect(spy.counts().authCalls).toBe(1);
      expect(spy.counts().total).toBeLessThanOrEqual(13);
      expect(session.httpRequestsUsed()).toBe(spy.counts().total);
      expect(session.remainingHttpRequests()).toBe(13 - spy.counts().total);
    }
  });

  it("MNT-SEC-006 A/B: alias codeTransportador=29 contradictorio y contraentrega ambiguo nunca llegan al sello HMAC como COD elegible ni prepago válido", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.${"s".repeat(48)}`;
    const encodedCred = new TextEncoder().encode(
      JSON.stringify({
        username: "alias-user",
        password: "alias-password-123",
        companyId: "88009",
        companyCode: "COMP88",
        companyDocument: "900123456",
        originLegalName: "Bodega Test",
        originEmail: "envios@example.test",
        agentId: "77",
        carrierId: "1009",
        authUrl: "http://127.0.0.1:4199/auth",
        labelsUrl: "http://127.0.0.1:4199/labels",
        lookupUrl: "http://127.0.0.1:4199/lookup/{requestKey}",
      }),
    );
    const quoteNow = new Date("2026-12-12T06:00:00.000Z");
    const setupQuoteContext = () => {
      mocks.prepareShippingQuoteContext.mockResolvedValue({
        cartId: "cart-alias-ab",
        kind: "STOREFRONT",
        merchandiseTotalCents: 35_000_000n,
        standardShippingCents: 0n,
        deliveryPromiseDays: 2,
        timeZone: "America/Bogota",
        codEnabled: true,
        shippingConfigRaw: {},
        now: quoteNow,
        originLocation: {
          id: operationId,
          code: "MAIN",
          municipalityCode: "11001",
          municipalityName: "Bogotá, D.C.",
          departmentName: "Bogotá, D.C.",
        },
        items: [
          {
            sku: "SKU-ALIAS",
            title: "Producto alias",
            quantity: 1,
            weightGrams: 500,
            lengthMillimeters: 200,
            widthMillimeters: 150,
            heightMillimeters: 100,
            unitDeclaredValueCents: 35_000_000n,
            lineDeclaredValueCents: 35_000_000n,
          },
        ],
        standardOfferFingerprint: "f".repeat(64),
        fingerprintForOffer: () => "f".repeat(64),
      });
    };
    const makeRealService = (
      mode:
        | "cod-contradictory-alias"
        | "cod-matching-alias"
        | "prepaid-contradictory-alias"
        | "prepaid-ambiguous-yes"
        | "prepaid-ambiguous-object",
    ) => {
      const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (body.tipo === "auth") {
          return new Response(
            JSON.stringify({ status: "ok", token: jwt, cuentas: [{ usuarios: [{ id: 88009 }] }] }),
            { status: 200 },
          );
        }
        const isCod = Number(body.valorrecaudo ?? 0) > 0;
        if (!isCod) {
          const prepaidRow: Record<string, unknown> = {
            numbererror: "-0-",
            codTransportadora: 1009,
            idtransportador: 1009,
            nombreTransportadora: "COORDINADORA MERCANTIL",
            valoracion: "350000",
            valorTotal: "14500",
            valorOtrosRecaudos: "0",
            total: "14500",
            diasentrega: 2,
            ...(mode === "prepaid-contradictory-alias" ? { codeTransportador: 29 } : {}),
            ...(mode === "prepaid-ambiguous-yes" ? { contraentrega: "yes" } : {}),
            ...(mode === "prepaid-ambiguous-object" ? { contraentrega: {} } : {}),
          };
          return new Response(JSON.stringify({ status: "ok", cotizaciones: [prepaidRow] }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            status: "ok",
            cotizaciones: [
              {
                numbererror: "-0-",
                codTransportadora: 1009,
                idtransportador: 1009,
                codeTransportador: mode === "cod-contradictory-alias" ? 29 : 1009,
                nombreTransportadora: "COORDINADORA MERCANTIL",
                valoracion: "350000",
                valorTotal: "14500",
                valorOtrosRecaudos: "0",
                total: "14500",
                contraentrega: true,
                valorrecaudo: "364500",
                diasentrega: 2,
              },
            ],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch;

      const fakeDb = {
        integrationCredential: {
          findFirst: vi.fn(async () => ({ id: credentialId, secretVersion: 1 })),
        },
        stockLocation: {
          findFirst: vi.fn(async () => ({
            id: operationId,
            code: "MAIN",
            type: "LOCAL_MAIN",
            municipalityCode: "11001",
            municipality: { name: "Bogotá, D.C.", department: { name: "Bogotá, D.C." } },
          })),
        },
      };
      const fakeVault = {
        list: vi.fn(async () => ({
          items: [{ id: credentialId, provider: "aveonline", revokedAt: null, secretVersion: 1 }],
        })),
        reveal: vi.fn(async () => new Uint8Array(encodedCred)),
      };
      return new ShippingService(fakeDb as never, {
        vault: fakeVault,
        environment: IntegrationEnvironment.LOCAL,
        fetchImpl,
      });
    };

    // A-side: COD quote returns codTransportadora=1009, idtransportador=1009, codeTransportador=29
    // Must be rejected with INVALID_RESPONSE and NEVER reach the HMAC seal as COD-eligible.
    setupQuoteContext();
    const serviceContradictoryCod = makeRealService("cod-contradictory-alias");
    mocks.quoteAveonlineRates.mockImplementation((req) =>
      serviceContradictoryCod.quoteAveonlineRates(req),
    );
    const resContradictoryCod = await quoteCheckoutShippingAction(idle, quoteForm());
    expect(resContradictoryCod.status).toBe("success");
    expect(resContradictoryCod.offers).toHaveLength(1);
    expect(resContradictoryCod.offers[0]?.codEligible).toBe(false);
    expect(resContradictoryCod.offers[0]?.codTerms).toBeUndefined();
    const verifiedContradictory = shippingOffers.verifyShippingOffersToken(
      resContradictoryCod.offersToken,
      {
        cartId: "cart-alias-ab",
        municipalityCode: "05001",
        localityCode: "",
        nowMs: quoteNow.getTime(),
      },
      testShippingSecret,
    );
    expect(verifiedContradictory?.offers[0]?.codEligible).toBe(false);
    expect(verifiedContradictory?.offers[0]?.codTerms).toBeUndefined();

    // B-side: matching codeTransportador=1009 IS sealed into the HMAC token as COD-eligible.
    setupQuoteContext();
    const serviceMatchingCod = makeRealService("cod-matching-alias");
    mocks.quoteAveonlineRates.mockImplementation((req) =>
      serviceMatchingCod.quoteAveonlineRates(req),
    );
    const resMatchingCod = await quoteCheckoutShippingAction(idle, quoteForm());
    expect(resMatchingCod.status).toBe("success");
    expect(resMatchingCod.offers).toHaveLength(1);
    expect(resMatchingCod.offers[0]?.codEligible).toBe(true);
    expect(resMatchingCod.offers[0]?.codTerms?.quoteId).toBe("aveonline:1009:cod:36450000");
    const verifiedMatching = shippingOffers.verifyShippingOffersToken(
      resMatchingCod.offersToken,
      {
        cartId: "cart-alias-ab",
        municipalityCode: "05001",
        localityCode: "",
        nowMs: quoteNow.getTime(),
      },
      testShippingSecret,
    );
    expect(verifiedMatching?.offers[0]?.codEligible).toBe(true);
    expect(verifiedMatching?.offers[0]?.codTerms?.quoteId).toBe("aveonline:1009:cod:36450000");

    // Prepaid fail-closed checks: contradictory alias and ambiguous contraentrega ("yes" / {}) never seal any offer.
    for (const mode of [
      "prepaid-contradictory-alias",
      "prepaid-ambiguous-yes",
      "prepaid-ambiguous-object",
    ] as const) {
      setupQuoteContext();
      const servicePrepaidInvalid = makeRealService(mode);
      mocks.quoteAveonlineRates.mockImplementation((req) =>
        servicePrepaidInvalid.quoteAveonlineRates(req),
      );
      const resInvalid = await quoteCheckoutShippingAction(idle, quoteForm());
      expect(resInvalid.status, mode).toBe("error");
      expect(resInvalid.offers, mode).toEqual([]);
      expect(resInvalid.offersToken, mode).toBe("");
    }
  });
});

describe("A2 — identidades COD y autoridad de checkout", () => {
  beforeEach(() => {
    mocks.getReceiptByToken.mockResolvedValue(null);
  });

  it("normaliza CE de tres caracteres en ambos controles y nunca acepta montos del navegador", async () => {
    await expect(confirmCheckoutAction(idle, checkoutForm())).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });

    expect(mocks.isBlocked).toHaveBeenCalledWith({
      EMAIL: new Uint8Array(32).fill(4),
      PHONE: new Uint8Array(32).fill(5),
      DOCUMENT: documentHash("ABC"),
    });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewFingerprint: "a".repeat(64),
        contact: expect.objectContaining({ buyerDocumentNumber: "ABC" }),
      }),
    );
    expect(mocks.paymentStart).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId,
        idempotencyKey: `checkout:${submissionId}`,
        identityHashes: {
          EMAIL: new Uint8Array(32).fill(4),
          PHONE: new Uint8Array(32).fill(5),
          DOCUMENT: documentHash("ABC"),
        },
      }),
    );
    expect(mocks.paymentStart.mock.calls[0]?.[0]).not.toHaveProperty("amountCents");

    mocks.isBlocked.mockClear();
    mocks.checkout.mockClear();
    mocks.paymentStart.mockClear();
    const tampered = checkoutForm();
    tampered.set("amountCents", "1");
    const rejected = await confirmCheckoutAction(idle, tampered);
    expect(rejected.status).toBe("error");
    expect(rejected.values).not.toHaveProperty("amountCents");
    expect(mocks.isBlocked).not.toHaveBeenCalled();
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("valida formato documental por tipo y dígito de verificación DIAN en servidor", async () => {
    const badCc = await confirmCheckoutAction(idle, checkoutForm("abc", "13"));
    expect(badCc.status).toBe("error");
    expect(badCc.fieldErrors?.buyerDocumentNumber?.[0]).toContain("6 y 10 dígitos");

    const badNit = await confirmCheckoutAction(idle, checkoutForm("800197268-0", "31"));
    expect(badNit.status).toBe("error");
    expect(badNit.fieldErrors?.buyerDocumentNumber?.[0]).toContain("esperado es 4");
    expect(mocks.checkout).not.toHaveBeenCalled();

    await expect(
      confirmCheckoutAction(idle, checkoutForm("800197268-4", "31")),
    ).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        contact: expect.objectContaining({
          buyerDocumentType: "31",
          buyerDocumentNumber: "800197268-4",
        }),
      }),
    );
  });

  it("normaliza el teléfono antes de invocar checkout y rechaza más de 15 dígitos", async () => {
    const formatted = checkoutForm();
    formatted.set("phoneE164", "+123 (456) 789-012345");
    await expect(confirmCheckoutAction(idle, formatted)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        contact: expect.objectContaining({ phoneE164: "+123456789012345" }),
      }),
    );

    for (const local of ["300 123 4567", "300-123-4567", "(300) 123 4567"]) {
      mocks.checkout.mockClear();
      formatted.set("phoneE164", local);
      await expect(confirmCheckoutAction(idle, formatted)).rejects.toMatchObject({
        digest: expect.stringContaining("NEXT_REDIRECT"),
      });
      expect(mocks.checkout).toHaveBeenCalledWith(
        expect.objectContaining({
          contact: expect.objectContaining({ phoneE164: "+573001234567" }),
        }),
      );
    }

    mocks.checkout.mockClear();
    const invalid = checkoutForm();
    invalid.set("phoneE164", "+1234567890123456");
    const result = await confirmCheckoutAction(idle, invalid);
    expect(result.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it("bloquea la orden antes de reservar stock cuando cualquier identidad está bloqueada", async () => {
    mocks.isBlocked.mockResolvedValueOnce(true);

    const result = await confirmCheckoutAction(idle, checkoutForm("XYZ"));

    expect(result.status).toBe("error");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
    expect(result.message).toContain("no está disponible");
  });

  it("rechaza COD en servidor cuando StoreSettings.codEnabled es false sin reservar stock ni iniciar pago", async () => {
    mocks.storeSettingsFindUnique.mockResolvedValueOnce({ codEnabled: false });

    const result = await confirmCheckoutAction(idle, checkoutForm());

    expect(result.status).toBe("error");
    expect(result.message).toContain("contraentrega");
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("aplica Golden Fallback de COD cuando aún no existe fila StoreSettings", async () => {
    mocks.storeSettingsFindUnique.mockResolvedValueOnce(null);

    await expect(confirmCheckoutAction(idle, checkoutForm())).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.checkout).toHaveBeenCalledTimes(1);
    expect(mocks.paymentStart).toHaveBeenCalledTimes(1);
  });

  it("permite reintento idempotente con STORE_CREDIT agotado reutilizando el intento existente", async () => {
    mocks.hasActiveCheckoutReplay.mockResolvedValueOnce(true);
    mocks.creditGet.mockResolvedValueOnce({ active: true, availableCents: "0" });
    mocks.checkout.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0001",
      receiptNumber: "R-MNT-2026-0001",
      totalCents: "10000",
      paymentStatus: "PAID",
      replayed: true,
    });
    mocks.attemptFindFirst.mockResolvedValueOnce({
      id: paymentAttemptId,
      provider: PaymentProvider.STORE_CREDIT,
      status: "SUCCEEDED",
      amountCents: 10000n,
    });

    const replayForm = checkoutForm();
    replayForm.set("paymentMethod", "STORE_CREDIT");
    await expect(confirmCheckoutAction(idle, replayForm)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });
});

describe("A2 — pagos desde comprobante y titularidad", () => {
  it("rechaza COD desde /recibo/[token] cuando StoreSettings.codEnabled es false sin crear intento", async () => {
    mocks.storeSettingsFindUnique.mockResolvedValueOnce({ codEnabled: false });

    const result = await startReceiptPaymentAction(idle, receiptPaymentForm("COD"));

    expect(result.status).toBe("error");
    expect(result.message).toContain("contraentrega");
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("usa el documento sellado en la orden y nunca un monto enviado por el cliente", async () => {
    await expect(startReceiptPaymentAction(idle, receiptPaymentForm("COD"))).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });

    expect(mocks.orderFindUnique).toHaveBeenCalledWith({
      where: { id: orderId },
      select: { customerId: true, buyerDocumentNumberSnapshot: true },
    });
    expect(mocks.paymentStart).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId,
        idempotencyKey: `receipt:${orderId}:${operationId}`,
        identityHashes: {
          EMAIL: new Uint8Array(32).fill(4),
          PHONE: new Uint8Array(32).fill(5),
          DOCUMENT: documentHash("abc"),
        },
      }),
    );
    expect(mocks.paymentStart.mock.calls[0]?.[0]).not.toHaveProperty("amountCents");

    mocks.paymentStart.mockClear();
    const tampered = receiptPaymentForm("COD");
    tampered.set("amountCents", "1");
    const rejected = await startReceiptPaymentAction(idle, tampered);
    expect(rejected.status).toBe("error");
    expect(rejected.message).toContain("campos no permitidos");
    expect(mocks.paymentStart).not.toHaveBeenCalled();
  });

  it("rechaza crédito de otra cuenta y limita el débito al saldo leído en servidor", async () => {
    mocks.orderFindUnique.mockResolvedValueOnce({
      customerId: otherCustomerId,
      buyerDocumentNumberSnapshot: "abc",
    });
    const forbidden = await startReceiptPaymentAction(idle, receiptPaymentForm("STORE_CREDIT"));
    expect(forbidden.status).toBe("error");
    expect(mocks.paymentStart).not.toHaveBeenCalled();
    expect(mocks.creditGet).not.toHaveBeenCalled();

    await expect(
      startReceiptPaymentAction(idle, receiptPaymentForm("STORE_CREDIT")),
    ).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    expect(mocks.creditGet).toHaveBeenCalledWith(customerId);
    expect(mocks.paymentStart).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 5000n }),
    );
  });

  it("liga reanudación y sincronización Wompi al pedido del comprobante", async () => {
    const resume = new FormData();
    resume.set("token", token);
    resume.set("paymentAttemptId", paymentAttemptId);
    await expect(resumeWompiPaymentAction(idle, resume)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.resumeWompiCheckout).toHaveBeenCalledWith({
      paymentAttemptId,
      orderId,
      returnUrl: `https://mundonettech.co/recibo/${token}`,
    });

    mocks.attemptFindFirst.mockResolvedValueOnce({ credentialId });
    const verify = new FormData();
    verify.set("token", token);
    verify.set("externalId", "wompi_external_123");
    await expect(verifyWompiPaymentAction(idle, verify)).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
    expect(mocks.synchronize).toHaveBeenCalledWith({
      externalId: "wompi_external_123",
      environment: "LOCAL",
      credentialId,
      expectedOrderId: orderId,
    });
    expect(mocks.consumeRateLimit).toHaveBeenCalledTimes(4);
    expect(Math.max(...mocks.consumeRateLimit.mock.invocationCallOrder)).toBeLessThan(
      mocks.synchronize.mock.invocationCallOrder[0]!,
    );
  });

  it("MNT-SEC-012 cierra la verificación Wompi ante campos ajenos o duplicados", async () => {
    for (const mutate of [
      (form: FormData) => form.set("credentialId", credentialId),
      (form: FormData) => form.append("externalId", "wompi_external_other"),
    ]) {
      const verify = new FormData();
      verify.set("token", token);
      verify.set("externalId", "wompi_external_123");
      mutate(verify);

      const result = await verifyWompiPaymentAction(idle, verify);

      expect(result.status).toBe("error");
      expect(mocks.getRequestSecurityContext).not.toHaveBeenCalled();
      expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
      expect(mocks.getReceiptByToken).not.toHaveBeenCalled();
      expect(mocks.synchronize).not.toHaveBeenCalled();
    }
  });

  it("devuelve Retry-After y nunca consulta Wompi después de agotar la cuota", async () => {
    mocks.attemptFindFirst.mockResolvedValueOnce({ credentialId });
    mocks.consumeRateLimit.mockResolvedValueOnce({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 4,
    });
    mocks.consumeRateLimit.mockRejectedValueOnce(new OperationRateLimitError(23, 0));
    const verify = new FormData();
    verify.set("token", token);
    verify.set("externalId", "wompi_external_123");

    const result = (await verifyWompiPaymentAction(idle, verify)) as ActionState & {
      retryAfterSeconds?: number;
    };

    expect(result).toMatchObject({ status: "error", retryAfterSeconds: 23 });
    expect(result.message).toContain("23 segundos");
    expect(mocks.synchronize).not.toHaveBeenCalled();
  });

  it("no crea bucket ni consulta Wompi cuando la IP verificada no está disponible", async () => {
    mocks.attemptFindFirst.mockResolvedValueOnce({ credentialId });
    mocks.getRequestSecurityContext.mockRejectedValueOnce(new Error("unverified proxy"));
    const verify = new FormData();
    verify.set("token", token);
    verify.set("externalId", "wompi_external_123");

    const result = await verifyWompiPaymentAction(idle, verify);

    expect(result.status).toBe("error");
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(mocks.synchronize).not.toHaveBeenCalled();
  });

  it("rechaza una referencia persistida de otro pedido antes de la cuota por pedido y del proveedor", async () => {
    mocks.transactionFindFirst.mockResolvedValueOnce({
      attempt: { orderId: "99999999-9999-4999-8999-999999999999", credentialId },
    });
    const verify = new FormData();
    verify.set("token", token);
    verify.set("externalId", "wompi_external_123");

    const result = await verifyWompiPaymentAction(idle, verify);

    expect(result.status).toBe("error");
    expect(mocks.attemptFindFirst).not.toHaveBeenCalled();
    expect(mocks.consumeRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "payments.wompi.verify.ip" }),
    );
    expect(mocks.synchronize).not.toHaveBeenCalled();
  });

  it("no devuelve respuestas crudas del proveedor al fallar la sincronización", async () => {
    mocks.attemptFindFirst.mockResolvedValueOnce({ credentialId });
    mocks.synchronize.mockRejectedValueOnce(
      new PaymentProviderError("secret provider payload", "INVALID_RESPONSE"),
    );
    const verify = new FormData();
    verify.set("token", token);
    verify.set("externalId", "wompi_external_123");

    const result = await verifyWompiPaymentAction(idle, verify);

    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("secret provider payload");
  });

  it("mantiene phoneInputPattern y normalizePhoneE164 alineados en números locales de 10 dígitos", () => {
    expect(phoneInputPattern.test("3001234567")).toBe(true);
    expect(phoneInputPattern.test("+573001234567")).toBe(true);
    expect(phoneInputPattern.test("300123456")).toBe(false);
    expect(phoneInputPattern.test("30012345678")).toBe(false);
    expect(normalizePhoneE164("3001234567")).toBe("+573001234567");
    expect(() => normalizePhoneE164("300123456")).toThrow();
    expect(() => normalizePhoneE164("30012345678")).toThrow();
  });
});

describe("A5 — normalized B2B phone capture", () => {
  it("passes normalized E.164 to the B2B domain and rejects invalid numbers before capture", async () => {
    const captureOpportunity = vi.fn(async () => ({
      opportunityId: randomUUID(),
      replayed: false,
    }));
    const b2bActions = loadActionModule<Record<string, ServerAction>>("b2b-public", {
      "@mundonettech/db": {
        B2bError: class extends Error {},
        CrmError: class extends Error {},
        OperationRateLimitError: class extends Error {},
        consumeOperationRateLimit: vi.fn(async () => ({
          allowed: true,
          retryAfterSeconds: 0,
          remaining: 9,
        })),
      },
      "next/cache": { revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag },
      "next/navigation": { redirect: mocks.redirect },
      "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formString },
      "@mundonettech/config/store": { storeConfig: { modules: { wholesale: true } } },
      "@mundonettech/core": await import("../../packages/core/dist/index.js"),
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/b2b": {
        b2bService: () => ({ captureOpportunity }),
        hashProposalToken: (value: string) => value,
        receiptTokenForProposal: (value: string) => value,
        sha256: (value: string) => createHash("sha256").update(value).digest(),
      },
      "@/lib/checkout": { orderService: vi.fn() },
      "@/lib/checkout-errors": { checkoutMutationMessage: () => "Error B2B" },
      "@/lib/form-validation": { normalizePhoneE164, optionalTrimmedText, phoneInputPattern },
      "@/lib/legal": {
        getConfiguredLegalDocument: (slug: string) => ({
          slug,
          version: "2026-01",
          content: "legal",
        }),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: mocks.getRequestSecurityContext,
      },
      "@/lib/security/turnstile": { verifyTurnstileToken: vi.fn(async () => undefined) },
    });
    const form = new FormData();
    form.set("submissionId", submissionId);
    form.set("legalName", "Empresa de pruebas");
    form.set("commercialName", "");
    form.set("taxId", "901000000-9");
    form.set("givenName", "Nombre");
    form.set("familyName", "Apellido");
    form.set("email", "compras@example.test");
    form.set("phoneE164", "+123 (456) 789-012345");
    form.set("requirements", "Necesitamos equipos para toda la operación.");
    form.set("dataProcessingAccepted", "true");
    form.set("turnstileToken", "");
    form.set("website", "");
    const result = await b2bActions.captureB2bOpportunityAction!(idle, form);
    expect(result.status).toBe("success");
    expect(captureOpportunity).toHaveBeenCalledWith(
      expect.objectContaining({ phoneE164: "+123456789012345" }),
    );

    for (const local of ["300 123 4567", "300-123-4567", "(300) 123 4567"]) {
      captureOpportunity.mockClear();
      form.set("phoneE164", local);
      const localResult = await b2bActions.captureB2bOpportunityAction!(idle, form);
      expect(localResult.status).toBe("success");
      expect(captureOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ phoneE164: "+573001234567" }),
      );
    }

    captureOpportunity.mockClear();
    form.set("phoneE164", "+1234567890123456");
    const invalid = await b2bActions.captureB2bOpportunityAction!(idle, form);
    expect(invalid.status).toBe("error");
    expect(captureOpportunity).not.toHaveBeenCalled();
  });
});

const uvtCredentialId = "77777777-7777-4777-8777-777777777777";

function uvtVault() {
  return {
    list: vi.fn(async () => ({
      items: [{ id: uvtCredentialId, provider: "dian", revokedAt: null }],
    })),
    reveal: vi.fn(async () =>
      new TextEncoder().encode(
        JSON.stringify({
          bearerToken: "a-secure-provider-token",
          providerUrl: "https://fiscal.example.test",
          issuerNit: "9010000001",
          issuerDv: "1",
          issuerLegalName: "Emisor de Prueba",
          issuerEmail: "fiscal@example.test",
          issuerAddress: "Carrera 7 # 71-21",
          issuerDepartmentCode: "11",
          issuerDepartmentName: "Bogotá, D.C.",
          issuerMunicipalityCode: "11001",
          issuerMunicipalityName: "Bogotá, D.C.",
          issuerPostalCode: "110231",
          issuerPhoneE164: "+573001234567",
          softwareId: "software-1234",
          softwarePin: "software-secret-pin",
          signatureTrustAnchorPem: null,
          invoicePrefix: "FE",
          invoiceResolutionNumber: "18760000001",
          invoiceResolutionStart: 1,
          invoiceResolutionEnd: 1000,
          invoiceResolutionDate: "2026-01-01",
          invoiceResolutionValidFrom: "2026-01-01",
          invoiceResolutionValidTo: "2027-12-31",
          creditNotePrefix: "NC",
        }),
      ),
    ),
  };
}

function uvtOrder() {
  const taxLines = [
    {
      appliedRateBps: 1900,
      treatment: "UVT_THRESHOLD_EXCLUDED",
      rule: "UVT_STANDARD_ABOVE_LIMIT",
    },
  ];
  return {
    id: orderId,
    taxRegime: "RESPONSABLE_IVA",
    paymentStatus: "PAID",
    recipientNameSnapshot: "Comprador UVT",
    emailSnapshot: "uvt@example.test",
    phoneE164Snapshot: "+573001234567",
    buyerDocumentTypeSnapshot: "13",
    buyerDocumentNumberSnapshot: "1020304050",
    buyerTaxRegimeSnapshot: "NO_RESPONSABLE_IVA",
    addressLine1Snapshot: "Carrera 7 # 71-21",
    departmentCode: "11",
    departmentNameSnapshot: "Bogotá, D.C.",
    municipalityCode: "11001",
    municipalityNameSnapshot: "Bogotá, D.C.",
    postalCodeSnapshot: "110231",
    subtotalCents: 1_000n,
    discountCents: 0n,
    taxCents: 190n,
    shippingCents: 0n,
    totalCents: 1_190n,
    items: [
      {
        skuSnapshot: "UVT-ITEM",
        titleSnapshot: "Producto sobre UVT",
        quantity: 1,
        unitPriceCents: 1_000n,
        discountCents: 0n,
        lineTotalCents: 1_000n,
        taxCents: 190n,
        taxLines,
      },
    ],
  };
}

function uvtDatabase() {
  const order = uvtOrder();
  const createdAt = new Date("2026-11-21T20:00:00.000Z");
  const invoice = {
    id: randomUUID(),
    orderId,
    credentialId: uvtCredentialId,
    status: "ACCEPTED",
    fullNumber: "FE1",
    cufe: "a".repeat(96),
    createdAt,
    order,
  };
  const refund = {
    id: randomUUID(),
    status: "COMPLETED",
    reason: "RETRACT",
    subtotalCents: 1_000n,
    taxCents: 190n,
    shippingCents: 0n,
    totalCents: 1_190n,
    items: [{ quantity: 1, subtotalCents: 1_000n, taxCents: 190n, orderItem: order.items[0] }],
    order: { taxInvoice: invoice },
  };
  const created: Record<string, unknown>[] = [];
  const tx = {
    $queryRaw: vi.fn(async (query: TemplateStringsArray) => {
      const text = query.join(" ");
      if (text.includes("CURRENT_TIMESTAMP")) return [{ now: createdAt }];
      if (text.includes('FROM "Order"')) return [{ id: orderId }];
      throw new Error(`Unexpected SQL: ${text}`);
    }),
    $executeRaw: vi.fn(async () => 0),
    order: { findUniqueOrThrow: vi.fn(async () => order) },
    orderRefund: { findUniqueOrThrow: vi.fn(async () => refund) },
    taxInvoice: {
      findUnique: vi.fn(async () => null),
      findUniqueOrThrow: vi.fn(async () => invoice),
      aggregate: vi.fn(async () => ({ _max: { number: null } })),
      create: vi.fn(async (options: { data: Record<string, unknown> }) => {
        created.push(options.data);
        return { id: randomUUID(), status: "DRAFT", fullNumber: "FE1" };
      }),
    },
    creditNote: {
      findUnique: vi.fn(async () => null),
      aggregate: vi.fn(async () => ({ _max: { number: null } })),
      create: vi.fn(async (options: { data: Record<string, unknown> }) => {
        created.push(options.data);
        return { id: randomUUID(), status: "DRAFT", fullNumber: "NC1" };
      }),
    },
    domainOutbox: { create: vi.fn(async () => ({})) },
  };
  const db = {
    taxInvoice: { findUnique: vi.fn(async () => null) },
    orderRefund: { findUnique: vi.fn(async () => refund) },
    creditNote: { findUnique: vi.fn(async () => null) },
    $transaction: async <T>(callback: (transaction: typeof tx) => Promise<T>) => callback(tx),
  };
  return { db, created, refund };
}

describe("A5 — UVT above-limit fiscal identity", () => {
  it("uses STANDARD with a positive rate for UVT_STANDARD_ABOVE_LIMIT in invoice and credit note", async () => {
    const { db, created, refund } = uvtDatabase();
    const service = new InvoiceService(db as never, {
      environment: IntegrationEnvironment.LOCAL,
      vault: uvtVault(),
    });
    await service.prepareInvoice(orderId);
    await service.prepareCreditNote(refund.id);
    expect(created).toHaveLength(2);
    for (const document of created) {
      const xml = String(document.unsignedXml);
      expect(xml).toContain("<cbc:ID>S</cbc:ID><cbc:Percent>19.00</cbc:Percent>");
      expect(xml).not.toContain("<cbc:ID>O</cbc:ID><cbc:Percent>19.00</cbc:Percent>");
    }
  });
});
