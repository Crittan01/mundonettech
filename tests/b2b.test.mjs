import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import {
  AccountError,
  AccountService,
  B2bError,
  B2bService,
  CartService,
  CartStateError,
  CrmMergeService,
  CrmRetentionService,
  CrmService,
  IntegrationEnvironment,
  OperationsService,
  OrderLifecycleService,
  OrderService,
  OrderValidationError,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import {
  B2bCopilotError,
  B2bCopilotService,
  IntegrationCredentialVault,
  createCredentialKeyRing,
} from "../packages/integrations/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";
import { seedCatalogFixture } from "../scripts/lib/catalog-test-fixture.mjs";
import { seedInventoryFixture } from "../scripts/lib/inventory-test-fixture.mjs";

const defaults = {
  taxRegime: "NO_RESPONSABLE_IVA",
  currency: "COP",
  timeZone: "America/Bogota",
  orderNumberPrefix: "MNT",
  orderNumberPadding: 4,
  uvtValueCents: 5_237_400n,
  uvtYear: 2026,
  standardShippingCents: 1_000_000n,
  deliveryPromiseDays: 30,
  reservationMinutes: 120,
  clickAndCollectEnabled: false,
};

let harness;
let sql;
let db;
let catalog;
let inventory;
let service;
let orders;
let crm;
let merges;
let retention;
let adminId;
let audit;
let priceListSequence = 0;

function bytes(value = randomBytes(32)) {
  return Uint8Array.from(value);
}

function future(hours = 72) {
  return new Date(Date.now() + hours * 3_600_000);
}

function idempotency() {
  return { keyHash: bytes(), subjectHash: bytes(), requestHash: bytes(), expiresAt: future(1) };
}

async function captureLead(overrides = {}) {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  const email = overrides.email ?? `b2b-${suffix.toLowerCase()}@example.test`;
  const input = {
    legalName: `Comercializadora ${suffix}`,
    commercialName: `B2B ${suffix}`,
    taxId: `901${suffix}`,
    givenName: "Laura",
    familyName: "Rodríguez",
    email,
    phoneE164: `+573${String(Math.floor(100000000 + Math.random() * 899999999))}`,
    requirements: "Compra corporativa de equipos con entrega y validación de existencias.",
    privacyPolicyVersion: "2026-01",
    acceptanceProofHash: bytes(),
    acceptanceIpHash: bytes(),
    acceptanceUserAgentHash: bytes(),
    idempotency: idempotency(),
    ...overrides,
  };
  const result = await service.captureOpportunity(input);
  return { input, opportunityId: result.opportunityId, captureInput: input };
}

async function issueForLead(opportunityId, quantity = 2) {
  priceListSequence += 1;
  const list = await service.createPriceList(
    { code: `B2B-TEST-${priceListSequence}`, name: "Lista empresarial de integración" },
    audit,
  );
  await service.upsertPriceListItem(
    list.id,
    list.version,
    { sku: catalog.sku, unitPriceCents: "90000" },
    audit,
  );
  const populated = await service.getPriceList(list.id);
  const active = await service.activatePriceList(list.id, populated.version, audit);
  const current = await service.getOpportunity(opportunityId);
  await service.assignOrganizationPriceList(
    current.organization.id,
    current.organization.version,
    active.id,
    active.version,
    audit,
  );
  const proposal = await service.createProposal({
    opportunityId,
    expectedVersion: current.version,
    expiresAt: future(72),
    commercialNotes: "Pago pendiente y entrega sujeta a validación final de inventario.",
    items: [{ sku: catalog.sku, quantity }],
    audit,
  });
  const afterDraft = await service.getOpportunity(opportunityId);
  const issued = await service.issueProposal(proposal.id, afterDraft.version, audit);
  return { list, active, proposal, issued };
}

async function insertSentProposalFixture({
  id,
  opportunityId,
  version,
  cartId,
  expiresAt,
  discountCents = 0,
}) {
  const variant = await db.productVariant.findUniqueOrThrow({
    where: { id: catalog.variantId },
    include: { product: { include: { taxGroup: true } } },
  });
  const unitPriceCents = 100000 - discountCents;
  const totalCents = unitPriceCents + 1000000;
  await sql.query("BEGIN");
  try {
    await sql.query(
      `INSERT INTO "OpportunityProposal" (
         "id", "opportunityId", "version", "status", "contentHash", "subtotalCents", "discountCents",
         "taxCents", "shippingCents", "totalCents", "taxRegime", "uvtValueCents", "uvtYear", "deliveryPromiseDays",
         "reservationMinutes", "expiresAt", "createdByAdminUserId"
       ) VALUES ($1, $2, $3, 'DRAFT', $4, 100000, $5, 0, 1000000, $6, 'NO_RESPONSABLE_IVA', 5237400, 2026, 30, 120, $7, $8)`,
      [id, opportunityId, version, randomBytes(32), discountCents, totalCents, expiresAt, adminId],
    );
    await sql.query(
      `INSERT INTO "OpportunityProposalItem" (
         "proposalId", "variantId", "quantity", "titleSnapshot", "productSlugSnapshot", "skuSnapshot",
         "catalogUnitPriceCents", "unitPriceCents", "discountCents", "lineTotalCents", "taxGroupCode",
         "taxGroupName", "treatment", "taxRule", "catalogRateBps", "appliedRateBps", "uvtLimit",
         "unitValueCents", "taxableBaseCents", "taxCents"
       ) VALUES ($1, $2, 1, $3, $4, $5, 100000, $6, $7, $6, $8, $9, $10, 'NOT_RESPONSABLE', $11, 0, $12, $6, $6, 0)`,
      [
        id,
        variant.id,
        variant.product.name,
        variant.product.slug,
        variant.sku,
        unitPriceCents,
        discountCents,
        variant.product.taxGroup.code,
        variant.product.taxGroup.name,
        variant.product.taxGroup.treatment,
        variant.product.taxGroup.rateBps,
        variant.product.taxGroup.uvtLimit,
      ],
    );
    await sql.query(
      `UPDATE "OpportunityProposal"
       SET "status" = 'SENT', "publicTokenHash" = $2, "cartId" = $3, "issuedAt" = CURRENT_TIMESTAMP - INTERVAL '1 day'
       WHERE "id" = $1`,
      [id, randomBytes(32), cartId],
    );
    await sql.query("COMMIT");
  } catch (error) {
    await sql.query("ROLLBACK");
    throw error;
  }
}

function checkoutInput(publicProposal, preview, key = idempotency()) {
  return {
    cart: { cartId: publicProposal.cartId },
    contact: {
      email: publicProposal.contact.email,
      givenName: publicProposal.contact.givenName,
      familyName: publicProposal.contact.familyName,
      recipientName: "Laura Rodríguez",
      phoneE164: publicProposal.contact.phoneE164,
      buyerDocumentType: "31",
      buyerDocumentNumber: publicProposal.contact.documentNumber,
      buyerTaxRegime: "NO_RESPONSABLE_IVA",
      termsVersion: "2026-01",
      privacyPolicyVersion: "2026-01",
      acceptanceProofHash: bytes(),
      acceptanceIpHash: bytes(),
      acceptanceUserAgentHash: bytes(),
    },
    fulfillment: {
      method: "HOME_DELIVERY",
      departmentCode: "11",
      municipalityCode: "11001",
      addressLine1: "Carrera 7 # 71-21",
      addressLine2: "Oficina 802",
      neighborhood: "Chapinero",
      postalCode: "110231",
    },
    idempotency: key,
    receiptAccessTokenHash: bytes(),
    b2bAcceptance: {
      proposalId: publicProposal.id,
      signerName: "Laura Rodríguez",
      signerDocumentType: "13",
      signerDocumentNumber: "1020304050",
    },
    expectedReviewFingerprint: preview.homeDelivery.reviewFingerprint,
  };
}

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "f4b2-b2b-test_mundonettech",
      port: 54428,
    });
    sql = new pg.Client({ connectionString: harness.databaseUrl });
    await sql.connect();
    catalog = await seedCatalogFixture(sql);
    inventory = await seedInventoryFixture(sql, catalog);
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 12 });
    adminId = randomUUID();
    await db.adminUser.create({
      data: {
        id: adminId,
        authUserId: randomUUID(),
        email: `b2b-admin-${randomUUID()}@example.test`,
        displayName: "Administrador B2B",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    });
    audit = {
      actorAdminUserId: adminId,
      ipHash: bytes(),
      userAgentHash: bytes(),
      requestId: randomUUID(),
    };
    service = new B2bService(db, defaults);
    orders = new OrderService(db, defaults);
    crm = new CrmService(db);
    merges = new CrmMergeService(db);
    retention = new CrmRetentionService(db);
  },
  { timeout: 240_000 },
);

after(
  async () => {
    if (db) await db.$disconnect();
    if (sql) await sql.end();
    if (harness) await harness.stop();
  },
  { timeout: 30_000 },
);

describe("F4B.2 production B2B flow", () => {
  it(
    "captures idempotently, prices, issues and converts exactly one balanced order under concurrency",
    async () => {
      const lead = await captureLead();
      const replay = await service.captureOpportunity(lead.captureInput);
      assert.deepEqual(replay, { opportunityId: lead.opportunityId, replayed: true });
      const { issued, proposal, active } = await issueForLead(lead.opportunityId, 2);
      assert.equal(issued.token.length, 43);
      const tokenRecord = await db.opportunityProposal.findUniqueOrThrow({
        where: { id: proposal.id },
      });
      assert.equal(tokenRecord.publicTokenHash.length, 32);
      assert.notEqual(Buffer.from(tokenRecord.publicTokenHash).toString("utf8"), issued.token);
      assert.equal(
        (await db.adminActionLog.count({ where: { targetType: "OpportunityProposal" } })) >= 2,
        true,
      );
      await assert.rejects(
        service.archivePriceList(active.id, active.version, audit),
        (error) => error instanceof B2bError && error.code === "CONFLICT",
      );

      const publicProposal = await service.getPublicProposal(
        Uint8Array.from(
          (await import("node:crypto")).createHash("sha256").update(issued.token).digest(),
        ),
      );
      assert.ok(publicProposal);
      assert.equal(publicProposal.available, true);
      assert.equal(publicProposal.subtotalCents, "200000");
      assert.equal(publicProposal.discountCents, "20000");
      assert.equal(publicProposal.taxCents, "0");
      assert.equal(publicProposal.totalCents, "1180000");
      const preview = await orders.preview({ cartId: publicProposal.cartId });
      assert.equal(preview.homeDelivery.totalCents, publicProposal.totalCents);
      for (const override of [
        {
          quotedShipping: {
            shippingCents: 1n,
            carrierCode: "carrier-override",
            carrierName: "Carrier Override",
            carrierId: "1",
            deliveryDays: 1,
            quoteId: "untrusted-quote",
          },
        },
        { useConfiguredStandardShipping: true },
      ]) {
        const rejectedInput = checkoutInput(publicProposal, preview);
        Object.assign(rejectedInput.fulfillment, override);
        await assert.rejects(
          orders.checkout(rejectedInput),
          (error) =>
            error instanceof OrderValidationError && /frozen proposal shipping/.test(error.message),
        );
        assert.equal(await db.order.count({ where: { cartId: publicProposal.cartId } }), 0);
        assert.equal(
          (await db.cart.findUniqueOrThrow({ where: { id: publicProposal.cartId } })).status,
          "ACTIVE",
        );
      }
      const input = checkoutInput(publicProposal, preview);
      const attempts = await Promise.allSettled([orders.checkout(input), orders.checkout(input)]);
      const succeeded = attempts.filter((attempt) => attempt.status === "fulfilled");
      assert.equal(succeeded.length, 2);
      assert.equal(new Set(succeeded.map((attempt) => attempt.value.orderId)).size, 1);
      assert.deepEqual(succeeded.map((attempt) => attempt.value.replayed).sort(), [false, true]);
      const converted = succeeded.find((attempt) => !attempt.value.replayed).value;
      const replayed = await orders.checkout(input);
      assert.deepEqual(replayed, { ...converted, replayed: true });

      const order = await db.order.findUniqueOrThrow({
        where: { id: converted.orderId },
        include: {
          items: { include: { taxLines: true, reservations: true } },
          receipt: true,
          sourceProposal: true,
        },
      });
      assert.equal(order.totalCents, 1_180_000n);
      assert.equal(order.subtotalCents, 200_000n);
      assert.equal(order.discountCents, 20_000n);
      assert.equal(order.shippingCents, 1_000_000n);
      assert.equal(order.items[0].unitPriceCents, 100_000n);
      assert.equal(order.items[0].wholesaleDiscountCents, 20_000n);
      assert.equal(order.items[0].lineTotalCents, 180_000n);
      assert.equal(order.items[0].taxLines[0].rule, "NOT_RESPONSABLE");
      assert.equal(order.sourceProposal.id, proposal.id);
      assert.equal(order.receipt.contentHash.length, 32);
      const convertedProposal = await db.opportunityProposal.findUniqueOrThrow({
        where: { id: proposal.id },
      });
      assert.equal(convertedProposal.status, "CONVERTED");
      assert.equal(convertedProposal.orderId, order.id);
      assert.equal(convertedProposal.signerDocumentNumber, "1020304050");
      assert.equal((await service.getOpportunity(lead.opportunityId)).status, "WON");
      const stock = await db.stockLevel.findFirstOrThrow({
        where: { variantId: catalog.variantId, locationId: inventory.locationId },
      });
      assert.equal(stock.committed, 2);
      assert.equal(
        (
          await service.getPublicProposal(
            Uint8Array.from(
              (await import("node:crypto")).createHash("sha256").update(issued.token).digest(),
            ),
          )
        ).unavailableReason,
        "CONVERTED",
      );
      await assert.rejects(
        sql.query(
          `UPDATE "OpportunityProposalItem" SET "unitPriceCents" = 1 WHERE "proposalId" = $1`,
          [proposal.id],
        ),
        /immutable/,
      );
      await assert.rejects(
        sql.query(`UPDATE "PriceListItem" SET "unitPriceCents" = 1 WHERE "priceListId" = $1`, [
          active.id,
        ]),
        /draft/,
      );
    },
    { timeout: 120_000 },
  );

  it(
    "supersedes versions, rolls back insufficient stock, expires only current proposals and redacts CRM lineage",
    async () => {
      const lead = await captureLead();
      const first = await issueForLead(lead.opportunityId, 1);
      let current = await service.getOpportunity(lead.opportunityId);
      const secondDraft = await service.createProposal({
        opportunityId: lead.opportunityId,
        expectedVersion: current.version,
        expiresAt: future(96),
        items: [{ sku: catalog.sku, quantity: 1, unitPriceCents: "85000" }],
        audit,
      });
      current = await service.getOpportunity(lead.opportunityId);
      const second = await service.issueProposal(secondDraft.id, current.version, audit);
      const oldPublic = await service.getPublicProposal(
        Uint8Array.from(
          (await import("node:crypto")).createHash("sha256").update(first.issued.token).digest(),
        ),
      );
      assert.equal(oldPublic.unavailableReason, "SUPERSEDED");
      assert.equal(
        (await db.cart.findUniqueOrThrow({ where: { id: first.issued.proposal.cartId } })).status,
        "CANCELLED",
      );

      const expiredCartId = randomUUID();
      const expiredProposalId = randomUUID();
      await sql.query(
        `INSERT INTO "Cart" ("id", "accessTokenHash", "kind", "expiresAt") VALUES ($1, $2, 'B2B', CURRENT_TIMESTAMP - INTERVAL '1 hour')`,
        [expiredCartId, randomBytes(32)],
      );
      await insertSentProposalFixture({
        id: expiredProposalId,
        opportunityId: lead.opportunityId,
        version: 3,
        cartId: expiredCartId,
        expiresAt: new Date(Date.now() - 3_600_000),
        discountCents: 15000,
      });
      current = await service.getOpportunity(lead.opportunityId);
      await db.opportunity.update({
        where: { id: lead.opportunityId },
        data: { currentVersion: 3, version: { increment: 1 } },
      });
      assert.equal((await service.expireDueProposals()) >= 1, true);
      assert.equal(
        (await db.opportunityProposal.findUniqueOrThrow({ where: { id: expiredProposalId } }))
          .status,
        "EXPIRED",
      );
      assert.equal(
        (await db.cart.findUniqueOrThrow({ where: { id: expiredCartId } })).status,
        "CANCELLED",
      );
      assert.equal((await service.getOpportunity(lead.opportunityId)).status, "QUALIFYING");
      await service.closeOpportunity(
        lead.opportunityId,
        (await service.getOpportunity(lead.opportunityId)).version,
        "LOST",
        audit,
      );

      const detailed = await service.getOpportunity(lead.opportunityId);
      const source = await db.contact.findUniqueOrThrow({ where: { id: detailed.contact.id } });
      const target = await crm.createContact(
        {
          organizationId: detailed.organization.id,
          givenName: "Laura",
          familyName: "Rodríguez",
          email: lead.input.email,
          phoneE164: "+573119990011",
          source: "admin-crm",
        },
        audit,
      );
      await crm.detectDuplicates({ contactId: source.id }, audit);
      const candidate = await db.identityMergeCandidate.findFirstOrThrow({
        where: {
          status: "PENDING",
          OR: [
            { sourceContactId: source.id, targetContactId: target.id },
            { sourceContactId: target.id, targetContactId: source.id },
          ],
        },
        include: { sourceContact: true, targetContact: true },
      });
      const merged = await merges.merge(
        {
          candidateId: candidate.id,
          expectedVersion: candidate.version,
          expectedSourceVersion: candidate.sourceContact.version,
          expectedTargetVersion: candidate.targetContact.version,
          note: "Identidad B2B revisada para conservar el linaje comercial.",
        },
        audit,
      );
      assert.equal(
        (await service.getOpportunity(lead.opportunityId)).contact.id,
        merged.targetContactId,
      );
      await merges.reverse(
        {
          candidateId: candidate.id,
          expectedVersion: merged.candidate.version,
          note: "Reversión verificada antes de la retención.",
        },
        audit,
      );
      assert.equal((await service.getOpportunity(lead.opportunityId)).contact.id, source.id);
      const beforeSuppression = await db.contact.findUniqueOrThrow({ where: { id: source.id } });
      await retention.suppress(
        {
          contactId: source.id,
          expectedVersion: beforeSuppression.version,
          reason: "DATA_SUBJECT_REQUEST",
          privacyPolicyVersion: "2026-01",
        },
        audit,
      );
      const redacted = await db.opportunity.findUniqueOrThrow({
        where: { id: lead.opportunityId },
      });
      assert.equal(redacted.requirements, "[contenido suprimido por retención]");
      assert.ok(redacted.anonymizedAt);
      const redactedProposal = await db.opportunityProposal.findUniqueOrThrow({
        where: { id: secondDraft.id },
      });
      assert.equal(redactedProposal.commercialNotes, null);
      assert.ok(redactedProposal.anonymizedAt);
      const mergeHistory = await db.identityMergeCandidate.findUniqueOrThrow({
        where: { id: candidate.id },
      });
      assert.deepEqual(mergeHistory.movedOpportunityIds, []);
      const oldRedactedPublic = await service.getPublicProposal(
        Uint8Array.from(
          (await import("node:crypto")).createHash("sha256").update(second.token).digest(),
        ),
      );
      assert.equal(oldRedactedPublic.organizationName, "Organización anonimizada");
    },
    { timeout: 120_000 },
  );

  it(
    "rejects issuing insufficient stock without persisting a cart or changing the draft",
    async () => {
      const lead = await captureLead();
      const { proposal } = await issueForLead(lead.opportunityId, 2);
      const current = await service.getOpportunity(lead.opportunityId);
      const oversized = await service.createProposal({
        opportunityId: lead.opportunityId,
        expectedVersion: current.version,
        expiresAt: future(72),
        items: [{ sku: catalog.sku, quantity: 100_000 }],
        audit,
      });
      await assert.rejects(
        service.issueProposal(
          oversized.id,
          (await service.getOpportunity(lead.opportunityId)).version,
          audit,
        ),
        (error) => error instanceof B2bError && error.code === "CONFLICT",
      );
      assert.equal(
        (await db.opportunityProposal.findUniqueOrThrow({ where: { id: oversized.id } })).status,
        "DRAFT",
      );
      assert.equal(
        (await db.opportunityProposal.findUniqueOrThrow({ where: { id: oversized.id } })).cartId,
        null,
      );
      assert.equal(await db.cart.count({ where: { sourceProposal: { id: oversized.id } } }), 0);
      assert.ok(proposal.id);
    },
    { timeout: 120_000 },
  );

  it(
    "persists zero-PII Copilot runs, replays without another request and records provider failures",
    async () => {
      const opportunityId = (await db.opportunity.findFirstOrThrow({ where: { status: "WON" } }))
        .id;
      const keyRing = createCredentialKeyRing({
        environment: IntegrationEnvironment.LOCAL,
        activeVersion: 1,
        serializedKeys: JSON.stringify({ 1: randomBytes(32).toString("base64") }),
      });
      const vault = new IntegrationCredentialVault(db, keyRing);
      const credential = await vault.create({
        provider: "gemini",
        accountName: "b2b-integration-test",
        plaintext: new TextEncoder().encode(
          JSON.stringify({
            apiKey: "AIza-test-key-with-enough-length",
            model: "gemini-2.5-flash",
            apiUrl: "https://generativelanguage.googleapis.com/v1beta/models",
          }),
        ),
        actorAdminUserId: adminId,
        audit,
      });
      let calls = 0;
      let failNext = false;
      let lastBody = "";
      const copilot = new B2bCopilotService(db, {
        vault,
        fetchImpl: async (_url, init) => {
          calls += 1;
          lastBody = String(init?.body ?? "");
          if (failNext) return new Response("{}", { status: 503 });
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          priority: "NORMAL",
                          nextAction: "CONTACT_CUSTOMER",
                          reasonCodes: ["READY_TO_CONVERT"],
                          confidenceBps: 8800,
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      });
      const requestId = randomUUID();
      const result = await copilot.run({
        opportunityId,
        credentialId: credential.id,
        requestId,
        audit,
      });
      assert.equal(result.suggestion.nextAction, "CONTACT_CUSTOMER");
      assert.equal(lastBody.includes("Comercializadora"), false);
      assert.equal(lastBody.includes("example.test"), false);
      assert.equal(lastBody.includes(opportunityId), false);
      const replay = await copilot.run({
        opportunityId,
        credentialId: credential.id,
        requestId,
        audit,
      });
      assert.equal(replay.replayed, true);
      assert.equal(calls, 1);
      const stored = await db.opportunityCopilotRun.findUniqueOrThrow({ where: { id: requestId } });
      assert.equal(stored.status, "SUCCEEDED");
      assert.equal(stored.model, "gemini-2.5-flash");
      failNext = true;
      const failedId = randomUUID();
      await assert.rejects(
        copilot.run({ opportunityId, credentialId: credential.id, requestId: failedId, audit }),
        (error) => error instanceof B2bCopilotError && error.code === "PROVIDER",
      );
      assert.equal(
        (await db.opportunityCopilotRun.findUniqueOrThrow({ where: { id: failedId } })).status,
        "FAILED",
      );
      assert.equal(
        (await db.opportunityCopilotRun.findUniqueOrThrow({ where: { id: failedId } })).output,
        null,
      );
    },
    { timeout: 120_000 },
  );

  it(
    "isolates B2B carts from abandoned cart sweeps, preserves active proposals on old cancellations, enforces catalog ceilings, RBAC and self-service Habeas Data erasure",
    async () => {
      const supportId = randomUUID();
      const cmsId = randomUUID();
      await db.adminUser.createMany({
        data: [
          {
            id: supportId,
            authUserId: randomUUID(),
            email: `b2b-support-${randomUUID()}@example.test`,
            displayName: "Soporte B2B",
            role: "CUSTOMER_SUPPORT",
            status: "ACTIVE",
          },
          {
            id: cmsId,
            authUserId: randomUUID(),
            email: `b2b-cms-${randomUUID()}@example.test`,
            displayName: "Editor CMS",
            role: "CMS_EDITOR",
            status: "ACTIVE",
          },
        ],
      });
      const supportAudit = { ...audit, actorAdminUserId: supportId, requestId: randomUUID() };
      await assert.rejects(
        service.createPriceList({ code: "B2B-FORBIDDEN", name: "No autorizada" }, supportAudit),
        (error) => error instanceof B2bError && error.code === "FORBIDDEN",
      );

      const ceilingLead = await captureLead();
      const operations = new OperationsService(db);
      const adminOps = await operations.snapshot(adminId);
      assert.equal(
        adminOps.notifications.some(
          (item) =>
            item.category === "b2b.opportunities" && item.entityId === ceilingLead.opportunityId,
        ),
        true,
      );
      const cmsOps = await operations.snapshot(cmsId);
      assert.equal(
        cmsOps.notifications.some((item) => item.category === "b2b.opportunities"),
        false,
      );

      priceListSequence += 1;
      const ceilingList = await service.createPriceList(
        { code: `B2B-CEIL-${priceListSequence}`, name: "Lista techo catálogo" },
        audit,
      );
      await service.upsertPriceListItem(
        ceilingList.id,
        ceilingList.version,
        { sku: catalog.sku, unitPriceCents: "95000" },
        audit,
      );
      const originalVariant = await db.productVariant.findUniqueOrThrow({
        where: { id: catalog.variantId },
      });
      await db.productVariant.update({
        where: { id: catalog.variantId },
        data: { priceCents: 80_000n },
      });
      try {
        const currentList = await service.getPriceList(ceilingList.id);
        await assert.rejects(
          service.activatePriceList(ceilingList.id, currentList.version, audit),
          (error) => error instanceof B2bError && error.code === "CONFLICT",
        );
      } finally {
        await db.productVariant.update({
          where: { id: catalog.variantId },
          data: { priceCents: originalVariant.priceCents },
        });
      }

      const issuedFirst = await issueForLead(ceilingLead.opportunityId, 1);
      await sql.query(
        `UPDATE "Cart" SET "updatedAt" = CURRENT_TIMESTAMP - INTERVAL '2 hours' WHERE "id" = $1`,
        [issuedFirst.issued.proposal.cartId],
      );
      const lifecycle = new OrderLifecycleService(db);
      await lifecycle.captureAbandonedCarts({ inactivityMinutes: 60 });
      assert.equal(
        await db.abandonedCart.count({ where: { cartId: issuedFirst.issued.proposal.cartId } }),
        0,
      );
      assert.equal(
        (await db.cart.findUniqueOrThrow({ where: { id: issuedFirst.issued.proposal.cartId } }))
          .status,
        "ACTIVE",
      );

      const oldExpiredId = randomUUID();
      const oldExpiredCartId = randomUUID();
      await db.cart.create({
        data: {
          id: oldExpiredCartId,
          accessTokenHash: randomBytes(32),
          kind: "B2B",
          expiresAt: new Date(Date.now() - 7_200_000),
        },
      });
      await insertSentProposalFixture({
        id: oldExpiredId,
        opportunityId: ceilingLead.opportunityId,
        version: 2,
        cartId: oldExpiredCartId,
        expiresAt: new Date(Date.now() - 7_200_000),
      });
      await db.opportunityProposal.update({
        where: { id: oldExpiredId },
        data: { status: "EXPIRED" },
      });
      const beforeCancelOld = await service.getOpportunity(ceilingLead.opportunityId);
      assert.equal(beforeCancelOld.status, "PROPOSAL_SENT");
      await service.cancelProposal(oldExpiredId, beforeCancelOld.version, audit);
      const afterCancelOld = await service.getOpportunity(ceilingLead.opportunityId);
      assert.equal(afterCancelOld.status, "PROPOSAL_SENT");
      assert.equal(afterCancelOld.currentVersion, issuedFirst.issued.proposal.version);

      const selfServiceLead = await captureLead();
      const selfIssued = await issueForLead(selfServiceLead.opportunityId, 1);
      const selfPublic = await service.getPublicProposal(
        Uint8Array.from(
          (await import("node:crypto"))
            .createHash("sha256")
            .update(selfIssued.issued.token)
            .digest(),
        ),
      );
      const selfPreview = await orders.preview({ cartId: selfPublic.cartId });
      const selfOrder = await orders.checkout(checkoutInput(selfPublic, selfPreview));
      const orderRow = await db.order.findUniqueOrThrow({ where: { id: selfOrder.orderId } });
      await sql.query(
        `UPDATE "Order" SET "reservationExpiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE "id" = $1`,
        [selfOrder.orderId],
      );
      const released = await lifecycle.releaseExpiredOrderReservations();
      assert.equal(released.orderIds.includes(selfOrder.orderId), true);
      await db.customer.update({
        where: { id: orderRow.customerId },
        data: { status: "ACTIVE", authUserId: randomUUID() },
      });

      const primaryContact = await db.contact.findFirstOrThrow({
        where: { customerId: orderRow.customerId, deletedAt: null },
      });
      const contact360 = await crm.getContact360(primaryContact.id);
      assert.equal(
        contact360.opportunities.some((item) => item.id === selfServiceLead.opportunityId),
        true,
      );

      const secondaryContact = await crm.createContact(
        {
          organizationId: primaryContact.organizationId,
          givenName: "Laura",
          familyName: "Rodríguez",
          email: selfServiceLead.input.email,
          phoneE164: "+573128887766",
          source: "admin-crm",
        },
        audit,
      );
      const openOpp = await db.opportunity.create({
        data: {
          organizationId: primaryContact.organizationId,
          contactId: secondaryContact.id,
          source: "storefront-b2b",
          requirements: "Segunda solicitud corporativa que debe fusionarse y redactarse.",
          privacyPolicyVersion: "2026-01",
          acceptanceProofHash: bytes(),
          acceptedAt: new Date(),
        },
      });
      await crm.detectDuplicates({ contactId: primaryContact.id }, audit);
      const mergeCandidate = await db.identityMergeCandidate.findFirstOrThrow({
        where: {
          status: "PENDING",
          OR: [
            { sourceContactId: primaryContact.id, targetContactId: secondaryContact.id },
            { sourceContactId: secondaryContact.id, targetContactId: primaryContact.id },
          ],
        },
        include: { sourceContact: true, targetContact: true },
      });
      await merges.merge(
        {
          candidateId: mergeCandidate.id,
          expectedVersion: mergeCandidate.version,
          expectedSourceVersion: mergeCandidate.sourceContact.version,
          expectedTargetVersion: mergeCandidate.targetContact.version,
          note: "Fusión B2B previa a baja self-service.",
        },
        audit,
      );

      const accounts = new AccountService(db, { privacyPolicyVersion: "2026-01" });
      await assert.rejects(
        accounts.anonymize(orderRow.customerId, "ELIMINAR MI CUENTA", {
          ipHash: bytes(),
          userAgentHash: bytes(),
        }),
        (error) => error instanceof AccountError && error.code === "CONFLICT",
      );

      const openOppState = await service.getOpportunity(openOpp.id);
      await service.closeOpportunity(openOpp.id, openOppState.version, "CANCELLED", audit);

      await accounts.anonymize(orderRow.customerId, "ELIMINAR MI CUENTA", {
        ipHash: bytes(),
        userAgentHash: bytes(),
      });

      const redactedSelfOpp = await db.opportunity.findUniqueOrThrow({
        where: { id: selfServiceLead.opportunityId },
      });
      assert.equal(redactedSelfOpp.requirements, "[contenido suprimido por retención]");
      assert.ok(redactedSelfOpp.anonymizedAt);
      const redactedConvertedProposal = await db.opportunityProposal.findUniqueOrThrow({
        where: { id: selfIssued.proposal.id },
      });
      assert.equal(redactedConvertedProposal.signerName, null);
      assert.equal(redactedConvertedProposal.signerDocumentNumber, null);
      assert.equal(redactedConvertedProposal.commercialNotes, null);
      assert.ok(redactedConvertedProposal.anonymizedAt);
      const redactedMergeCandidate = await db.identityMergeCandidate.findUniqueOrThrow({
        where: { id: mergeCandidate.id },
      });
      assert.deepEqual(redactedMergeCandidate.movedOpportunityIds, []);
    },
    { timeout: 120_000 },
  );

  it(
    "rolls back mismatched signatures and DANE data and converts once with different submission keys",
    async () => {
      const lead = await captureLead();
      const { issued, proposal } = await issueForLead(lead.opportunityId, 1);
      const publicProposal = await service.getPublicProposal(
        Uint8Array.from(createHash("sha256").update(issued.token).digest()),
      );
      const preview = await orders.preview({ cartId: publicProposal.cartId });
      const valid = checkoutInput(publicProposal, preview);
      const stockBefore = await db.stockLevel.findFirstOrThrow({
        where: { variantId: catalog.variantId, locationId: inventory.locationId },
      });

      await assert.rejects(
        orders.checkout({
          ...valid,
          idempotency: idempotency(),
          b2bAcceptance: { ...valid.b2bAcceptance, proposalId: randomUUID() },
        }),
        OrderValidationError,
      );
      await assert.rejects(
        orders.checkout({
          ...valid,
          idempotency: idempotency(),
          fulfillment: { ...valid.fulfillment, departmentCode: "05" },
        }),
        OrderValidationError,
      );
      assert.equal(await db.order.count({ where: { cartId: publicProposal.cartId } }), 0);
      assert.equal(
        (await db.opportunityProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status,
        "SENT",
      );
      assert.equal(
        (
          await db.stockLevel.findFirstOrThrow({
            where: { variantId: catalog.variantId, locationId: inventory.locationId },
          })
        ).committed,
        stockBefore.committed,
      );

      const first = checkoutInput(publicProposal, preview);
      const second = checkoutInput(publicProposal, preview);
      const attempts = await Promise.allSettled([orders.checkout(first), orders.checkout(second)]);
      const succeeded = attempts.filter((attempt) => attempt.status === "fulfilled");
      assert.equal(succeeded.length, 1);
      assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);
      assert.equal(await db.order.count({ where: { cartId: publicProposal.cartId } }), 1);
      const winningInput = attempts[0].status === "fulfilled" ? first : second;
      const replay = await orders.checkout(winningInput);
      assert.equal(replay.replayed, true);
      assert.equal(replay.orderId, succeeded[0].value.orderId);
      assert.equal(
        (await db.opportunityProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status,
        "CONVERTED",
      );
      assert.equal(
        (
          await db.stockLevel.findFirstOrThrow({
            where: { variantId: catalog.variantId, locationId: inventory.locationId },
          })
        ).committed,
        stockBefore.committed + 1,
      );
    },
    { timeout: 120_000 },
  );

  it(
    "enforces the active list ceiling and keeps issued carts sealed across reassignment and repricing",
    async () => {
      const lead = await captureLead();
      const { issued, proposal, active } = await issueForLead(lead.opportunityId, 1);
      const beforeRejected = await service.getOpportunity(lead.opportunityId);
      await assert.rejects(
        service.createProposal({
          opportunityId: lead.opportunityId,
          expectedVersion: beforeRejected.version,
          expiresAt: future(72),
          items: [{ sku: catalog.sku, quantity: 1, unitPriceCents: "95000" }],
          audit,
        }),
        (error) =>
          error instanceof B2bError &&
          error.code === "VALIDATION" &&
          /assigned price list ceiling/.test(error.message),
      );
      assert.equal(
        (await service.getOpportunity(lead.opportunityId)).version,
        beforeRejected.version,
      );
      assert.equal(
        await db.opportunityProposal.count({ where: { opportunityId: lead.opportunityId } }),
        1,
      );

      priceListSequence += 1;
      const replacement = await service.createPriceList(
        { code: `B2B-REPLACEMENT-${priceListSequence}`, name: "Lista posterior" },
        audit,
      );
      await service.upsertPriceListItem(
        replacement.id,
        replacement.version,
        { sku: catalog.sku, unitPriceCents: "80000" },
        audit,
      );
      const replacementCurrent = await service.getPriceList(replacement.id);
      const replacementActive = await service.activatePriceList(
        replacement.id,
        replacementCurrent.version,
        audit,
      );
      const current = await service.getOpportunity(lead.opportunityId);
      await service.assignOrganizationPriceList(
        current.organization.id,
        current.organization.version,
        replacementActive.id,
        replacementActive.version,
        audit,
      );

      const originalVariant = await db.productVariant.findUniqueOrThrow({
        where: { id: catalog.variantId },
      });
      await db.productVariant.update({
        where: { id: catalog.variantId },
        data: { priceCents: 120_000n },
      });
      try {
        const carts = new CartService(db);
        const cart = await carts.getById(issued.proposal.cartId);
        assert.equal(cart.items[0].unitPriceCents, "100000");
        assert.equal(cart.items[0].lineTotalCents, "90000");
        assert.equal(cart.totalCents, "90000");
        assert.equal(
          cart.issues.some((issue) => issue.code === "PRICE_CHANGED"),
          false,
        );

        const coupon = await db.coupon.create({
          data: {
            code: `B2B-BLOCK-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
            name: "Cupón prohibido en B2B",
            discountType: "PERCENTAGE",
            status: "ACTIVE",
            percentageBps: 1000,
          },
        });
        await assert.rejects(carts.applyCoupon({ cartId: cart.id }, coupon.code), CartStateError);
        await assert.rejects(
          carts.addVariant({ cartId: cart.id }, catalog.variantId, 1),
          CartStateError,
        );
        await assert.rejects(
          carts.setVariantQuantity({ cartId: cart.id }, cart.items[0].id, 2),
          CartStateError,
        );
        assert.equal(await db.couponUsage.count({ where: { cartId: cart.id } }), 0);

        const publicAfter = await service.getPublicProposal(
          Uint8Array.from(createHash("sha256").update(issued.token).digest()),
        );
        assert.equal(publicAfter.items[0].unitPriceCents, "90000");
        assert.equal(publicAfter.totalCents, "1090000");
        const preview = await orders.preview({ cartId: cart.id });
        assert.equal(preview.homeDelivery.totalCents, publicAfter.totalCents);
        const persisted = await db.opportunityProposal.findUniqueOrThrow({
          where: { id: proposal.id },
        });
        assert.equal(persisted.priceListId, active.id);
        assert.notEqual(persisted.priceListId, replacementActive.id);
      } finally {
        await db.productVariant.update({
          where: { id: catalog.variantId },
          data: { priceCents: originalVariant.priceCents },
        });
      }
    },
    { timeout: 120_000 },
  );

  it("re-reads catalog ceilings under FOR SHARE when activation races a price drop", async () => {
    priceListSequence += 1;
    const list = await service.createPriceList(
      { code: `B2B-LOCK-${priceListSequence}`, name: "Activación con bloqueo" },
      audit,
    );
    await service.upsertPriceListItem(
      list.id,
      list.version,
      { sku: catalog.sku, unitPriceCents: "90000" },
      audit,
    );
    const current = await service.getPriceList(list.id);
    const original = await db.productVariant.findUniqueOrThrow({
      where: { id: catalog.variantId },
    });
    await sql.query("BEGIN");
    let pending;
    try {
      await sql.query(`UPDATE "ProductVariant" SET "priceCents" = 80000 WHERE "id" = $1`, [
        catalog.variantId,
      ]);
      pending = service.activatePriceList(list.id, current.version, audit);
      await new Promise((resolve) => setTimeout(resolve, 50));
      await sql.query("COMMIT");
    } catch (error) {
      await sql.query("ROLLBACK");
      throw error;
    }
    try {
      await assert.rejects(
        pending,
        (error) => error instanceof B2bError && error.code === "CONFLICT",
      );
      assert.equal(
        (await db.priceList.findUniqueOrThrow({ where: { id: list.id } })).status,
        "DRAFT",
      );
    } finally {
      await db.productVariant.update({
        where: { id: catalog.variantId },
        data: { priceCents: original.priceCents },
      });
    }
  });

  it("expires an old sent version without changing the newer cart or opportunity", async () => {
    const lead = await captureLead();
    const oldCartId = randomUUID();
    const newCartId = randomUUID();
    const oldProposalId = randomUUID();
    const newProposalId = randomUUID();
    await db.cart.createMany({
      data: [
        {
          id: oldCartId,
          accessTokenHash: randomBytes(32),
          kind: "B2B",
          expiresAt: new Date(Date.now() - 3_600_000),
        },
        { id: newCartId, accessTokenHash: randomBytes(32), kind: "B2B", expiresAt: future(72) },
      ],
    });
    for (const [id, version, cartId, expiresAt] of [
      [oldProposalId, 1, oldCartId, new Date(Date.now() - 3_600_000)],
      [newProposalId, 2, newCartId, future(72)],
    ]) {
      await insertSentProposalFixture({
        id,
        opportunityId: lead.opportunityId,
        version,
        cartId,
        expiresAt,
      });
    }
    await db.opportunity.update({
      where: { id: lead.opportunityId },
      data: { status: "PROPOSAL_SENT", currentVersion: 2, version: { increment: 1 } },
    });
    const before = await service.getOpportunity(lead.opportunityId);
    assert.equal(await service.expireDueProposals(), 1);
    assert.equal(
      (await db.opportunityProposal.findUniqueOrThrow({ where: { id: oldProposalId } })).status,
      "EXPIRED",
    );
    assert.equal(
      (await db.cart.findUniqueOrThrow({ where: { id: oldCartId } })).status,
      "CANCELLED",
    );
    assert.equal(
      (await db.opportunityProposal.findUniqueOrThrow({ where: { id: newProposalId } })).status,
      "SENT",
    );
    assert.equal((await db.cart.findUniqueOrThrow({ where: { id: newCartId } })).status, "ACTIVE");
    const after = await service.getOpportunity(lead.opportunityId);
    assert.equal(after.status, "PROPOSAL_SENT");
    assert.equal(after.currentVersion, 2);
    assert.equal(after.version, before.version);
  });
});

describe("A2 — B2B audit before/after, redaction and conflict atomicity", () => {
  it("audits price list versions and item create/update/remove/archive without free descriptions", async () => {
    priceListSequence += 1;
    const code = `A2-AUDIT-${priceListSequence}`;
    const created = await service.createPriceList(
      {
        code,
        name: "Lista A2 inicial",
        description: "Descripción inicial con persona@example.com",
      },
      audit,
    );
    const updated = await service.updatePriceList(
      created.id,
      created.version,
      { code, name: "Lista A2 posterior", description: "Descripción posterior con +573001112233" },
      audit,
    );
    const staleLogCount = await db.adminActionLog.count({
      where: { targetType: "PriceList", targetId: created.id },
    });
    await assert.rejects(
      service.updatePriceList(
        created.id,
        created.version,
        { code, name: "No debe aplicarse" },
        audit,
      ),
      (error) => error instanceof B2bError && error.code === "CONFLICT",
    );
    assert.equal(
      await db.adminActionLog.count({ where: { targetType: "PriceList", targetId: created.id } }),
      staleLogCount,
    );

    const firstItem = await service.upsertPriceListItem(
      created.id,
      updated.version,
      { sku: catalog.sku, unitPriceCents: "90000" },
      audit,
    );
    let current = await service.getPriceList(created.id);
    await service.upsertPriceListItem(
      created.id,
      current.version,
      { sku: catalog.sku, unitPriceCents: "85000" },
      audit,
    );
    current = await service.getPriceList(created.id);
    await service.removePriceListItem(created.id, firstItem.id, current.version, audit);
    current = await service.getPriceList(created.id);
    await service.upsertPriceListItem(
      created.id,
      current.version,
      { sku: catalog.sku, unitPriceCents: "88000" },
      audit,
    );
    current = await service.getPriceList(created.id);
    const active = await service.activatePriceList(created.id, current.version, audit);
    await service.archivePriceList(active.id, active.version, audit);

    const listLogs = await db.adminActionLog.findMany({
      where: { targetType: "PriceList", targetId: created.id },
      orderBy: { createdAt: "asc" },
    });
    const listByAction = new Map(listLogs.map((log) => [log.action, log.metadata]));
    assert.equal(listByAction.get("B2B_PRICE_LIST_CREATED").before, null);
    assert.equal(listByAction.get("B2B_PRICE_LIST_CREATED").after.code, "[redactado]");
    assert.equal(listByAction.get("B2B_PRICE_LIST_UPDATED").before.name, "Lista A2 inicial");
    assert.equal(listByAction.get("B2B_PRICE_LIST_UPDATED").after.name, "Lista A2 posterior");
    assert.equal(listByAction.get("B2B_PRICE_LIST_UPDATED").detailsChanged, true);
    assert.equal(listByAction.get("B2B_PRICE_LIST_ACTIVATED").before.status, "DRAFT");
    assert.equal(listByAction.get("B2B_PRICE_LIST_ACTIVATED").after.status, "ACTIVE");
    assert.equal(listByAction.get("B2B_PRICE_LIST_ARCHIVED").after.status, "ARCHIVED");
    assert.equal(listByAction.get("B2B_PRICE_LIST_ARCHIVED").after.deleted, true);

    const itemLogs = await db.adminActionLog.findMany({
      where: { targetType: "PriceListItem", targetId: firstItem.id },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(itemLogs.length, 3);
    assert.equal(itemLogs[0].metadata.before, null);
    assert.equal(itemLogs[0].metadata.after.unitPriceCents, "90000");
    assert.equal(itemLogs[1].metadata.before.unitPriceCents, "90000");
    assert.equal(itemLogs[1].metadata.after.unitPriceCents, "85000");
    assert.ok(
      itemLogs[1].metadata.after.priceListVersion > itemLogs[1].metadata.before.priceListVersion,
    );
    assert.equal(itemLogs[2].metadata.before.unitPriceCents, "85000");
    assert.equal(itemLogs[2].metadata.after, null);

    const serialized = JSON.stringify([...listLogs, ...itemLogs].map((log) => log.metadata));
    for (const forbidden of [
      "Descripción inicial con persona@example.com",
      "Descripción posterior con +573001112233",
      "persona@example.com",
      "+573001112233",
      "No debe aplicarse",
    ]) {
      assert.equal(serialized.includes(forbidden), false, forbidden);
    }
  });

  it("audits proposal/opportunity states without commercial notes, CRM PII or tokens", async () => {
    const lead = await captureLead();
    const { proposal, issued, active } = await issueForLead(lead.opportunityId, 1);
    const activeListLogCount = await db.adminActionLog.count({
      where: { targetType: "PriceList", targetId: active.id },
    });
    await assert.rejects(
      service.archivePriceList(active.id, active.version, audit),
      (error) => error instanceof B2bError && error.code === "CONFLICT",
    );
    assert.equal(
      await db.adminActionLog.count({ where: { targetType: "PriceList", targetId: active.id } }),
      activeListLogCount,
    );

    const createdLog = await db.adminActionLog.findFirstOrThrow({
      where: { action: "B2B_PROPOSAL_VERSION_CREATED", targetId: proposal.id },
    });
    assert.equal(createdLog.metadata.before.opportunity.id, lead.opportunityId);
    assert.equal(createdLog.metadata.after.proposal.status, "DRAFT");
    assert.equal(createdLog.metadata.after.proposal.opportunityId, lead.opportunityId);
    assert.equal(createdLog.metadata.after.proposal.commercialNotesPresent, true);
    assert.equal(createdLog.metadata.after.proposal.itemCount, 1);
    assert.equal(createdLog.metadata.after.proposal.omittedItemCount, 0);
    assert.equal(typeof createdLog.metadata.after.proposal.shippingCents, "string");
    const proposalItem = createdLog.metadata.after.proposal.items[catalog.variantId];
    assert.ok(proposalItem);
    assert.equal(typeof proposalItem.unitPriceCents, "string");
    assert.equal(proposalItem.priceCents, undefined);

    const issuedLog = await db.adminActionLog.findFirstOrThrow({
      where: { action: "B2B_PROPOSAL_ISSUED", targetId: proposal.id },
    });
    assert.equal(issuedLog.metadata.before.proposal.status, "DRAFT");
    assert.equal(issuedLog.metadata.after.proposal.status, "SENT");
    assert.equal(issuedLog.metadata.after.proposal.cartId, issued.proposal.cartId);
    assert.equal(issuedLog.metadata.after.opportunity.currentVersion, proposal.version);

    let current = await service.getOpportunity(lead.opportunityId);
    await service.cancelProposal(proposal.id, current.version, audit);
    const cancelLog = await db.adminActionLog.findFirstOrThrow({
      where: { action: "B2B_PROPOSAL_CANCELLED", targetId: proposal.id },
    });
    assert.equal(cancelLog.metadata.before.proposal.status, "SENT");
    assert.equal(cancelLog.metadata.after.proposal.status, "CANCELLED");
    assert.equal(cancelLog.metadata.cartCancelled, true);

    current = await service.getOpportunity(lead.opportunityId);
    await service.closeOpportunity(lead.opportunityId, current.version, "LOST", audit);
    const closeLog = await db.adminActionLog.findFirstOrThrow({
      where: { action: "B2B_OPPORTUNITY_CLOSED", targetId: lead.opportunityId },
    });
    assert.equal(closeLog.metadata.before.status, "QUALIFYING");
    assert.equal(closeLog.metadata.after.status, "LOST");
    assert.ok(closeLog.metadata.after.version > closeLog.metadata.before.version);

    const assignmentLog = await db.adminActionLog.findFirstOrThrow({
      where: {
        action: "B2B_ORGANIZATION_PRICE_LIST_ASSIGNED",
        targetId: current.organization.id,
      },
    });
    assert.equal(assignmentLog.metadata.before.priceListId, null);
    assert.equal(assignmentLog.metadata.after.priceListId, active.id);
    assert.ok(
      assignmentLog.metadata.after.organizationVersion >
        assignmentLog.metadata.before.organizationVersion,
    );

    const proposalMetadata = JSON.stringify([
      createdLog.metadata,
      issuedLog.metadata,
      cancelLog.metadata,
      closeLog.metadata,
      assignmentLog.metadata,
    ]);
    for (const forbidden of [
      "Pago pendiente y entrega sujeta a validación final de inventario.",
      lead.input.legalName,
      lead.input.givenName,
      lead.input.familyName,
      lead.input.email,
      lead.input.taxId,
      issued.token,
      "publicTokenHash",
      "commercialNotes:",
      "requirements",
      "signerName",
    ]) {
      assert.equal(proposalMetadata.includes(forbidden), false, forbidden);
    }
  });

  it("moves and reverses B2B opportunities onto an org-less target, blocks cross-org merges, clamps ceiling on catalog drops and enforces expired price lists", async () => {
    const lead = await captureLead();
    const detail = await service.getOpportunity(lead.opportunityId);
    const sourceContact = await db.contact.findUniqueOrThrow({ where: { id: detail.contact.id } });
    const orglessTarget = await crm.createContact(
      {
        givenName: "Destino",
        familyName: "SinOrg",
        email: lead.input.email,
        phoneE164: "+573187776655",
        source: "admin-crm",
      },
      audit,
    );
    await crm.verifyContact(
      {
        contactId: orglessTarget.id,
        expectedVersion: orglessTarget.version,
        level: "DUAL_CHANNEL_VERIFIED",
      },
      audit,
    );
    await crm.detectDuplicates({ contactId: sourceContact.id }, audit);
    const candidate = await db.identityMergeCandidate.findFirstOrThrow({
      where: {
        status: "PENDING",
        sourceContactId: sourceContact.id,
        targetContactId: orglessTarget.id,
      },
      include: { sourceContact: true, targetContact: true },
    });
    const merged = await merges.merge(
      {
        candidateId: candidate.id,
        expectedVersion: candidate.version,
        expectedSourceVersion: candidate.sourceContact.version,
        expectedTargetVersion: candidate.targetContact.version,
        note: "Mover oportunidad B2B hacia destino sin organización previa.",
      },
      audit,
    );
    assert.deepEqual(merged.candidate.movedOpportunityIds, [lead.opportunityId]);
    assert.equal((await service.getOpportunity(lead.opportunityId)).contact.id, orglessTarget.id);
    await merges.reverse(
      {
        candidateId: candidate.id,
        expectedVersion: merged.candidate.version,
        note: "Reversar oportunidad B2B al contacto original.",
      },
      audit,
    );
    assert.equal((await service.getOpportunity(lead.opportunityId)).contact.id, sourceContact.id);

    const otherOrg = await crm.createOrganization({ legalName: "Otra Empresa B2B SAS" }, audit);
    const crossOrgTarget = await crm.createContact(
      {
        organizationId: otherOrg.id,
        givenName: "Destino",
        familyName: "OtraOrg",
        email: lead.input.email,
        phoneE164: "+573187776656",
        source: "admin-crm",
      },
      audit,
    );
    await crm.verifyContact(
      {
        contactId: crossOrgTarget.id,
        expectedVersion: crossOrgTarget.version,
        level: "DUAL_CHANNEL_VERIFIED",
      },
      audit,
    );
    await crm.detectDuplicates({ contactId: sourceContact.id }, audit);
    const crossCand = await db.identityMergeCandidate.findFirstOrThrow({
      where: {
        status: "PENDING",
        sourceContactId: sourceContact.id,
        targetContactId: crossOrgTarget.id,
      },
      include: { sourceContact: true, targetContact: true },
    });
    await assert.rejects(
      merges.merge(
        {
          candidateId: crossCand.id,
          expectedVersion: crossCand.version,
          expectedSourceVersion: crossCand.sourceContact.version,
          expectedTargetVersion: crossCand.targetContact.version,
          note: "Intento de fusión entre organizaciones incompatibles.",
        },
        audit,
      ),
      (error) => error.code === "CONFLICT",
    );

    const dropPriceList = await service.createPriceList(
      {
        code: `DROP-${++priceListSequence}`,
        name: "Lista techo clamped",
        description: "Verifica recorte al precio vigente del catálogo.",
        validTo: new Date(Date.now() + 2_000),
      },
      audit,
    );
    await service.upsertPriceListItem(
      dropPriceList.id,
      dropPriceList.version,
      { sku: catalog.sku, unitPriceCents: "90000" },
      audit,
    );
    const afterItem = await db.priceList.findUniqueOrThrow({ where: { id: dropPriceList.id } });
    const activeDropList = await service.activatePriceList(
      dropPriceList.id,
      afterItem.version,
      audit,
    );
    const orgBeforeAssign = await db.organization.findUniqueOrThrow({
      where: { id: detail.organization.id },
    });
    await service.assignOrganizationPriceList(
      detail.organization.id,
      orgBeforeAssign.version,
      activeDropList.id,
      activeDropList.version,
      audit,
    );

    const originalVariant = await db.productVariant.findUniqueOrThrow({
      where: { id: catalog.variantId },
    });
    try {
      await db.productVariant.update({
        where: { id: catalog.variantId },
        data: { priceCents: 80_000n },
      });
      const currentOpp = await service.getOpportunity(lead.opportunityId);
      const clampedDraft = await service.createProposal({
        opportunityId: lead.opportunityId,
        expectedVersion: currentOpp.version,
        expiresAt: future(48),
        items: [{ sku: catalog.sku, quantity: 1 }],
        audit,
      });
      assert.equal(clampedDraft.items[0].unitPriceCents, 80_000n);

      await new Promise((resolve) => setTimeout(resolve, 2_200));
      const oppBeforeIssue = await service.getOpportunity(lead.opportunityId);
      await assert.rejects(
        service.issueProposal(clampedDraft.id, oppBeforeIssue.version, audit),
        (error) => error instanceof B2bError && error.code === "CONFLICT",
      );
    } finally {
      await db.productVariant.update({
        where: { id: catalog.variantId },
        data: { priceCents: originalVariant.priceCents },
      });
    }

    const adminEmail = (await db.adminUser.findUniqueOrThrow({ where: { id: adminId } })).email;
    const selfLead = await captureLead({ email: adminEmail });
    const selfOpp = await service.getOpportunity(selfLead.opportunityId);
    await service.closeOpportunity(selfLead.opportunityId, selfOpp.version, "LOST", audit);
    const selfLog = await db.adminActionLog.findFirstOrThrow({
      where: { action: "B2B_OPPORTUNITY_CLOSED", targetId: selfLead.opportunityId },
    });
    assert.equal(selfLog.selfDealing, true);
  });
});
