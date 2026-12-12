import { createHash } from "node:crypto";

import { normalizeEmail } from "@mundonettech/core";

import { acquireOperationLocks } from "./inventory-shared.js";
import {
  Prisma,
  type BlockedIdentityKind,
  type CodRiskReason,
  type CodRiskStatus,
} from "./generated/client.js";

export type CodIdentityHashes = Partial<Record<BlockedIdentityKind, Uint8Array>>;

export interface CodIdentitySnapshots {
  readonly email?: string | null;
  readonly phoneE164?: string | null;
  readonly documentNumber?: string | null;
}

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
  return {
    EMAIL: identityHash(input.EMAIL, "EMAIL"),
    PHONE: identityHash(input.PHONE, "PHONE"),
    ...(input.DOCUMENT ? { DOCUMENT: identityHash(input.DOCUMENT, "DOCUMENT") } : {}),
  };
}

interface NormalizedLegacySnapshots {
  readonly email: string | null;
  readonly phoneE164: string | null;
  readonly documentNumber: string | null;
}

function normalizeLegacySnapshots(
  snapshots: CodIdentitySnapshots | undefined,
): NormalizedLegacySnapshots | null {
  if (!snapshots) return null;
  const emailRaw = snapshots.email?.trim() ?? "";
  const email = emailRaw.length > 0 ? normalizeEmail(emailRaw) : null;
  let phoneE164: string | null = null;
  const phoneRaw = snapshots.phoneE164?.trim() ?? "";
  if (phoneRaw.length > 0) {
    const compact = phoneRaw.replace(/[\s()-]/g, "");
    const colombian = /^(?:\+57)?([36][0-9]{9})$/.exec(compact);
    const normalizedPhone = colombian?.[1] ? `+57${colombian[1]}` : compact;
    if (/^\+[1-9][0-9]{7,14}$/.test(normalizedPhone)) {
      phoneE164 = normalizedPhone;
    }
  }
  let documentNumber: string | null = null;
  const documentRaw = snapshots.documentNumber?.trim() ?? "";
  if (documentRaw.length > 0) {
    const compactDoc = documentRaw.toUpperCase().replace(/[.-]/g, "");
    if (/^[A-Z0-9]{3,30}$/.test(compactDoc)) {
      documentNumber = compactDoc;
    }
  }
  if (!email && !phoneE164 && !documentNumber) return null;
  return { email, phoneE164, documentNumber };
}

function snapshotLockHash(kind: string, value: string): string {
  return createHash("sha256").update(`cod-legacy:${kind}:${value}`, "utf8").digest("hex");
}

function riskIdentityWhere(
  identityHashes: CodRiskEvaluation["identityHashes"],
  legacyOrderIds: readonly string[],
): Prisma.OrderWhereInput[] {
  return [
    { codEmailHash: { equals: identityHashes.EMAIL } },
    { codPhoneHash: { equals: identityHashes.PHONE } },
    ...(identityHashes.DOCUMENT
      ? [{ codDocumentHash: { equals: identityHashes.DOCUMENT } } as Prisma.OrderWhereInput]
      : []),
    ...(legacyOrderIds.length > 0
      ? [{ id: { in: [...legacyOrderIds] } } as Prisma.OrderWhereInput]
      : []),
  ];
}

function trustIdentityWhere(
  identityHashes: CodRiskEvaluation["identityHashes"],
): Prisma.OrderWhereInput {
  return {
    codEmailHash: { equals: identityHashes.EMAIL },
    codPhoneHash: { equals: identityHashes.PHONE },
    ...(identityHashes.DOCUMENT
      ? { codDocumentHash: { equals: identityHashes.DOCUMENT } }
      : { codDocumentHash: null }),
  };
}

async function findMatchingUnhashedLegacyOrderIds(
  tx: Prisma.TransactionClient,
  snapshots: NormalizedLegacySnapshots | null,
  excludeOrderId?: string,
): Promise<string[]> {
  if (!snapshots) return [];
  const predicates: Prisma.Sql[] = [];
  if (snapshots.email) {
    predicates.push(Prisma.sql`lower(btrim("emailSnapshot")) = ${snapshots.email}`);
  }
  if (snapshots.phoneE164) {
    predicates.push(
      Prisma.sql`(CASE
        WHEN regexp_replace(btrim("phoneE164Snapshot"), '[\\s()-]+', '', 'g') ~ '^[36][0-9]{9}$'
          THEN '+57' || regexp_replace(btrim("phoneE164Snapshot"), '[\\s()-]+', '', 'g')
        ELSE regexp_replace(btrim("phoneE164Snapshot"), '[\\s()-]+', '', 'g')
      END) = ${snapshots.phoneE164}`,
    );
  }
  if (snapshots.documentNumber) {
    predicates.push(
      Prisma.sql`replace(replace(upper(btrim("buyerDocumentNumberSnapshot")), '.', ''), '-', '') = ${snapshots.documentNumber}`,
    );
  }
  if (predicates.length === 0) return [];
  const exclusion = excludeOrderId ? Prisma.sql`AND "id" <> ${excludeOrderId}::uuid` : Prisma.empty;
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id"::text AS "id"
    FROM "Order"
    WHERE "codRiskReason" = 'LEGACY'
      AND "anonymizedAt" IS NULL
      AND (
        "codEmailHash" IS NULL
        OR "codPhoneHash" IS NULL
        OR ("buyerDocumentNumberSnapshot" IS NOT NULL AND "codDocumentHash" IS NULL)
      )
      ${exclusion}
      AND (${Prisma.join(predicates, " OR ")})
  `);
  return rows.map((row) => row.id);
}

export async function evaluateCodRiskInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    readonly identityHashes: CodIdentityHashes;
    readonly identitySnapshots?: CodIdentitySnapshots;
    readonly excludeOrderId?: string;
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
  const legacySnapshots = normalizeLegacySnapshots(input.identitySnapshots);
  const locks = [
    ...Object.entries(identityHashes).map(
      ([kind, hash]) => `cod-identity:${kind}:${Buffer.from(hash).toString("hex")}`,
    ),
    ...(legacySnapshots?.email
      ? [`cod-legacy:EMAIL:${snapshotLockHash("EMAIL", legacySnapshots.email)}`]
      : []),
    ...(legacySnapshots?.phoneE164
      ? [`cod-legacy:PHONE:${snapshotLockHash("PHONE", legacySnapshots.phoneE164)}`]
      : []),
    ...(legacySnapshots?.documentNumber
      ? [`cod-legacy:DOCUMENT:${snapshotLockHash("DOCUMENT", legacySnapshots.documentNumber)}`]
      : []),
  ];
  await acquireOperationLocks(tx, locks);
  const legacyOrderIds = await findMatchingUnhashedLegacyOrderIds(
    tx,
    legacySnapshots,
    input.excludeOrderId,
  );
  const riskIdentities = riskIdentityWhere(identityHashes, legacyOrderIds);
  const trustIdentity = trustIdentityWhere(identityHashes);
  const exclusion = input.excludeOrderId ? { id: { not: input.excludeOrderId } } : {};
  const activeOpenExposure: Prisma.OrderWhereInput = {
    OR: [
      { reservationExpiresAt: { gt: input.now } },
      { fulfillmentStatus: { in: ["PARTIALLY_FULFILLED", "FULFILLED"] } },
      { fulfillments: { some: { status: { notIn: ["PENDING", "CANCELLED"] } } } },
      { shipments: { some: { status: { notIn: ["PENDING", "CANCELLED"] } } } },
      { shipments: { some: { status: { not: "CANCELLED" }, packages: { some: {} } } } },
      {
        paymentAttempts: {
          some: {
            provider: "COD",
            codReconciliation: { status: { in: ["COLLECTED", "REMITTED", "DISCREPANCY"] } },
          },
        },
      },
    ],
  };
  const [openOrderCount, successfulOrderCount, negativeOrderCount] = await Promise.all([
    tx.order.count({
      where: {
        ...exclusion,
        orderStatus: "CONFIRMED",
        paymentStatus: { in: ["UNPAID", "PARTIALLY_PAID"] },
        codRiskStatus: { in: ["APPROVED", "PENDING_REVIEW"] },
        AND: [{ OR: riskIdentities }, activeOpenExposure],
      },
    }),
    tx.order.count({
      where: {
        ...exclusion,
        ...trustIdentity,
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
        ...exclusion,
        AND: [
          { OR: riskIdentities },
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
