import { createHash, randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import * as core from "../../packages/core/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader";

const previous: ActionState = { status: "idle", message: "" };
const actorAdminUserId = randomUUID();
const accountId = randomUUID();
const variantId = randomUUID();
const listingId = randomUUID();
const offerId = randomUUID();
const ipHash = createHash("sha256").update("u2-channel-actions").digest();
const userAgentHash = createHash("sha256").update("u2-channel-agent").digest();

class AdminAuthorizationError extends Error {
  constructor(readonly code: "MFA_STALE") {
    super(code);
    this.name = "AdminAuthorizationError";
  }
}

type FormAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
}

function mocks() {
  const getAdminSession = vi.fn(async () => ({ profile: { id: actorAdminUserId } }));
  const getRequestSecurityContext = vi.fn(async () => ({ ipHash, userAgentHash }));
  const createListing = vi.fn(async () => ({ sku: "SKU-U2" }));
  const addOffer = vi.fn(async () => undefined);
  const updateOffer = vi.fn(async () => undefined);
  const revalidatePath = vi.fn();
  const channelCatalogService = vi.fn(() => ({ createListing, addOffer, updateOffer }));
  return {
    getAdminSession,
    getRequestSecurityContext,
    createListing,
    addOffer,
    updateOffer,
    revalidatePath,
    channelCatalogService,
    moduleMocks: {
      "@mundonettech/core": core,
      "@mundonettech/integrations": integrations,
      "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formString },
      "@/lib/integrations": { channelCatalogService },
      "@/lib/security/admin-auth": { AdminAuthorizationError, getAdminSession },
      "@/lib/security/request-context": { getRequestSecurityContext },
      "next/cache": { revalidatePath },
    },
  };
}

function offerValues(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    pricingMode: "FORMULA",
    listingTypeId: "gold_special",
    logisticType: "CROSS_DOCKING",
    commissionBps: "1051",
    fixedFeeCents: "50001",
    shippingCostCents: "90001",
    targetNetCents: "100001",
    manualPriceCents: "",
    ...overrides,
  };
}

function listingValues(): Record<string, string> {
  return {
    accountId,
    variantId,
    externalCategoryId: "MCO12345",
    familyName: "Audífonos U2",
    sellerStoreId: "",
    sellerNetworkNodeId: "",
    ...offerValues(),
  };
}

describe("U2 channel catalog serialized form actions", () => {
  it("passes exact BigInt values to create, add and update without changing audit or MFA", async () => {
    const base = mocks();
    const actions = loadActionModule<Record<string, FormAction>>(
      "admin-channel-catalog",
      base.moduleMocks,
    );

    const created = await actions.createChannelListingAction!(previous, form(listingValues()));
    expect(created.status).toBe("success");
    expect(base.getAdminSession).toHaveBeenCalledWith({
      permission: "integrations:write",
      requireRecentMfa: true,
    });
    expect(base.createListing).toHaveBeenCalledWith(
      expect.objectContaining({
        offer: {
          mode: "FORMULA",
          listingTypeId: "gold_special",
          fulfillment: false,
          commissionBps: 1051,
          fixedFeeCents: 50_001n,
          shippingCostCents: 90_001n,
          targetNetCents: 100_001n,
          manualPriceCents: null,
        },
        audit: expect.objectContaining({ actorAdminUserId, ipHash, userAgentHash }),
      }),
    );

    const manual = offerValues({
      pricingMode: "MANUAL",
      targetNetCents: "",
      manualPriceCents: "1234500",
    });
    expect(
      (await actions.addChannelOfferAction!(previous, form({ listingId, ...manual }))).status,
    ).toBe("success");
    expect(base.addOffer).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId,
        offer: expect.objectContaining({
          mode: "MANUAL",
          targetNetCents: null,
          manualPriceCents: 1_234_500n,
          fixedFeeCents: 50_001n,
        }),
      }),
    );

    const updated = await actions.updateChannelOfferAction!(
      previous,
      form({ offerId, version: "7", ...offerValues() }),
    );
    expect(updated).toMatchObject({ status: "success", values: { version: "8" } });
    expect(base.updateOffer).toHaveBeenCalledWith(
      expect.objectContaining({ offerId, expectedVersion: 7 }),
    );
  });

  it.each([
    ["commission above the domain limit", { commissionBps: "5001" }],
    ["malformed commission", { commissionBps: "10,5" }],
    ["monetary overflow", { fixedFeeCents: "9223372036854775808" }],
    ["mixed monetary representations", { fixedFeeCop: "500" }],
    [
      "fractional manual price",
      { pricingMode: "MANUAL", targetNetCents: "", manualPriceCents: "12345" },
    ],
    ["zero manual price", { pricingMode: "MANUAL", targetNetCents: "", manualPriceCents: "0" }],
    ["missing formula target", { targetNetCents: "" }],
    ["missing fixed fee", { fixedFeeCents: "" }],
    ["missing shipping cost", { shippingCostCents: "" }],
    [
      "formula with non-empty manual price",
      { pricingMode: "FORMULA", targetNetCents: "100000", manualPriceCents: "200000" },
    ],
    [
      "manual with non-empty target net",
      { pricingMode: "MANUAL", targetNetCents: "100000", manualPriceCents: "200000" },
    ],
  ])("rejects %s before service effects and preserves public values", async (_label, override) => {
    const base = mocks();
    const actions = loadActionModule<Record<string, FormAction>>(
      "admin-channel-catalog",
      base.moduleMocks,
    );
    const values = offerValues(override);
    const state = await actions.addChannelOfferAction!(previous, form({ listingId, ...values }));
    expect(state.status).toBe("error");
    expect(state.values).toMatchObject(values);
    expect(base.addOffer).not.toHaveBeenCalled();
    expect(base.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects mixed monetary fields in createChannelListingAction and updateChannelOfferAction", async () => {
    const base = mocks();
    const actions = loadActionModule<Record<string, FormAction>>(
      "admin-channel-catalog",
      base.moduleMocks,
    );
    const created = await actions.createChannelListingAction!(
      previous,
      form({ ...listingValues(), fixedFeeCop: "500" }),
    );
    expect(created.status).toBe("error");
    expect(base.createListing).not.toHaveBeenCalled();

    const updated = await actions.updateChannelOfferAction!(
      previous,
      form({ offerId, version: "1", ...offerValues({ shippingCostCop: "9000" }) }),
    );
    expect(updated.status).toBe("error");
    expect(base.updateOffer).not.toHaveBeenCalled();
  });

  it("accepts serialized amountCents and legacy amountCop in adjustChannelOrderLedgerAction while rejecting mixed or zero amounts", async () => {
    const appendLedgerAdjustment = vi.fn(async () => ({
      replayed: false,
      entry: { id: randomUUID() },
    }));
    const revalidatePath = vi.fn();
    const orderActions = loadActionModule<Record<string, FormAction>>("admin-channel-orders", {
      "@mundonettech/core": core,
      "@mundonettech/db": {
        ChannelLedgerDirection: { CREDIT: "CREDIT", DEBIT: "DEBIT" },
        OperationsService: class {
          synchronizeNotifications = vi.fn(async () => undefined);
        },
      },
      "@mundonettech/integrations": integrations,
      "@/lib/action-state": { actionError, actionSuccess, closedFormObject, formString },
      "@/lib/db": { getDatabase: () => ({}) },
      "@/lib/integrations": {
        channelOrderService: () => ({ appendLedgerAdjustment }),
      },
      "@/lib/security/admin-auth": {
        AdminAuthorizationError,
        getAdminSession: vi.fn(async () => ({
          profile: { id: actorAdminUserId, role: "SUPERADMIN" },
        })),
      },
      "@/lib/security/request-context": {
        getRequestSecurityContext: vi.fn(async () => ({ ipHash, userAgentHash })),
      },
      "next/cache": { revalidatePath, updateTag: vi.fn() },
    });

    const baseAdjustment = {
      orderId: randomUUID(),
      version: "2",
      idempotencyKey: randomUUID(),
      direction: "CREDIT",
      evidenceReference: "SETTLEMENT-U2-01",
      reasonCode: "PROVIDER_SETTLEMENT_MATCH",
    };

    const serialized = await orderActions.adjustChannelOrderLedgerAction!(
      previous,
      form({ ...baseAdjustment, amountCents: "50000" }),
    );
    expect(serialized.status).toBe("success");
    expect(appendLedgerAdjustment).toHaveBeenLastCalledWith(
      expect.objectContaining({ amountCents: 50_000n }),
    );

    const legacy = await orderActions.adjustChannelOrderLedgerAction!(
      previous,
      form({ ...baseAdjustment, amountCop: "500" }),
    );
    expect(legacy.status).toBe("success");
    expect(appendLedgerAdjustment).toHaveBeenLastCalledWith(
      expect.objectContaining({ amountCents: 50_000n }),
    );

    const zero = await orderActions.adjustChannelOrderLedgerAction!(
      previous,
      form({ ...baseAdjustment, amountCents: "0" }),
    );
    expect(zero.status).toBe("error");

    const mixed = await orderActions.adjustChannelOrderLedgerAction!(
      previous,
      form({ ...baseAdjustment, amountCents: "50000", amountCop: "500" }),
    );
    expect(mixed.status).toBe("error");
    expect(appendLedgerAdjustment).toHaveBeenCalledTimes(2);
  });

  it("keeps serialized values when step-up MFA is stale and performs no writes", async () => {
    const base = mocks();
    base.getAdminSession.mockRejectedValue(new AdminAuthorizationError("MFA_STALE"));
    const actions = loadActionModule<Record<string, FormAction>>(
      "admin-channel-catalog",
      base.moduleMocks,
    );
    const state = await actions.addChannelOfferAction!(
      previous,
      form({ listingId, ...offerValues() }),
    );
    expect(state).toMatchObject({
      status: "error",
      mfaStale: true,
      values: {
        commissionBps: "1051",
        fixedFeeCents: "50001",
        shippingCostCents: "90001",
        targetNetCents: "100001",
      },
    });
    expect(base.getRequestSecurityContext).not.toHaveBeenCalled();
    expect(base.addOffer).not.toHaveBeenCalled();
  });
});
