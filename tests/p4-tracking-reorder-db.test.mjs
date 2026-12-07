import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import {
  AccountError,
  AccountService,
  CartService,
  CartStateError,
  PostSaleError,
  PostSaleService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import {
  GuestOrderAccessError,
  GuestOrderAccessService,
} from "../packages/integrations/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let accounts;
let carts;
let postSale;
let guestAccess;
const guestSecret = Uint8Array.from(randomBytes(32));
const sentEmails = [];

function anonymizeOrderData() {
  return {
    emailSnapshot: null,
    recipientNameSnapshot: null,
    phoneE164Snapshot: null,
    buyerDocumentTypeSnapshot: null,
    buyerDocumentNumberSnapshot: null,
    buyerTaxRegimeSnapshot: null,
    anonymizedAt: new Date(),
  };
}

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

  return {
    customerA,
    customerB,
    brand,
    category,
    taxGroup,
    mainLoc,
    quarantineLoc,
    order,
    orderNumber,
    guestEmail,
    activeProduct,
    activeVariant,
    archivedVariant,
  };
}

describe("P4 PG17 — Tracking by orderNumber & Quick Reorder service", () => {
  let fx;

  before(async () => {
    harness = await acquireIsolatedTestDatabase({ prefix: "p4-track-reorder" });
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 6 });
    accounts = new AccountService(db, { privacyPolicyVersion: "1.1.0" });
    carts = new CartService(db);
    postSale = new PostSaleService(db, {
      orderNumberPrefix: "MNT",
      timeZone: "America/Bogota",
    });
    guestAccess = new GuestOrderAccessService(db, {
      secret: guestSecret,
      storeName: "MundoNetTech",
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
              fromName: "MundoNetTech",
              replyTo: null,
              svixSecret: `whsec_${Buffer.from("test-secret-with-24-byte").toString("base64")}`,
              unsubscribeSecret: Buffer.from("u".repeat(32)).toString("base64"),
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

  it("computes effective stock across multi-warehouse negative-clamp/deleted locations, aggregates lines, enforces ownership & atomic CartService.addVariantsBatch", async () => {
    const suffix = randomUUID().slice(0, 8).toLowerCase();
    const deficitLoc = await db.stockLocation.create({
      data: {
        code: `DEF-P4-${suffix.toUpperCase()}`,
        name: `Bodega Deficit ${suffix}`,
        type: "CLICK_COLLECT",
        addressLine1: "Cra 15 # 90-10",
        departmentCode: "11",
        municipalityCode: "11001",
      },
    });
    const extraLoc = await db.stockLocation.create({
      data: {
        code: `EXT-P4-${suffix.toUpperCase()}`,
        name: `Bodega Secundaria ${suffix}`,
        type: "CLICK_COLLECT",
        addressLine1: "Cra 15 # 90-12",
        departmentCode: "11",
        municipalityCode: "11001",
      },
    });
    // Deficit location has onHand=2, committed=2, safetyStock=5 -> clamped to 0 (never subtracts from mainLoc!)
    // Extra location adds onHand=4 - committed=1 - safetyStock=1 = +2 -> total effective = 5 + 2 = 7
    await db.stockLevel.createMany({
      data: [
        {
          variantId: fx.activeVariant.id,
          locationId: deficitLoc.id,
          onHand: 2,
          committed: 2,
          safetyStock: 5,
        },
        {
          variantId: fx.activeVariant.id,
          locationId: extraLoc.id,
          onHand: 4,
          committed: 1,
          safetyStock: 1,
        },
      ],
    });

    const reorder = await accounts.getOrderReorderItems(fx.customerA.id, fx.order.id);
    assert.equal(reorder.orderId, fx.order.id);
    assert.equal(reorder.orderNumber, fx.orderNumber);
    assert.equal(reorder.hadBundles, false);
    assert.equal(reorder.items.length, 2);

    const activeLine = reorder.items.find((item) => item.variantId === fx.activeVariant.id);
    assert.ok(activeLine);
    assert.equal(activeLine.requestedQuantity, 3); // 2 + 1 aggregated
    assert.equal(activeLine.active, true);
    assert.equal(activeLine.available, 7); // (10 - 2 - 3) + max(0, 2 - 2 - 5) + (4 - 1 - 1), quarantine 50 excluded

    const archivedLine = reorder.items.find((item) => item.variantId === fx.archivedVariant.id);
    assert.ok(archivedLine);
    assert.equal(archivedLine.active, false);

    // Ownership isolation
    await assert.rejects(
      () => accounts.getOrderReorderItems(fx.customerB.id, fx.order.id),
      (err) => err instanceof AccountError && err.code === "NOT_FOUND",
    );

    // Atomic batch reorder into storefront cart
    const tokenHash = randomHash();
    await carts.createStorefrontCart({
      accessTokenHash: tokenHash,
      expiresAt: new Date(Date.now() + 86_400_000),
      customerId: fx.customerA.id,
    });
    const batch = await carts.addVariantsBatch({ accessTokenHash: tokenHash }, [
      {
        variantId: fx.activeVariant.id,
        requestedQuantity: 3,
        label: activeLine.titleSnapshot,
      },
      {
        variantId: fx.archivedVariant.id,
        requestedQuantity: 1,
        label: archivedLine.titleSnapshot,
      },
    ]);
    assert.equal(batch.addedUnits, 3);
    assert.equal(batch.addedLines, 1);
    assert.deepEqual(batch.archived, [archivedLine.titleSnapshot]);
    assert.equal(batch.outOfStock.length, 0);

    // Reordering 6 more units adjusts atomically to remaining 4 units (7 - 3 in cart)
    const batch2 = await carts.addVariantsBatch({ accessTokenHash: tokenHash }, [
      {
        variantId: fx.activeVariant.id,
        requestedQuantity: 6,
        label: activeLine.titleSnapshot,
      },
    ]);
    assert.equal(batch2.addedUnits, 4);
    assert.equal(batch2.adjusted.length, 1);
    assert.equal(batch2.snapshot.totalUnits, 7);

    // Reordering when cart is already maxed reports maxed without error
    const batch3 = await carts.addVariantsBatch({ accessTokenHash: tokenHash }, [
      {
        variantId: fx.activeVariant.id,
        requestedQuantity: 1,
        label: activeLine.titleSnapshot,
      },
    ]);
    assert.equal(batch3.addedUnits, 0);
    assert.deepEqual(batch3.maxed, [activeLine.titleSnapshot]);

    // B2B cart rejects batch reorder explicitly with CartStateError
    const b2bTokenHash = randomHash();
    await db.cart.create({
      data: {
        accessTokenHash: b2bTokenHash,
        kind: "B2B",
        status: "ACTIVE",
        expiresAt: new Date(Date.now() + 86_400_000),
        customerId: fx.customerA.id,
      },
    });
    await assert.rejects(
      () =>
        carts.addVariantsBatch({ accessTokenHash: b2bTokenHash }, [
          { variantId: fx.activeVariant.id, requestedQuantity: 1, label: "Item" },
        ]),
      (err) => err instanceof CartStateError && err.message.includes("B2B"),
    );

    // listOrdersPage includes shipment packages for multi-package tracking
    const orderItems = await db.orderItem.findMany({
      where: { orderId: fx.order.id },
      orderBy: { id: "asc" },
    });
    const shipment = await db.shipment.create({
      data: {
        orderId: fx.order.id,
        originLocationId: fx.mainLoc.id,
        kind: "DELIVERY",
        status: "SHIPPED",
        carrier: "Coordinadora",
        trackingCode: "GUIA-PKG-1",
        promisedAt: new Date(Date.now() + 86_400_000),
        shippedAt: new Date(),
        items: {
          create: [
            { orderItemId: orderItems[0].id, quantity: 2 },
            { orderItemId: orderItems[1].id, quantity: 1 },
          ],
        },
      },
      include: { items: true },
    });
    const shipItem0 = shipment.items.find((i) => i.orderItemId === orderItems[0].id);
    const shipItem1 = shipment.items.find((i) => i.orderItemId === orderItems[1].id);
    await db.$transaction(async (tx) => {
      await tx.shipmentPackage.create({
        data: {
          shipmentId: shipment.id,
          packageNumber: 1,
          trackingCode: "GUIA-PKG-1",
          status: "SHIPPED",
          labelledAt: new Date(),
          shippedAt: new Date(),
          weightGrams: 700,
          lengthMillimeters: 350,
          widthMillimeters: 140,
          heightMillimeters: 40,
          declaredValueCents: 50_000_000n,
          requestKey: `pkg-1-${suffix}`,
          requestHash: randomHash(),
          items: {
            create: [
              {
                shipmentItemId: shipItem0.id,
                quantity: 2,
                declaredValueCents: 50_000_000n,
              },
            ],
          },
        },
      });
      await tx.shipmentPackage.create({
        data: {
          shipmentId: shipment.id,
          packageNumber: 2,
          trackingCode: "GUIA-PKG-2",
          status: "SHIPPED",
          labelledAt: new Date(),
          shippedAt: new Date(),
          weightGrams: 700,
          lengthMillimeters: 350,
          widthMillimeters: 140,
          heightMillimeters: 40,
          declaredValueCents: 25_000_000n,
          requestKey: `pkg-2-${suffix}`,
          requestHash: randomHash(),
          items: {
            create: [
              {
                shipmentItemId: shipItem1.id,
                quantity: 1,
                declaredValueCents: 25_000_000n,
              },
            ],
          },
        },
      });
    });
    const page = await accounts.listOrdersPage(fx.customerA.id, { page: 1, pageSize: 10 });
    const listedOrder = page.items.find((o) => o.id === fx.order.id);
    assert.ok(listedOrder);
    const listedShipment = listedOrder.shipments.find((s) => s.id === shipment.id);
    assert.ok(listedShipment);
    assert.deepEqual(
      listedShipment.packages.map((p) => p.trackingCode),
      ["GUIA-PKG-1", "GUIA-PKG-2"],
    );
  });

  it("rejects getOrderReorderItems for anonymized orders and inactive customers", async () => {
    const anonFx = await seedFixture();
    await db.order.update({
      where: { id: anonFx.order.id },
      data: anonymizeOrderData(),
    });
    await assert.rejects(
      () => accounts.getOrderReorderItems(anonFx.customerA.id, anonFx.order.id),
      (err) => err instanceof AccountError && err.code === "NOT_FOUND",
    );
    const guestCustomer = await db.customer.create({
      data: {
        email: `p4-guest-${randomUUID().slice(0, 8)}@example.test`,
        status: "GUEST",
      },
    });
    await assert.rejects(
      () => accounts.getOrderReorderItems(guestCustomer.id, anonFx.order.id),
      (err) => err instanceof AccountError && err.code === "NOT_FOUND",
    );
  });

  it("requests and verifies tracking OTP by orderNumber with anti-enumeration, scoped idempotency, concurrency, session rotation, order isolation and durable IP rate limits", async () => {
    const orderB = await seedFixture();

    // Malformed inputs fail cleanly with GuestOrderAccessError("INVALID")
    await assert.rejects(
      () =>
        guestAccess.requestCodeByOrderNumber({
          orderNumber: "bad-order",
          email: fx.guestEmail,
          idempotencyKey: `mal-${randomUUID()}`,
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );
    await assert.rejects(
      () =>
        guestAccess.requestCodeByOrderNumber({
          orderNumber: fx.orderNumber,
          email: "not-an-email",
          idempotencyKey: `mal-email-${randomUUID()}`,
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: fx.orderNumber,
          email: fx.guestEmail,
          code: "12AB56",
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );

    // Non-existent order returns neutral accepted object without sending email
    const beforeCount = sentEmails.length;
    const sharedKey = `shared-anti-oracle-${randomUUID()}`;
    const missingRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: "MNT-2026-999999",
      email: fx.guestEmail,
      idempotencyKey: sharedKey,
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
    const reqIp = randomHash();
    const validRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: fx.orderNumber.toLowerCase(),
      email: fx.guestEmail.toUpperCase(),
      idempotencyKey: sharedKey,
      ipHash: reqIp,
    });
    assert.equal(validRes.accepted, true);
    assert.equal(validRes.delivered, true);
    assert.equal(validRes.replayed, false);
    assert.equal(sentEmails.length, beforeCount + 1);

    // Reusing the SAME idempotencyKey on orderB NEVER throws CONFLICT (eliminates anti-enumeration oracle!)
    const crossOrderSameKeyRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: orderB.orderNumber,
      email: orderB.guestEmail,
      idempotencyKey: sharedKey,
      ipHash: reqIp,
    });
    assert.equal(crossOrderSameKeyRes.accepted, true);
    assert.equal(crossOrderSameKeyRes.delivered, true);

    // Same (order, ip, key) replays cleanly without sending another email
    const replayRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: fx.orderNumber,
      email: fx.guestEmail,
      idempotencyKey: sharedKey,
      ipHash: reqIp,
    });
    assert.deepEqual(replayRes, { accepted: true, delivered: true, replayed: true });

    // Cooldown (< 60s) silently suppresses without throwing COOLDOWN
    const cooldownRes = await guestAccess.requestCodeByOrderNumber({
      orderNumber: fx.orderNumber,
      email: fx.guestEmail,
      idempotencyKey: `cooldown-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.deepEqual(cooldownRes, { accepted: true, delivered: false, replayed: false });

    const otpForA = sentEmails[beforeCount].text.match(/es ([0-9]{6})\./)?.[1];
    const otpForB = sentEmails[beforeCount + 1].text.match(/es ([0-9]{6})\./)?.[1];
    assert.ok(otpForA && otpForB);

    // Order A OTP fails against Order B
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: orderB.orderNumber,
          email: orderB.guestEmail,
          code: otpForA === otpForB ? "000000" : otpForA,
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );

    // Concurrent verification of the SAME OTP allows exact 1 winner (single-use + FOR UPDATE)
    const [r1, r2] = await Promise.allSettled([
      guestAccess.verifyCodeByOrderNumber({
        orderNumber: fx.orderNumber,
        email: fx.guestEmail,
        code: otpForA,
        ipHash: randomHash(),
      }),
      guestAccess.verifyCodeByOrderNumber({
        orderNumber: fx.orderNumber,
        email: fx.guestEmail,
        code: otpForA,
        ipHash: randomHash(),
      }),
    ]);
    const winners = [r1, r2].filter((r) => r.status === "fulfilled");
    const losers = [r1, r2].filter((r) => r.status === "rejected");
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    const firstSession = winners[0].value;
    assert.equal(firstSession.orderId, fx.order.id);
    assert.equal(firstSession.orderNumber, fx.orderNumber);

    // Cross-order isolation via PostSaleService.getOrder: session for Order A is rejected on Order B
    await assert.rejects(
      () =>
        postSale.getOrder(
          { kind: "GUEST", guestSessionId: firstSession.sessionId },
          orderB.order.id,
        ),
      (err) => err instanceof PostSaleError && err.code === "FORBIDDEN",
    );

    // Session rotation: new OTP for an order revokes previous active session when verified
    const rotateFx = await seedFixture();
    const oldChallengeId = randomUUID();
    const oldOtp = "654321";
    const twoMinutesAgo = new Date(Date.now() - 120_000);
    await db.guestOrderChallenge.create({
      data: {
        id: oldChallengeId,
        orderId: rotateFx.order.id,
        idempotencyKey: `rotate-old-${randomUUID()}`,
        codeHash: createHmac("sha256", guestSecret)
          .update(`guest-order-access:v1:${oldChallengeId}:${rotateFx.order.id}:${oldOtp}`)
          .digest(),
        requestIpHash: randomHash(),
        status: "SENT",
        providerMessageId: "msg-rotate-old",
        createdAt: twoMinutesAgo,
        lastSentAt: twoMinutesAgo,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const prevRotateSession = await guestAccess.verifyCodeByOrderNumber({
      orderNumber: rotateFx.orderNumber,
      email: rotateFx.guestEmail,
      code: oldOtp,
      ipHash: randomHash(),
    });
    const rotatedReq = await guestAccess.requestCodeByOrderNumber({
      orderNumber: rotateFx.orderNumber,
      email: rotateFx.guestEmail,
      idempotencyKey: `rotate-new-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.equal(rotatedReq.delivered, true);
    const rotatedOtp = sentEmails[sentEmails.length - 1].text.match(/es ([0-9]{6})\./)?.[1];
    assert.ok(rotatedOtp);
    const secondSession = await guestAccess.verifyCodeByOrderNumber({
      orderNumber: rotateFx.orderNumber,
      email: rotateFx.guestEmail,
      code: rotatedOtp,
      ipHash: randomHash(),
    });
    await assert.rejects(
      () => guestAccess.getSessionByToken(prevRotateSession.sessionToken),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );
    const activeSecond = await guestAccess.getSessionByToken(secondSession.sessionToken);
    assert.equal(activeSecond.orderId, rotateFx.order.id);

    // OTP exhaustion: 5 wrong attempts mark challenge EXPIRED and reject even the valid code on 6th
    const exhaustFx = await seedFixture();
    await guestAccess.requestCodeByOrderNumber({
      orderNumber: exhaustFx.orderNumber,
      email: exhaustFx.guestEmail,
      idempotencyKey: `exhaust-${randomUUID()}`,
      ipHash: randomHash(),
    });
    const exhaustOtp = sentEmails[sentEmails.length - 1].text.match(/es ([0-9]{6})\./)?.[1];
    assert.ok(exhaustOtp);
    const wrongCode = exhaustOtp === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(
        () =>
          guestAccess.verifyCodeByOrderNumber({
            orderNumber: exhaustFx.orderNumber,
            email: exhaustFx.guestEmail,
            code: wrongCode,
            ipHash: randomHash(),
          }),
        (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
      );
    }
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: exhaustFx.orderNumber,
          email: exhaustFx.guestEmail,
          code: exhaustOtp,
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );

    // Expired OTP challenge rejects with EXPIRED
    const expiredFx = await seedFixture();
    const expiredChallengeId = randomUUID();
    const expiredOtp = "778899";
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60_000);
    await db.guestOrderChallenge.create({
      data: {
        id: expiredChallengeId,
        orderId: expiredFx.order.id,
        idempotencyKey: `exp-${randomUUID()}`,
        codeHash: createHmac("sha256", guestSecret)
          .update(`guest-order-access:v1:${expiredChallengeId}:${expiredFx.order.id}:${expiredOtp}`)
          .digest(),
        requestIpHash: randomHash(),
        status: "SENT",
        providerMessageId: "msg-expired-test",
        createdAt: fifteenMinutesAgo,
        lastSentAt: fifteenMinutesAgo,
        expiresAt: new Date(Date.now() - 5_000),
      },
    });
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: expiredFx.orderNumber,
          email: expiredFx.guestEmail,
          code: expiredOtp,
          ipHash: randomHash(),
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "EXPIRED",
    );

    // Durable IP rate limit: failed verifyCodeByOrderNumber attempts (even on nonexistent orders)
    // persist OUTSIDE transaction rollback and hit RATE_LIMIT on attempt 61
    const probeIp = randomHash();
    const windows = await db.$queryRaw`
      SELECT date_bin(INTERVAL '1 hour', CURRENT_TIMESTAMP, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS "windowStartedAt"
    `;
    const windowStartedAt = windows[0].windowStartedAt;
    await db.operationRateLimit.create({
      data: {
        operation: "guest-order-verify",
        subjectType: "IP",
        subjectHash: probeIp,
        ipHash: probeIp,
        windowStartedAt,
        count: 58,
        expiresAt: new Date(windowStartedAt.getTime() + 3_600_000),
      },
    });
    for (let i = 0; i < 2; i += 1) {
      await assert.rejects(
        () =>
          guestAccess.verifyCodeByOrderNumber({
            orderNumber: "MNT-2026-999998",
            email: "missing@example.test",
            code: "123456",
            ipHash: probeIp,
          }),
        (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
      );
    }
    await assert.rejects(
      () =>
        guestAccess.verifyCodeByOrderNumber({
          orderNumber: "MNT-2026-999998",
          email: "missing@example.test",
          code: "123456",
          ipHash: probeIp,
        }),
      (err) => err instanceof GuestOrderAccessError && err.code === "RATE_LIMIT",
    );

    // Anonymized order suppresses requestCodeByOrderNumber & invalidates active session
    await db.order.update({
      where: { id: rotateFx.order.id },
      data: anonymizeOrderData(),
    });
    const anonReq = await guestAccess.requestCodeByOrderNumber({
      orderNumber: rotateFx.orderNumber,
      email: rotateFx.guestEmail,
      idempotencyKey: `anon-${randomUUID()}`,
      ipHash: randomHash(),
    });
    assert.deepEqual(anonReq, { accepted: true, delivered: false, replayed: false });
    await assert.rejects(
      () => guestAccess.getSessionByToken(secondSession.sessionToken),
      (err) => err instanceof GuestOrderAccessError && err.code === "INVALID",
    );
  });
});
