import { randomUUID } from "node:crypto";

import { hasAdminPermission, isAdminRole, OWN_CARRIER_CODE } from "@mundonettech/core";
import {
  compareStrings,
  fulfillStock,
  inInventoryTransaction,
  IntegrationEnvironment,
  isAdminSelfDealingCustomer,
  ShippingProviderCode,
  type OrderFulfillmentStatus,
  type PrismaClient,
  type ShipmentPackageStatus,
} from "@mundonettech/db";

import {
  aveonlineCredentialBindingFingerprint,
  AveonlineShippingProvider,
  createAveonlineHttpBudget,
  flexTrackingCode,
  parseAveonlineCredentials,
  type AveonlineHttpBudget,
} from "./shipping-providers.js";
import {
  assertIntegrationUuid,
  databaseTimestamp,
  integrationDigest,
  integrationText,
} from "./integration-utils.js";
import {
  assertFulfillmentActor,
  assertPaidOrder,
  lockOrder,
  lockShipmentPackages,
  lockShippingHierarchy,
  positiveInteger,
  shippingWorkerId,
  writeShippingAudit,
  writeShippingOutbox,
  type ShippingTransaction,
} from "./shipping-shared.js";
import {
  ShippingAuthorizationError,
  ShippingConflictError,
  ShippingNotFoundError,
  ShippingProviderError,
  ShippingValidationError,
  type AveonlineCarrierSummary,
  type AveonlineQuoteLocation,
  type AveonlineQuoteResult,
  type ShippingAuditContext,
  type ShippingLabelRequest,
  type ShippingLabelResult,
  type ShippingPackageInput,
  type ShippingProvider,
  type ShippingQuoteItem,
  type ShippingServiceOptions,
} from "./shipping-types.js";

export interface PackShipmentResult {
  readonly fulfillmentId: string;
  readonly status: OrderFulfillmentStatus;
  readonly packageIds: readonly string[];
}

export interface LabelProcessResult {
  readonly packageId: string;
  readonly status: ShipmentPackageStatus;
  readonly trackingCode: string | null;
  readonly replayed: boolean;
}

export interface AveonlineQuoteSession {
  readonly configured: boolean;
  readonly credentialId: string | null;
  readonly credentialVersion: number | null;
  readonly originLocationId: string | null;
  readonly originMunicipalityCode: string | null;
  readonly httpBudgetLimit: number;
  httpRequestsUsed(): number;
  remainingHttpRequests(): number;
  assertUnchanged(): Promise<void>;
}

interface InternalAveonlineQuoteSession extends AveonlineQuoteSession {
  readonly _originLocation: {
    readonly id: string;
    readonly municipalityCode: string;
    readonly municipalityName: string;
    readonly departmentName: string;
  } | null;
  readonly _provider: AveonlineShippingProvider | null;
  readonly _httpBudget: AveonlineHttpBudget;
  readonly _credentialFingerprint: string | null;
}

interface ShippingRequestFence {
  readonly claimedBy: string;
  readonly requestStartedAt: Date | null;
  readonly requestHash: Uint8Array;
}

function matchesRequestFence(
  record: {
    readonly claimedBy: string | null;
    readonly requestStartedAt: Date | null;
    readonly requestHash: Uint8Array;
  },
  fence: ShippingRequestFence,
): boolean {
  return (
    record.claimedBy === fence.claimedBy &&
    (record.requestStartedAt?.getTime() ?? null) === (fence.requestStartedAt?.getTime() ?? null) &&
    Buffer.from(record.requestHash).equals(fence.requestHash)
  );
}

function roundDiv(value: bigint, divisor: bigint): bigint {
  if (divisor <= 0n) throw new ShippingValidationError("Declared value divisor must be positive.");
  return (value + divisor / 2n) / divisor;
}

export class ShippingService {
  constructor(
    private readonly db: import("@mundonettech/db").PrismaClient,
    private readonly options: ShippingServiceOptions,
  ) {}

  private provider(
    credentials: import("./shipping-types.js").AveonlineCredentials,
  ): ShippingProvider {
    const allowRealBilling =
      this.options.environment === IntegrationEnvironment.PRD &&
      process.env.AVEONLINE_GENERATE_REAL === "true";
    return (
      this.options.providerFactory?.(credentials) ??
      new AveonlineShippingProvider(credentials, {
        allowLoopback: this.options.environment === IntegrationEnvironment.LOCAL,
        allowRealBilling,
        ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
      })
    );
  }

  private async assertHumanActor(
    db: PrismaClient | ShippingTransaction,
    audit: ShippingAuditContext | undefined,
    lock = false,
  ): Promise<{ id: string; authUserId: string; email: string; role: string } | null> {
    if (!audit) return null;
    assertIntegrationUuid(audit.actorAdminUserId, "actorAdminUserId");
    if (lock) {
      return assertFulfillmentActor(db as ShippingTransaction, audit.actorAdminUserId);
    }
    const actor = await db.adminUser.findFirst({
      where: { id: audit.actorAdminUserId, status: "ACTIVE", deletedAt: null },
      select: { id: true, authUserId: true, email: true, role: true },
    });
    if (
      !actor ||
      !isAdminRole(actor.role) ||
      !hasAdminPermission(actor.role, "fulfillment:write")
    ) {
      throw new ShippingAuthorizationError();
    }
    return actor;
  }

  private async fulfillCodStockIfNeeded(
    tx: ShippingTransaction,
    order: import("@mundonettech/db").Order,
  ): Promise<void> {
    if (["PAID", "PARTIALLY_REFUNDED"].includes(order.paymentStatus)) return;
    if (!order.reservationKey) {
      throw new ShippingConflictError(
        "A cash-on-delivery order requires its inventory reservation key before picking.",
      );
    }
    const items = await tx.orderItem.findMany({
      where: { orderId: order.id },
      include: { reservations: true },
    });
    const movementMap = new Map<
      string,
      { variantId: string; locationId: string; quantity: number }
    >();
    for (const item of items) {
      for (const reservation of item.reservations) {
        const key = `${item.variantId}:${reservation.locationId}`;
        const existing = movementMap.get(key);
        movementMap.set(key, {
          variantId: item.variantId,
          locationId: reservation.locationId,
          quantity: (existing?.quantity ?? 0) + reservation.quantity,
        });
      }
    }
    const movements = [...movementMap.values()].sort(
      (left, right) =>
        compareStrings(left.variantId, right.variantId) ||
        compareStrings(left.locationId, right.locationId),
    );
    if (movements.length === 0) {
      throw new ShippingConflictError(
        "A cash-on-delivery order requires stock reservations before picking.",
      );
    }
    await fulfillStock(tx, {
      operationKey: `order-fulfillment:${order.id}`,
      reservationKey: order.reservationKey,
      orderId: order.id,
      items: movements,
    });
  }

  async ensureFulfillments(
    orderId: string,
    credentialId?: string,
    audit?: ShippingAuditContext,
  ): Promise<readonly string[]> {
    assertIntegrationUuid(orderId, "orderId");
    if (credentialId !== undefined) assertIntegrationUuid(credentialId, "credentialId");
    await this.assertHumanActor(this.db, audit);
    const order = await this.db.order.findUnique({
      where: { id: orderId },
      include: { shipments: { include: { fulfillment: { select: { id: true } } } } },
    });
    if (!order) throw new ShippingNotFoundError("Order not found.");
    await assertPaidOrder(this.db, order);
    const needsNewFulfillment = order.shipments.some(
      (shipment) => shipment.status !== "CANCELLED" && shipment.fulfillment === null,
    );
    if (needsNewFulfillment && order.fulfillmentMethod === null) {
      throw new ShippingConflictError(
        "Legacy orders without a fulfillment method cannot enter automated fulfillment.",
      );
    }
    let aveonlineCredentialId: string | null = null;
    const isOwnCarrierOrder =
      order.fulfillmentMethod === "HOME_DELIVERY" && order.shippingCarrierCode === OWN_CARRIER_CODE;
    if (order.shippingOriginLocationId) {
      const divergent = order.shipments.some(
        (shipment) =>
          shipment.status !== "CANCELLED" &&
          shipment.originLocationId !== order.shippingOriginLocationId,
      );
      if (divergent) {
        throw new ShippingConflictError(
          "Shipment origin warehouse does not match the sealed shipping quote origin.",
        );
      }
    }
    if (needsNewFulfillment && order.fulfillmentMethod === "HOME_DELIVERY" && !isOwnCarrierOrder) {
      if (order.shippingCredentialId) {
        if (credentialId !== undefined && credentialId !== order.shippingCredentialId) {
          throw new ShippingConflictError(
            "Fulfillment credential does not match the sealed Aveonline quote credential.",
          );
        }
        aveonlineCredentialId = order.shippingCredentialId;
      } else {
        const credentials = await this.options.vault.list({ includeRevoked: false, limit: 100 });
        const active = credentials.items.filter(
          (item) => item.provider === "aveonline" && !item.revokedAt,
        );
        const selected = credentialId
          ? active.find((item) => item.id === credentialId)
          : active.length === 1
            ? active[0]
            : null;
        if (!selected || (credentials.items.length === 100 && credentialId === undefined)) {
          throw new ShippingConflictError(
            "An explicit active Aveonline credential is required before fulfillment.",
          );
        }
        aveonlineCredentialId = selected.id;
      }
    }
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await this.assertHumanActor(tx, audit, true);
      const locked = await lockOrder(tx, orderId);
      await assertPaidOrder(tx, locked);
      const shipments = await tx.shipment.findMany({
        where: { orderId },
        include: {
          originLocation: { select: { id: true, municipalityCode: true } },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      if (shipments.length === 0)
        throw new ShippingConflictError("The order has no shipments to fulfill.");
      const selfDealing = actor
        ? await isAdminSelfDealingCustomer(tx, actor, {
            customerId: locked.customerId,
            email: locked.emailSnapshot,
          })
        : false;
      const ids: string[] = [];
      let credentialVerified = false;
      for (const shipment of shipments) {
        const existing = await tx.orderFulfillment.findUnique({
          where: { shipmentId: shipment.id },
        });
        if (existing) {
          ids.push(existing.id);
          continue;
        }
        if (shipment.status === "CANCELLED") continue;
        if (
          locked.shippingOriginLocationId &&
          shipment.originLocationId !== locked.shippingOriginLocationId
        ) {
          throw new ShippingConflictError(
            "Shipment origin warehouse does not match the sealed shipping quote origin.",
          );
        }
        if (
          locked.shippingOriginMunicipalityCode &&
          shipment.originLocation.municipalityCode !== locked.shippingOriginMunicipalityCode
        ) {
          throw new ShippingConflictError(
            "Shipment origin warehouse municipality changed since the shipping quote was sealed.",
          );
        }
        if (locked.fulfillmentMethod === null) {
          throw new ShippingConflictError(
            "Legacy orders without a fulfillment method cannot enter automated fulfillment.",
          );
        }
        const provider =
          locked.fulfillmentMethod === "CLICK_COLLECT"
            ? ShippingProviderCode.PICKUP
            : locked.fulfillmentMethod === "LOCAL_DELIVERY" ||
                locked.shippingCarrierCode === OWN_CARRIER_CODE
              ? ShippingProviderCode.FLEX
              : ShippingProviderCode.AVEONLINE;
        if (provider === ShippingProviderCode.AVEONLINE && !credentialVerified) {
          if (!aveonlineCredentialId) {
            throw new ShippingConflictError(
              "An explicit active Aveonline credential is required before fulfillment.",
            );
          }
          const lockedCredential = await tx.$queryRaw<Array<{ id: string; secretVersion: number }>>`
            SELECT "id", "secretVersion" FROM "IntegrationCredential"
            WHERE "id" = ${aveonlineCredentialId}::uuid
              AND "provider" = 'aveonline'
              AND "environment" = ${this.options.environment}::"IntegrationEnvironment"
              AND "revokedAt" IS NULL
            FOR SHARE
          `;
          if (!lockedCredential[0]) {
            throw new ShippingConflictError(
              "The selected Aveonline credential is no longer active.",
            );
          }
          if (
            locked.shippingCredentialVersion !== null &&
            lockedCredential[0].secretVersion !== locked.shippingCredentialVersion
          ) {
            throw new ShippingConflictError(
              "The sealed Aveonline credential was rotated after checkout; re-validate before fulfillment.",
            );
          }
          credentialVerified = true;
        }
        if (
          provider === ShippingProviderCode.FLEX &&
          !shipment.localDeliveryZoneId &&
          locked.shippingCarrierCode !== OWN_CARRIER_CODE
        ) {
          throw new ShippingConflictError(
            "Local delivery shipment is missing its sealed zone.",
            "ZONE_UNAVAILABLE",
          );
        }
        const fulfillment = await tx.orderFulfillment.create({
          data: {
            orderId,
            shipmentId: shipment.id,
            provider,
            credentialId:
              provider === ShippingProviderCode.AVEONLINE ? aveonlineCredentialId : null,
            environment:
              provider === ShippingProviderCode.AVEONLINE ? this.options.environment : null,
          },
        });
        await tx.shipmentEvent.create({
          data: {
            shipmentId: shipment.id,
            type: "FULFILLMENT_CREATED",
            eventKey: `fulfillment-created:${fulfillment.id}`,
            metadata: { fulfillmentId: fulfillment.id, provider },
          },
        });
        await writeShippingOutbox(tx, {
          eventType: "shipping.fulfillment.created.v1",
          aggregateType: "OrderFulfillment",
          aggregateId: fulfillment.id,
          deduplicationKey: `fulfillment:${fulfillment.id}:created:v1`,
          payload: { orderId, shipmentId: shipment.id, fulfillmentId: fulfillment.id },
        });
        if (audit) {
          await writeShippingAudit(tx, {
            action: "ORDER_FULFILLMENT_CREATED",
            targetType: "OrderFulfillment",
            targetId: fulfillment.id,
            audit,
            selfDealing,
            metadata: { orderId, shipmentId: shipment.id, provider },
          });
        }
        ids.push(fulfillment.id);
      }
      return ids;
    });
  }

  async startPicking(shipmentId: string, audit: ShippingAuditContext): Promise<string> {
    assertIntegrationUuid(shipmentId, "shipmentId");
    await this.assertHumanActor(this.db, audit);
    const shipment = await this.db.shipment.findUnique({
      where: { id: shipmentId },
      select: { orderId: true },
    });
    if (!shipment) throw new ShippingNotFoundError("Shipment not found.");
    await this.ensureFulfillments(shipment.orderId, undefined, audit);
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertFulfillmentActor(tx, audit.actorAdminUserId);
      const { order, fulfillment } = await lockShippingHierarchy(tx, {
        orderId: shipment.orderId,
        shipmentId,
      });
      if (fulfillment.status !== "PENDING") {
        if (["PICKING", "PACKED", "LABELLED", "SHIPPED", "DELIVERED"].includes(fulfillment.status))
          return fulfillment.id;
        throw new ShippingConflictError("Fulfillment cannot start picking in its current state.");
      }
      await this.fulfillCodStockIfNeeded(tx, order);
      await tx.orderFulfillment.update({
        where: { id: fulfillment.id },
        data: { status: "PICKING", version: { increment: 1 } },
      });
      await tx.shipmentEvent.create({
        data: {
          shipmentId,
          actorAdminUserId: audit.actorAdminUserId,
          type: "PICKING_STARTED",
          eventKey: `picking:${fulfillment.id}`,
        },
      });
      const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
        customerId: order.customerId,
        email: order.emailSnapshot,
      });
      await writeShippingAudit(tx, {
        action: "FULFILLMENT_PICKING_STARTED",
        targetType: "OrderFulfillment",
        targetId: fulfillment.id,
        audit,
        selfDealing,
        metadata: { orderId: fulfillment.orderId, shipmentId },
      });
      return fulfillment.id;
    });
  }

  async pack(
    shipmentId: string,
    packages: readonly ShippingPackageInput[],
    audit: ShippingAuditContext,
  ): Promise<PackShipmentResult> {
    assertIntegrationUuid(shipmentId, "shipmentId");
    if (!Array.isArray(packages) || packages.length < 1 || packages.length > 1000) {
      throw new ShippingValidationError(
        "At least one and at most 1000 physical packages are required.",
      );
    }
    if (packages.reduce((sum, record) => sum + record.items.length, 0) > 10_000) {
      throw new ShippingValidationError("Package content lines exceed the request resource limit.");
    }
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipment.findUnique({
      where: { id: shipmentId },
      select: { orderId: true },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment not found.");
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertFulfillmentActor(tx, audit.actorAdminUserId);
      const { order, fulfillment, shipment } = await lockShippingHierarchy(tx, {
        orderId: identity.orderId,
        shipmentId,
      });
      if (fulfillment.status !== "PICKING")
        throw new ShippingConflictError("Only an active picking fulfillment can be packed.");
      if (shipment.status !== "PENDING")
        throw new ShippingConflictError("Only a pending shipment can be packed.");
      const existingPackages = await tx.shipmentPackage.count({ where: { shipmentId } });
      if (existingPackages !== 0)
        throw new ShippingConflictError(
          "Shipment packages already exist and cannot be replaced implicitly.",
          "IDEMPOTENCY_CONFLICT",
        );
      const allItems = await tx.shipmentItem.findMany({
        where: { shipment: { orderId: fulfillment.orderId, status: { not: "CANCELLED" } } },
        include: { orderItem: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const items = allItems.filter((item) => item.shipmentId === shipmentId);
      if (items.length === 0) throw new ShippingConflictError("Shipment has no items to pack.");
      const cumulative = new Map<string, { quantity: number; value: bigint }>();
      const declaredByShipmentItem = new Map<string, bigint>();
      for (const item of allItems) {
        const previous = cumulative.get(item.orderItemId) ?? { quantity: 0, value: 0n };
        const quantity = previous.quantity + item.quantity;
        const total = item.orderItem.lineTotalCents + item.orderItem.taxCents;
        const allocated =
          item.declaredValueCents ??
          roundDiv(total * BigInt(quantity), BigInt(item.orderItem.quantity)) - previous.value;
        declaredByShipmentItem.set(item.id, allocated);
        cumulative.set(item.orderItemId, { quantity, value: previous.value + allocated });
      }
      const expectedQuantities = new Map(items.map((item) => [item.id, item.quantity]));
      const seen = new Map<string, number>();
      for (const record of packages) {
        positiveInteger(record.weightGrams, "weightGrams", 10_000_000);
        positiveInteger(record.lengthMillimeters, "lengthMillimeters", 100_000);
        positiveInteger(record.widthMillimeters, "widthMillimeters", 100_000);
        positiveInteger(record.heightMillimeters, "heightMillimeters", 100_000);
        if (!Array.isArray(record.items) || record.items.length === 0)
          throw new ShippingValidationError("Every package must contain at least one item.");
        const unique = new Set<string>();
        for (const content of record.items) {
          assertIntegrationUuid(content.shipmentItemId, "shipmentItemId");
          positiveInteger(content.quantity, "quantity");
          if (!expectedQuantities.has(content.shipmentItemId))
            throw new ShippingValidationError("Package content does not belong to this shipment.");
          if (unique.has(content.shipmentItemId))
            throw new ShippingValidationError("A shipment item can appear only once per package.");
          unique.add(content.shipmentItemId);
          seen.set(
            content.shipmentItemId,
            (seen.get(content.shipmentItemId) ?? 0) + content.quantity,
          );
        }
      }
      for (const [itemId, quantity] of expectedQuantities) {
        if (seen.get(itemId) !== quantity)
          throw new ShippingConflictError(
            "Packed quantities must exactly cover every shipment item.",
            "PACKAGE_INCOMPLETE",
          );
      }
      const packageIds: string[] = [];
      const packedSoFar = new Map<string, number>();
      let sealedCredentialVersion: number | null = null;
      if (fulfillment.provider === ShippingProviderCode.AVEONLINE && fulfillment.credentialId) {
        const lockedCredential = await tx.$queryRaw<Array<{ id: string; secretVersion: number }>>`
          SELECT "id", "secretVersion" FROM "IntegrationCredential"
          WHERE "id" = ${fulfillment.credentialId}::uuid
            AND "provider" = 'aveonline'
            AND "environment" = ${this.options.environment}::"IntegrationEnvironment"
            AND "revokedAt" IS NULL
          FOR SHARE
        `;
        const activeCredential = lockedCredential[0];
        if (!activeCredential) {
          throw new ShippingConflictError("The selected Aveonline credential is no longer active.");
        }
        if (
          order.shippingCredentialVersion !== null &&
          activeCredential.secretVersion !== order.shippingCredentialVersion
        ) {
          throw new ShippingConflictError(
            "The sealed Aveonline credential was rotated after checkout.",
          );
        }
        sealedCredentialVersion = activeCredential.secretVersion;
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      for (const [index, record] of packages.entries()) {
        const packageNumber = index + 1;
        const requestKey = `shipment:${shipmentId}:package:${packageNumber}:v1`;
        const contents: Array<{
          shipmentItemId: string;
          quantity: number;
          declaredValueCents: bigint;
        }> = record.items.map((content: ShippingPackageInput["items"][number]) => {
          const parentValue = declaredByShipmentItem.get(content.shipmentItemId)!;
          const parentQuantity = expectedQuantities.get(content.shipmentItemId)!;
          const priorInPackages = packedSoFar.get(content.shipmentItemId) ?? 0;
          const cumulativeQuantity = priorInPackages + content.quantity;
          const before = roundDiv(parentValue * BigInt(priorInPackages), BigInt(parentQuantity));
          const after = roundDiv(parentValue * BigInt(cumulativeQuantity), BigInt(parentQuantity));
          packedSoFar.set(content.shipmentItemId, cumulativeQuantity);
          return { ...content, declaredValueCents: after - before };
        });
        const declaredValueCents = contents.reduce(
          (sum, content) => sum + content.declaredValueCents,
          0n,
        );
        const requestHash = integrationDigest({
          requestKey,
          orderId: fulfillment.orderId,
          record,
          contents,
        });
        const local = fulfillment.provider !== ShippingProviderCode.AVEONLINE;
        const trackingCode = local ? flexTrackingCode(requestKey) : null;
        const created = await tx.shipmentPackage.create({
          data: {
            shipmentId,
            packageNumber,
            status: local ? "LABELLED" : "SEALED",
            weightGrams: record.weightGrams,
            lengthMillimeters: record.lengthMillimeters,
            widthMillimeters: record.widthMillimeters,
            heightMillimeters: record.heightMillimeters,
            declaredValueCents,
            requestKey,
            requestHash,
            credentialId: fulfillment.credentialId,
            credentialVersion: sealedCredentialVersion,
            providerReference: local ? requestKey : null,
            trackingCode,
            labelledAt: local ? now : null,
            items: {
              create: contents.map((content) => ({
                shipmentItemId: content.shipmentItemId,
                quantity: content.quantity,
                declaredValueCents: content.declaredValueCents,
              })),
            },
          },
        });
        packageIds.push(created.id);
        await tx.shipmentEvent.create({
          data: {
            shipmentId,
            packageId: created.id,
            actorAdminUserId: audit.actorAdminUserId,
            type: "PACKAGE_SEALED",
            eventKey: `package-sealed:${created.id}`,
            metadata: {
              packageNumber,
              declaredValueCents: declaredValueCents.toString(),
              weightGrams: record.weightGrams,
            },
          },
        });
        if (!local) {
          await writeShippingOutbox(tx, {
            eventType: "shipping.label.requested.v1",
            aggregateType: "ShipmentPackage",
            aggregateId: created.id,
            deduplicationKey: `shipment-package:${created.id}:label-requested:v1`,
            payload: { orderId: fulfillment.orderId, shipmentId, packageId: created.id },
          });
        }
      }
      await tx.orderFulfillment.update({
        where: { id: fulfillment.id },
        data: { status: "PACKED", version: { increment: 1 } },
      });
      let status: OrderFulfillmentStatus = "PACKED";
      if (fulfillment.provider !== ShippingProviderCode.AVEONLINE) {
        await tx.orderFulfillment.update({
          where: { id: fulfillment.id },
          data: { status: "LABELLED", version: { increment: 1 } },
        });
        status = "LABELLED";
      }
      const firstTracking =
        fulfillment.provider !== ShippingProviderCode.AVEONLINE
          ? flexTrackingCode(`shipment:${shipmentId}:package:1:v1`)
          : null;
      await tx.shipment.update({
        where: { id: shipmentId },
        data: {
          status: "READY",
          readyAt: now,
          trackingCode: firstTracking,
          carrier: firstTracking ? fulfillment.provider : null,
        },
      });
      const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
        customerId: order.customerId,
        email: order.emailSnapshot,
      });
      await writeShippingAudit(tx, {
        action: "FULFILLMENT_PACKED",
        targetType: "OrderFulfillment",
        targetId: fulfillment.id,
        audit,
        selfDealing,
        metadata: { shipmentId, packageIds, packageCount: packageIds.length },
      });
      return { fulfillmentId: fulfillment.id, status, packageIds };
    });
  }

  private async credentials(credentialId: string) {
    const plaintext = await this.options.vault.reveal(credentialId);
    try {
      return parseAveonlineCredentials(plaintext, this.options.environment);
    } finally {
      plaintext.fill(0);
    }
  }

  private async cashOnDeliveryCents(
    packageId: string,
    orderId: string,
    attempts: readonly { amountCents: bigint }[],
  ): Promise<bigint> {
    const openCash = attempts.reduce((sum, attempt) => sum + attempt.amountCents, 0n);
    if (openCash === 0n) return 0n;
    const order = await this.db.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { totalCents: true },
    });
    if (openCash < 0n || order.totalCents <= 0n || openCash > order.totalCents) {
      throw new ShippingValidationError("Open cash on delivery exceeds the sealed order balance.");
    }
    if (openCash % 100n !== 0n) {
      throw new ShippingValidationError(
        "Aveonline cash-on-delivery balance must be an exact whole-peso amount.",
      );
    }
    const openCashPesos = openCash / 100n;
    const shipments = await this.db.shipment.findMany({
      where: { orderId, status: { not: "CANCELLED" } },
      include: {
        items: {
          include: { orderItem: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
        packages: { orderBy: [{ packageNumber: "asc" }, { id: "asc" }] },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const declarationProgress = new Map<string, { quantity: number; value: bigint }>();
    const shipmentTotals = new Map<string, bigint>();
    const shipmentCollections = new Map<string, bigint>();
    let expectedOrderTotal = 0n;
    let allocatedShipmentPesos = 0n;
    for (const shipment of shipments) {
      let merchandiseCents = 0n;
      for (const item of shipment.items) {
        const previous = declarationProgress.get(item.orderItemId) ?? { quantity: 0, value: 0n };
        const quantity = previous.quantity + item.quantity;
        const itemTotal = item.orderItem.lineTotalCents + item.orderItem.taxCents;
        const declared =
          item.declaredValueCents ??
          roundDiv(itemTotal * BigInt(quantity), BigInt(item.orderItem.quantity)) - previous.value;
        declarationProgress.set(item.orderItemId, {
          quantity,
          value: previous.value + declared,
        });
        merchandiseCents += declared;
      }
      const shipmentTotal = merchandiseCents + shipment.shippingCents;
      expectedOrderTotal += shipmentTotal;
      shipmentTotals.set(shipment.id, shipmentTotal);
      const cumulativePesos = roundDiv(openCashPesos * expectedOrderTotal, order.totalCents);
      shipmentCollections.set(shipment.id, (cumulativePesos - allocatedShipmentPesos) * 100n);
      allocatedShipmentPesos = cumulativePesos;
    }
    const allocatedShipmentCash = allocatedShipmentPesos * 100n;
    const current = shipments.find((shipment) =>
      shipment.packages.some((record) => record.id === packageId),
    );
    const currentTotal = current ? shipmentTotals.get(current.id) : undefined;
    const currentCash = current ? shipmentCollections.get(current.id) : undefined;
    if (
      !current ||
      currentTotal === undefined ||
      currentCash === undefined ||
      expectedOrderTotal !== order.totalCents ||
      allocatedShipmentCash !== openCash
    ) {
      throw new ShippingValidationError(
        "Sealed shipment values do not balance the cash-on-delivery order.",
      );
    }
    const packages = current.packages.filter((record) => record.status !== "CANCELLED");
    const packagedTotal = packages.reduce(
      (sum, record, index) =>
        sum + record.declaredValueCents + (index === 0 ? current.shippingCents : 0n),
      0n,
    );
    if (packagedTotal !== currentTotal) {
      throw new ShippingValidationError(
        "Package values do not cover the shipment cash-on-delivery balance.",
      );
    }
    const currentCashPesos = currentCash / 100n;
    let cumulativePackageBase = 0n;
    let allocatedPackagePesos = 0n;
    let packageCash: bigint | undefined;
    for (const [index, record] of packages.entries()) {
      cumulativePackageBase +=
        record.declaredValueCents + (index === 0 ? current.shippingCents : 0n);
      const cumulativePesos =
        currentTotal === 0n ? 0n : roundDiv(currentCashPesos * cumulativePackageBase, currentTotal);
      const allocated = (cumulativePesos - allocatedPackagePesos) * 100n;
      allocatedPackagePesos = cumulativePesos;
      if (record.id === packageId) packageCash = allocated;
    }
    const allocatedPackageCash = allocatedPackagePesos * 100n;
    if (packageCash === undefined || allocatedPackageCash !== currentCash) {
      throw new ShippingValidationError("Package cash-on-delivery allocation is incomplete.");
    }
    return packageCash;
  }

  private async labelRequest(packageId: string): Promise<{
    request: ShippingLabelRequest;
    provider: ShippingProvider;
    credentialVersion: number;
    credentialFingerprint: string;
    effectiveCarrierId: string;
  }> {
    const record = await this.db.shipmentPackage.findUnique({
      where: { id: packageId },
      include: {
        items: { include: { shipmentItem: { include: { orderItem: true } } } },
        credential: {
          select: {
            id: true,
            provider: true,
            environment: true,
            secretVersion: true,
            revokedAt: true,
          },
        },
        shipment: {
          include: {
            order: {
              include: {
                paymentAttempts: {
                  where: { provider: "COD", status: { in: ["PENDING", "PROCESSING"] } },
                },
              },
            },
            originLocation: { include: { municipality: { include: { department: true } } } },
          },
        },
      },
    });
    if (!record?.credentialId || !record.credential)
      throw new ShippingNotFoundError("Aveonline package or credential not found.");
    if (
      record.credential.provider !== "aveonline" ||
      record.credential.environment !== this.options.environment ||
      record.credential.revokedAt !== null
    ) {
      throw new ShippingConflictError("The sealed Aveonline credential is no longer active.");
    }
    const order = record.shipment.order;
    const origin = record.shipment.originLocation;
    if (order.shippingCredentialId && record.credentialId !== order.shippingCredentialId) {
      throw new ShippingConflictError(
        "Shipment package credential does not match the sealed Aveonline quote credential.",
      );
    }
    if (
      order.shippingCredentialVersion !== null &&
      record.credential.secretVersion !== order.shippingCredentialVersion
    ) {
      throw new ShippingConflictError(
        "Aveonline credential version changed since the shipping quote was sealed.",
      );
    }
    if (
      record.credentialVersion !== null &&
      record.credential.secretVersion !== record.credentialVersion
    ) {
      throw new ShippingConflictError(
        "Aveonline credential version changed since the shipment package was sealed.",
      );
    }
    if (
      order.shippingOriginLocationId &&
      record.shipment.originLocationId !== order.shippingOriginLocationId
    ) {
      throw new ShippingConflictError(
        "Shipment origin warehouse does not match the sealed shipping quote origin.",
      );
    }
    if (
      order.shippingOriginMunicipalityCode &&
      origin.municipalityCode !== order.shippingOriginMunicipalityCode
    ) {
      throw new ShippingConflictError(
        "Shipment origin warehouse municipality changed since the shipping quote was sealed.",
      );
    }
    if (
      !origin.addressLine1 ||
      !origin.departmentCode ||
      !origin.municipalityCode ||
      !origin.municipality ||
      !origin.phoneE164 ||
      !order.recipientNameSnapshot ||
      !order.emailSnapshot ||
      !order.phoneE164Snapshot ||
      !order.buyerDocumentNumberSnapshot ||
      !order.addressLine1Snapshot ||
      !order.departmentCode ||
      !order.departmentNameSnapshot ||
      !order.municipalityCode ||
      !order.municipalityNameSnapshot
    ) {
      throw new ShippingValidationError(
        "Order and origin snapshots are incomplete for carrier label generation.",
      );
    }
    const credentials = await this.credentials(record.credentialId);
    const credentialFingerprint = aveonlineCredentialBindingFingerprint(credentials);
    if (
      record.credentialFingerprint !== null &&
      record.credentialFingerprint !== credentialFingerprint
    ) {
      throw new ShippingConflictError(
        "Aveonline credential content changed since label submission started; reconciliation blocked.",
      );
    }
    const requestedCarrierId =
      record.shipment.requestedCarrierId &&
      record.shipment.requestedCarrierId !== OWN_CARRIER_CODE &&
      /^[A-Za-z0-9_-]{1,30}$/.test(record.shipment.requestedCarrierId)
        ? record.shipment.requestedCarrierId
        : undefined;
    const requestedCarrierName =
      (record.shipment.requestedCarrierName ?? order.shippingCarrierName)?.trim() || undefined;
    const request: ShippingLabelRequest = {
      packageId: record.id,
      requestKey: record.requestKey,
      orderNumber: order.orderNumber,
      ...(requestedCarrierId ? { carrierId: requestedCarrierId } : {}),
      ...(requestedCarrierName ? { carrierName: requestedCarrierName } : {}),
      origin: {
        name: credentials.originLegalName,
        documentNumber: credentials.companyDocument,
        email: credentials.originEmail,
        phoneE164: origin.phoneE164,
        addressLine1: origin.addressLine1,
        neighborhood: null,
        departmentCode: origin.departmentCode,
        departmentName: origin.municipality.department.name,
        municipalityCode: origin.municipalityCode,
        municipalityName: origin.municipality.name,
      },
      destination: {
        name: order.recipientNameSnapshot,
        documentNumber: order.buyerDocumentNumberSnapshot,
        email: order.emailSnapshot,
        phoneE164: order.phoneE164Snapshot,
        addressLine1: order.addressLine1Snapshot,
        neighborhood: order.neighborhoodSnapshot,
        departmentCode: order.departmentCode,
        departmentName: order.departmentNameSnapshot,
        municipalityCode: order.municipalityCode,
        municipalityName: order.municipalityNameSnapshot,
      },
      declaredValueCents: record.declaredValueCents,
      weightGrams: record.weightGrams,
      lengthMillimeters: record.lengthMillimeters,
      widthMillimeters: record.widthMillimeters,
      heightMillimeters: record.heightMillimeters,
      cashOnDeliveryCents: await this.cashOnDeliveryCents(
        record.id,
        order.id,
        order.paymentAttempts,
      ),
      contents: record.items.map((item) => ({
        sku: item.shipmentItem.orderItem.skuSnapshot,
        title: item.shipmentItem.orderItem.titleSnapshot,
        quantity: item.quantity,
        declaredValueCents: item.declaredValueCents,
      })),
    };
    return {
      request,
      provider: this.provider(credentials),
      credentialVersion: record.credential.secretVersion,
      credentialFingerprint,
      effectiveCarrierId: requestedCarrierId ?? credentials.carrierId,
    };
  }

  private async persistLabel(
    packageId: string,
    result: ShippingLabelResult,
    workerId: string,
    fence: ShippingRequestFence | null,
    audit?: ShippingAuditContext,
  ): Promise<LabelProcessResult> {
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipmentPackage.findUnique({
      where: { id: packageId },
      select: { shipmentId: true, shipment: { select: { orderId: true } } },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment package not found.");
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await this.assertHumanActor(tx, audit, true);
      const { order, fulfillment, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: identity.shipment.orderId,
        shipmentId: identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (["LABELLED", "SHIPPED", "DELIVERED"].includes(record.status)) {
        return {
          packageId,
          status: record.status,
          trackingCode: record.trackingCode,
          replayed: true,
        };
      }
      if (fulfillment.status === "CANCELLED" || shipment.status === "CANCELLED") {
        throw new ShippingConflictError("A cancelled shipment cannot accept a provider label.");
      }
      if (!["CLAIMED", "RECONCILING"].includes(record.status))
        throw new ShippingConflictError("Only a claimed package can accept a provider label.");
      if (fence) {
        if (!matchesRequestFence(record, fence)) {
          return {
            packageId,
            status: record.status,
            trackingCode: record.trackingCode,
            replayed: true,
          };
        }
      } else if (record.status !== "RECONCILING") {
        throw new ShippingConflictError("Only reconciliation can persist a label without a claim.");
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      await tx.shipmentPackage.update({
        where: { id: packageId },
        data: {
          status: "LABELLED",
          providerReference: result.providerReference,
          trackingCode: result.trackingCode,
          labelUrl: result.labelUrl,
          labelledAt: now,
          claimedBy: null,
          claimedAt: null,
          claimExpiresAt: null,
          requestStartedAt: null,
          lastError: null,
        },
      });
      await tx.shipmentEvent.create({
        data: {
          shipmentId: record.shipmentId,
          packageId,
          type: "LABEL_GENERATED",
          eventKey: `label-generated:${packageId}`,
          providerEventId: result.providerReference,
          metadata: { carrier: result.carrier, trackingCode: result.trackingCode },
        },
      });
      const pending = await tx.shipmentPackage.count({
        where: {
          shipmentId: record.shipmentId,
          status: { notIn: ["LABELLED", "SHIPPED", "DELIVERED"] },
        },
      });
      if (pending === 0 && ["PACKED", "RECONCILING"].includes(fulfillment.status)) {
        await tx.orderFulfillment.update({
          where: { id: fulfillment.id },
          data: { status: "LABELLED", version: { increment: 1 } },
        });
      } else if (pending > 0 && fulfillment.status === "RECONCILING") {
        const remainingReconciling = await tx.shipmentPackage.count({
          where: { shipmentId: record.shipmentId, status: "RECONCILING" },
        });
        if (remainingReconciling === 0) {
          await tx.orderFulfillment.update({
            where: { id: fulfillment.id },
            data: { status: "PACKED", version: { increment: 1 } },
          });
        }
      }
      if (!shipment.trackingCode) {
        await tx.shipment.update({
          where: { id: shipment.id },
          data: { trackingCode: result.trackingCode, carrier: result.carrier },
        });
      }
      await writeShippingOutbox(tx, {
        eventType: "shipping.label.generated.v1",
        aggregateType: "ShipmentPackage",
        aggregateId: packageId,
        deduplicationKey: `shipment-package:${packageId}:label-generated:v1`,
        payload: {
          orderId: fulfillment.orderId,
          shipmentId: record.shipmentId,
          packageId,
          workerId,
        },
      });
      if (audit && actor) {
        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: order.customerId,
          email: order.emailSnapshot,
        });
        await writeShippingAudit(tx, {
          action: "SHIPMENT_LABEL_GENERATED",
          targetType: "ShipmentPackage",
          targetId: packageId,
          audit,
          selfDealing,
          metadata: {
            orderId: fulfillment.orderId,
            shipmentId: record.shipmentId,
            providerReference: result.providerReference,
          },
        });
      }
      return { packageId, status: "LABELLED", trackingCode: result.trackingCode, replayed: false };
    });
  }

  private async failLabel(
    packageId: string,
    workerId: string,
    fence: ShippingRequestFence,
    uncertain: boolean,
    code: string,
    audit?: ShippingAuditContext,
  ): Promise<LabelProcessResult> {
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipmentPackage.findUnique({
      where: { id: packageId },
      select: { shipmentId: true, shipment: { select: { orderId: true } } },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment package not found.");
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await this.assertHumanActor(tx, audit, true);
      const { order, fulfillment, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: identity.shipment.orderId,
        shipmentId: identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (record.status !== "CLAIMED") {
        return {
          packageId,
          status: record.status,
          trackingCode: record.trackingCode,
          replayed: true,
        };
      }
      if (fulfillment.status === "CANCELLED" || shipment.status === "CANCELLED") {
        throw new ShippingConflictError("A cancelled shipment cannot update a provider failure.");
      }
      if (!matchesRequestFence(record, fence)) {
        return {
          packageId,
          status: record.status,
          trackingCode: record.trackingCode,
          replayed: true,
        };
      }
      const status: ShipmentPackageStatus = uncertain ? "RECONCILING" : "SEALED";
      await tx.shipmentPackage.update({
        where: { id: packageId },
        data: {
          status,
          claimedBy: uncertain ? record.claimedBy : null,
          claimedAt: uncertain ? record.claimedAt : null,
          claimExpiresAt: uncertain ? record.claimExpiresAt : null,
          requestStartedAt: uncertain ? record.requestStartedAt : null,
          lastError: integrationText(code, "errorCode", 200),
        },
      });
      if (uncertain && fulfillment.status === "PACKED") {
        await tx.orderFulfillment.update({
          where: { id: fulfillment.id },
          data: { status: "RECONCILING", version: { increment: 1 } },
        });
      }
      await tx.shipmentEvent.create({
        data: {
          shipmentId: record.shipmentId,
          packageId,
          type: uncertain ? "PROVIDER_UNCERTAIN" : "PROVIDER_REJECTED",
          eventKey: `${uncertain ? "provider-uncertain" : "provider-rejected"}:${packageId}:${record.requestStartedAt?.toISOString() ?? workerId}`,
          metadata: { code: integrationText(code, "errorCode", 200) },
        },
      });
      if (uncertain) {
        const now = await databaseTimestamp(tx);
        await tx.domainOutbox.upsert({
          where: { deduplicationKey: `shipment-package:${packageId}:provider-uncertain:v1` },
          create: {
            eventType: "shipping.provider.uncertain.v1",
            aggregateType: "ShipmentPackage",
            aggregateId: packageId,
            deduplicationKey: `shipment-package:${packageId}:provider-uncertain:v1`,
            payload: { orderId: fulfillment.orderId, shipmentId: record.shipmentId, packageId },
          },
          update: {
            availableAt: now,
            claimedAt: null,
            claimedBy: null,
            claimExpiresAt: null,
            processedAt: null,
            failedAt: null,
            lastError: null,
          },
        });
      }
      if (audit && actor) {
        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: order.customerId,
          email: order.emailSnapshot,
        });
        await writeShippingAudit(tx, {
          action: uncertain ? "SHIPMENT_LABEL_MARKED_UNCERTAIN" : "SHIPMENT_LABEL_REJECTED",
          targetType: "ShipmentPackage",
          targetId: packageId,
          audit,
          selfDealing,
          metadata: {
            orderId: fulfillment.orderId,
            shipmentId: record.shipmentId,
            code: integrationText(code, "errorCode", 200),
          },
        });
      }
      return { packageId, status, trackingCode: null, replayed: false };
    });
  }

  async processLabel(
    packageId: string,
    workerIdInput: string,
    audit?: ShippingAuditContext,
  ): Promise<LabelProcessResult> {
    assertIntegrationUuid(packageId, "packageId");
    const workerId = shippingWorkerId(workerIdInput);
    await this.assertHumanActor(this.db, audit);
    const claimSeconds = this.options.claimSeconds ?? 300;
    if (!Number.isInteger(claimSeconds) || claimSeconds < 60 || claimSeconds > 900)
      throw new ShippingValidationError("claimSeconds must be between 60 and 900.");
    const claim = await inInventoryTransaction(this.db, async (tx) => {
      const actor = await this.assertHumanActor(tx, audit, true);
      const identity = await tx.shipmentPackage.findUnique({
        where: { id: packageId },
        select: { shipmentId: true, shipment: { select: { orderId: true } } },
      });
      if (!identity) throw new ShippingNotFoundError("Shipment package not found.");
      const { order, fulfillment, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: identity.shipment.orderId,
        shipmentId: identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (["LABELLED", "SHIPPED", "DELIVERED"].includes(record.status))
        return { outcome: "REPLAY" as const, record };
      if (record.status === "RECONCILING") return { outcome: "UNCERTAIN" as const, record };
      if (fulfillment.status === "CANCELLED" || shipment.status === "CANCELLED")
        throw new ShippingConflictError("A cancelled shipment cannot be claimed.");
      const now = await databaseTimestamp(tx);
      const activeClaim = record.claimExpiresAt && record.claimExpiresAt > now;
      if (record.status === "CLAIMED" && activeClaim)
        throw new ShippingConflictError("Another worker already owns this package claim.");
      if (record.status === "CLAIMED" && record.requestStartedAt) {
        await tx.shipmentPackage.update({
          where: { id: packageId },
          data: { status: "RECONCILING" },
        });
        if (fulfillment.status === "PACKED")
          await tx.orderFulfillment.update({
            where: { id: fulfillment.id },
            data: { status: "RECONCILING", version: { increment: 1 } },
          });
        const attemptStamp =
          record.requestStartedAt?.toISOString() ?? record.claimedAt?.toISOString() ?? workerId;
        await tx.shipmentEvent.upsert({
          where: { eventKey: `provider-uncertain:${packageId}:${attemptStamp}` },
          create: {
            shipmentId: record.shipmentId,
            packageId,
            type: "PROVIDER_UNCERTAIN",
            eventKey: `provider-uncertain:${packageId}:${attemptStamp}`,
            metadata: { code: "CLAIM_EXPIRED" },
          },
          update: {},
        });
        await tx.domainOutbox.upsert({
          where: { deduplicationKey: `shipment-package:${packageId}:provider-uncertain:v1` },
          create: {
            eventType: "shipping.provider.uncertain.v1",
            aggregateType: "ShipmentPackage",
            aggregateId: packageId,
            deduplicationKey: `shipment-package:${packageId}:provider-uncertain:v1`,
            payload: { orderId: fulfillment.orderId, shipmentId: record.shipmentId, packageId },
          },
          update: {
            availableAt: now,
            claimedAt: null,
            claimedBy: null,
            claimExpiresAt: null,
            processedAt: null,
            failedAt: null,
            lastError: null,
          },
        });
        if (audit && actor) {
          const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
            customerId: order.customerId,
            email: order.emailSnapshot,
          });
          await writeShippingAudit(tx, {
            action: "SHIPMENT_LABEL_MARKED_UNCERTAIN",
            targetType: "ShipmentPackage",
            targetId: packageId,
            audit,
            selfDealing,
            metadata: {
              orderId: fulfillment.orderId,
              shipmentId: record.shipmentId,
              code: "CLAIM_EXPIRED",
            },
          });
        }
        return { outcome: "UNCERTAIN" as const, record };
      }
      if (record.status !== "SEALED" && record.status !== "CLAIMED")
        throw new ShippingConflictError("Package cannot be claimed in its current state.");
      const siblingClaim = await tx.shipmentPackage.findFirst({
        where: {
          shipmentId: record.shipmentId,
          id: { not: packageId },
          status: { in: ["CLAIMED", "RECONCILING"] },
        },
        select: { id: true },
      });
      if (siblingClaim) {
        throw new ShippingConflictError(
          "Another package on this shipment has an active or uncertain claim.",
          "SIBLING_CLAIM_ACTIVE",
        );
      }
      if (record.credentialId) {
        const lockedCredential = await tx.$queryRaw<Array<{ id: string; secretVersion: number }>>`
          SELECT "id", "secretVersion" FROM "IntegrationCredential"
          WHERE "id" = ${record.credentialId}::uuid
            AND "provider" = 'aveonline'
            AND "environment" = ${this.options.environment}::"IntegrationEnvironment"
            AND "revokedAt" IS NULL
          FOR SHARE
        `;
        const activeCredential = lockedCredential[0];
        if (!activeCredential) {
          throw new ShippingConflictError("The sealed Aveonline credential is no longer active.");
        }
        if (
          (order.shippingCredentialVersion !== null &&
            activeCredential.secretVersion !== order.shippingCredentialVersion) ||
          (record.credentialVersion !== null &&
            activeCredential.secretVersion !== record.credentialVersion)
        ) {
          throw new ShippingConflictError(
            "Aveonline credential version changed since the shipment was sealed.",
          );
        }
      }
      if (order.shippingOriginMunicipalityCode) {
        const originLocation = await tx.stockLocation.findUnique({
          where: { id: shipment.originLocationId },
          select: { municipalityCode: true },
        });
        if (originLocation?.municipalityCode !== order.shippingOriginMunicipalityCode) {
          throw new ShippingConflictError(
            "Shipment origin warehouse municipality changed since the shipping quote was sealed.",
          );
        }
      }
      await tx.shipmentPackage.update({
        where: { id: packageId },
        data: {
          status: "CLAIMED",
          claimedBy: workerId,
          claimedAt: now,
          claimExpiresAt: new Date(now.getTime() + claimSeconds * 1000),
          requestStartedAt: null,
          lastError: null,
        },
      });
      await tx.shipmentEvent.create({
        data: {
          shipmentId: record.shipmentId,
          packageId,
          type: "LABEL_CLAIMED",
          eventKey: `label-claimed:${packageId}:${randomUUID()}`,
          metadata: { workerId },
        },
      });
      if (audit && actor) {
        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: order.customerId,
          email: order.emailSnapshot,
        });
        await writeShippingAudit(tx, {
          action: "SHIPMENT_LABEL_CLAIMED",
          targetType: "ShipmentPackage",
          targetId: packageId,
          audit,
          selfDealing,
          metadata: { shipmentId: record.shipmentId, requestKey: record.requestKey },
        });
      }
      return { outcome: "CLAIMED" as const, identity, record, claimedAt: now };
    });
    if (claim.outcome === "REPLAY")
      return {
        packageId,
        status: claim.record.status,
        trackingCode: claim.record.trackingCode,
        replayed: true,
      };
    if (claim.outcome === "UNCERTAIN")
      return { packageId, status: "RECONCILING", trackingCode: null, replayed: false };
    let preparedRequest: Awaited<ReturnType<ShippingService["labelRequest"]>>;
    try {
      preparedRequest = await this.labelRequest(packageId);
    } catch (error) {
      if (error instanceof ShippingConflictError) {
        await this.failLabel(
          packageId,
          workerId,
          {
            claimedBy: workerId,
            requestStartedAt: null,
            requestHash: claim.record.requestHash,
          },
          false,
          "CREDENTIAL_OR_ORIGIN_CHANGED",
          audit,
        );
        throw error;
      }
      const code =
        error instanceof ShippingProviderError
          ? error.code
          : error instanceof ShippingValidationError
            ? error.message.slice(0, 180)
            : "PROVIDER_FAILURE";
      return this.failLabel(
        packageId,
        workerId,
        {
          claimedBy: workerId,
          requestStartedAt: null,
          requestHash: claim.record.requestHash,
        },
        false,
        code,
        audit,
      );
    }
    const started = await inInventoryTransaction(this.db, async (tx) => {
      await this.assertHumanActor(tx, audit, true);
      const { order, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: claim.identity.shipment.orderId,
        shipmentId: claim.identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (record.credentialId) {
        const lockedCredential = await tx.$queryRaw<Array<{ id: string; secretVersion: number }>>`
          SELECT "id", "secretVersion" FROM "IntegrationCredential"
          WHERE "id" = ${record.credentialId}::uuid
            AND "provider" = 'aveonline'
            AND "environment" = ${this.options.environment}::"IntegrationEnvironment"
            AND "revokedAt" IS NULL
          FOR SHARE
        `;
        const activeCredential = lockedCredential[0];
        if (
          !activeCredential ||
          activeCredential.secretVersion !== preparedRequest.credentialVersion ||
          (order.shippingCredentialVersion !== null &&
            activeCredential.secretVersion !== order.shippingCredentialVersion) ||
          (record.credentialVersion !== null &&
            activeCredential.secretVersion !== record.credentialVersion)
        ) {
          throw new ShippingConflictError(
            "Aveonline credential rotated before label transmission started.",
          );
        }
      }
      if (order.shippingOriginMunicipalityCode) {
        const originLocation = await tx.stockLocation.findUnique({
          where: { id: shipment.originLocationId },
          select: { municipalityCode: true },
        });
        if (originLocation?.municipalityCode !== order.shippingOriginMunicipalityCode) {
          throw new ShippingConflictError(
            "Shipment origin warehouse municipality changed before label transmission started.",
          );
        }
      }
      const now = await databaseTimestamp(tx);
      const fenced = await tx.shipmentPackage.updateMany({
        where: {
          id: packageId,
          status: "CLAIMED",
          claimedBy: workerId,
          claimedAt: claim.claimedAt,
          claimExpiresAt: { gt: now },
          requestStartedAt: null,
          requestHash: claim.record.requestHash,
        },
        data: {
          requestStartedAt: now,
          credentialVersion: preparedRequest.credentialVersion,
          credentialFingerprint: preparedRequest.credentialFingerprint,
        },
      });
      return { record, requestStartedAt: fenced.count === 1 ? now : null };
    });
    if (!started.requestStartedAt) {
      return {
        packageId,
        status: started.record.status,
        trackingCode: started.record.trackingCode,
        replayed: true,
      };
    }
    const fence = {
      claimedBy: workerId,
      requestStartedAt: started.requestStartedAt,
      requestHash: started.record.requestHash,
    };
    let result: ShippingLabelResult;
    try {
      result = await preparedRequest.provider.createLabel(preparedRequest.request);
    } catch (error) {
      const deterministic =
        error instanceof ShippingProviderError &&
        ["REJECTED", "HTTP_ERROR", "INVALID_CREDENTIAL"].includes(error.code);
      const uncertain = !deterministic;
      const code =
        error instanceof ShippingProviderError
          ? error.code
          : error instanceof ShippingValidationError
            ? error.message.slice(0, 180)
            : "PROVIDER_FAILURE";
      return this.failLabel(packageId, workerId, fence, uncertain, code, audit);
    }
    return this.persistLabel(packageId, result, workerId, fence, audit);
  }

  async reconcileLabel(
    packageId: string,
    workerIdInput: string,
    audit?: ShippingAuditContext,
  ): Promise<LabelProcessResult> {
    assertIntegrationUuid(packageId, "packageId");
    const workerId = shippingWorkerId(workerIdInput);
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipmentPackage.findUnique({
      where: { id: packageId },
      select: { shipmentId: true, shipment: { select: { orderId: true } } },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment package not found.");
    const current = await inInventoryTransaction(this.db, async (tx) => {
      const actor = audit ? await assertFulfillmentActor(tx, audit.actorAdminUserId) : null;
      const { order, fulfillment, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: identity.shipment.orderId,
        shipmentId: identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (["LABELLED", "SHIPPED", "DELIVERED"].includes(record.status)) {
        return { done: true as const, record };
      }
      if (
        fulfillment.status === "CANCELLED" ||
        shipment.status === "CANCELLED" ||
        record.status !== "RECONCILING"
      ) {
        throw new ShippingConflictError("Only an uncertain package requires reconciliation.");
      }
      if (audit && actor) {
        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: order.customerId,
          email: order.emailSnapshot,
        });
        await writeShippingAudit(tx, {
          action: "SHIPMENT_LABEL_RECONCILIATION_STARTED",
          targetType: "ShipmentPackage",
          targetId: packageId,
          audit,
          selfDealing,
        });
      }
      return { done: false as const, record };
    });
    if (current.done) {
      return {
        packageId,
        status: current.record.status,
        trackingCode: current.record.trackingCode,
        replayed: true,
      };
    }
    if (!current.record.claimedBy) {
      throw new ShippingConflictError("The uncertain package has no persistent claim owner.");
    }
    if (!current.record.credentialId) {
      throw new ShippingNotFoundError("Aveonline package or credential not found.");
    }
    const fence = {
      claimedBy: current.record.claimedBy,
      requestStartedAt: current.record.requestStartedAt,
      requestHash: current.record.requestHash,
    };
    const prepared = await this.labelRequest(packageId);
    const result = await prepared.provider.findLabel(current.record.requestKey, {
      carrierId: prepared.effectiveCarrierId,
      ...(prepared.request.carrierName ? { carrierName: prepared.request.carrierName } : {}),
      cashOnDeliveryCents: prepared.request.cashOnDeliveryCents,
      declaredValueCents: prepared.request.declaredValueCents,
    });
    if (result) return this.persistLabel(packageId, result, workerId, fence, audit);
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = audit ? await assertFulfillmentActor(tx, audit.actorAdminUserId) : null;
      const { order, fulfillment, shipment, record } = await lockShippingHierarchy(tx, {
        orderId: identity.shipment.orderId,
        shipmentId: identity.shipmentId,
        packageId,
      });
      if (!record) throw new ShippingNotFoundError("Shipment package not found.");
      if (record.status !== "RECONCILING" || !matchesRequestFence(record, fence)) {
        return {
          packageId,
          status: record.status,
          trackingCode: record.trackingCode,
          replayed: true,
        };
      }
      if (fulfillment.status === "CANCELLED" || shipment.status === "CANCELLED")
        throw new ShippingConflictError("A cancelled shipment cannot reconcile a provider label.");
      await tx.shipmentPackage.update({
        where: { id: packageId },
        data: {
          status: "SEALED",
          claimedBy: null,
          claimedAt: null,
          claimExpiresAt: null,
          requestStartedAt: null,
          lastError: "PROVIDER_CONFIRMED_NOT_FOUND",
        },
      });
      if (fulfillment.status === "RECONCILING") {
        const remainingReconciling = await tx.shipmentPackage.count({
          where: { shipmentId: record.shipmentId, status: "RECONCILING" },
        });
        if (remainingReconciling === 0) {
          await tx.orderFulfillment.update({
            where: { id: fulfillment.id },
            data: { status: "PACKED", version: { increment: 1 } },
          });
        }
      }
      await tx.shipmentEvent.create({
        data: {
          shipmentId: record.shipmentId,
          packageId,
          type: "PROVIDER_REJECTED",
          eventKey: `provider-not-found:${packageId}:${randomUUID()}`,
          metadata: { code: "PROVIDER_CONFIRMED_NOT_FOUND" },
        },
      });
      if (audit && actor) {
        const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
          customerId: order.customerId,
          email: order.emailSnapshot,
        });
        await writeShippingAudit(tx, {
          action: "SHIPMENT_LABEL_RECONCILED_NOT_FOUND",
          targetType: "ShipmentPackage",
          targetId: packageId,
          audit,
          selfDealing,
          metadata: { orderId: fulfillment.orderId, shipmentId: record.shipmentId },
        });
      }
      return { packageId, status: "SEALED" as const, trackingCode: null, replayed: false };
    });
  }

  private async refreshOrder(
    tx: ShippingTransaction,
    orderId: string,
    reason: string,
  ): Promise<void> {
    const order = await lockOrder(tx, orderId);
    const shipments = await tx.shipment.findMany({ where: { orderId }, select: { status: true } });
    const active = shipments.filter((shipment) => shipment.status !== "CANCELLED");
    const shipped = active.filter((shipment) =>
      ["SHIPPED", "DELIVERED"].includes(shipment.status),
    ).length;
    const fulfillmentStatus =
      active.length > 0 && shipped === active.length
        ? "FULFILLED"
        : shipped > 0
          ? "PARTIALLY_FULFILLED"
          : "UNFULFILLED";
    if (order.fulfillmentStatus !== fulfillmentStatus) {
      await tx.order.update({ where: { id: orderId }, data: { fulfillmentStatus } });
      await tx.orderStatusEvent.create({
        data: {
          orderId,
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          fulfillmentStatus,
          reason,
        },
      });
    }
  }

  private async serialRequirements(
    tx: ShippingTransaction,
    shipmentId: string,
  ): Promise<readonly { variantId: string; quantity: bigint }[]> {
    return tx.$queryRaw<Array<{ variantId: string; quantity: bigint }>>`
      SELECT order_item."variantId", sum(item."quantity")::bigint AS "quantity"
      FROM "ShipmentItem" item
      JOIN "OrderItem" order_item ON order_item."id" = item."orderItemId"
      JOIN "ProductVariant" variant ON variant."id" = order_item."variantId"
      JOIN "Product" product ON product."id" = variant."productId"
      WHERE item."shipmentId" = ${shipmentId}::uuid AND product."trackSerial" = true
      GROUP BY order_item."variantId"
      ORDER BY order_item."variantId"
    `;
  }

  private async assertSerialAssignments(
    tx: ShippingTransaction,
    shipmentId: string,
  ): Promise<void> {
    const requirements = await this.serialRequirements(tx, shipmentId);
    const assigned = await tx.serializedUnit.groupBy({
      by: ["variantId"],
      where: { shipmentId },
      _count: { _all: true },
    });
    const counts = new Map(assigned.map((entry) => [entry.variantId, BigInt(entry._count._all)]));
    if (
      requirements.some(
        (requirement) => counts.get(requirement.variantId) !== requirement.quantity,
      ) ||
      [...counts.entries()].some(
        ([variantId, count]) =>
          count > 0n && !requirements.some((requirement) => requirement.variantId === variantId),
      )
    ) {
      throw new ShippingConflictError(
        "Every tracked shipment item requires its exact serialized unit assignment before dispatch.",
        "SERIAL_ASSIGNMENT_INCOMPLETE",
      );
    }
  }

  private async assignSerialUnitsInTransaction(
    tx: ShippingTransaction,
    shipmentId: string,
    fulfillmentId: string,
    serialUnitIds: readonly string[],
    audit: ShippingAuditContext,
    selfDealing: boolean,
  ): Promise<number> {
    if (!Array.isArray(serialUnitIds) || serialUnitIds.length > 10_000) {
      throw new ShippingValidationError("serialUnitIds must contain at most 10000 identifiers.");
    }
    const ids = serialUnitIds.map((id) => assertIntegrationUuid(id, "serialUnitId")).sort();
    if (new Set(ids).size !== ids.length) {
      throw new ShippingValidationError("Duplicate serialized units are not allowed.");
    }
    const shipment = await tx.shipment.findUniqueOrThrow({
      where: { id: shipmentId },
      select: { orderId: true, originLocationId: true, status: true },
    });
    if (["SHIPPED", "DELIVERED", "CANCELLED"].includes(shipment.status)) {
      throw new ShippingConflictError("Serialized assignments are immutable after dispatch.");
    }
    const requirements = await this.serialRequirements(tx, shipmentId);
    if (requirements.length === 0 && ids.length > 0) {
      throw new ShippingValidationError("This shipment has no serial-tracked items.");
    }
    const lockedUnits = await tx.$queryRaw<
      Array<{
        id: string;
        variantId: string;
        locationId: string;
        orderId: string | null;
        shipmentId: string | null;
        status: string;
      }>
    >`SELECT "id", "variantId", "locationId", "orderId", "shipmentId", "status"
      FROM "SerializedUnit"
      WHERE "shipmentId" = ${shipmentId}::uuid
         OR "id" = ANY(${ids}::uuid[])
      ORDER BY "id"
      FOR UPDATE`;
    const requestedSet = new Set(ids);
    const units = lockedUnits.filter((unit) => requestedSet.has(unit.id));
    if (units.length !== ids.length) {
      throw new ShippingValidationError("One or more serialized units do not exist.");
    }
    const selectedCounts = new Map<string, bigint>();
    for (const unit of units) {
      if (
        unit.status !== "SOLD" ||
        unit.orderId !== shipment.orderId ||
        unit.locationId !== shipment.originLocationId ||
        (unit.shipmentId !== null && unit.shipmentId !== shipmentId) ||
        !requirements.some((requirement) => requirement.variantId === unit.variantId)
      ) {
        throw new ShippingConflictError(
          "A serialized unit does not belong to the order, origin, variant, or available assignment pool.",
          "SERIAL_ASSIGNMENT_INCOMPLETE",
        );
      }
      selectedCounts.set(unit.variantId, (selectedCounts.get(unit.variantId) ?? 0n) + 1n);
    }
    if (
      requirements.some(
        (requirement) => selectedCounts.get(requirement.variantId) !== requirement.quantity,
      )
    ) {
      throw new ShippingConflictError(
        "Selected serialized units must exactly cover every tracked variant and quantity.",
        "SERIAL_ASSIGNMENT_INCOMPLETE",
      );
    }
    await tx.serializedUnit.updateMany({
      where: { shipmentId, ...(ids.length ? { id: { notIn: ids } } : {}) },
      data: { shipmentId: null },
    });
    if (ids.length) {
      await tx.serializedUnit.updateMany({
        where: { id: { in: ids } },
        data: { shipmentId },
      });
    }
    await this.assertSerialAssignments(tx, shipmentId);
    const digest = Buffer.from(integrationDigest(ids)).toString("hex").slice(0, 32);
    await tx.shipmentEvent.upsert({
      where: { eventKey: `serial-assignment:${fulfillmentId}:${digest}` },
      create: {
        shipmentId,
        actorAdminUserId: audit.actorAdminUserId,
        type: "NOTE",
        eventKey: `serial-assignment:${fulfillmentId}:${digest}`,
        metadata: { serializedUnitCount: ids.length },
      },
      update: {},
    });
    await writeShippingAudit(tx, {
      action: "SHIPMENT_SERIALS_ASSIGNED",
      targetType: "Shipment",
      targetId: shipmentId,
      audit,
      selfDealing,
      metadata: { orderId: shipment.orderId, serializedUnitCount: ids.length },
    });
    return ids.length;
  }

  async assignSerialUnits(
    shipmentId: string,
    serialUnitIds: readonly string[],
    audit: ShippingAuditContext,
  ): Promise<number> {
    assertIntegrationUuid(shipmentId, "shipmentId");
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipment.findUnique({
      where: { id: shipmentId },
      select: { orderId: true },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment not found.");
    return inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertFulfillmentActor(tx, audit.actorAdminUserId);
      const { order, fulfillment } = await lockShippingHierarchy(tx, {
        orderId: identity.orderId,
        shipmentId,
      });
      if (fulfillment.status !== "LABELLED") {
        throw new ShippingConflictError("Serial assignment requires a labelled fulfillment.");
      }
      const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
        customerId: order.customerId,
        email: order.emailSnapshot,
      });
      return this.assignSerialUnitsInTransaction(
        tx,
        shipmentId,
        fulfillment.id,
        serialUnitIds,
        audit,
        selfDealing,
      );
    });
  }

  private async transitionShipment(
    shipmentId: string,
    target: "SHIPPED" | "DELIVERED",
    audit: ShippingAuditContext,
    driver?: { name: string; phoneE164: string },
    serialUnitIds?: readonly string[],
  ): Promise<void> {
    assertIntegrationUuid(shipmentId, "shipmentId");
    await this.assertHumanActor(this.db, audit);
    const identity = await this.db.shipment.findUnique({
      where: { id: shipmentId },
      select: { orderId: true },
    });
    if (!identity) throw new ShippingNotFoundError("Shipment not found.");
    await inInventoryTransaction(this.db, async (tx) => {
      const actor = await assertFulfillmentActor(tx, audit.actorAdminUserId);
      const { order, fulfillment, shipment } = await lockShippingHierarchy(tx, {
        orderId: identity.orderId,
        shipmentId,
        requireFullCodCoverage: true,
      });
      if (fulfillment.status !== (target === "SHIPPED" ? "LABELLED" : "SHIPPED"))
        throw new ShippingConflictError(`Fulfillment cannot transition to ${target}.`);
      const selfDealing = await isAdminSelfDealingCustomer(tx, actor, {
        customerId: order.customerId,
        email: order.emailSnapshot,
      });
      if (target === "SHIPPED" && serialUnitIds) {
        await this.assignSerialUnitsInTransaction(
          tx,
          shipmentId,
          fulfillment.id,
          serialUnitIds,
          audit,
          selfDealing,
        );
      }
      if (target === "SHIPPED") await this.assertSerialAssignments(tx, shipmentId);
      const packages = await lockShipmentPackages(tx, shipmentId);
      if (
        packages.length === 0 ||
        packages.some((record) => record.status !== (target === "SHIPPED" ? "LABELLED" : "SHIPPED"))
      ) {
        throw new ShippingConflictError(
          "Every package must reach the preceding state before shipment transition.",
          "PACKAGE_INCOMPLETE",
        );
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      for (const record of packages) {
        await tx.shipmentPackage.update({
          where: { id: record.id },
          data:
            target === "SHIPPED"
              ? { status: "SHIPPED", shippedAt: now }
              : { status: "DELIVERED", deliveredAt: now },
        });
      }
      await tx.orderFulfillment.update({
        where: { id: fulfillment.id },
        data: { status: target, version: { increment: 1 } },
      });
      let localDriverName = shipment.localDriverName;
      let localDriverPhoneE164 = shipment.localDriverPhoneE164;
      if (
        target === "SHIPPED" &&
        fulfillment.provider === ShippingProviderCode.FLEX &&
        !localDriverName
      ) {
        if (!driver)
          throw new ShippingValidationError(
            "Flex dispatch requires verified driver identity and phone.",
          );
        localDriverName = integrationText(driver.name, "driver.name", 200, 2);
        if (!/^\+[1-9][0-9]{7,14}$/.test(driver.phoneE164))
          throw new ShippingValidationError("driver.phoneE164 must be a valid E.164 phone.");
        localDriverPhoneE164 = driver.phoneE164;
      }
      await tx.shipment.update({
        where: { id: shipmentId },
        data:
          target === "SHIPPED"
            ? { status: "SHIPPED", shippedAt: now, localDriverName, localDriverPhoneE164 }
            : { status: "DELIVERED", deliveredAt: now },
      });
      await tx.shipmentEvent.create({
        data: {
          shipmentId,
          actorAdminUserId: audit.actorAdminUserId,
          type: target,
          eventKey: `${target.toLowerCase()}:${fulfillment.id}`,
          metadata: { packageCount: packages.length },
        },
      });
      await this.refreshOrder(
        tx,
        fulfillment.orderId,
        target === "SHIPPED" ? "Carrier or Flex dispatch confirmed" : "Delivery confirmed",
      );
      await writeShippingAudit(tx, {
        action: target === "SHIPPED" ? "SHIPMENT_DISPATCHED" : "SHIPMENT_DELIVERED",
        targetType: "OrderFulfillment",
        targetId: fulfillment.id,
        audit,
        selfDealing,
        metadata: { orderId: fulfillment.orderId, shipmentId, packageCount: packages.length },
      });
      await writeShippingOutbox(tx, {
        eventType:
          target === "SHIPPED" ? "shipping.shipment.shipped.v1" : "shipping.shipment.delivered.v1",
        aggregateType: "Shipment",
        aggregateId: shipmentId,
        deduplicationKey: `shipment:${shipmentId}:${target.toLowerCase()}:v1`,
        payload: { orderId: fulfillment.orderId, shipmentId },
      });
    });
  }

  async markShipped(
    shipmentId: string,
    audit: ShippingAuditContext,
    driver?: { name: string; phoneE164: string },
    serialUnitIds?: readonly string[],
  ): Promise<void> {
    return this.transitionShipment(shipmentId, "SHIPPED", audit, driver, serialUnitIds);
  }

  async markDelivered(shipmentId: string, audit: ShippingAuditContext): Promise<void> {
    return this.transitionShipment(shipmentId, "DELIVERED", audit);
  }

  private async activeAveonlineCredential(): Promise<{
    readonly id: string;
    readonly secretVersion: number;
  } | null> {
    const listed = await this.options.vault.list({ includeRevoked: false, limit: 100 });
    const active = listed.items.filter((item) => item.provider === "aveonline" && !item.revokedAt);
    if (active.length === 0) return null;
    if (active.length > 1 || listed.items.length === 100) {
      throw new ShippingConflictError(
        "Multiple active Aveonline credentials exist; revoke duplicate credentials before quoting.",
      );
    }
    const candidate = active[0]!;
    if (candidate.secretVersion !== undefined) {
      return { id: candidate.id, secretVersion: candidate.secretVersion };
    }
    const row = await this.db.integrationCredential.findFirst({
      where: {
        id: candidate.id,
        provider: "aveonline",
        environment: this.options.environment,
        revokedAt: null,
      },
      select: { id: true, secretVersion: true },
    });
    if (!row) return null;
    return { id: row.id, secretVersion: row.secretVersion };
  }

  private async resolveQuoteOriginLocation(originLocationId?: string | null): Promise<{
    readonly id: string;
    readonly municipalityCode: string;
    readonly municipalityName: string;
    readonly departmentName: string;
  } | null> {
    if (originLocationId === null) return null;
    let originLocation:
      | {
          id: string;
          code: string;
          type: string;
          municipalityCode: string | null;
          municipality: { name: string; department: { name: string } } | null;
        }
      | null
      | undefined;
    if (originLocationId) {
      assertIntegrationUuid(originLocationId, "originLocationId");
      originLocation = await this.db.stockLocation.findFirst({
        where: {
          id: originLocationId,
          deletedAt: null,
          type: { notIn: ["QUARANTINE", "MELI_FULL"] },
          municipalityCode: { not: null },
        },
        include: {
          municipality: { include: { department: true } },
        },
      });
    } else {
      const locations = await this.db.stockLocation.findMany({
        where: {
          deletedAt: null,
          type: { in: ["LOCAL_MAIN", "CLICK_COLLECT"] },
          municipalityCode: { not: null },
        },
        include: {
          municipality: { include: { department: true } },
        },
        orderBy: [{ type: "asc" }, { code: "asc" }],
        take: 20,
      });
      originLocation =
        locations.find((entry) => entry.code === "MAIN" && entry.municipality) ??
        locations.find((entry) => entry.type === "LOCAL_MAIN" && entry.municipality) ??
        locations.find((entry) => entry.municipality);
    }
    if (!originLocation?.municipality || !originLocation.municipalityCode) {
      return null;
    }
    return {
      id: originLocation.id,
      municipalityCode: originLocation.municipalityCode,
      municipalityName: originLocation.municipality.name,
      departmentName: originLocation.municipality.department.name,
    };
  }

  async openAveonlineQuoteSession(
    input: {
      readonly originLocationId?: string | null;
      readonly maxHttpRequests?: number;
    } = {},
  ): Promise<AveonlineQuoteSession> {
    const httpBudget = createAveonlineHttpBudget(input.maxHttpRequests ?? 13);
    const activeCredential = await this.activeAveonlineCredential();
    if (!activeCredential) {
      const unconfigured: InternalAveonlineQuoteSession = {
        configured: false,
        credentialId: null,
        credentialVersion: null,
        originLocationId: null,
        originMunicipalityCode: null,
        httpBudgetLimit: httpBudget.limit,
        httpRequestsUsed: () => httpBudget.used,
        remainingHttpRequests: () => Math.max(0, httpBudget.limit - httpBudget.used),
        assertUnchanged: async () => undefined,
        _originLocation: null,
        _provider: null,
        _httpBudget: httpBudget,
        _credentialFingerprint: null,
      };
      return unconfigured;
    }
    const originLocation = await this.resolveQuoteOriginLocation(input.originLocationId);
    if (!originLocation) {
      const noOrigin: InternalAveonlineQuoteSession = {
        configured: input.originLocationId === null,
        credentialId: input.originLocationId === null ? activeCredential.id : null,
        credentialVersion: input.originLocationId === null ? activeCredential.secretVersion : null,
        originLocationId: null,
        originMunicipalityCode: null,
        httpBudgetLimit: httpBudget.limit,
        httpRequestsUsed: () => httpBudget.used,
        remainingHttpRequests: () => Math.max(0, httpBudget.limit - httpBudget.used),
        assertUnchanged: async () => undefined,
        _originLocation: null,
        _provider: null,
        _httpBudget: httpBudget,
        _credentialFingerprint: null,
      };
      return noOrigin;
    }
    const credentials = await this.credentials(activeCredential.id);
    const fingerprint = aveonlineCredentialBindingFingerprint(credentials);
    const provider = new AveonlineShippingProvider(credentials, {
      allowLoopback: this.options.environment === IntegrationEnvironment.LOCAL,
      timeoutMs: 15_000,
      httpBudget,
      ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
    });
    const session: InternalAveonlineQuoteSession = {
      configured: true,
      credentialId: activeCredential.id,
      credentialVersion: activeCredential.secretVersion,
      originLocationId: originLocation.id,
      originMunicipalityCode: originLocation.municipalityCode,
      httpBudgetLimit: httpBudget.limit,
      httpRequestsUsed: () => httpBudget.used,
      remainingHttpRequests: () => Math.max(0, httpBudget.limit - httpBudget.used),
      assertUnchanged: async () => {
        const currentCredential = await this.activeAveonlineCredential();
        if (
          !currentCredential ||
          currentCredential.id !== activeCredential.id ||
          currentCredential.secretVersion !== activeCredential.secretVersion
        ) {
          throw new ShippingConflictError(
            "Active Aveonline credential changed or rotated during shipping quote evaluation.",
          );
        }
        const currentOrigin = await this.db.stockLocation.findFirst({
          where: {
            id: originLocation.id,
            deletedAt: null,
            type: { notIn: ["QUARANTINE", "MELI_FULL"] },
          },
          select: { municipalityCode: true },
        });
        if (currentOrigin?.municipalityCode !== originLocation.municipalityCode) {
          throw new ShippingConflictError(
            "Origin warehouse municipality changed during shipping quote evaluation.",
          );
        }
      },
      _originLocation: originLocation,
      _provider: provider,
      _httpBudget: httpBudget,
      _credentialFingerprint: fingerprint,
    };
    return session;
  }

  async listAveonlineCarriers(): Promise<{
    readonly configured: boolean;
    readonly carriers: readonly AveonlineCarrierSummary[];
  }> {
    const activeCredential = await this.activeAveonlineCredential();
    if (!activeCredential) {
      return { configured: false, carriers: [] };
    }
    const credentials = await this.credentials(activeCredential.id);
    const provider = new AveonlineShippingProvider(credentials, {
      allowLoopback: this.options.environment === IntegrationEnvironment.LOCAL,
      timeoutMs: 10_000,
      ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
    });
    const carriers = await provider.listEnabledCarriers();
    return { configured: true, carriers };
  }

  async quoteAveonlineRates(input: {
    readonly destination: AveonlineQuoteLocation;
    readonly items: readonly ShippingQuoteItem[];
    readonly cashOnDelivery: boolean;
    readonly cashOnDeliveryCents?: bigint;
    readonly merchandiseTotalCents?: bigint;
    readonly carrierId?: string;
    readonly originLocationId?: string | null;
    readonly originMunicipalityCode?: string;
    readonly credentialId?: string;
    readonly credentialVersion?: number;
    readonly session?: AveonlineQuoteSession;
    readonly maxAttempts?: number;
  }): Promise<{
    readonly configured: boolean;
    readonly credentialId: string | null;
    readonly credentialVersion: number | null;
    readonly originLocationId: string | null;
    readonly originMunicipalityCode: string | null;
    readonly result: AveonlineQuoteResult | null;
  }> {
    if (input.session) {
      const internal = input.session as InternalAveonlineQuoteSession;
      if (
        !internal.configured ||
        !internal._provider ||
        !internal._originLocation ||
        !internal.credentialId ||
        internal.credentialVersion === null
      ) {
        return {
          configured: internal.configured,
          credentialId: internal.credentialId,
          credentialVersion: internal.credentialVersion,
          originLocationId: internal.originLocationId,
          originMunicipalityCode: internal.originMunicipalityCode,
          result: null,
        };
      }
      if (
        (input.credentialId && input.credentialId !== internal.credentialId) ||
        (input.credentialVersion !== undefined &&
          input.credentialVersion !== internal.credentialVersion) ||
        (input.originLocationId && input.originLocationId !== internal.originLocationId) ||
        (input.originMunicipalityCode &&
          input.originMunicipalityCode !== internal.originMunicipalityCode)
      ) {
        throw new ShippingConflictError(
          "Aveonline quote session no longer matches the requested credential or origin.",
        );
      }
      const result = await internal._provider.quoteRates(
        {
          origin: {
            municipalityCode: internal._originLocation.municipalityCode,
            municipalityName: internal._originLocation.municipalityName,
            departmentName: internal._originLocation.departmentName,
          },
          destination: input.destination,
          items: input.items,
          cashOnDelivery: input.cashOnDelivery,
          ...(input.cashOnDeliveryCents === undefined
            ? {}
            : { cashOnDeliveryCents: input.cashOnDeliveryCents }),
          ...(input.merchandiseTotalCents === undefined
            ? {}
            : { merchandiseTotalCents: input.merchandiseTotalCents }),
          ...(input.carrierId === undefined ? {} : { carrierId: input.carrierId }),
        },
        { maxAttempts: input.maxAttempts ?? (input.cashOnDelivery ? 1 : 2) },
      );
      return {
        configured: true,
        credentialId: internal.credentialId,
        credentialVersion: internal.credentialVersion,
        originLocationId: internal.originLocationId,
        originMunicipalityCode: internal.originMunicipalityCode,
        result,
      };
    }

    const activeCredential = await this.activeAveonlineCredential();
    if (!activeCredential) {
      return {
        configured: false,
        credentialId: null,
        credentialVersion: null,
        originLocationId: null,
        originMunicipalityCode: null,
        result: null,
      };
    }
    if (
      (input.credentialId && input.credentialId !== activeCredential.id) ||
      (input.credentialVersion !== undefined &&
        input.credentialVersion !== activeCredential.secretVersion)
    ) {
      throw new ShippingConflictError(
        "Active Aveonline credential changed during shipping quote evaluation.",
      );
    }
    if (input.originLocationId === null) {
      return {
        configured: true,
        credentialId: activeCredential.id,
        credentialVersion: activeCredential.secretVersion,
        originLocationId: null,
        originMunicipalityCode: null,
        result: null,
      };
    }
    const credentialId = input.credentialId ?? activeCredential.id;
    const originLocation = await this.resolveQuoteOriginLocation(input.originLocationId);
    if (!originLocation) {
      return {
        configured: false,
        credentialId: null,
        credentialVersion: null,
        originLocationId: null,
        originMunicipalityCode: null,
        result: null,
      };
    }
    if (
      input.originMunicipalityCode &&
      originLocation.municipalityCode !== input.originMunicipalityCode
    ) {
      throw new ShippingConflictError(
        "Origin warehouse municipality changed during shipping quote evaluation.",
      );
    }
    const credentials = await this.credentials(credentialId);
    const provider = new AveonlineShippingProvider(credentials, {
      allowLoopback: this.options.environment === IntegrationEnvironment.LOCAL,
      timeoutMs: 15_000,
      ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
    });
    const result = await provider.quoteRates(
      {
        origin: {
          municipalityCode: originLocation.municipalityCode,
          municipalityName: originLocation.municipalityName,
          departmentName: originLocation.departmentName,
        },
        destination: input.destination,
        items: input.items,
        cashOnDelivery: input.cashOnDelivery,
        ...(input.cashOnDeliveryCents === undefined
          ? {}
          : { cashOnDeliveryCents: input.cashOnDeliveryCents }),
        ...(input.merchandiseTotalCents === undefined
          ? {}
          : { merchandiseTotalCents: input.merchandiseTotalCents }),
        ...(input.carrierId === undefined ? {} : { carrierId: input.carrierId }),
      },
      ...(input.maxAttempts !== undefined ? [{ maxAttempts: input.maxAttempts }] : []),
    );
    return {
      configured: true,
      credentialId,
      credentialVersion: activeCredential.secretVersion,
      originLocationId: originLocation.id,
      originMunicipalityCode: originLocation.municipalityCode,
      result,
    };
  }
}
