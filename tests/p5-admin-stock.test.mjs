import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import {
  AdminActorAuthorizationError,
  CatalogConflictError,
  CatalogNotFoundError,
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

  it("supports zeroing onHand cleanly (costWhenDepleted), idempotent replay, no-op, 0-PII metadata, and rejects ARCHIVED/MELI_FULL/inactive leakage", async () => {
    const refs = await service.getReferences();
    const brand = refs.brands[0];
    const category = refs.categories[0];
    const taxGroup = refs.taxGroups[0];
    const suffix = randomUUID().slice(0, 8);

    const meliFullLocation = await db.stockLocation.create({
      data: {
        code: `MLF-${suffix.toUpperCase()}`,
        name: "Mercado Libre Full P5",
        type: "MELI_FULL",
      },
    });
    const pickupLocation = await db.stockLocation.create({
      data: {
        code: `PU-${suffix.toUpperCase()}`,
        name: "Punto de recogida P5",
        type: "CLICK_COLLECT",
      },
    });

    const created = await service.createProduct(
      {
        slug: `zero-p5-${suffix}`,
        name: `Zero P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "ACTIVE",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: false,
        variant: {
          sku: `P5-ZERO-${suffix.toUpperCase()}`,
          priceCents: "18000000",
          costCents: "11000000",
          weightGrams: 400,
          lengthMillimeters: 200,
          widthMillimeters: 120,
          heightMillimeters: 45,
          isDefault: true,
          status: "ACTIVE",
        },
      },
      { ...audit, requestId: randomUUID() },
    );
    const detail = await service.getAdminProduct(created.id, { includeCosts: true });
    const variantId = detail.variants[0].id;

    // 1. Opening directly at onHand = 0 must satisfy StockLevel_zero_stock_zero_cost
    const zeroOpen = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 0,
        safetyStock: 2,
        note: "cliente@ejemplo.co no debe persistir en ledger",
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(zeroOpen.onHand, 0);
    assert.equal(zeroOpen.safetyStock, 2);
    assert.equal(zeroOpen.available, 0);

    const zeroLevel = await db.stockLevel.findUniqueOrThrow({
      where: { locationId_variantId: { locationId: mainLocation.id, variantId } },
    });
    assert.equal(zeroLevel.weightedAvgCostCents, 0n);

    // Ledger metadata must NEVER store raw free-text note (0-PII)
    const openLedger = await db.inventoryLedger.findFirstOrThrow({
      where: { variantId, locationId: mainLocation.id },
    });
    assert.equal(openLedger.metadata?.notePresent, true);
    assert.equal(openLedger.metadata?.note, undefined);

    // 2. Increase to 8, then deplete back to 0 (costWhenDepleted resets WAC to 0n)
    const replayRequestId = randomUUID();
    const stocked = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 8,
        safetyStock: 1,
      },
      { ...audit, requestId: replayRequestId },
    );
    assert.equal(stocked.available, 7);

    // 3. Idempotent replay with same requestId & payload does NOT create extra ledger/audit rows
    const ledgerCountBeforeReplay = await db.inventoryLedger.count({
      where: { variantId, locationId: mainLocation.id },
    });
    const replayed = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 8,
        safetyStock: 1,
      },
      { ...audit, requestId: replayRequestId },
    );
    assert.equal(replayed.onHand, 8);
    assert.equal(
      await db.inventoryLedger.count({ where: { variantId, locationId: mainLocation.id } }),
      ledgerCountBeforeReplay,
    );

    // Reusing same requestId with a DIFFERENT payload throws CatalogConflictError
    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: created.id,
            variantId,
            locationId: mainLocation.id,
            onHand: 9,
            safetyStock: 1,
          },
          { ...audit, requestId: replayRequestId },
        ),
      (err) => err instanceof CatalogConflictError,
    );

    // 4. No-op with a new requestId writes zero redundant ledger/audit rows
    const auditCountBeforeNoop = await db.adminActionLog.count({
      where: { targetId: variantId, action: "CATALOG_STOCK_ADJUSTED" },
    });
    const noopResult = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 8,
        safetyStock: 1,
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(noopResult.available, 7);
    assert.equal(
      await db.adminActionLog.count({
        where: { targetId: variantId, action: "CATALOG_STOCK_ADJUSTED" },
      }),
      auditCountBeforeNoop,
    );

    // 5. Deplete >0 -> 0 cleanly without 23514 constraint violation
    const depleted = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: mainLocation.id,
        onHand: 0,
        safetyStock: 0,
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(depleted.onHand, 0);
    assert.equal(depleted.available, 0);
    const depletedLevel = await db.stockLevel.findUniqueOrThrow({
      where: { locationId_variantId: { locationId: mainLocation.id, variantId } },
    });
    assert.equal(depletedLevel.weightedAvgCostCents, 0n);

    // 6. MELI_FULL rejected, CLICK_COLLECT accepted
    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: created.id,
            variantId,
            locationId: meliFullLocation.id,
            onHand: 5,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogQueryError && err.code === "INVALID_LOCATION",
    );
    const pickupAdjusted = await service.adjustVariantStock(
      {
        productId: created.id,
        variantId,
        locationId: pickupLocation.id,
        onHand: 4,
        safetyStock: 1,
      },
      { ...audit, requestId: randomUUID() },
    );
    assert.equal(pickupAdjusted.available, 3);

    // 7. Inactive variant stock must NOT inflate adminList.totalAvailableStock
    const inactiveVariant = await service.upsertVariant(
      created.id,
      {
        sku: `P5-INACT-${suffix.toUpperCase()}`,
        priceCents: "19000000",
        costCents: "11000000",
        weightGrams: 400,
        lengthMillimeters: 200,
        widthMillimeters: 120,
        heightMillimeters: 45,
        isDefault: false,
        status: "INACTIVE",
      },
      { ...audit, requestId: randomUUID() },
    );
    await db.stockLevel.create({
      data: {
        locationId: mainLocation.id,
        variantId: inactiveVariant.id,
        onHand: 50,
        committed: 0,
        safetyStock: 0,
        weightedAvgCostCents: 11_000_000n,
      },
    });
    const listCheck = await service.adminList({ q: created.slug });
    assert.equal(listCheck.items[0].totalAvailableStock, 3);
    assert.notEqual(listCheck.items[0].defaultVariantStock?.locationType, "MELI_FULL");

    // 8. Mismatched productId fails with CatalogNotFoundError
    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: randomUUID(),
            variantId,
            locationId: mainLocation.id,
            onHand: 2,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogNotFoundError,
    );

    // 9. ARCHIVED product rejected with INVENTORY_LIFECYCLE_LOCKED
    const archivedProd = await service.createProduct(
      {
        slug: `arch-p5-${suffix}`,
        name: `Archived P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "ARCHIVED",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: false,
        variant: {
          sku: `P5-ARCH-${suffix.toUpperCase()}`,
          priceCents: "15000000",
          costCents: "9000000",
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
    const archivedDetail = await service.getAdminProduct(archivedProd.id);
    await assert.rejects(
      () =>
        service.adjustVariantStock(
          {
            productId: archivedProd.id,
            variantId: archivedDetail.variants[0].id,
            locationId: mainLocation.id,
            onHand: 5,
            safetyStock: 0,
          },
          { ...audit, requestId: randomUUID() },
        ),
      (err) => err instanceof CatalogConflictError && err.code === "INVENTORY_LIFECYCLE_LOCKED",
    );
  });

  it("handles concurrent PG 17 adjustVariantStock calls without P2002 or 40P01 deadlocks", async () => {
    const refs = await service.getReferences();
    const brand = refs.brands[0];
    const category = refs.categories[0];
    const taxGroup = refs.taxGroups[0];
    const suffix = randomUUID().slice(0, 8);

    const created = await service.createProduct(
      {
        slug: `race-p5-${suffix}`,
        name: `Race P5 ${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        taxGroupId: taxGroup.id,
        status: "ACTIVE",
        authenticity: "ORIGINAL",
        retractPolicy: "STANDARD",
        warrantyMonths: 12,
        trackSerial: false,
        variant: {
          sku: `P5-RACE-${suffix.toUpperCase()}`,
          priceCents: "22000000",
          costCents: "12000000",
          weightGrams: 450,
          lengthMillimeters: 200,
          widthMillimeters: 120,
          heightMillimeters: 40,
          isDefault: true,
          status: "ACTIVE",
        },
      },
      { ...audit, requestId: randomUUID() },
    );
    const detail = await service.getAdminProduct(created.id);
    const variantId = detail.variants[0].id;

    // 6 concurrent callers racing on initial StockLevel creation + updates
    const targets = [5, 10, 0, 15, 2, 12];
    const results = await Promise.all(
      targets.map((onHand, idx) =>
        service.adjustVariantStock(
          {
            productId: created.id,
            variantId,
            locationId: mainLocation.id,
            onHand,
            safetyStock: idx % 3,
          },
          { ...audit, requestId: randomUUID() },
        ),
      ),
    );
    assert.equal(results.length, targets.length);
    const finalLevel = await db.stockLevel.findUniqueOrThrow({
      where: { locationId_variantId: { locationId: mainLocation.id, variantId } },
    });
    assert.ok(targets.includes(finalLevel.onHand));
    const ledger = await db.inventoryLedger.findMany({
      where: { variantId, locationId: mainLocation.id },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
    assert.equal(ledger.filter((entry) => entry.entryType === "OPENING").length, 1);
    assert.equal(ledger.length, targets.length);
  });
});
