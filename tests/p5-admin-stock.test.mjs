import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import {
  AdminActorAuthorizationError,
  CatalogConflictError,
  CatalogQueryError,
  CatalogService,
  createDatabaseClient,
} from "../packages/db/dist/index.js";
import { seedCanonicalCatalog } from "../scripts/lib/catalog-seed.mjs";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let db;
let service;
let storeManager;
let supportAgent;
let audit;
let mainLocation;
let quarantineLocation;

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "p5-admin-stock-test_mundonettech",
      port: 54428,
    });
    await seedCanonicalCatalog(harness.databaseUrl);
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 8 });
    service = new CatalogService(db);

    storeManager = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p5-manager-${randomUUID()}@example.test`,
        displayName: "Gerente P5",
        role: "STORE_MANAGER",
        status: "ACTIVE",
      },
    });
    supportAgent = await db.adminUser.create({
      data: {
        authUserId: randomUUID(),
        email: `p5-support-${randomUUID()}@example.test`,
        displayName: "Soporte P5",
        role: "CUSTOMER_SUPPORT",
        status: "ACTIVE",
      },
    });
    audit = {
      actorAdminUserId: storeManager.id,
      ipHash: randomBytes(32),
      userAgentHash: randomBytes(32),
    };

    mainLocation = await db.stockLocation.findFirstOrThrow({
      where: { type: "LOCAL_MAIN", deletedAt: null },
    });
    quarantineLocation = await db.stockLocation.create({
      data: {
        code: `QUAR-${randomUUID().slice(0, 6).toUpperCase()}`,
        name: "Cuarentena P5",
        type: "QUARANTINE",
      },
    });
  },
  { timeout: 240_000 },
);

after(
  async () => {
    if (db) await db.$disconnect();
    if (harness) await harness.stop();
  },
  { timeout: 30_000 },
);

describe("P5 CatalogService.adjustVariantStock & stock visibility in PG 17", () => {
  it("creates OPENING then ADJUSTMENT ledger entries, AdminActionLog, and updates adminList/getAdminProduct", async () => {
    const refs = await service.getReferences();
    const brand = refs.brands[0];
    const category = refs.categories[0];
    const taxGroup = refs.taxGroups[0];
    assert.ok(brand && category && taxGroup);

    const suffix = randomUUID().slice(0, 8);
    const created = await service.createProduct(
      {
        slug: `teclado-p5-${suffix}`,
        name: `Teclado P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "ACTIVE",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: false,
        variant: {
          sku: `P5-KEY-${suffix.toUpperCase()}`,
          priceCents: "25000000",
          costCents: "15000000",
          weightGrams: 800,
          lengthMillimeters: 350,
          widthMillimeters: 140,
          heightMillimeters: 40,
          isDefault: true,
          status: "ACTIVE",
        },
      },
      { ...audit, requestId: randomUUID() },
    );

    const detailBefore = await service.getAdminProduct(created.id, { includeCosts: true });
    assert.ok(detailBefore);
    assert.equal(detailBefore.variants.length, 1);
    const variantId = detailBefore.variants[0].id;
    assert.equal(detailBefore.defaultStockLocation?.id, mainLocation.id);

    // 1. Opening stock
    const first = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 15,
        safetyStock: 3,
        note: "Conteo inicial P5",
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(first.onHand, 15);
    assert.equal(first.safetyStock, 3);
    assert.equal(first.available, 12);

    const firstLedger = await db.inventoryLedger.findMany({
      where: { variantId, locationId: mainLocation.id },
      orderBy: { occurredAt: "asc" },
    });
    assert.equal(firstLedger.length, 1);
    assert.equal(firstLedger[0].entryType, "OPENING");
    assert.equal(firstLedger[0].quantityDelta, 15);
    assert.equal(firstLedger[0].weightedAvgCostAfterCents, 15_000_000n);

    // 2. Subsequent adjustment
    const second = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 20,
        safetyStock: 2,
        note: "Reposición verificada",
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(second.onHand, 20);
    assert.equal(second.safetyStock, 2);
    assert.equal(second.available, 18);

    const secondLedger = await db.inventoryLedger.findMany({
      where: { variantId, locationId: mainLocation.id },
      orderBy: { occurredAt: "asc" },
    });
    assert.equal(secondLedger.length, 2);
    assert.equal(secondLedger[1].entryType, "ADJUSTMENT");
    assert.equal(secondLedger[1].quantityDelta, 5);
    assert.equal(secondLedger[1].onHandAfter, 20);
    assert.equal(secondLedger[1].safetyStockAfter, 2);

    const logs = await db.adminActionLog.findMany({
      where: { targetId: variantId, action: "CATALOG_STOCK_ADJUSTED" },
    });
    assert.equal(logs.length, 2);

    const listPage = await service.adminList({ q: created.slug });
    assert.equal(listPage.items.length, 1);
    assert.equal(listPage.items[0].totalAvailableStock, 18);
    assert.equal(listPage.items[0].defaultVariantStock?.onHand, 20);

    const detailAfter = await service.getAdminProduct(created.id, { includeCosts: true });
    assert.equal(detailAfter.variants[0].stockLevels[0]?.available, 18);
  });

  it("blocks serialized products, committed underflow, QUARANTINE locations, and unauthorized roles", async () => {
    const refs = await service.getReferences();
    const brand = refs.brands[0];
    const category = refs.categories[0];
    const taxGroup = refs.taxGroups[0];
    const suffix = randomUUID().slice(0, 8);

    const serialProd = await service.createProduct(
      {
        slug: `serial-p5-${suffix}`,
        name: `Serial P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "DRAFT",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: true,
        variant: {
          sku: `P5-SER-${suffix.toUpperCase()}`,
          priceCents: "30000000",
          costCents: "20000000",
          weightGrams: 500,
          lengthMillimeters: 200,
          widthMillimeters: 100,
          heightMillimeters: 50,
          isDefault: true,
          status: "ACTIVE",
        },
      },
      { ...audit, requestId: randomUUID() },
    );
    const serialDetail = await service.getAdminProduct(serialProd.id);
    const serialVariantId = serialDetail.variants[0].id;

    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: serialProd.id,
            variantId: serialVariantId,
            locationId: mainLocation.id,
            onHand: 5,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogConflictError && err.code === "SERIAL_TRACKING_LOCKED",
    );

    const nonSerialProd = await service.createProduct(
      {
        slug: `nonserial-p5-${suffix}`,
        name: `NonSerial P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "ACTIVE",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: false,
        variant: {
          sku: `P5-NONS-${suffix.toUpperCase()}`,
          priceCents: "10000000",
          costCents: "6000000",
          weightGrams: 300,
          lengthMillimeters: 150,
          widthMillimeters: 100,
          heightMillimeters: 40,
          isDefault: true,
          status: "ACTIVE",
        },
      },
      { ...audit, requestId: randomUUID() },
    );
    const nonSerialDetail = await service.getAdminProduct(nonSerialProd.id);
    const nonSerialVariantId = nonSerialDetail.variants[0].id;

    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: nonSerialProd.id,
            variantId: nonSerialVariantId,
            locationId: quarantineLocation.id,
            onHand: 5,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogQueryError && err.code === "INVALID_LOCATION",
    );

    await db.stockLevel.create({
      data: {
        locationId: mainLocation.id,
        variantId: nonSerialVariantId,
        onHand: 6,
        committed: 4,
        safetyStock: 1,
        weightedAvgCostCents: 6_000_000n,
      },
    });

    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: nonSerialProd.id,
            variantId: nonSerialVariantId,
            locationId: mainLocation.id,
            onHand: 3,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogConflictError && err.code === "STOCK_BELOW_COMMITTED",
    );

    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: nonSerialProd.id,
            variantId: nonSerialVariantId,
            locationId: mainLocation.id,
            onHand: 10,
            safetyStock: 1,
          },
          {
            actorAdminUserId: supportAgent.id,
            ipHash: randomBytes(32),
            userAgentHash: randomBytes(32),
            requestId: randomUUID(),
          },
        ),
      (err) => err instanceof AdminActorAuthorizationError,
    );
  });
});
