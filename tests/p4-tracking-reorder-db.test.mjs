import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { AccountError, AccountService, createDatabaseClient } from "../packages/db/dist/index.js";
import {
  GuestOrderAccessError,
  GuestOrderAccessService,
} from "../packages/integrations/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let accounts;
let guestAccess;
const sentEmails = [];

function randomHash() {
  return Uint8Array.from(randomBytes(32));
}

async function seedFixture() {
  const suffix = randomUUID().slice(0, 8).toLowerCase();
  const customerA = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p4-a-${suffix}@example.test`,
      givenName: "Camila",
      familyName: "Rojas",
      status: "ACTIVE",
    },
  });
  const customerB = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p4-b-${suffix}@example.test`,
      givenName: "Mateo",
      familyName: "Silva",
      status: "ACTIVE",
    },
  });
  const brand = await db.brand.create({
    data: { name: `Brand P4 ${suffix}`, slug: `brand-p4-${suffix}` },
  });
  const category = await db.category.create({
    data: {
      name: `Cat P4 ${suffix}`,
      slug: `cat-p4-${suffix}`,
      depth: 0,
      materializedPath: `/${suffix}`,
    },
  });
  const taxGroup = await db.taxGroup.create({
    data: {
      code: `TAX-P4-${suffix.toUpperCase()}`,
      name: `Tax P4 ${suffix}`,
      treatment: "STANDARD",
      rateBps: 1900,
    },
  });
  const mainLoc = await db.stockLocation.create({
    data: {
      code: `MAIN-P4-${suffix.toUpperCase()}`,
      name: `Bodega Principal ${suffix}`,
      type: "LOCAL_MAIN",
      addressLine1: "Cra 7 # 71-21",
      departmentCode: "11",
      municipalityCode: "11001",
    },
  });
  const quarantineLoc = await db.stockLocation.create({
    data: {
      code: `QUAR-P4-${suffix.toUpperCase()}`,
      name: `Cuarentena ${suffix}`,
      type: "QUARANTINE",
      addressLine1: "Cra 7 # 71-21",
      departmentCode: "11",
      municipalityCode: "11001",
    },
  });

  const activeProduct = await db.product.create({
    data: {
      slug: `prod-p4-active-${suffix}`,
      name: "Teclado Mecánico P4",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      status: "ACTIVE",
    },
  });
  const activeVariant = await db.productVariant.create({
    data: {
      productId: activeProduct.id,
      sku: `P4-ACT-${suffix.toUpperCase()}`,
      priceCents: 25_000_000n,
      costCents: 15_000_000n,
      weightGrams: 700,
      lengthMillimeters: 350,
      widthMillimeters: 140,
      heightMillimeters: 40,
      isDefault: true,
      status: "ACTIVE",
    },
  });
  await db.stockLevel.createMany({
    data: [
      {
        variantId: activeVariant.id,
        locationId: mainLoc.id,
        onHand: 10,
        committed: 2,
        safetyStock: 3,
      },
      {
        variantId: activeVariant.id,
        locationId: quarantineLoc.id,
        onHand: 50,
        committed: 0,
        safetyStock: 0,
      },
    ],
  });

  const archivedProduct = await db.product.create({
    data: {
      slug: `prod-p4-arch-${suffix}`,
      name: "Mouse Descontinuado P4",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      status: "ARCHIVED",
    },
  });
  const archivedVariant = await db.productVariant.create({
    data: {
      productId: archivedProduct.id,
      sku: `P4-ARC-${suffix.toUpperCase()}`,
      priceCents: 12_000_000n,
      costCents: 6_000_000n,
      weightGrams: 120,
      lengthMillimeters: 120,
      widthMillimeters: 65,
      heightMillimeters: 40,
      isDefault: true,
      status: "ACTIVE",
    },
  });
  await db.stockLevel.create({
    data: {
      variantId: archivedVariant.id,
      locationId: mainLoc.id,
      onHand: 8,
      committed: 0,
      safetyStock: 0,
    },
  });

  const guestEmail = `invitado-p4-${suffix}@example.test`;
  const numericCode = String(100_000 + (parseInt(suffix.slice(0, 5), 16) % 899_999));
  const orderNumber = `MNT-2026-${numericCode}`;
  const order = await db.order.create({
    data: {
      orderNumber,
      customerId: customerA.id,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      emailSnapshot: guestEmail,
      recipientNameSnapshot: "Camila Rojas",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      buyerTaxRegimeSnapshot: "NO_RESPONSABLE_IVA",
      subtotalCents: 87_000_000n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 87_000_000n,
      confirmedAt: new Date(),
      items: {
        create: [
          {
            variantId: activeVariant.id,
            titleSnapshot: activeProduct.name,
            productSlugSnapshot: activeProduct.slug,
            skuSnapshot: activeVariant.sku,
            quantity: 2,
            unitPriceCents: 25_000_000n,
            unitCostWacCents: 15_000_000n,
            discountCents: 0n,
            taxCents: 0n,
            lineTotalCents: 50_000_000n,
          },
          {
            variantId: activeVariant.id,
            titleSnapshot: activeProduct.name,
            productSlugSnapshot: activeProduct.slug,
            skuSnapshot: activeVariant.sku,
            quantity: 1,
            unitPriceCents: 25_000_000n,
            unitCostWacCents: 15_000_000n,
            discountCents: 0n,
            taxCents: 0n,
            lineTotalCents: 25_000_000n,
          },
          {
            variantId: archivedVariant.id,
            titleSnapshot: archivedProduct.name,
            productSlugSnapshot: archivedProduct.slug,
            skuSnapshot: archivedVariant.sku,
            quantity: 1,
            unitPriceCents: 12_000_000n,
            unitCostWacCents: 6_000_000n,
            discountCents: 0n,
            taxCents: 0n,
            lineTotalCents: 12_000_000n,
          },
        ],
      },
    },
  });

  return { customerA, customerB, order, orderNumber, guestEmail, activeVariant, archivedVariant };
}

describe("P4 PG17 — Tracking by orderNumber & Quick Reorder service", () => {
  let fx;

  before(async () => {
    harness = await acquireIsolatedTestDatabase({ prefix: "p4-track-reorder" });
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 6 });
    accounts = new AccountService(db, { privacyPolicyVersion: "1.1.0" });
    guestAccess = new GuestOrderAccessService(db, {
      secret: Uint8Array.from(randomBytes(32)),
      storeName: "Tienda Tech CO",
      environment: "LOCAL",
      vault: {
        list: async () => ({
          items: [{ id: randomUUID(), provider: "resend", revokedAt: null }],
        }),
        reveal: async () =>
          Buffer.from(
            JSON.stringify({
              apiKey: "re_test_12345678901234567890",
              fromEmail: "no-reply@example.test",
              fromName: "Tienda Tech CO",
              replyTo: null,
              svixSecret: "whsec_test_12345678901234567890",
              unsubscribeSecret: "u".repeat(32),
              apiUrl: "https://api.resend.com",
            }),
          ),
      },
      providerFactory: () => ({
        send: async (payload) => {
          sentEmails.push(payload);
          return { providerMessageId: `msg-${sentEmails.length}` };
        },
      }),
    });
    fx = await seedFixture();
  });

  after(async () => {
    if (db) await db.$disconnect();
    if (harness) await harness.stop();
  });

  it("computes effective stock excluding quarantine/safetyStock, aggregates duplicate lines, and enforces ownership", async () => {
    const reorder = await accounts.getOrderReorderItems(fx.customerA.id, fx.order.id);
    assert.equal(reorder.orderId, fx.order.id);
    assert.equal(reorder.orderNumber, fx.orderNumber);
    assert.equal(reorder.items.length, 2);

    const activeLine = reorder.items.find((item) => item.variantId === fx.activeVariant.id);
    assert.ok(activeLine);
    assert.equal(activeLine.requestedQuantity, 3); // 2 + 1 aggregated
    assert.equal(activeLine.active, true);
    assert.equal(activeLine.available, 5); // 10 - 2 - 3, quarantine 50 excluded

    const archivedLine = reorder.items.find((item) => item.variantId === fx.archivedVariant.id);
    assert.ok(archivedLine);
    assert.equal(archivedLine.active, false);

    await assert.rejects(
      () => accounts.getOrderReorderItems(fx.customerB.id, fx.order.id),
      (err) => err instanceof AccountError && err.code === "NOT_FOUND",
    );
  });

  it("requests and verifies tracking OTP by orderNumber without enumerating missing/mismatched orders", async () => {
    // Non-existent order returns same neutral accepted object without sending email
    const beforeCount = sentEmails.length;
    const missingRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: "MNT-2026-999999",
      email: fx.guestEmail,
      idempotencyKey: `missing-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.deepEqual(missingRes, { accepted: true, delivered: false, replayed: false });
    assert.equal(sentEmails.length, beforeCount);

    // Wrong email on real order also suppresses email silently
    const wrongEmailRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: fx.orderNumber,
      email: "otro@example.test",
      idempotencyKey: `wrong-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.deepEqual(wrongEmailRes, { accepted: true, delivered: false, replayed: false });
    assert.equal(sentEmails.length, beforeCount);

    // Valid order + matching email (case-insensitive) sends 6-digit OTP
    const validRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: fx.orderNumber.toLowerCase(),
      email: fx.guestEmail.toUpperCase(),
      idempotencyKey: `ok-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.equal(validRes.accepted, true);
    assert.equal(validRes.delivered, true);
    assert.equal(sentEmails.length, beforeCount + 1);

    const codeMatch = sentEmails[sentEmails.length - 1].text.match(/es ([0-9]{6})\./);
    assert.ok(codeMatch);
    const otpCode = codeMatch[1];

    // Wrong OTP fails with INVALID
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: fx.orderNumber,
          email: fx.guestEmail,
          code: otpCode === "000000" ? "111111" : "000000",
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );

    // Correct OTP issues session resolvable via getSessionByToken
    const verified = await guestAccess.verifyCodeByOrderNumber({
      orderNumber: fx.orderNumber,
      email: fx.guestEmail,
      code: otpCode,
      ipHash: randomHash(),
    });
    assert.equal(verified.orderId, fx.order.id);
    assert.equal(verified.orderNumber, fx.orderNumber);

    const session = await guestAccess.getSessionByToken(verified.sessionToken);
    assert.equal(session.orderId, fx.order.id);
    assert.equal(session.orderNumber, fx.orderNumber);

    await guestAccess.revokeSession(verified.sessionToken);
    await assert.rejects(
      () => guestAccess.getSessionByToken(verified.sessionToken),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );
  });
});
