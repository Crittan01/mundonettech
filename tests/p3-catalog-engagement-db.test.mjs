import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import {
  AccountService,
  CatalogEngagementError,
  CatalogEngagementService,
  CrmRetentionService,
  PostSaleError,
  PostSaleService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let engagement;
let postSale;
let accounts;
let crmRetention;
let customer;
let admin;

function ipHash() {
  return Uint8Array.from(randomBytes(32));
}

async function seedCatalogAndOrder(suffix) {
  const brand = await db.brand.create({
    data: { name: `Brand P3 ${suffix}`, slug: `brand-p3-${suffix}` },
  });
  const category = await db.category.create({
    data: {
      name: `Cat P3 ${suffix}`,
      slug: `cat-p3-${suffix}`,
      depth: 0,
      materializedPath: `/${suffix}`,
    },
  });
  const taxGroup = await db.taxGroup.create({
    data: {
      code: `TAX-P3-${suffix.toUpperCase()}`,
      name: `Tax P3 ${suffix}`,
      treatment: "STANDARD",
      rateBps: 1900,
    },
  });
  const locationMain = await db.stockLocation.create({
    data: {
      code: `LOC-MAIN-${suffix.toUpperCase()}`,
      name: `Bodega ${suffix}`,
      type: "LOCAL_MAIN",
      addressLine1: "Calle 93 # 12-10",
      departmentCode: "11",
      municipalityCode: "11001",
    },
  });
  const locationQuarantine = await db.stockLocation.create({
    data: {
      code: `LOC-QUAR-${suffix.toUpperCase()}`,
      name: `Cuarentena ${suffix}`,
      type: "QUARANTINE",
      addressLine1: "Calle 93 # 12-10",
      departmentCode: "11",
      municipalityCode: "11001",
    },
  });
  const product = await db.product.create({
    data: {
      slug: `prod-p3-${suffix}`,
      name: `Producto P3 ${suffix}`,
      status: "ACTIVE",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
      warrantyMonths: 12,
    },
  });
  const inStockVariant = await db.productVariant.create({
    data: {
      productId: product.id,
      sku: `SKU-P3-IN-${suffix.toUpperCase()}`,
      status: "ACTIVE",
      isDefault: true,
      priceCents: 250_000_00n,
      compareAtPriceCents: 300_000_00n,
      costCents: 150_000_00n,
      weightGrams: 300,
      lengthMillimeters: 100,
      widthMillimeters: 100,
      heightMillimeters: 50,
    },
  });
  const outOfStockVariant = await db.productVariant.create({
    data: {
      productId: product.id,
      sku: `SKU-P3-OUT-${suffix.toUpperCase()}`,
      status: "ACTIVE",
      isDefault: false,
      priceCents: 260_000_00n,
      costCents: 150_000_00n,
      weightGrams: 300,
      lengthMillimeters: 100,
      widthMillimeters: 100,
      heightMillimeters: 50,
    },
  });
  const inactiveVariant = await db.productVariant.create({
    data: {
      productId: product.id,
      sku: `SKU-P3-OFF-${suffix.toUpperCase()}`,
      status: "INACTIVE",
      isDefault: false,
      priceCents: 260_000_00n,
      costCents: 150_000_00n,
      weightGrams: 300,
      lengthMillimeters: 100,
      widthMillimeters: 100,
      heightMillimeters: 50,
    },
  });

  await db.stockLevel.createMany({
    data: [
      {
        locationId: locationMain.id,
        variantId: inStockVariant.id,
        onHand: 10,
        committed: 2,
        safetyStock: 1,
        weightedAvgCostCents: 150_000_00n,
      },
      {
        locationId: locationQuarantine.id,
        variantId: inStockVariant.id,
        onHand: 50,
        committed: 0,
        safetyStock: 0,
        weightedAvgCostCents: 150_000_00n,
      },
      {
        locationId: locationQuarantine.id,
        variantId: outOfStockVariant.id,
        onHand: 5,
        committed: 0,
        safetyStock: 0,
        weightedAvgCostCents: 150_000_00n,
      },
    ],
  });

  const order = await db.order.create({
    data: {
      orderNumber: `MNT-2026-P3${suffix.slice(0, 4).toUpperCase()}`,
      customerId: customer.id,
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Comprador P3",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      subtotalCents: 500_000_00n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 500_000_00n,
      confirmedAt: new Date(),
    },
  });
  const itemOne = await db.orderItem.create({
    data: {
      orderId: order.id,
      variantId: inStockVariant.id,
      quantity: 1,
      titleSnapshot: product.name,
      productSlugSnapshot: product.slug,
      skuSnapshot: inStockVariant.sku,
      unitPriceCents: 250_000_00n,
      unitCostWacCents: 150_000_00n,
      discountCents: 0n,
      lineTotalCents: 250_000_00n,
      taxCents: 0n,
    },
  });
  const itemTwo = await db.orderItem.create({
    data: {
      orderId: order.id,
      variantId: outOfStockVariant.id,
      quantity: 1,
      titleSnapshot: product.name,
      productSlugSnapshot: product.slug,
      skuSnapshot: outOfStockVariant.sku,
      unitPriceCents: 250_000_00n,
      unitCostWacCents: 150_000_00n,
      discountCents: 0n,
      lineTotalCents: 250_000_00n,
      taxCents: 0n,
    },
  });
  const shipment = await db.shipment.create({
    data: {
      orderId: order.id,
      originLocationId: locationMain.id,
      kind: "DELIVERY",
      status: "DELIVERED",
      readyAt: new Date(),
      shippedAt: new Date(),
      deliveredAt: new Date(),
      promisedAt: new Date(),
    },
  });
  await db.shipmentItem.createMany({
    data: [
      {
        shipmentId: shipment.id,
        orderItemId: itemOne.id,
        quantity: 1,
        declaredValueCents: 250_000_00n,
      },
      {
        shipmentId: shipment.id,
        orderItemId: itemTwo.id,
        quantity: 1,
        declaredValueCents: 250_000_00n,
      },
    ],
  });

  return {
    product,
    inStockVariant,
    outOfStockVariant,
    inactiveVariant,
    order,
    itemOne,
    itemTwo,
  };
}

before(async () => {
  harness = await acquireIsolatedTestDatabase({
    containerName: `p3-engagement-db-${process.pid}_mundonettech`,
    port: 54428,
    migrate: true,
  });
  db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 4 });
  engagement = new CatalogEngagementService(db);
  postSale = new PostSaleService(db);
  accounts = new AccountService(db, { privacyPolicyVersion: "1.0.0" });
  crmRetention = new CrmRetentionService(db);

  customer = await db.customer.create({
    data: {
      authUserId: randomUUID(),
      email: `p3-customer-${randomUUID()}@example.test`,
      givenName: "Camila",
      familyName: "Rojas",
      status: "ACTIVE",
    },
  });
  admin = await db.adminUser.create({
    data: {
      authUserId: randomUUID(),
      email: `p3-admin-${randomUUID()}@example.test`,
      displayName: "Admin P3",
      role: "SUPERADMIN",
      status: "ACTIVE",
    },
  });
});

after(async () => {
  if (db) await db.$disconnect();
  if (harness) await harness.stop();
});

describe("P3 DB services — Wishlist, BackInStock, Review Histogram & Eligibility", () => {
  it("manages wishlist items with real sellable stock excluding QUARANTINE and enforces validation/not-found", async () => {
    const suffix = randomUUID().slice(0, 6);
    const { inStockVariant, inactiveVariant } = await seedCatalogAndOrder(suffix);

    const added = await engagement.toggleWishlistItem(customer.id, inStockVariant.id, "add");
    assert.equal(added.saved, true);
    assert.equal(added.totalCount, 1);

    const idempotentAdd = await engagement.toggleWishlistItem(
      customer.id,
      inStockVariant.id,
      "add",
    );
    assert.equal(idempotentAdd.saved, true);
    assert.equal(idempotentAdd.totalCount, 1);

    const ids = await engagement.listWishlistVariantIds(customer.id);
    assert.deepEqual(ids, [inStockVariant.id]);

    const items = await engagement.listWishlistItems(customer.id);
    assert.equal(items.length, 1);
    assert.equal(items[0].variantId, inStockVariant.id);
    assert.equal(items[0].available, 7); // 10 - 2 - 1, ignoring 50 in QUARANTINE
    assert.equal(items[0].priceCents, "25000000");
    assert.equal(items[0].compareAtPriceCents, "30000000");

    await assert.rejects(
      () => engagement.toggleWishlistItem(customer.id, inactiveVariant.id, "add"),
      (err) => err instanceof CatalogEngagementError && err.code === "NOT_FOUND",
    );
    await assert.rejects(
      () => engagement.toggleWishlistItem("not-a-uuid", inStockVariant.id, "add"),
      (err) => err instanceof CatalogEngagementError && err.code === "VALIDATION",
    );
    await assert.rejects(
      () => engagement.toggleWishlistItem(randomUUID(), inStockVariant.id, "add"),
      (err) => err instanceof CatalogEngagementError && err.code === "FORBIDDEN",
    );

    const toggledOff = await engagement.toggleWishlistItem(
      customer.id,
      inStockVariant.id,
      "toggle",
    );
    assert.equal(toggledOff.saved, false);
    assert.equal(toggledOff.totalCount, 0);

    // Concurrent add calls must serialize cleanly without P2002 / 25P02
    const concurrentAdds = await Promise.all([
      engagement.toggleWishlistItem(customer.id, inStockVariant.id, "add"),
      engagement.toggleWishlistItem(customer.id, inStockVariant.id, "add"),
      engagement.toggleWishlistItem(customer.id, inStockVariant.id, "add"),
    ]);
    assert.ok(concurrentAdds.every((entry) => entry.saved === true && entry.totalCount === 1));

    // Removing a previously saved item still works even after the variant becomes INACTIVE
    await db.productVariant.update({
      where: { id: inStockVariant.id },
      data: { status: "INACTIVE" },
    });
    const removedInactive = await engagement.toggleWishlistItem(
      customer.id,
      inStockVariant.id,
      "remove",
    );
    assert.equal(removedInactive.saved, false);
    assert.equal(removedInactive.totalCount, 0);

    // Invalid mode and inactive customer on read methods
    await assert.rejects(
      () => engagement.toggleWishlistItem(customer.id, inStockVariant.id, "bogus"),
      (err) => err instanceof CatalogEngagementError && err.code === "VALIDATION",
    );
    await assert.rejects(
      () => engagement.listWishlistVariantIds(randomUUID()),
      (err) => err instanceof CatalogEngagementError && err.code === "FORBIDDEN",
    );
    await assert.rejects(
      () => engagement.listWishlistItems(randomUUID()),
      (err) => err instanceof CatalogEngagementError && err.code === "FORBIDDEN",
    );
  });

  it("handles BackInStockSubscription lifecycle: rejects in-stock, isolates cross-customer emails, handles concurrency, and re-subscribes after NOTIFIED/CANCELLED", async () => {
    const suffix = randomUUID().slice(0, 6);
    const { inStockVariant, outOfStockVariant, inactiveVariant } =
      await seedCatalogAndOrder(suffix);
    const email = `Restock-${suffix}@Example.Test`;

    // Variant with stock in QUARANTINE only has available = 0 -> allowed!
    // Variant with LOCAL_MAIN stock has available = 7 -> CONFLICT!
    await assert.rejects(
      () =>
        engagement.subscribeBackInStock({
          variantId: inStockVariant.id,
          email,
          consentAccepted: true,
          ipHash: ipHash(),
        }),
      (err) => err instanceof CatalogEngagementError && err.code === "CONFLICT",
    );

    await assert.rejects(
      () =>
        engagement.subscribeBackInStock({
          variantId: outOfStockVariant.id,
          email,
          consentAccepted: false,
          ipHash: ipHash(),
        }),
      (err) => err instanceof CatalogEngagementError && err.code === "VALIDATION",
    );

    await assert.rejects(
      () =>
        engagement.subscribeBackInStock({
          variantId: outOfStockVariant.id,
          email: "not-an-email",
          consentAccepted: true,
          ipHash: ipHash(),
        }),
      (err) => err instanceof CatalogEngagementError && err.code === "VALIDATION",
    );

    await assert.rejects(
      () =>
        engagement.subscribeBackInStock({
          variantId: outOfStockVariant.id,
          email,
          consentAccepted: true,
          ipHash: new Uint8Array(16),
        }),
      (err) => err instanceof CatalogEngagementError && err.code === "VALIDATION",
    );

    await assert.rejects(
      () =>
        engagement.subscribeBackInStock({
          variantId: inactiveVariant.id,
          email,
          consentAccepted: true,
          ipHash: ipHash(),
        }),
      (err) => err instanceof CatalogEngagementError && err.code === "NOT_FOUND",
    );

    // Cross-customer isolation: authenticated customer submitting ANOTHER email must NOT bind customerId
    const otherEmail = `Other-${suffix}@Example.Test`;
    const crossCustomerSub = await engagement.subscribeBackInStock({
      variantId: outOfStockVariant.id,
      email: otherEmail,
      consentAccepted: true,
      customerId: customer.id,
      ipHash: ipHash(),
    });
    const storedCross = await db.backInStockSubscription.findUnique({
      where: { id: crossCustomerSub.id },
    });
    assert.equal(storedCross?.customerId, null);
    assert.equal(storedCross?.email, otherEmail.toLowerCase());
    assert.equal(storedCross?.consentProofHash.byteLength, 32);

    // Concurrent subscriptions for the exact same (variantId, email) must create 1 row without 25P02
    const concurrent = await Promise.all([
      engagement.subscribeBackInStock({
        variantId: outOfStockVariant.id,
        email,
        consentAccepted: true,
        ipHash: ipHash(),
        userAgentHash: ipHash(),
      }),
      engagement.subscribeBackInStock({
        variantId: outOfStockVariant.id,
        email: email.toLowerCase(),
        consentAccepted: true,
        ipHash: ipHash(),
      }),
    ]);
    const statuses = concurrent.map((entry) => entry.status).sort();
    assert.deepEqual(statuses, ["ALREADY_SUBSCRIBED", "SUBSCRIBED"]);
    const first = concurrent.find((entry) => entry.status === "SUBSCRIBED");
    assert.ok(first);

    // Transition to NOTIFIED and verify re-subscription creates a fresh ACTIVE record (ADR-023)
    await db.backInStockSubscription.update({
      where: { id: first.id },
      data: { status: "NOTIFIED", notificationCount: 1, lastNotifiedAt: new Date() },
    });

    const resubAfterNotified = await engagement.subscribeBackInStock({
      variantId: outOfStockVariant.id,
      email,
      consentAccepted: true,
      ipHash: ipHash(),
    });
    assert.equal(resubAfterNotified.status, "SUBSCRIBED");
    assert.notEqual(resubAfterNotified.id, first.id);

    // Transition to CANCELLED and verify re-subscription also creates a fresh ACTIVE record
    await db.backInStockSubscription.update({
      where: { id: resubAfterNotified.id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    const resubAfterCancelled = await engagement.subscribeBackInStock({
      variantId: outOfStockVariant.id,
      email,
      consentAccepted: true,
      ipHash: ipHash(),
    });
    assert.equal(resubAfterCancelled.status, "SUBSCRIBED");
    assert.notEqual(resubAfterCancelled.id, resubAfterNotified.id);
  });

  it("computes multi-rating histogram, pagination, eligibility enforcement, and full Ley 1581 erasure across account & CRM", async () => {
    const suffix = randomUUID().slice(0, 6);
    const { product, itemOne, itemTwo, inStockVariant, outOfStockVariant } =
      await seedCatalogAndOrder(suffix);

    // Empty 0-review state
    const emptyReviews = await postSale.publicReviews(product.slug);
    assert.equal(emptyReviews.count, 0);
    assert.equal(emptyReviews.averageRating, null);
    assert.ok(emptyReviews.distribution.every((row) => row.count === 0 && row.percentage === 0));

    // Customer with NO delivered purchase gets empty eligibility
    const outsider = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `outsider-p3-${suffix}@example.test`,
        status: "ACTIVE",
      },
    });
    const outsiderEligibility = await postSale.eligibleReviewItemsForProduct(
      outsider.id,
      product.id,
    );
    assert.equal(outsiderEligibility.eligibleItems.length, 0);
    assert.equal(outsiderEligibility.alreadyReviewedCount, 0);

    const beforeReview = await postSale.eligibleReviewItemsForProduct(customer.id, product.id);
    assert.equal(beforeReview.eligibleItems.length, 2);
    assert.equal(beforeReview.alreadyReviewedCount, 0);

    const createdOne = await postSale.createReview(
      { kind: "CUSTOMER", customerId: customer.id },
      {
        orderId: itemOne.orderId,
        orderItemId: itemOne.id,
        rating: 5,
        title: "Excelente desempeño",
        body: "Superó mis expectativas en calidad de sonido y batería real.",
        authorDisplayName: "Camila R.",
        idempotencyKey: `rev-p3-1-${suffix}`,
      },
    );
    // PENDING review must be excluded from publicReviews
    const whilePending = await postSale.publicReviews(product.slug);
    assert.equal(whilePending.count, 0);

    const createdTwo = await postSale.createReview(
      { kind: "CUSTOMER", customerId: customer.id },
      {
        orderId: itemTwo.orderId,
        orderItemId: itemTwo.id,
        rating: 4,
        title: "Muy buena autonomía",
        body: "Entrega puntual, empaque sellado y buena comodidad para uso diario.",
        authorDisplayName: "Camila R.",
        idempotencyKey: `rev-p3-2-${suffix}`,
      },
    );

    // Publish both reviews to verify multi-rating distribution & cursor pagination
    await db.review.updateMany({
      where: { id: { in: [createdOne.id, createdTwo.id] } },
      data: {
        status: "PUBLISHED",
        moderatedAt: new Date(),
        moderatedByAdminUserId: admin.id,
      },
    });

    const page1 = await postSale.publicReviews(product.slug, { limit: 1 });
    assert.equal(page1.count, 2);
    assert.equal(page1.averageRating, 4.5);
    assert.equal(page1.items.length, 1);
    assert.ok(page1.nextCursor);
    assert.deepEqual(page1.distribution, [
      { rating: 5, count: 1, percentage: 50 },
      { rating: 4, count: 1, percentage: 50 },
      { rating: 3, count: 0, percentage: 0 },
      { rating: 2, count: 0, percentage: 0 },
      { rating: 1, count: 0, percentage: 0 },
    ]);

    const page2 = await postSale.publicReviews(product.slug, {
      limit: 1,
      cursor: page1.nextCursor,
    });
    assert.equal(page2.items.length, 1);
    assert.equal(page2.nextCursor, null);
    assert.notEqual(page2.items[0].id, page1.items[0].id);

    await assert.rejects(
      () => postSale.publicReviews(product.slug, { limit: 0 }),
      (err) => err instanceof PostSaleError && err.code === "VALIDATION",
    );
    await assert.rejects(
      () => postSale.publicReviews(product.slug, { cursor: randomUUID() }),
      (err) => err instanceof PostSaleError && err.code === "NOT_FOUND",
    );

    const afterBothReviews = await postSale.eligibleReviewItemsForProduct(customer.id, product.id);
    assert.equal(afterBothReviews.eligibleItems.length, 0);
    assert.equal(afterBothReviews.alreadyReviewedCount, 2);

    await assert.rejects(
      () => postSale.eligibleReviewItemsForProduct(randomUUID(), product.id),
      (err) => err instanceof PostSaleError && err.code === "FORBIDDEN",
    );
    await assert.rejects(
      () => postSale.eligibleReviewItemsForProduct("not-a-uuid", product.id),
      (err) => err instanceof PostSaleError && err.code === "VALIDATION",
    );

    // Account anonymization: deletes WishlistItem and cancels + redacts customer & guest BackInStockSubscription rows
    const erasable = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `erase-p3-${suffix}@example.test`,
        status: "ACTIVE",
      },
    });
    await engagement.toggleWishlistItem(erasable.id, inStockVariant.id, "add");
    const linkedSub = await engagement.subscribeBackInStock({
      variantId: outOfStockVariant.id,
      email: erasable.email,
      consentAccepted: true,
      customerId: erasable.id,
      ipHash: ipHash(),
    });
    await accounts.anonymize(erasable.id, "ELIMINAR MI CUENTA", {
      ipHash: ipHash(),
      userAgentHash: null,
    });
    assert.equal(await db.wishlistItem.count({ where: { customerId: erasable.id } }), 0);
    const anonymizedSub = await db.backInStockSubscription.findUnique({
      where: { id: linkedSub.id },
    });
    assert.equal(anonymizedSub?.status, "CANCELLED");
    assert.ok(anonymizedSub?.cancelledAt instanceof Date);
    assert.equal(anonymizedSub?.customerId, null);
    assert.ok(anonymizedSub?.email.startsWith("anon-"));

    // CRM suppression on unlinked guest Contact must also cancel & redact BackInStockSubscription PII
    const guestEmail = `guest-crm-p3-${suffix}@example.test`;
    const guestContact = await db.contact.create({
      data: {
        email: guestEmail,
        givenName: "Invitado",
        source: "back-in-stock",
        status: "ACTIVE",
        retentionReviewAt: new Date(Date.now() + 86_400_000),
      },
    });
    const guestSub = await engagement.subscribeBackInStock({
      variantId: outOfStockVariant.id,
      email: guestEmail,
      consentAccepted: true,
      ipHash: ipHash(),
    });
    await crmRetention.suppress(
      {
        contactId: guestContact.id,
        expectedVersion: guestContact.version,
        reason: "DATA_SUBJECT_REQUEST",
        privacyPolicyVersion: "1.1.0",
      },
      {
        actorAdminUserId: admin.id,
        ipHash: ipHash(),
        userAgentHash: null,
      },
    );
    const suppressedGuestSub = await db.backInStockSubscription.findUnique({
      where: { id: guestSub.id },
    });
    assert.equal(suppressedGuestSub?.status, "CANCELLED");
    assert.ok(suppressedGuestSub?.cancelledAt instanceof Date);
    assert.equal(suppressedGuestSub?.customerId, null);
    assert.ok(suppressedGuestSub?.email.startsWith("anon-contact-"));
  });
});
