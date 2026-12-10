import { acquireOperationLocks } from "./inventory-shared.js";
import type {
  BlockedIdentityKind,
  CodRiskReason,
  CodRiskStatus,
  Prisma,
} from "./generated/client.js";

export type CodIdentityHashes = Partial<Record<BlockedIdentityKind, Uint8Array>>;

export interface CodRiskEvaluation {
  readonly status: CodRiskStatus;
  readonly reason: CodRiskReason;
  readonly openOrderCount: number;
  readonly successfulOrderCount: number;
  readonly negativeOrderCount: number;
  readonly identityHashes: {
    readonly EMAIL: Uint8Array<ArrayBuffer>;
    readonly PHONE: Uint8Array<ArrayBuffer>;
    readonly DOCUMENT?: Uint8Array<ArrayBuffer>;
  };
}

export class CodRiskError extends Error {
  constructor(readonly code: "OPEN_ORDER_LIMIT" | "SHIPPING_NOT_ELIGIBLE" | "REJECTED") {
    super(`Cash-on-delivery risk policy rejected the request: ${code}.`);
    this.name = "CodRiskError";
  }
}

function identityHash(value: Uint8Array | undefined, field: string): Uint8Array<ArrayBuffer> {
  if (!(value instanceof Uint8Array) || value.length !== 32) {
    throw new TypeError(`${field} must contain exactly 32 bytes.`);
  }
  return Uint8Array.from(value);
}

function normalizeCodIdentityHashes(input: CodIdentityHashes): CodRiskEvaluation["identityHashes"] {
  const normalized = {
    EMAIL: identityHash(input.EMAIL, "EMAIL"),
    PHONE: identityHash(input.PHONE, "PHONE"),
    ...(input.DOCUMENT ? { DOCUMENT: identityHash(input.DOCUMENT, "DOCUMENT") } : {}),
  };
  return normalized;
}

function identityWhere(
  identityHashes: CodRiskEvaluation["identityHashes"],
): Prisma.OrderWhereInput[] {
  return [
    { codEmailHash: { equals: identityHashes.EMAIL } },
    { codPhoneHash: { equals: identityHashes.PHONE } },
    ...(identityHashes.DOCUMENT
      ? [{ codDocumentHash: { equals: identityHashes.DOCUMENT } } as Prisma.OrderWhereInput]
      : []),
  ];
}

export async function evaluateCodRiskInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    readonly identityHashes: CodIdentityHashes;
    readonly totalCents: bigint;
    readonly shippingEligible: boolean;
    readonly now: Date;
  },
): Promise<CodRiskEvaluation> {
  if (!input.shippingEligible) throw new CodRiskError("SHIPPING_NOT_ELIGIBLE");
  if (typeof input.totalCents !== "bigint" || input.totalCents <= 0n) {
    throw new TypeError("totalCents must be a positive bigint.");
  }
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    throw new TypeError("now must be a valid Date.");
  }
  const identityHashes = normalizeCodIdentityHashes(input.identityHashes);
  const locks = Object.entries(identityHashes).map(
    ([kind, hash]) => `cod-identity:${kind}:${Buffer.from(hash).toString("hex")}`,
  );
  await acquireOperationLocks(tx, locks);
  const identities = identityWhere(identityHashes);
  const [openOrderCount, successfulOrderCount, negativeOrderCount] = await Promise.all([
    tx.order.count({
      where: {
        OR: identities,
        orderStatus: "CONFIRMED",
        paymentStatus: { in: ["UNPAID", "PARTIALLY_PAID"] },
        codRiskStatus: { in: ["APPROVED", "PENDING_REVIEW"] },
        reservationExpiresAt: { gt: input.now },
      },
    }),
    tx.order.count({
      where: {
        OR: identities,
        codRiskStatus: "APPROVED",
        orderStatus: { in: ["CONFIRMED", "COMPLETED"] },
        paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED"] },
        fulfillmentStatus: "FULFILLED",
        paymentAttempts: {
          some: { provider: "COD", codReconciliation: { status: "RECONCILED" } },
        },
      },
    }),
    tx.order.count({
      where: {
        AND: [
          { OR: identities },
          {
            OR: [
              { codRiskStatus: "REJECTED" },
              { orderStatus: "CANCELLED", codRiskStatus: { not: null } },
              {
                paymentAttempts: {
                  some: { provider: "COD", codReconciliation: { status: "DISCREPANCY" } },
                },
              },
            ],
          },
        ],
      },
    }),
  ]);
  const trusted = successfulOrderCount >= 2 && negativeOrderCount === 0;
  const maximumOpenOrders = trusted ? 3 : 1;
  if (openOrderCount >= maximumOpenOrders) throw new CodRiskError("OPEN_ORDER_LIMIT");
  const highValueThreshold = trusted ? 500_000_000n : 100_000_000n;
  const status: CodRiskStatus =
    negativeOrderCount > 0 || input.totalCents > highValueThreshold ? "PENDING_REVIEW" : "APPROVED";
  const reason: CodRiskReason =
    negativeOrderCount > 0
      ? "NEGATIVE_HISTORY"
      : status === "PENDING_REVIEW"
        ? "HIGH_VALUE"
        : "NONE";
  return {
    status,
    reason,
    openOrderCount,
    successfulOrderCount,
    negativeOrderCount,
    identityHashes,
  };
}
