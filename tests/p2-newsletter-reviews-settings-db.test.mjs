import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import { CmsValidationError, StoreSettingsService } from "../packages/cms/dist/index.js";
import {
  AccountService,
  CatalogService,
  CrmRetentionService,
  NewsletterError,
  NewsletterService,
  PaymentProvider,
  PostSaleAdminService,
  PostSaleError,
  PostSaleService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import { PaymentConflictError, PaymentService } from "../packages/integrations/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let rawPg;
let superAdmin;
let cmsEditor;
let financeAnalyst;
let customer;
let newsletter;

const hmacSecret = randomBytes(32).toString("base64");

const baseSettingsInput = {
  taxRegime: "NO_RESPONSABLE_IVA",
  annualRevenueAlertUvt: 3500,
  currency: "COP",
  timeZone: "America/Bogota",
  orderNumberPrefix: "MNT",
  orderNumberPadding: 4,
  uvtValueCents: "5237400",
  uvtYear: 2026,
  standardShippingCents: "0",
  deliveryPromiseDays: 30,
  reservationMinutes: 120,
  clickAndCollectEnabled: false,
  localDeliveryEnabled: false,
};

function makeAudit(actorId) {
  return {
    actorAdminUserId: actorId,
    requestId: randomUUID(),
    ipHash: Uint8Array.from(randomBytes(32)),
    userAgentHash: Uint8Array.from(randomBytes(32)),
  };
}

async function seedDeliveredOrderItem(suffix) {
  const brand = await db.brand.create({
    data: { name: `Brand P2 ${suffix}`, slug: `brand-p2-${suffix}` },
  });
  const category = await db.category.create({
    data: {
      name: `Cat P2 ${suffix}`,
      slug: `cat-p2-${suffix}`,
      depth: 0,
      materializedPath: `/${suffix}`,
    },
  });
  const taxGroup = await db.taxGroup.create({
    data: {
      code: `TAX-P2-${suffix.toUpperCase()}`,
      name: `Tax P2 ${suffix}`,
      treatment: "STANDARD",
      rateBps: 1900,
    },
  });
  const product = await db.product.create({
    data: {
      slug: `prod-p2-${suffix}`,
      name: `Producto P2 ${suffix}`,
      status: "ACTIVE",
      brandId: brand.id,
      categoryId: category.id,
      taxGroupId: taxGroup.id,
      authenticity: "ORIGINAL",
      retractPolicy: "STANDARD",
      warrantyMonths: 12,
    },
  });
  const variant = await db.productVariant.create({
    data: {
      productId: product.id,
      sku: `SKU-P2-${suffix.toUpperCase()}`,
      status: "ACTIVE",
      isDefault: true,
      priceCents: 199_900_00n,
      costCents: 100_000_00n,
      weightGrams: 300,
      lengthMillimeters: 100,
      widthMillimeters: 100,
      heightMillimeters: 50,
    },
  });
  const order = await db.order.create({
    data: {
      orderNumber: `MNT-2026-${suffix.slice(0, 6).toUpperCase()}`,
      customerId: customer.id,
      emailSnapshot: customer.email,
      recipientNameSnapshot: "Cliente P2",
      phoneE164Snapshot: "+573001112233",
      buyerDocumentTypeSnapshot: "13",
      buyerDocumentNumberSnapshot: "1020304050",
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "FULFILLED",
      fulfillmentMethod: "HOME_DELIVERY",
      taxRegime: "NO_RESPONSABLE_IVA",
      subtotalCents: 199_900_00n,
      discountCents: 0n,
      taxCents: 0n,
      shippingCents: 0n,
      totalCents: 199_900_00n,
      confirmedAt: new Date(),
    },
  });
  const location = await db.stockLocation.create({
    data: {
      code: `P2-LOC-${suffix.toUpperCase()}`,
      name: `Bodega P2 ${suffix}`,
      type: "LOCAL_MAIN",
    },
  });
  const orderItem = await db.orderItem.create({
    data: {
      orderId: order.id,
      variantId: variant.id,
      titleSnapshot: product.name,
      productSlugSnapshot: product.slug,
      skuSnapshot: variant.sku,
      quantity: 1,
      unitPriceCents: 199_900_00n,
      unitCostWacCents: 100_000_00n,
      discountCents: 0n,
      taxCents: 0n,
      lineTotalCents: 199_900_00n,
    },
  });
  const deliveredAt = new Date();
  const shipment = await db.shipment.create({
    data: {
      orderId: order.id,
      originLocationId: location.id,
      kind: "DELIVERY",
      status: "DELIVERED",
      promisedAt: deliveredAt,
      deliveredAt,
    },
  });
  await db.shipmentItem.create({
    data: {
      shipmentId: shipment.id,
      orderItemId: orderItem.id,
      quantity: 1,
      declaredValueCents: 199_900_00n,
    },
  });
  return { product, variant, order, orderItem };
}

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "p2-newsletter-reviews-test_mundonettech",
      port: 54428,
    });
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 12 });
    rawPg = new pg.Client({ connectionString: harness.databaseUrl });
    await rawPg.connect();

    superAdmin = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-superadmin-${randomUUID()}@example.test`,
        displayName: "Admin P2",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    });
    cmsEditor = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-editor-${randomUUID()}@example.test`,
        displayName: "Editor P2",
        role: "CMS_EDITOR",
        status: "ACTIVE",
      },
    });
    financeAnalyst = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-finance-${randomUUID()}@example.test`,
        displayName: "Finanzas P2",
        role: "FINANCE_ANALYST",
        status: "ACTIVE",
      },
    });
    customer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-buyer-${randomUUID().slice(0, 8)}@example.test`,
        givenName: "Laura",
        familyName: "Gomez",
        status: "ACTIVE",
      },
    });
    newsletter = new NewsletterService(db, { hmacSecret });
  },
  { timeout: 120_000 },
);

after(
  async () => {
    if (rawPg) await rawPg.end().catch(() => undefined);
    if (db) await db.$disconnect().catch(() => undefined);
    if (harness) await harness.stop();
  },
  { timeout: 30_000 },
);

describe("P2 PG17 integration — StoreSettings, Newsletter, Review.featured & Catalog ratings", () => {
  it("persists StoreSettings codEnabled, whatsappE164, and storefrontConfig and rejects invalid E.164", async () => {
    const service = new StoreSettingsService(db);

    await assert.rejects(
      () =>
        service.save(
          {
            ...baseSettingsInput,
            codEnabled: false,
            whatsappE164: "3001112233",
          },
          makeAudit(superAdmin.id),
        ),
      (err) => err instanceof CmsValidationError,
    );

    const saved = await service.save(
      {
        ...baseSettingsInput,
        codEnabled: false,
        whatsappE164: "+573001112233",
        privacyPolicyVersion: "1.2.0",
        storefrontConfig: {
          announcementBar: {
            enabled: true,
            id: "p2-bar",
            message: "Envíos verificados a toda Colombia",
          },
          whatsapp: {
            floatingEnabled: true,
            defaultMessage: "Hola desde P2",
          },
          paymentMethods: {
            wompi: true,
            pse: true,
            nequi: false,
          },
          promoBanner: {
            enabled: true,
            id: "promo-p2",
            cmsPageSlug: "promo-home",
            title: "Promo P2",
            body: "Beneficio real",
            ctaLabel: "Ver catálogo",
            ctaHref: "/productos",
          },
        },
      },
      makeAudit(superAdmin.id),
    );
    assert.equal(saved.codEnabled, false);
    assert.equal(saved.whatsappE164, "+573001112233");

    await assert.rejects(
      () =>
        rawPg.query(
          `UPDATE "StoreSettings" SET "whatsappE164" = 'invalid-phone' WHERE "key" = 'default'`,
        ),
      (err) => err.code === "23514",
    );
  });

  it("persists Newsletter in Contact + Consent, supports 1-click RFC 8058 unsubscribe, and enforces RBAC + PII masking", async () => {
    const anonEmail = `anon-news-${randomUUID().slice(0, 8)}@example.test`;

    await assert.rejects(
      () =>
        newsletter.subscribe({
          email: anonEmail,
          source: "footer",
          consentAccepted: false,
        }),
      (err) => err instanceof NewsletterError && err.code === "VALIDATION",
    );

    const first = await newsletter.subscribe({
      email: anonEmail,
      givenName: "Camila",
      source: "footer",
      consentAccepted: true,
      ipHash: Uint8Array.from(randomBytes(32)),
      userAgentHash: Uint8Array.from(randomBytes(32)),
    });
    assert.equal(first.status, "SUBSCRIBED");
    assert.ok(first.unsubscribeToken.startsWith(`nl.${first.contactId}.`));

    const replay = await newsletter.subscribe({
      email: anonEmail,
      source: "footer",
      consentAccepted: true,
    });
    assert.equal(replay.status, "ALREADY_SUBSCRIBED");
    assert.equal(replay.contactId, first.contactId);

    const customerSub = await newsletter.subscribe({
      email: customer.email,
      source: "footer",
      consentAccepted: true,
      authenticatedCustomerId: customer.id,
    });
    assert.equal(customerSub.status, "SUBSCRIBED");

    // Admin listSubscribersPage enforces crm:read and masks emails server-side
    await assert.rejects(
      () => newsletter.listSubscribersPage(cmsEditor.id),
      (err) => err instanceof NewsletterError && err.code === "FORBIDDEN",
    );

    // Admin unsubscribeByAdmin enforces crm:write RBAC before mutating state
    await assert.rejects(
      () =>
        newsletter.unsubscribeByAdmin({
          contactId: first.contactId,
          audit: makeAudit(cmsEditor.id),
        }),
      (err) => err instanceof NewsletterError && err.code === "FORBIDDEN",
    );

    const page = await newsletter.listSubscribersPage(superAdmin.id);
    assert.ok(page.stats.total >= 2);
    assert.ok(page.stats.subscribed >= 2);
    const anonRow = page.items.find((item) => item.contactId === first.contactId);
    assert.ok(anonRow);
    assert.equal(anonRow.status, "SUBSCRIBED");
    assert.ok(!anonRow.maskedEmail.includes(anonEmail));
    assert.equal(anonRow.linkedCustomer, false);

    const customerRow = page.items.find((item) => item.contactId === customerSub.contactId);
    assert.ok(customerRow);
    assert.equal(customerRow.linkedCustomer, true);

    // Inspect valid/forged/cross-contact unsubscribe tokens
    const inspected = await newsletter.inspectUnsubscribeToken(first.unsubscribeToken);
    assert.equal(inspected.contactId, first.contactId);
    assert.equal(inspected.topic, "newsletter");

    const sigOfFirst = first.unsubscribeToken.split(".")[2];
    await assert.rejects(
      () => newsletter.inspectUnsubscribeToken(`nl.${customerSub.contactId}.${sigOfFirst}`),
      (err) => err instanceof NewsletterError && err.code === "VALIDATION",
    );
    await assert.rejects(
      () => newsletter.inspectUnsubscribeToken(`nl.${randomUUID()}.${sigOfFirst}`),
      (err) => err instanceof NewsletterError && err.code === "NOT_FOUND",
    );

    // Forged unsubscribe token is rejected
    await assert.rejects(
      () =>
        newsletter.unsubscribeByToken(
          `nl.${first.contactId}.forgedtokenvalue00000000000000000000000000000`,
        ),
      (err) => err instanceof NewsletterError && err.code === "VALIDATION",
    );

    // Valid 1-click unsubscribe revokes Consent + inserts durable EmailSuppression
    const unsub = await newsletter.unsubscribeByToken(first.unsubscribeToken);
    assert.equal(unsub.topic, "newsletter");
    assert.equal(unsub.replayed, false);

    // Idempotent replay produces replayed=true without duplicate REVOKED rows
    const unsubReplay = await newsletter.unsubscribeByToken(first.unsubscribeToken);
    assert.equal(unsubReplay.replayed, true);

    const afterUnsub = await newsletter.listSubscribersPage(superAdmin.id, {
      status: "UNSUBSCRIBED",
    });
    assert.ok(afterUnsub.items.some((item) => item.contactId === first.contactId));

    // Durable suppression prevents silently overriding RFC 8058 unsubscribe
    const afterReSub = await newsletter.subscribe({
      email: anonEmail,
      source: "footer",
      consentAccepted: true,
    });
    assert.equal(afterReSub.status, "SUPPRESSED");

    // Admin unsubscribe with MFA/RBAC & AdminActionLog
    const adminUnsub = await newsletter.unsubscribeByAdmin({
      contactId: customerSub.contactId,
      audit: makeAudit(superAdmin.id),
    });
    assert.equal(adminUnsub.replayed, false);
    const auditEntry = await db.adminActionLog.findFirst({
      where: {
        action: "NEWSLETTER_SUBSCRIBER_UNSUBSCRIBED",
        targetId: customerSub.contactId,
      },
    });
    assert.ok(auditEntry);

    // Self-dealing detection when admin unsubscribes their own email
    const selfSub = await newsletter.subscribe({
      email: superAdmin.email,
      source: "footer",
      consentAccepted: true,
    });
    await newsletter.unsubscribeByAdmin({
      contactId: selfSub.contactId,
      audit: makeAudit(superAdmin.id),
    });
    const selfAudit = await db.adminActionLog.findFirst({
      where: {
        action: "NEWSLETTER_SUBSCRIBER_UNSUBSCRIBED",
        targetId: selfSub.contactId,
      },
    });
    assert.equal(selfAudit?.selfDealing, true);

    // Unauthenticated subscribe MUST NOT forge MARKETING_EMAIL consent on an existing registered Customer
    const unauthCustomer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: `p2-no-forge-${randomUUID().slice(0, 8)}@example.test`,
        givenName: "Mateo",
        familyName: "Rios",
        status: "ACTIVE",
      },
    });
    const forgedAttempt = await newsletter.subscribe({
      email: unauthCustomer.email,
      source: "footer",
      consentAccepted: true,
      authenticatedCustomerId: null,
    });
    assert.equal(forgedAttempt.status, "SUPPRESSED");
    const forgedConsent = await db.consent.findFirst({
      where: { customerId: unauthCustomer.id, purpose: "MARKETING_EMAIL", status: "GRANTED" },
    });
    assert.equal(forgedConsent, null);

    // Existing manual CRM contact subscribing appears in SQL listSubscribersPage & CRM suppression revokes consent
    const manualEmail = `p2-manual-crm-${randomUUID().slice(0, 8)}@example.test`;
    const manualContact = await db.contact.create({
      data: {
        email: manualEmail,
        givenName: "Sofia",
        status: "ACTIVE",
        verificationLevel: "UNVERIFIED",
        source: "manual",
        retentionReviewAt: new Date(Date.now() + 86_400_000),
      },
    });
    await newsletter.subscribe({
      email: manualEmail,
      source: "footer",
      consentAccepted: true,
    });
    const manualSearch = await newsletter.listSubscribersPage(superAdmin.id, { q: manualEmail });
    assert.equal(manualSearch.total, 1);
    assert.equal(manualSearch.items[0]?.contactId, manualContact.id);
    assert.equal(manualSearch.items[0]?.status, "SUBSCRIBED");

    const updatedManual = await db.contact.findUniqueOrThrow({ where: { id: manualContact.id } });
    const retention = new CrmRetentionService(db);
    await retention.suppress(
      {
        contactId: manualContact.id,
        expectedVersion: updatedManual.version,
        reason: "DATA_SUBJECT_REQUEST",
        privacyPolicyVersion: "1.2.0",
      },
      makeAudit(superAdmin.id),
    );
    const postSuppressSub = await newsletter.subscribe({
      email: manualEmail,
      source: "footer",
      consentAccepted: true,
    });
    assert.equal(postSuppressSub.status, "SUPPRESSED");

    // Account profile opt-out revokes anonymous newsletter grant for the customer's email
    const preAccountEmail = `p2-pre-account-${randomUUID().slice(0, 8)}@example.test`;
    await newsletter.subscribe({
      email: preAccountEmail,
      source: "footer",
      consentAccepted: true,
    });
    const newCustomer = await db.customer.create({
      data: {
        authUserId: randomUUID(),
        email: preAccountEmail,
        givenName: "Elena",
        familyName: "Diaz",
        status: "ACTIVE",
      },
    });
    const accountSvc = new AccountService(db, { privacyPolicyVersion: "1.2.0" });
    await accountSvc.updateProfile(
      newCustomer.id,
      {
        givenName: "Elena",
        familyName: "Diaz",
        phoneE164: null,
        marketingEmail: false,
        advertising: false,
      },
      newCustomer.updatedAt,
      {
        ipHash: Uint8Array.from(randomBytes(32)),
        userAgentHash: Uint8Array.from(randomBytes(32)),
      },
    );
    const afterProfileOptOut = await newsletter.listSubscribersPage(superAdmin.id, {
      q: preAccountEmail,
    });
    assert.equal(afterProfileOptOut.items[0]?.status, "UNSUBSCRIBED");
  });

  it("blocks PaymentService.start for COD when StoreSettings.codEnabled is false", async () => {
    const suffixCod = randomUUID().slice(0, 8);
    const unpaidOrder = await db.order.create({
      data: {
        orderNumber: `MNT-2026-C${suffixCod.slice(0, 5).toUpperCase()}`,
        customerId: customer.id,
        emailSnapshot: customer.email,
        recipientNameSnapshot: "Cliente COD",
        phoneE164Snapshot: "+573001112233",
        buyerDocumentTypeSnapshot: "13",
        buyerDocumentNumberSnapshot: "1020304050",
        orderStatus: "CONFIRMED",
        paymentStatus: "UNPAID",
        fulfillmentStatus: "UNFULFILLED",
        fulfillmentMethod: "HOME_DELIVERY",
        taxRegime: "NO_RESPONSABLE_IVA",
        subtotalCents: 199_900_00n,
        discountCents: 0n,
        taxCents: 0n,
        shippingCents: 0n,
        totalCents: 199_900_00n,
        confirmedAt: new Date(),
      },
    });
    const payments = new PaymentService(db, {
      vault: {
        forSystemProvider: () => ({
          getActive: async () => null,
        }),
      },
    });
    await assert.rejects(
      () =>
        payments.start({
          orderId: unpaidOrder.id,
          provider: PaymentProvider.COD,
          environment: "LOCAL",
          idempotencyKey: `cod-disabled-${suffixCod}`,
          identityHashes: {
            EMAIL: Uint8Array.from(randomBytes(32)),
            PHONE: Uint8Array.from(randomBytes(32)),
            DOCUMENT: Uint8Array.from(randomBytes(32)),
          },
        }),
      (err) => err instanceof PaymentConflictError && err.code === "COD_DISABLED",
    );
  });

  it("enforces Review.featured constraints, Home featured/fallback ordering, and batch CatalogService ratings", async () => {
    const suffixA = randomUUID().slice(0, 8);
    const suffixB = randomUUID().slice(0, 8);
    const itemA = await seedDeliveredOrderItem(suffixA);
    const itemB = await seedDeliveredOrderItem(suffixB);

    const postSale = new PostSaleService(db);
    const postSaleAdmin = new PostSaleAdminService(db);
    const catalog = new CatalogService(db);

    const revA = await postSale.createReview(
      { kind: "CUSTOMER", customerId: customer.id },
      {
        orderId: itemA.order.id,
        orderItemId: itemA.orderItem.id,
        rating: 4,
        title: "Muy buen equipo P2",
        body: "Excelente desempeño en pruebas reales de conectividad diaria.",
        authorDisplayName: "Laura G.",
        idempotencyKey: `rev-a-${suffixA}`,
      },
    );
    const revB = await postSale.createReview(
      { kind: "CUSTOMER", customerId: customer.id },
      {
        orderId: itemB.order.id,
        orderItemId: itemB.orderItem.id,
        rating: 5,
        title: "Calidad sobresaliente P2",
        body: "Cumplió con todas las especificaciones técnicas y entrega rápida.",
        authorDisplayName: "Laura G.",
        idempotencyKey: `rev-b-${suffixB}`,
      },
    );

    // PG17 CHECK constraint blocks featured=true on PENDING review
    await assert.rejects(
      () => rawPg.query(`UPDATE "Review" SET "featured" = true WHERE "id" = $1::uuid`, [revA.id]),
      (err) => err.code === "23514",
    );

    const pendingRowA = await db.review.findUniqueOrThrow({ where: { id: revA.id } });
    await assert.rejects(
      () =>
        postSaleAdmin.setReviewFeatured({
          reviewId: revA.id,
          featured: true,
          expectedUpdatedAt: pendingRowA.updatedAt,
          audit: makeAudit(superAdmin.id),
        }),
      (err) => err instanceof PostSaleError && err.code === "CONFLICT",
    );

    // Publish both reviews (neither featured yet -> automatic fallback to top_rated)
    const pendingRowB = await db.review.findUniqueOrThrow({ where: { id: revB.id } });
    await postSaleAdmin.moderateReview({
      reviewId: revA.id,
      status: "PUBLISHED",
      expectedUpdatedAt: pendingRowA.updatedAt,
      audit: makeAudit(superAdmin.id),
    });
    await postSaleAdmin.moderateReview({
      reviewId: revB.id,
      status: "PUBLISHED",
      expectedUpdatedAt: pendingRowB.updatedAt,
      audit: makeAudit(superAdmin.id),
    });

    const fallbackHome = await postSale.homeFeaturedReviews({ limit: 6 });
    assert.equal(fallbackHome.mode, "top_rated");
    assert.equal(fallbackHome.totalPublishedCount, 2);
    assert.equal(fallbackHome.items[0].id, revB.id);

    // Mark revA as featured -> Home switches to featured mode showing revA
    const publishedA = await db.review.findUniqueOrThrow({ where: { id: revA.id } });

    // RBAC denial & stale expectedUpdatedAt conflict on setReviewFeatured
    await assert.rejects(
      () =>
        postSaleAdmin.setReviewFeatured({
          reviewId: revA.id,
          featured: true,
          expectedUpdatedAt: publishedA.updatedAt,
          audit: makeAudit(financeAnalyst.id),
        }),
      (err) => err instanceof PostSaleError && err.code === "FORBIDDEN",
    );
    await assert.rejects(
      () =>
        postSaleAdmin.setReviewFeatured({
          reviewId: revA.id,
          featured: true,
          expectedUpdatedAt: new Date(publishedA.updatedAt.getTime() - 60_000),
          audit: makeAudit(superAdmin.id),
        }),
      (err) => err instanceof PostSaleError && err.code === "CONFLICT",
    );

    const featResult = await postSaleAdmin.setReviewFeatured({
      reviewId: revA.id,
      featured: true,
      expectedUpdatedAt: publishedA.updatedAt,
      audit: makeAudit(superAdmin.id),
    });
    assert.equal(featResult.featured, true);
    assert.equal(featResult.replayed, false);

    const featuredAudit = await db.adminActionLog.findFirst({
      where: { action: "REVIEW_FEATURED_UPDATED", targetId: revA.id },
    });
    assert.ok(featuredAudit);

    const publishedAAfter = await db.review.findUniqueOrThrow({ where: { id: revA.id } });
    const featReplay = await postSaleAdmin.setReviewFeatured({
      reviewId: revA.id,
      featured: true,
      expectedUpdatedAt: publishedAAfter.updatedAt,
      audit: makeAudit(superAdmin.id),
    });
    assert.equal(featReplay.replayed, true);

    const featuredHome = await postSale.homeFeaturedReviews({ limit: 6 });
    assert.equal(featuredHome.mode, "featured");
    assert.equal(featuredHome.items.length, 1);
    assert.equal(featuredHome.items[0].id, revA.id);

    // CatalogService batch returns exact real ratings on ProductCard summaries
    const search = await catalog.search({ q: `Producto P2 ${suffixA}`, pageSize: 10 });
    const cardA = search.items.find((item) => item.id === itemA.product.id);
    assert.ok(cardA);
    assert.equal(cardA.reviewCount, 1);
    assert.equal(cardA.averageRating, 4);

    // Rejecting a featured review clears featured=false automatically
    const updatedA = await db.review.findUniqueOrThrow({ where: { id: revA.id } });
    const rejected = await postSaleAdmin.moderateReview({
      reviewId: revA.id,
      status: "REJECTED",
      note: "Se retira por solicitud de revisión de calidad.",
      expectedUpdatedAt: updatedA.updatedAt,
      audit: makeAudit(superAdmin.id),
    });
    assert.equal(rejected.featured, false);

    const afterRejectSearch = await catalog.search({ q: `Producto P2 ${suffixA}`, pageSize: 10 });
    const cardAfterReject = afterRejectSearch.items.find((item) => item.id === itemA.product.id);
    assert.ok(cardAfterReject);
    assert.equal(cardAfterReject.reviewCount, 0);
    assert.equal(cardAfterReject.averageRating, null);
  });
});
