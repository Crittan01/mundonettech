import { randomBytes, randomUUID } from "node:crypto";

import {
  acquireOperationLocks,
  inInventoryTransaction,
  OrderLifecycleService,
  releaseStock,
  type AdminRole,
  type AdminUserStatus,
  type PrismaClient,
} from "../packages/db/dist/index.js";

export interface StoreSettingsSnapshot {
  readonly existed: boolean;
  readonly values: {
    readonly taxRegime: "NO_RESPONSABLE_IVA" | "RESPONSABLE_IVA";
    readonly annualRevenueAlertUvt: number;
    readonly currency: string;
    readonly timeZone: string;
    readonly orderNumberPrefix: string;
    readonly orderNumberPadding: number;
    readonly uvtValueCents: bigint;
    readonly uvtYear: number;
    readonly standardShippingCents: bigint;
    readonly deliveryPromiseDays: number;
    readonly reservationMinutes: number;
    readonly clickAndCollectEnabled: boolean;
    readonly localDeliveryEnabled: boolean;
  } | null;
}

export interface StockLocationSnapshot {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly addressLine1: string | null;
  readonly departmentCode: string | null;
  readonly municipalityCode: string | null;
  readonly phoneE164: string | null;
  readonly pickupInstructions: string | null;
  readonly deletedAt: Date | null;
}

export interface AdminUserSnapshot {
  readonly id: string;
  readonly existed: boolean;
  readonly authUserId: string | null;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly role: AdminRole | null;
  readonly status: AdminUserStatus | null;
  readonly deletedAt: Date | null;
}

export interface CanonicalStockSnapshot {
  readonly sku: string;
  readonly locationCode: string;
  readonly locationId: string;
  readonly variantId: string;
  readonly existed: boolean;
  readonly onHand: number;
  readonly committed: number;
  readonly safetyStock: number;
  readonly weightedAvgCostCents: bigint;
  readonly capturedAt: Date;
}

export async function captureStoreSettingsSnapshot(
  db: PrismaClient,
): Promise<StoreSettingsSnapshot> {
  const current = await db.storeSettings.findUnique({ where: { key: "default" } });
  if (!current) return { existed: false, values: null };
  return {
    existed: true,
    values: {
      taxRegime: current.taxRegime,
      annualRevenueAlertUvt: current.annualRevenueAlertUvt,
      currency: current.currency,
      timeZone: current.timeZone,
      orderNumberPrefix: current.orderNumberPrefix,
      orderNumberPadding: current.orderNumberPadding,
      uvtValueCents: current.uvtValueCents,
      uvtYear: current.uvtYear,
      standardShippingCents: current.standardShippingCents,
      deliveryPromiseDays: current.deliveryPromiseDays,
      reservationMinutes: current.reservationMinutes,
      clickAndCollectEnabled: current.clickAndCollectEnabled,
      localDeliveryEnabled: current.localDeliveryEnabled,
    },
  };
}

export async function restoreStoreSettingsSnapshot(
  db: PrismaClient,
  snapshot: StoreSettingsSnapshot | null | undefined,
): Promise<void> {
  if (!snapshot) return;
  if (!snapshot.existed || !snapshot.values) {
    await db.storeSettings.deleteMany({ where: { key: "default" } });
    return;
  }
  await db.storeSettings.upsert({
    where: { key: "default" },
    create: { key: "default", ...snapshot.values },
    update: snapshot.values,
  });
}

export async function captureStockLocationSnapshot(
  db: PrismaClient,
  code: string,
): Promise<StockLocationSnapshot | null> {
  const location = await db.stockLocation.findFirst({
    where: { code },
    orderBy: { createdAt: "asc" },
  });
  if (!location) return null;
  return {
    id: location.id,
    code: location.code,
    name: location.name,
    addressLine1: location.addressLine1,
    departmentCode: location.departmentCode,
    municipalityCode: location.municipalityCode,
    phoneE164: location.phoneE164,
    pickupInstructions: location.pickupInstructions,
    deletedAt: location.deletedAt,
  };
}

export async function restoreStockLocationSnapshot(
  db: PrismaClient,
  snapshot: StockLocationSnapshot | null | undefined,
): Promise<void> {
  if (!snapshot) return;
  await db.stockLocation.update({
    where: { id: snapshot.id },
    data: {
      name: snapshot.name,
      addressLine1: snapshot.addressLine1,
      departmentCode: snapshot.departmentCode,
      municipalityCode: snapshot.municipalityCode,
      phoneE164: snapshot.phoneE164,
      pickupInstructions: snapshot.pickupInstructions,
      deletedAt: snapshot.deletedAt,
    },
  });
}

export async function captureAdminUserSnapshot(
  db: PrismaClient,
  id: string,
): Promise<AdminUserSnapshot> {
  const existing = await db.adminUser.findUnique({ where: { id } });
  if (!existing) {
    return {
      id,
      existed: false,
      authUserId: null,
      email: null,
      displayName: null,
      role: null,
      status: null,
      deletedAt: null,
    };
  }
  return {
    id,
    existed: true,
    authUserId: existing.authUserId,
    email: existing.email,
    displayName: existing.displayName,
    role: existing.role,
    status: existing.status,
    deletedAt: existing.deletedAt,
  };
}

export async function restoreAdminUserSnapshot(
  db: PrismaClient,
  snapshot: AdminUserSnapshot | null | undefined,
): Promise<void> {
  if (!snapshot) return;
  if (
    !snapshot.existed ||
    !snapshot.authUserId ||
    !snapshot.email ||
    !snapshot.displayName ||
    !snapshot.role ||
    !snapshot.status
  ) {
    await db.adminUser.deleteMany({ where: { id: snapshot.id } });
    return;
  }
  await db.adminUser.upsert({
    where: { id: snapshot.id },
    create: {
      id: snapshot.id,
      authUserId: snapshot.authUserId,
      email: snapshot.email,
      displayName: snapshot.displayName,
      role: snapshot.role,
      status: snapshot.status,
      deletedAt: snapshot.deletedAt,
    },
    update: {
      authUserId: snapshot.authUserId,
      email: snapshot.email,
      displayName: snapshot.displayName,
      role: snapshot.role,
      status: snapshot.status,
      deletedAt: snapshot.deletedAt,
    },
  });
}

export async function captureCanonicalStockSnapshot(
  db: PrismaClient,
  sku: string,
  locationCode: string,
): Promise<CanonicalStockSnapshot | null> {
  const [variant, location] = await Promise.all([
    db.productVariant.findFirst({ where: { sku, deletedAt: null }, select: { id: true } }),
    db.stockLocation.findFirst({
      where: { code: locationCode, deletedAt: null },
      select: { id: true },
    }),
  ]);
  if (!variant || !location) return null;
  const nowRows = await db.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
  const capturedAt = nowRows[0]?.now ?? new Date();
  const level = await db.stockLevel.findUnique({
    where: { locationId_variantId: { locationId: location.id, variantId: variant.id } },
  });
  return {
    sku,
    locationCode,
    locationId: location.id,
    variantId: variant.id,
    existed: level !== null,
    onHand: level?.onHand ?? 0,
    committed: level?.committed ?? 0,
    safetyStock: level?.safetyStock ?? 0,
    weightedAvgCostCents: level?.weightedAvgCostCents ?? 0n,
    capturedAt,
  };
}

/**
 * Releases any unfulfilled reservations created during the spec on `(locationId, variantId)`
 * via the real domain stock/lifecycle services and records an explicit `ADJUSTMENT` entry in
 * `InventoryLedger` whenever `onHand` or `safetyStock` drifted, guaranteeing 100% kardex parity.
 */
export async function restoreCanonicalStockWithKardex(
  db: PrismaClient,
  snapshot: CanonicalStockSnapshot | null | undefined,
): Promise<void> {
  if (!snapshot) return;

  // 1. Release any orders created since snapshot capture that still hold reservations on this (locationId, variantId).
  const candidateOrders = await db.order.findMany({
    where: {
      createdAt: { gte: new Date(snapshot.capturedAt.getTime() - 1_000) },
      reservationKey: { not: null },
      items: {
        some: {
          variantId: snapshot.variantId,
          reservations: { some: { locationId: snapshot.locationId } },
        },
      },
    },
    include: {
      items: {
        include: { reservations: true },
      },
    },
  });

  const unpaidOrderIds = candidateOrders
    .filter(
      (order) =>
        order.orderStatus === "CONFIRMED" &&
        (order.paymentStatus === "UNPAID" || order.paymentStatus === "FAILED") &&
        order.fulfillmentStatus !== "FULFILLED" &&
        order.fulfillmentStatus !== "CANCELLED",
    )
    .map((order) => order.id);
  if (unpaidOrderIds.length > 0) {
    await db.order.updateMany({
      where: { id: { in: unpaidOrderIds } },
      data: { reservationExpiresAt: new Date(Date.now() - 10_000) },
    });
    await new OrderLifecycleService(db).releaseExpiredOrderReservations({
      limit: Math.min(200, Math.max(50, unpaidOrderIds.length)),
    });
  }

  // Release any remaining paid-but-unfulfilled reservations created by this spec through real releaseStock.
  for (const order of candidateOrders) {
    if (!order.reservationKey) continue;
    const movements = order.items.flatMap((item) =>
      item.reservations
        .filter(
          (reservation) =>
            reservation.locationId === snapshot.locationId &&
            item.variantId === snapshot.variantId &&
            reservation.quantity > 0,
        )
        .map((reservation) => ({
          locationId: reservation.locationId,
          variantId: item.variantId,
          quantity: reservation.quantity,
        })),
    );
    if (movements.length === 0) continue;
    const alreadySettled = await db.inventoryLedger.count({
      where: {
        locationId: snapshot.locationId,
        variantId: snapshot.variantId,
        entryType: { in: ["RELEASE", "FULFILLMENT"] },
        operationKey: { in: [`order-release:${order.id}`, `order-fulfill:${order.id}`] },
      },
    });
    if (alreadySettled > 0) continue;
    await releaseStock(db, {
      operationKey: `e2e-rel:${order.id}:${randomUUID().slice(0, 8)}`,
      reservationKey: order.reservationKey,
      items: movements,
    }).catch(() => undefined);
  }

  // 2. Restore exact onHand and safetyStock with a matching InventoryLedger ADJUSTMENT row.
  await inInventoryTransaction(db, async (tx) => {
    await acquireOperationLocks(tx, [`inventory:${snapshot.locationId}:${snapshot.variantId}`]);
    const current = await tx.stockLevel.findUnique({
      where: {
        locationId_variantId: {
          locationId: snapshot.locationId,
          variantId: snapshot.variantId,
        },
      },
    });
    if (!current) return;
    const targetOnHand = Math.max(snapshot.onHand, current.committed);
    const delta = targetOnHand - current.onHand;
    if (delta === 0 && current.safetyStock === snapshot.safetyStock) return;

    await tx.stockLevel.update({
      where: { id: current.id },
      data: {
        onHand: targetOnHand,
        safetyStock: snapshot.safetyStock,
      },
    });
    await tx.$executeRaw`
      INSERT INTO "InventoryLedger" (
        "locationId", "variantId", "entryType", "quantityDelta", "committedDelta",
        "onHandAfter", "committedAfter", "safetyStockAfter", "weightedAvgCostAfterCents",
        "operationKey", "operationHash", "operationSequence", "metadata"
      ) VALUES (
        ${snapshot.locationId}::uuid, ${snapshot.variantId}::uuid, 'ADJUSTMENT',
        ${delta}, 0, ${targetOnHand}, ${current.committed}, ${snapshot.safetyStock},
        ${current.weightedAvgCostCents},
        ${`e2e-restore:${randomUUID()}`},
        ${Uint8Array.from(randomBytes(32))}, 0,
        '{"source":"e2e-canonical-stock-restore"}'::jsonb
      )
    `;
  });
}

export async function retireTemporaryStockLocation(
  db: PrismaClient,
  locationId: string | null | undefined,
): Promise<void> {
  if (!locationId) return;
  const levels = await db.stockLevel.findMany({ where: { locationId } });
  for (const level of levels) {
    if (level.onHand > level.committed) {
      await inInventoryTransaction(db, async (tx) => {
        await acquireOperationLocks(tx, [`inventory:${level.locationId}:${level.variantId}`]);
        const current = await tx.stockLevel.findUnique({ where: { id: level.id } });
        if (!current || current.onHand <= current.committed) return;
        const nextOnHand = current.committed;
        const nextDelta = nextOnHand - current.onHand;
        await tx.stockLevel.update({
          where: { id: current.id },
          data: { onHand: nextOnHand, safetyStock: 0 },
        });
        await tx.$executeRaw`
          INSERT INTO "InventoryLedger" (
            "locationId", "variantId", "entryType", "quantityDelta", "committedDelta",
            "onHandAfter", "committedAfter", "safetyStockAfter", "weightedAvgCostAfterCents",
            "operationKey", "operationHash", "operationSequence", "metadata"
          ) VALUES (
            ${current.locationId}::uuid, ${current.variantId}::uuid, 'ADJUSTMENT',
            ${nextDelta}, 0, ${nextOnHand}, ${current.committed}, 0,
            ${current.weightedAvgCostCents},
            ${`e2e-retire:${randomUUID()}`},
            ${Uint8Array.from(randomBytes(32))}, 0,
            '{"source":"e2e-retire-temp-location"}'::jsonb
          )
        `;
      });
    }
  }
  await db.stockLocation.updateMany({
    where: { id: locationId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
}

/**
 * Atomically revokes channel credentials and disconnects their bound ChannelAccount rows
 * inside a single transaction so deferred `IntegrationCredential_channel_binding` and
 * immediate `ChannelAccount` triggers both stay satisfied.
 */
export async function disconnectChannelAccounts(
  db: PrismaClient,
  accountIds: readonly string[],
  extraCredentialIds: readonly string[] = [],
): Promise<void> {
  const uniqueAccountIds = [...new Set(accountIds.filter(Boolean))];
  const uniqueCredentialIds = new Set(extraCredentialIds.filter(Boolean));
  if (uniqueAccountIds.length === 0 && uniqueCredentialIds.size === 0) return;

  const now = new Date();
  await db.$transaction(async (tx) => {
    if (uniqueAccountIds.length > 0) {
      const accounts = await tx.channelAccount.findMany({
        where: { id: { in: uniqueAccountIds } },
        select: { credentialId: true },
      });
      for (const account of accounts) uniqueCredentialIds.add(account.credentialId);
      await tx.channelSyncJob.updateMany({
        where: {
          listing: { accountId: { in: uniqueAccountIds } },
          status: { in: ["PENDING", "RETRY_SCHEDULED"] },
        },
        data: { status: "SUPERSEDED", completedAt: now, failureCode: "SUPERSEDED" },
      });
    }
    if (uniqueCredentialIds.size > 0) {
      await tx.integrationCredential.updateMany({
        where: { id: { in: [...uniqueCredentialIds] }, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    if (uniqueAccountIds.length > 0) {
      await tx.channelAccount.updateMany({
        where: { id: { in: uniqueAccountIds }, status: { not: "DISCONNECTED" } },
        data: {
          status: "DISCONNECTED",
          tokenExpiresAt: null,
          disconnectedAt: now,
          refreshClaimId: null,
          refreshClaimedAt: null,
          refreshClaimExpiresAt: null,
        },
      });
    }
  });
}
