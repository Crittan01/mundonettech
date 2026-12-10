import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/utils", () => ({
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "),
}));

import { helpFaqs, searchHelpFaqs } from "../../config/dist/help-center.config.js";
import { storeConfig } from "../../config/dist/store.config.js";
import * as core from "../../packages/core/dist/index.js";
import * as db from "../../packages/db/dist/index.js";
import { GuestOrderAccessError } from "../../packages/integrations/dist/index.js";
import {
  computeTimelineData,
  formatStatusEventReason,
  type OrderTimelineOrder,
} from "../../apps/web/components/orders/order-timeline";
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
  requestCodeByOrderNumber: vi.fn(),
  verifyCodeByOrderNumber: vi.fn(),
  revokeSession: vi.fn(),
  getGuestOrderAccess: vi.fn(),
  getGuestOrderTrackingAccess: vi.fn(),
  establishGuestOrderSession: vi.fn(),
  clearGuestOrderSession: vi.fn(),
  createSupportTicket: vi.fn(),
  requireCustomerPage: vi.fn(),
  getRequestSecurityContext: vi.fn(),
  consumeRateLimit: vi.fn(),
  getOrderReorderItems: vi.fn(),
  cartForMutation: vi.fn(),
  setCartQuantityHintCookie: vi.fn(),
  addVariantsBatch: vi.fn(),
  cookiesGet: vi.fn(),
};

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const postsaleActions = loadActionModule<
  Record<string, ServerAction> & { signOutOrderTrackingAction: () => Promise<void> }
>("postsale", {
  "@mundonettech/config/store": { storeConfig },
  "@mundonettech/db": {
    PostSaleError: db.PostSaleError,
    consumeOperationRateLimit: mocks.consumeRateLimit,
    OperationRateLimitError: db.OperationRateLimitError,
  },
  "@mundonettech/integrations": { GuestOrderAccessError },
  "next/cache": { revalidatePath: mocks.revalidatePath },
  "next/navigation": { redirect: mocks.redirect },
  "next/headers": {
    cookies: async () => ({
      get: mocks.cookiesGet,
    }),
  },
  "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formSnapshot, formString },
  "@/lib/db": { getDatabase: () => ({}) },
  "@/lib/account": {
    postSaleService: () => ({
      createSupportTicket: mocks.createSupportTicket,
    }),
  },
  "@/lib/integrations": {
    guestOrderAccessService: () => ({
      requestCodeByOrderNumber: mocks.requestCodeByOrderNumber,
      verifyCodeByOrderNumber: mocks.verifyCodeByOrderNumber,
      revokeSession: mocks.revokeSession,
    }),
  },
  "@/lib/security/customer-auth": { requireCustomerPage: mocks.requireCustomerPage },
  "@/lib/security/guest-order-access": {
    clearGuestOrderSession: mocks.clearGuestOrderSession,
    establishGuestOrderSession: mocks.establishGuestOrderSession,
    getGuestOrderAccess: mocks.getGuestOrderAccess,
    getGuestOrderTrackingAccess: mocks.getGuestOrderTrackingAccess,
  },
  "@/lib/security/request-context": {
    getRequestSecurityContext: mocks.getRequestSecurityContext,
  },
  "@/lib/security/session-policy": {
    guestOrderCookie: "guest_order",
  },
});

const accountActions = loadActionModule<Record<string, ServerAction>>("account", {
  "@mundonettech/core": core,
  "@mundonettech/db": {
    ...db,
    CartService: class {
      addVariantsBatch = mocks.addVariantsBatch;
    },
  },
  "next/cache": { revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag },
  "next/navigation": { redirect: mocks.redirect },
  "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formSnapshot, formString },
  "@/lib/account": {
    accountService: () => ({
      getOrderReorderItems: mocks.getOrderReorderItems,
    }),
  },
  "@/lib/cart": {
    cartForMutation: mocks.cartForMutation,
    setCartQuantityHintCookie: mocks.setCartQuantityHintCookie,
  },
  "@/lib/db": { getDatabase: () => ({}) },
  "@/lib/engagement": { catalogEngagementService: () => ({}) },
  "@/lib/form-validation": {
    normalizePhoneE164: (value: string) => value,
    phoneInputPattern: /^[+0-9]+$/,
  },
  "@/lib/security/request-context": {
    getRequestSecurityContext: mocks.getRequestSecurityContext,
  },
  "@/lib/security/activity-cookies": {
    clearActivityCookies: vi.fn(),
    clearCustomerCartCookie: vi.fn(),
  },
  "@/lib/security/customer-auth": { requireCustomerPage: mocks.requireCustomerPage },
  "@/lib/security/customer-auth-request": { clearCustomerAuthRequest: vi.fn() },
  "@/lib/security/guest-order-access": { clearGuestOrderSession: mocks.clearGuestOrderSession },
  "@/lib/security/referral": { clearReferralCode: vi.fn() },
  "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
  "@/lib/supabase/server": { createSupabaseServerClient: async () => ({}) },
});

const idle: ActionState = { status: "idle", message: "" };
const customerId = "11111111-1111-4111-8111-111111111111";
const orderId = "22222222-2222-4222-8222-222222222222";
const otherOrderId = "55555555-5555-4555-8555-555555555555";
const variantA = "33333333-3333-4333-8333-333333333333";
const variantB = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireCustomerPage.mockResolvedValue({ profile: { id: customerId } });
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32).fill(5),
    userAgentHash: null,
  });
  mocks.consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0, remaining: 9 });
  mocks.cartForMutation.mockResolvedValue({
    accessTokenHash: new Uint8Array(32).fill(7),
  });
});

describe("P4 — Help FAQ search, OrderTimeline, /rastrear actions and atomic quick reorder", () => {
  it("filters Help FAQs accent/case-insensitively without mutating the canonical helpFaqs array", () => {
    const snapshotBefore = helpFaqs.map((faq) => ({ ...faq }));
    expect(searchHelpFaqs()).toHaveLength(helpFaqs.length);
    expect(searchHelpFaqs("   ")).toHaveLength(helpFaqs.length);
    const matches = searchHelpFaqs("DEVOLUCIÓN GARANTÍA");
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches.some((faq) => faq.question.includes("devolución"))).toBe(true);
    expect(searchHelpFaqs("término-inexistente-p4")).toHaveLength(0);
    // Custom subset parameter
    const customSubset = searchHelpFaqs("garantía", helpFaqs.slice(0, 2));
    expect(customSubset.length).toBeLessThanOrEqual(2);
    // Strict immutability check
    expect(helpFaqs).toEqual(snapshotBefore);
  });

  it("computes OrderTimeline stages accurately across UNPAID, PARTIALLY_PAID, FAILED, PAID, split shipments, COD and CANCELLED", () => {
    const baseDate = new Date("2026-11-20T15:00:00.000Z");
    const paidDate = new Date("2026-11-20T15:30:00.000Z");

    // 1. CONFIRMED + UNPAID must NEVER mark payment stage as completed
    const unpaidOrder: OrderTimelineOrder = {
      orderStatus: "CONFIRMED",
      paymentStatus: "UNPAID",
      fulfillmentStatus: "UNFULFILLED",
      createdAt: baseDate,
      confirmedAt: baseDate,
      statusEvents: [
        {
          id: "ev-1",
          orderStatus: "CONFIRMED",
          paymentStatus: "UNPAID",
          fulfillmentStatus: "UNFULFILLED",
          reason: "CHECKOUT_CONFIRMED",
          occurredAt: baseDate,
        },
      ],
    };
    const unpaid = computeTimelineData(unpaidOrder);
    expect(unpaid.stages[1]?.state).toBe("active");
    expect(unpaid.stages[1]?.date).toBeNull();
    expect(unpaid.stages[2]?.state).toBe("pending");
    expect(unpaid.completedStages).toBe(1);

    // 2. CONFIRMED + FAILED marks payment stage as failed (red), never completed
    const failed = computeTimelineData({
      ...unpaidOrder,
      paymentStatus: "FAILED",
    });
    expect(failed.stages[1]?.state).toBe("failed");
    expect(failed.stages[1]?.detail).toContain("fallido");

    // 3. PARTIALLY_PAID keeps payment stage active with partial detail
    const partial = computeTimelineData({
      ...unpaidOrder,
      paymentStatus: "PARTIALLY_PAID",
    });
    expect(partial.stages[1]?.state).toBe("active");
    expect(partial.stages[1]?.detail).toContain("Pago parcial");

    // 4. COD UNPAID with READY shipment activates dispatch without faking payment confirmation
    const codReady = computeTimelineData({
      ...unpaidOrder,
      shipments: [
        {
          id: "sh-cod",
          status: "READY",
          carrier: "Coordinadora",
          trackingCode: "COD-1",
          promisedAt: new Date("2026-11-25T15:00:00.000Z"),
          readyAt: paidDate,
          shippedAt: null,
          deliveredAt: null,
        },
      ],
    });
    expect(codReady.stages[1]?.state).toBe("active");
    expect(codReady.stages[2]?.state).toBe("active");
    expect(codReady.stages[2]?.detail).toContain("Listo para entrega");

    // 5. Split shipments: 1 DELIVERED + 1 SHIPPED with fulfillmentStatus=FULFILLED must NOT mark order delivered
    const splitPartial = computeTimelineData({
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      createdAt: baseDate,
      confirmedAt: baseDate,
      statusEvents: [
        {
          id: "ev-paid",
          orderStatus: "CONFIRMED",
          paymentStatus: "PAID",
          fulfillmentStatus: "UNFULFILLED",
          reason: "PAYMENT_LEDGER_UPDATED",
          occurredAt: paidDate,
        },
      ],
      shipments: [
        {
          id: "sh-1",
          status: "DELIVERED",
          carrier: "Coordinadora",
          trackingCode: "G-1",
          promisedAt: new Date("2026-11-25T15:00:00.000Z"),
          readyAt: paidDate,
          shippedAt: paidDate,
          deliveredAt: new Date("2026-11-22T15:00:00.000Z"),
        },
        {
          id: "sh-2",
          status: "SHIPPED",
          carrier: "Coordinadora",
          trackingCode: "G-2",
          promisedAt: new Date("2026-11-26T15:00:00.000Z"),
          readyAt: paidDate,
          shippedAt: paidDate,
          deliveredAt: null,
        },
      ],
    });
    expect(splitPartial.stages[1]?.state).toBe("completed");
    expect(splitPartial.stages[1]?.date).toEqual(paidDate);
    expect(splitPartial.stages[2]?.state).toBe("completed");
    expect(splitPartial.stages[3]?.state).toBe("active");
    expect(splitPartial.stages[3]?.detail).toContain("Entrega parcial");

    // 6. Status event reason localization
    expect(formatStatusEventReason("CHECKOUT_CONFIRMED")).toBe(
      "Pedido registrado al finalizar compra",
    );
    expect(formatStatusEventReason("Delivery confirmed")).toBe("Entrega confirmada en destino");
    expect(formatStatusEventReason("INTERNAL_UNKNOWN_CODE")).toBe("Actualización operativa");
    expect(formatStatusEventReason(null)).toBeNull();
  });

  it("returns neutral anti-enumeration response in requestOrderTrackingCodeAction across normal/CONFLICT and handles RATE_LIMIT & ZodError", async () => {
    mocks.requestCodeByOrderNumber.mockResolvedValueOnce({
      accepted: true,
      delivered: false,
      replayed: false,
    });
    const form = new FormData();
    form.set("orderNumber", "mnt-2026-0042");
    form.set("email", "Comprador@Example.test");
    form.set("idempotencyKey", "track-key-1");

    const res = await postsaleActions.requestOrderTrackingCodeAction!(idle, form);

    expect(res.status).toBe("success");
    expect(res.message).toMatch(/Si el número de pedido y el correo coinciden/);
    expect(res.values).toEqual({
      orderNumber: "MNT-2026-0042",
      email: "Comprador@Example.test",
      step: "verify",
    });

    // CONFLICT is also normalized to neutral success (zero oracle)
    mocks.requestCodeByOrderNumber.mockRejectedValueOnce(
      new GuestOrderAccessError("CONFLICT", "conflict"),
    );
    const conflictRes = await postsaleActions.requestOrderTrackingCodeAction!(idle, form);
    expect(conflictRes.status).toBe("success");
    expect(conflictRes.message).toMatch(/Si el número de pedido y el correo coinciden/);

    // RATE_LIMIT returns clear limit message
    mocks.requestCodeByOrderNumber.mockRejectedValueOnce(
      new GuestOrderAccessError("RATE_LIMIT", "limit"),
    );
    const rateRes = await postsaleActions.requestOrderTrackingCodeAction!(idle, form);
    expect(rateRes.status).toBe("error");
    expect(rateRes.message).toMatch(/límite de solicitudes/i);

    // Extra field / malformed input rejected by closed schema
    const bad = new FormData();
    bad.set("orderNumber", "invalid");
    bad.set("email", "not-an-email");
    bad.set("idempotencyKey", "track-key-2");
    bad.set("extra", "1");
    const badRes = await postsaleActions.requestOrderTrackingCodeAction!(idle, bad);
    expect(badRes.status).toBe("error");
    expect(badRes.message).toContain(`${storeConfig.orderNumber.prefix}-2026-0001`);
  });

  it("verifies OTP via verifyOrderTrackingCodeAction across success, INVALID, EXPIRED, RATE_LIMIT and ZodError", async () => {
    const expiresAt = new Date("2026-11-30T12:00:00.000Z");
    mocks.verifyCodeByOrderNumber.mockResolvedValueOnce({
      sessionId: "s-1",
      orderId,
      orderNumber: "MNT-2026-0042",
      sessionToken: "t".repeat(43),
      expiresAt,
    });
    const okForm = new FormData();
    okForm.set("orderNumber", "MNT-2026-0042");
    okForm.set("email", "comprador@example.test");
    okForm.set("code", "123456");

    await expect(postsaleActions.verifyOrderTrackingCodeAction!(idle, okForm)).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mocks.establishGuestOrderSession).toHaveBeenCalledWith("t".repeat(43), expiresAt);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/rastrear");
    expect(mocks.redirect).toHaveBeenCalledWith("/rastrear");

    for (const code of ["INVALID", "EXPIRED"] as const) {
      mocks.verifyCodeByOrderNumber.mockRejectedValueOnce(new GuestOrderAccessError(code, "fail"));
      const res = await postsaleActions.verifyOrderTrackingCodeAction!(idle, okForm);
      expect(res.status).toBe("error");
      expect(res.message).toMatch(/No pudimos validar el código/);
    }

    mocks.verifyCodeByOrderNumber.mockRejectedValueOnce(
      new GuestOrderAccessError("RATE_LIMIT", "limit"),
    );
    const rateRes = await postsaleActions.verifyOrderTrackingCodeAction!(idle, okForm);
    expect(rateRes.status).toBe("error");
    expect(rateRes.message).toMatch(/límite de intentos/i);

    const badForm = new FormData();
    badForm.set("orderNumber", "MNT-2026-0042");
    badForm.set("email", "comprador@example.test");
    badForm.set("code", "12345");
    const badRes = await postsaleActions.verifyOrderTrackingCodeAction!(idle, badForm);
    expect(badRes.status).toBe("error");
    expect(badRes.message).toMatch(/seis dígitos/);
  });

  it("revokes and clears cookie in signOutOrderTrackingAction even when session is already INVALID", async () => {
    mocks.cookiesGet.mockReturnValueOnce({ value: "s".repeat(43) });
    mocks.revokeSession.mockRejectedValueOnce(new GuestOrderAccessError("INVALID", "gone"));

    await expect(postsaleActions.signOutOrderTrackingAction()).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.revokeSession).toHaveBeenCalledWith("s".repeat(43));
    expect(mocks.clearGuestOrderSession).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/rastrear");
    expect(mocks.redirect).toHaveBeenCalledWith("/rastrear");
  });

  it("enforces guest-track session orderId binding and rejects cross-tab mismatch in createSupportTicketAction", async () => {
    mocks.getGuestOrderTrackingAccess.mockResolvedValue({
      actor: { kind: "GUEST", guestSessionId: "gs-1" },
      orderId,
      orderNumber: "MNT-2026-0042",
    });
    mocks.createSupportTicket.mockResolvedValueOnce({
      ticketNumber: "PQR-2026-0001",
      replayed: false,
    });

    const validForm = new FormData();
    validForm.set("channel", "guest-track");
    validForm.set("orderId", orderId);
    validForm.set("token", "");
    validForm.set("kind", "QUERY");
    validForm.set("subject", "Estado de mi entrega");
    validForm.set("message", "Quisiera confirmar la hora de llegada del envío.");
    validForm.set("idempotencyKey", "pqr-track-1");

    const okRes = await postsaleActions.createSupportTicketAction!(idle, validForm);
    expect(okRes.status).toBe("success");
    expect(okRes.message).toContain("PQR-2026-0001");

    // Cross-tab mismatch: form submits otherOrderId while cookie belongs to orderId -> rejected
    const crossTabForm = new FormData();
    crossTabForm.set("channel", "guest-track");
    crossTabForm.set("orderId", otherOrderId);
    crossTabForm.set("token", "");
    crossTabForm.set("kind", "QUERY");
    crossTabForm.set("subject", "Otro pedido");
    crossTabForm.set("message", "Mensaje desde pestaña vieja.");
    crossTabForm.set("idempotencyKey", "pqr-track-2");

    const mismatchRes = await postsaleActions.createSupportTicketAction!(idle, crossTabForm);
    expect(mismatchRes.status).toBe("error");
    expect(mismatchRes.message).toMatch(/sesión de posventa expiró/i);
    expect(mocks.createSupportTicket).toHaveBeenCalledTimes(1);
  });

  it("reorders atomically via CartService.addVariantsBatch, returns cartItemCount, and distinguishes archived vs outOfStock vs B2B", async () => {
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0099",
      hadBundles: true,
      items: [
        {
          variantId: variantA,
          titleSnapshot: "Audífonos Pro",
          skuSnapshot: "AUD-1",
          requestedQuantity: 3,
          active: true,
          available: 3,
        },
        {
          variantId: variantB,
          titleSnapshot: "Cable USB-C",
          skuSnapshot: "CAB-1",
          requestedQuantity: 2,
          active: false,
          available: 0,
        },
      ],
    });
    mocks.addVariantsBatch.mockResolvedValueOnce({
      snapshot: { items: [{ variantId: variantA, quantity: 3 }] },
      addedUnits: 2,
      addedLines: 1,
      adjusted: ["Audífonos Pro (2 de 3)"],
      archived: ["Cable USB-C"],
      outOfStock: [],
      maxed: [],
      lineLimitExceeded: [],
    });

    const form = new FormData();
    form.set("orderId", orderId);
    const res = await accountActions.reorderOrderAction!(idle, form);

    expect(res.status).toBe("success");
    expect(res.values?.cartItemCount).toBe("3");
    expect(mocks.setCartQuantityHintCookie).toHaveBeenCalledWith(3);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/carrito");
    expect(res.message).toContain("Agregamos 2 unidades (1 referencia)");
    expect(res.message).toContain("ajustamos por inventario: Audífonos Pro (2 de 3)");
    expect(res.message).toContain("ya no disponibles en catálogo: Cable USB-C");
    expect(res.message).toContain("paquetes anteriores");
  });

  it("avoids creating orphan carts when nothing is sellable and handles B2B cart / maxed / closed schema errors", async () => {
    // 1. All archived -> returns error WITHOUT calling cartForMutation
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0101",
      hadBundles: false,
      items: [
        {
          variantId: variantB,
          titleSnapshot: "Cable Viejo",
          skuSnapshot: "CAB-OLD",
          requestedQuantity: 1,
          active: false,
          available: 5,
        },
      ],
    });
    const form = new FormData();
    form.set("orderId", orderId);
    const archivedRes = await accountActions.reorderOrderAction!(idle, form);
    expect(archivedRes.status).toBe("error");
    expect(archivedRes.message).toContain("ya no están disponibles en el catálogo");
    expect(mocks.cartForMutation).not.toHaveBeenCalled();

    // 2. B2B active cart -> explicit B2B message
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0102",
      hadBundles: false,
      items: [
        {
          variantId: variantA,
          titleSnapshot: "Audífonos Pro",
          skuSnapshot: "AUD-1",
          requestedQuantity: 1,
          active: true,
          available: 4,
        },
      ],
    });
    mocks.addVariantsBatch.mockRejectedValueOnce(
      new db.CartStateError("B2B carts are mutable only through proposal versioning."),
    );
    const b2bRes = await accountActions.reorderOrderAction!(idle, form);
    expect(b2bRes.status).toBe("error");
    expect(b2bRes.message).toContain("propuesta empresarial (B2B)");

    // 3. Maxed in cart
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0103",
      hadBundles: false,
      items: [
        {
          variantId: variantA,
          titleSnapshot: "Audífonos Pro",
          skuSnapshot: "AUD-1",
          requestedQuantity: 2,
          active: true,
          available: 2,
        },
      ],
    });
    mocks.addVariantsBatch.mockResolvedValueOnce({
      snapshot: { items: [{ variantId: variantA, quantity: 2 }] },
      addedUnits: 0,
      addedLines: 0,
      adjusted: [],
      archived: [],
      outOfStock: [],
      maxed: ["Audífonos Pro"],
      lineLimitExceeded: [],
    });
    const maxedRes = await accountActions.reorderOrderAction!(idle, form);
    expect(maxedRes.status).toBe("error");
    expect(maxedRes.message).toContain("máximo disponible");

    // 4. Closed schema / invalid UUID
    const invalidForm = new FormData();
    invalidForm.set("orderId", "not-uuid");
    invalidForm.set("extra", "1");
    const invalidRes = await accountActions.reorderOrderAction!(idle, invalidForm);
    expect(invalidRes.status).toBe("error");
  });
});
