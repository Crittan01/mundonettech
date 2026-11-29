import { beforeEach, describe, expect, it, vi } from "vitest";

import { helpFaqs, searchHelpFaqs } from "../../config/dist/help-center.config.js";
import * as db from "../../packages/db/dist/index.js";
import { GuestOrderAccessError } from "../../packages/integrations/dist/index.js";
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
  requireCustomerPage: vi.fn(),
  getRequestSecurityContext: vi.fn(),
  getOrderReorderItems: vi.fn(),
  cartForMutation: vi.fn(),
  setCartQuantityHintCookie: vi.fn(),
  getByAccessToken: vi.fn(),
  addVariant: vi.fn(),
};

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const postsaleActions = loadActionModule<Record<string, ServerAction>>("postsale", {
  "@mundonettech/db": { PostSaleError: db.PostSaleError },
  "@mundonettech/integrations": { GuestOrderAccessError },
  "next/cache": { revalidatePath: mocks.revalidatePath },
  "next/navigation": { redirect: mocks.redirect },
  "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formSnapshot, formString },
  "@/lib/account": { postSaleService: () => ({}) },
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
});

const accountActions = loadActionModule<Record<string, ServerAction>>("account", {
  "@mundonettech/db": {
    ...db,
    CartService: class {
      getByAccessToken = mocks.getByAccessToken;
      addVariant = mocks.addVariant;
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
const variantA = "33333333-3333-4333-8333-333333333333";
const variantB = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireCustomerPage.mockResolvedValue({ profile: { id: customerId } });
  mocks.getRequestSecurityContext.mockResolvedValue({
    ipHash: new Uint8Array(32).fill(5),
    userAgentHash: null,
  });
  mocks.cartForMutation.mockResolvedValue({
    accessTokenHash: new Uint8Array(32).fill(7),
  });
});

describe("P4 — Help FAQ search, /rastrear actions and quick reorder", () => {
  it("filters Help FAQs accent-insensitively without mutating the canonical helpFaqs array", () => {
    expect(searchHelpFaqs()).toHaveLength(helpFaqs.length);
    expect(searchHelpFaqs("   ")).toHaveLength(helpFaqs.length);
    const matches = searchHelpFaqs("devolucion garantia");
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches.some((faq) => faq.question.includes("devolución"))).toBe(true);
    expect(searchHelpFaqs("término-inexistente-p4")).toHaveLength(0);
  });

  it("returns neutral anti-enumeration response in requestOrderTrackingCodeAction and validates inputs", async () => {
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
    expect(mocks.requestCodeByOrderNumber).toHaveBeenCalledWith({
      orderNumber: "MNT-2026-0042",
      email: "Comprador@Example.test",
      idempotencyKey: "track-key-1",
      ipHash: new Uint8Array(32).fill(5),
    });

    const bad = new FormData();
    bad.set("orderNumber", "invalid");
    bad.set("email", "not-an-email");
    bad.set("idempotencyKey", "track-key-2");
    bad.set("extra", "1");
    const badRes = await postsaleActions.requestOrderTrackingCodeAction!(idle, bad);
    expect(badRes.status).toBe("error");
    expect(mocks.requestCodeByOrderNumber).toHaveBeenCalledTimes(1);
  });

  it("verifies OTP via verifyOrderTrackingCodeAction and handles invalid/rate-limited errors neutrally", async () => {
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

    mocks.verifyCodeByOrderNumber.mockRejectedValueOnce(
      new GuestOrderAccessError("INVALID", "wrong"),
    );
    const failForm = new FormData();
    failForm.set("orderNumber", "MNT-2026-0042");
    failForm.set("email", "comprador@example.test");
    failForm.set("code", "000000");
    const failRes = await postsaleActions.verifyOrderTrackingCodeAction!(idle, failForm);
    expect(failRes.status).toBe("error");
    expect(failRes.message).toMatch(/No pudimos validar el código/);
  });

  it("reorders available items, caps quantities to remaining stock, and reports unavailable items", async () => {
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0099",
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
    mocks.getByAccessToken.mockResolvedValueOnce({
      items: [{ variantId: variantA, quantity: 1 }],
    });
    mocks.addVariant.mockResolvedValueOnce({
      items: [{ variantId: variantA, quantity: 3 }],
    });

    const form = new FormData();
    form.set("orderId", orderId);
    const res = await accountActions.reorderOrderAction!(idle, form);

    expect(res.status).toBe("success");
    expect(mocks.addVariant).toHaveBeenCalledWith(
      { accessTokenHash: new Uint8Array(32).fill(7) },
      variantA,
      2,
    );
    expect(mocks.setCartQuantityHintCookie).toHaveBeenCalledWith(3);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/carrito");
    expect(res.message).toContain("Agregamos 2 unidades");
    expect(res.message).toContain("ajustamos por inventario: Audífonos Pro (2 de 3)");
    expect(res.message).toContain("omitimos sin stock: Cable USB-C");
  });

  it("rejects quick reorder when no items are available or cart already reached stock cap", async () => {
    mocks.getOrderReorderItems.mockResolvedValueOnce({
      orderId,
      orderNumber: "MNT-2026-0100",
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
    mocks.getByAccessToken.mockResolvedValueOnce({
      items: [{ variantId: variantA, quantity: 2 }],
    });

    const form = new FormData();
    form.set("orderId", orderId);
    const res = await accountActions.reorderOrderAction!(idle, form);

    expect(res.status).toBe("error");
    expect(res.message).toContain("máximo disponible");
    expect(mocks.addVariant).not.toHaveBeenCalled();

    const invalidForm = new FormData();
    invalidForm.set("orderId", "not-uuid");
    invalidForm.set("extra", "1");
    const invalidRes = await accountActions.reorderOrderAction!(idle, invalidForm);
    expect(invalidRes.status).toBe("error");
    expect(mocks.getOrderReorderItems).toHaveBeenCalledTimes(1);
  });
});
