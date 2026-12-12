import { randomUUID } from "node:crypto";

import {
  AdminActorAuthorizationError,
  assertAdminActorInTransaction,
  Prisma,
  type Order,
  type OrderFulfillment,
  type Shipment,
  type ShipmentPackage,
} from "@mundonettech/db";

import {
  assertIntegrationKey,
  assertIntegrationUuid,
  databaseTimestamp,
  hash32,
} from "./integration-utils.js";
import {
  ShippingAuthorizationError,
  ShippingConflictError,
  ShippingNotFoundError,
  ShippingValidationError,
  type ShippingAuditContext,
} from "./shipping-types.js";

export type ShippingTransaction = Prisma.TransactionClient;

export function shippingWorkerId(value: string): string {
  return assertIntegrationKey(value, "workerId");
}

function shippingAudit(audit: ShippingAuditContext): {
  actorAdminUserId: string;
  ipHash: Uint8Array<ArrayBuffer>;
  userAgentHash: Uint8Array<ArrayBuffer> | null;
  requestId: string | null;
} {
  assertIntegrationUuid(audit.actorAdminUserId, "actorAdminUserId");
  if (audit.requestId !== undefined) assertIntegrationUuid(audit.requestId, "requestId");
  return {
    actorAdminUserId: audit.actorAdminUserId,
    ipHash: hash32(audit.ipHash, "ipHash"),
    userAgentHash: audit.userAgentHash ? hash32(audit.userAgentHash, "userAgentHash") : null,
    requestId: audit.requestId ?? randomUUID(),
  };
}

export async function assertFulfillmentActor(
  tx: ShippingTransaction,
  actorAdminUserId: string,
): Promise<{ id: string; authUserId: string; email: string; role: string }> {
  assertIntegrationUuid(actorAdminUserId, "actorAdminUserId");
  try {
    return await assertAdminActorInTransaction(tx, actorAdminUserId, "fulfillment:write");
  } catch (error) {
    if (error instanceof AdminActorAuthorizationError) throw new ShippingAuthorizationError();
    throw error;
  }
}

export async function writeShippingAudit(
  tx: ShippingTransaction,
  options: {
    action: string;
    targetType: string;
    targetId: string;
    audit: ShippingAuditContext;
    metadata?: Prisma.InputJsonObject;
    selfDealing?: boolean;
  },
): Promise<void> {
  const audit = shippingAudit(options.audit);
  await tx.adminActionLog.create({
    data: {
      actorAdminUserId: audit.actorAdminUserId,
      ...(options.selfDealing ? { selfDealing: true } : {}),
      action: options.action,
      targetType: options.targetType,
      targetId: options.targetId,
      requestId: audit.requestId,
      ipHash: audit.ipHash,
      userAgentHash: audit.userAgentHash,
      metadata: options.metadata ?? {},
    },
  });
}

export async function writeShippingOutbox(
  tx: ShippingTransaction,
  options: {
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    deduplicationKey: string;
    payload: Prisma.InputJsonObject;
  },
): Promise<void> {
  const serialized = JSON.stringify(options.payload);
  if (/"?(?:email|recipientName|phone|address|documentNumber|driverName)"?/i.test(serialized)) {
    throw new ShippingValidationError(
      "Shipping outbox payloads cannot contain personal data fields.",
    );
  }
  await tx.domainOutbox.upsert({
    where: { deduplicationKey: options.deduplicationKey },
    create: options,
    update: {},
  });
}

async function lockShipment(tx: ShippingTransaction, shipmentId: string): Promise<Shipment> {
  const rows = await tx.$queryRaw<
    Shipment[]
  >`SELECT * FROM "Shipment" WHERE "id" = ${shipmentId}::uuid FOR UPDATE`;
  const shipment = rows[0];
  if (!shipment) throw new ShippingNotFoundError("Shipment not found.");
  return shipment;
}

async function lockFulfillment(
  tx: ShippingTransaction,
  shipmentId: string,
): Promise<OrderFulfillment> {
  const rows = await tx.$queryRaw<
    OrderFulfillment[]
  >`SELECT * FROM "OrderFulfillment" WHERE "shipmentId" = ${shipmentId}::uuid FOR UPDATE`;
  const fulfillment = rows[0];
  if (!fulfillment) throw new ShippingNotFoundError("Order fulfillment not found.");
  return fulfillment;
}

async function lockPackage(tx: ShippingTransaction, packageId: string): Promise<ShipmentPackage> {
  const rows = await tx.$queryRaw<
    ShipmentPackage[]
  >`SELECT * FROM "ShipmentPackage" WHERE "id" = ${packageId}::uuid FOR UPDATE`;
  const record = rows[0];
  if (!record) throw new ShippingNotFoundError("Shipment package not found.");
  return record;
}

export async function lockOrder(tx: ShippingTransaction, orderId: string): Promise<Order> {
  const rows = await tx.$queryRaw<
    Order[]
  >`SELECT * FROM "Order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
  const order = rows[0];
  if (!order) throw new ShippingNotFoundError("Order not found.");
  return order;
}

export async function assertPaidOrder(
  db: Prisma.TransactionClient | import("@mundonettech/db").PrismaClient,
  order: Order,
  options: { requireFullCodCoverage?: boolean } = {},
): Promise<void> {
  if (!["CONFIRMED", "COMPLETED"].includes(order.orderStatus))
    throw new ShippingConflictError("Only confirmed orders can enter fulfillment.");
  if (["PAID", "PARTIALLY_REFUNDED"].includes(order.paymentStatus)) return;
  if (["UNPAID", "PARTIALLY_PAID"].includes(order.paymentStatus)) {
    const now = await databaseTimestamp(db);
    const [startedFulfillment, startedShipment, attempts] = await Promise.all([
      db.orderFulfillment.findFirst({
        where: { orderId: order.id, status: { notIn: ["PENDING", "CANCELLED"] } },
        select: { id: true },
      }),
      db.shipment.findFirst({
        where: { orderId: order.id, status: { notIn: ["PENDING", "CANCELLED"] } },
        select: { id: true },
      }),
      db.paymentAttempt.findMany({
        where: { orderId: order.id },
        select: {
          provider: true,
          status: true,
          amountCents: true,
          expiresAt: true,
          transactions: {
            where: { status: "SUCCEEDED" },
            select: { kind: true, amountCents: true },
          },
        },
      }),
    ]);
    const alreadySealed = Boolean(startedFulfillment || startedShipment);
    let capturedNetCents = 0n;
    let openCodCents = 0n;
    for (const attempt of attempts) {
      for (const txItem of attempt.transactions) {
        if (txItem.kind === "CAPTURE") capturedNetCents += txItem.amountCents;
        else if (txItem.kind === "VOID" || txItem.kind === "REFUND") {
          capturedNetCents -= txItem.amountCents;
        }
      }
      if (
        attempt.provider === "COD" &&
        ["PENDING", "PROCESSING"].includes(attempt.status) &&
        (alreadySealed || attempt.expiresAt === null || attempt.expiresAt.getTime() > now.getTime())
      ) {
        openCodCents += attempt.amountCents;
      }
    }
    const requireFullCodCoverage = options.requireFullCodCoverage !== false;
    const codCoversOrder = requireFullCodCoverage
      ? capturedNetCents + openCodCents === order.totalCents
      : capturedNetCents + openCodCents === order.totalCents;
    if (capturedNetCents >= 0n && openCodCents > 0n && codCoversOrder) {
      if (order.codRiskStatus === "PENDING_REVIEW") {
        throw new ShippingConflictError(
          "Cash-on-delivery order requires risk review before fulfillment.",
          "COD_RISK_REVIEW_REQUIRED",
        );
      }
      if (order.codRiskStatus !== "APPROVED") {
        throw new ShippingConflictError(
          "Cash-on-delivery order does not have an approved risk assessment.",
          "COD_RISK_REJECTED",
        );
      }
      return;
    }
  }
  throw new ShippingConflictError(
    "Only paid orders or open cash-on-delivery orders can enter fulfillment.",
  );
}

export async function lockShippingHierarchy(
  tx: ShippingTransaction,
  options: {
    orderId: string;
    shipmentId: string;
    packageId?: string;
    requireFullCodCoverage?: boolean;
  },
): Promise<{
  order: Order;
  fulfillment: OrderFulfillment;
  shipment: Shipment;
  record: ShipmentPackage | null;
}> {
  const order = await lockOrder(tx, options.orderId);
  await assertPaidOrder(tx, order, {
    ...(options.requireFullCodCoverage !== undefined
      ? { requireFullCodCoverage: options.requireFullCodCoverage }
      : {}),
  });
  const fulfillment = await lockFulfillment(tx, options.shipmentId);
  if (fulfillment.orderId !== order.id || fulfillment.shipmentId !== options.shipmentId) {
    throw new ShippingConflictError("Order fulfillment hierarchy changed concurrently.");
  }
  const shipment = await lockShipment(tx, options.shipmentId);
  if (shipment.orderId !== order.id) {
    throw new ShippingConflictError("Shipment hierarchy changed concurrently.");
  }
  const record = options.packageId ? await lockPackage(tx, options.packageId) : null;
  if (record && record.shipmentId !== shipment.id) {
    throw new ShippingConflictError("Shipment package hierarchy changed concurrently.");
  }
  return { order, fulfillment, shipment, record };
}

export async function lockShipmentPackages(
  tx: ShippingTransaction,
  shipmentId: string,
): Promise<ShipmentPackage[]> {
  return tx.$queryRaw<ShipmentPackage[]>`
    SELECT * FROM "ShipmentPackage"
    WHERE "shipmentId" = ${shipmentId}::uuid
    ORDER BY "packageNumber", "id"
    FOR UPDATE
  `;
}

export function positiveInteger(value: number, field: string, maximum = 1_000_000_000): number {
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new ShippingValidationError(
      `${field} must be a positive integer within resource limits.`,
    );
  }
  return value;
}
