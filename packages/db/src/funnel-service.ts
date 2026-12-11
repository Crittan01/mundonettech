import { createHash } from "node:crypto";

import { assertMoney, hasAdminPermission, isAdminRole } from "@mundonettech/core";

import { assertUuid, hasUniqueViolation } from "./inventory-shared.js";
import { notificationWhereForRole } from "./operations-service.js";
import type { DashboardSnapshot } from "./operations-types.js";
import type { DatabaseExecutor } from "./primitives.js";
import { IdempotencyStatus, type PrismaClient } from "./generated/client.js";
import { acquireIdempotencyKey, completeIdempotencyKey, databaseNow } from "./primitives.js";

export interface FunnelCounters {
  readonly pageViews?: bigint;
  readonly productViews?: bigint;
  readonly cartAdditions?: bigint;
  readonly checkoutStarts?: bigint;
  readonly ordersConfirmed?: bigint;
  readonly ordersPaid?: bigint;
}

export type PublicFunnelEvent = "page_view" | "product_view" | "cart_addition" | "checkout_start";

export class FunnelEventConflictError extends Error {
  constructor() {
    super("The public funnel event conflicts with an existing event.");
    this.name = "FunnelEventConflictError";
  }
}

const fields = [
  "pageViews",
  "productViews",
  "cartAdditions",
  "checkoutStarts",
  "ordersConfirmed",
  "ordersPaid",
] as const;

type FunnelField = (typeof fields)[number];

function publicCounter(event: PublicFunnelEvent): FunnelCounters {
  switch (event) {
    case "page_view":
      return { pageViews: 1n };
    case "product_view":
      return { productViews: 1n };
    case "cart_addition":
      return { cartAdditions: 1n };
    case "checkout_start":
      return { checkoutStarts: 1n };
  }
}

function eventDigest(value: string): Uint8Array<ArrayBuffer> {
  return createHash("sha256").update(value, "utf8").digest();
}

function validated(counters: FunnelCounters): Required<FunnelCounters> {
  if (typeof counters !== "object" || counters === null || Array.isArray(counters)) {
    throw new TypeError("Funnel counters must be an object.");
  }
  if (Object.keys(counters).some((key) => !fields.includes(key as FunnelField))) {
    throw new TypeError("Unknown funnel counter.");
  }
  const result = Object.fromEntries(
    fields.map((field) => [field, counters[field] ?? 0n]),
  ) as Record<FunnelField, bigint>;
  let total = 0n;
  for (const field of fields) {
    const value = result[field];
    if (typeof value !== "bigint" || value < 0n) {
      throw new TypeError(`${field} must be a non-negative BigInt.`);
    }
    assertMoney(value, field);
    total += value;
  }
  if (total === 0n) throw new RangeError("A funnel batch must increment at least one counter.");
  return result;
}

export async function recordDailyFunnelCounters(
  db: DatabaseExecutor,
  counters: FunnelCounters,
): Promise<void> {
  const values = validated(counters);
  await db.$executeRaw`
    INSERT INTO "DailyFunnelMetric" (
      "metricDate", "source", "pageViews", "productViews", "cartAdditions",
      "checkoutStarts", "ordersConfirmed", "ordersPaid"
    ) VALUES (
      (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date, 'STOREFRONT',
      ${values.pageViews}, ${values.productViews}, ${values.cartAdditions},
      ${values.checkoutStarts}, ${values.ordersConfirmed}, ${values.ordersPaid}
    )
    ON CONFLICT ("metricDate", "source") DO UPDATE SET
      "pageViews" = "DailyFunnelMetric"."pageViews" + EXCLUDED."pageViews",
      "productViews" = "DailyFunnelMetric"."productViews" + EXCLUDED."productViews",
      "cartAdditions" = "DailyFunnelMetric"."cartAdditions" + EXCLUDED."cartAdditions",
      "checkoutStarts" = "DailyFunnelMetric"."checkoutStarts" + EXCLUDED."checkoutStarts",
      "ordersConfirmed" = "DailyFunnelMetric"."ordersConfirmed" + EXCLUDED."ordersConfirmed",
      "ordersPaid" = "DailyFunnelMetric"."ordersPaid" + EXCLUDED."ordersPaid"
  `;
}

function ratio(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  const value = (numerator * 10_000n) / denominator;
  return value > 2_147_483_647n ? 2_147_483_647 : Number(value);
}

export class FunnelService {
  constructor(private readonly db: PrismaClient) {}

  async recordPublicEvent(options: {
    readonly eventId: string;
    readonly event: PublicFunnelEvent;
  }): Promise<{ readonly replayed: boolean }> {
    assertUuid(options.eventId, "eventId");
    if (!["page_view", "product_view", "cart_addition", "checkout_start"].includes(options.event)) {
      throw new TypeError("Unknown public funnel event.");
    }
    const keyHash = eventDigest(options.eventId);
    const subjectHash = eventDigest("storefront-public-funnel-v1");
    const requestHash = eventDigest(`${options.eventId}:${options.event}`);
    try {
      return await this.db.$transaction(async (tx) => {
        const now = await databaseNow(tx);
        const acquired = await acquireIdempotencyKey(tx, {
          scope: "public-funnel-event-v1",
          keyHash,
          subjectHash,
          requestHash,
          expiresAt: new Date(now.getTime() + 7 * 24 * 3_600_000),
          now,
        });
        if (!acquired.acquired) {
          if (
            acquired.status === IdempotencyStatus.SUCCEEDED &&
            acquired.resultType === "PublicFunnelEvent" &&
            acquired.resultId === options.event
          ) {
            return { replayed: true };
          }
          throw new FunnelEventConflictError();
        }
        await recordDailyFunnelCounters(tx, publicCounter(options.event));
        const completed = await completeIdempotencyKey(tx, {
          scope: "public-funnel-event-v1",
          keyHash,
          subjectHash,
          requestHash,
          status: IdempotencyStatus.SUCCEEDED,
          responseStatus: 202,
          resultType: "PublicFunnelEvent",
          resultId: options.event,
          now,
        });
        if (!completed) throw new Error("Unable to seal the public funnel event.");
        return { replayed: false };
      });
    } catch (error) {
      if (hasUniqueViolation(error)) throw new FunnelEventConflictError();
      throw error;
    }
  }

  async dashboard(adminUserId: string, dayCount = 30): Promise<DashboardSnapshot> {
    assertUuid(adminUserId, "adminUserId");
    if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 366) {
      throw new RangeError("dayCount must be between 1 and 366.");
    }
    const actor = await this.db.adminUser.findFirst({
      where: { id: adminUserId, status: "ACTIVE", deletedAt: null },
      select: { role: true },
    });
    if (!actor || !isAdminRole(actor.role) || !hasAdminPermission(actor.role, "dashboard:read")) {
      throw new Error("Active administrator not found.");
    }
    const [days, unreadNotifications] = await Promise.all([
      this.db.$queryRaw<
        Array<{
          metricDate: string;
          pageViews: bigint;
          productViews: bigint;
          cartAdditions: bigint;
          checkoutStarts: bigint;
          ordersConfirmed: bigint;
          ordersPaid: bigint;
        }>
      >`
        SELECT day."metricDate"::date::text AS "metricDate",
          COALESCE(metric."pageViews", 0) AS "pageViews",
          COALESCE(metric."productViews", 0) AS "productViews",
          COALESCE(metric."cartAdditions", 0) AS "cartAdditions",
          COALESCE(metric."checkoutStarts", 0) AS "checkoutStarts",
          COALESCE(metric."ordersConfirmed", 0) AS "ordersConfirmed",
          COALESCE(metric."ordersPaid", 0) AS "ordersPaid"
        FROM generate_series(
          (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date - (${dayCount - 1}::int),
          (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date,
          INTERVAL '1 day'
        ) AS day("metricDate")
        LEFT JOIN "DailyFunnelMetric" metric
          ON metric."metricDate" = day."metricDate"::date AND metric."source" = 'STOREFRONT'
        ORDER BY day."metricDate"
      `,
      this.db.notification.count({
        where: {
          AND: [
            { resolvedAt: null, reads: { none: { adminUserId } } },
            notificationWhereForRole(actor.role),
          ],
        },
      }),
    ]);
    const totals = days.reduce(
      (sum, day) => ({
        pageViews: sum.pageViews + BigInt(day.pageViews),
        productViews: sum.productViews + BigInt(day.productViews),
        cartAdditions: sum.cartAdditions + BigInt(day.cartAdditions),
        checkoutStarts: sum.checkoutStarts + BigInt(day.checkoutStarts),
        ordersConfirmed: sum.ordersConfirmed + BigInt(day.ordersConfirmed),
        ordersPaid: sum.ordersPaid + BigInt(day.ordersPaid),
      }),
      {
        pageViews: 0n,
        productViews: 0n,
        cartAdditions: 0n,
        checkoutStarts: 0n,
        ordersConfirmed: 0n,
        ordersPaid: 0n,
      },
    );
    return {
      days: days.map((day) => ({
        metricDate: day.metricDate.slice(0, 10),
        pageViews: day.pageViews.toString(),
        productViews: day.productViews.toString(),
        cartAdditions: day.cartAdditions.toString(),
        checkoutStarts: day.checkoutStarts.toString(),
        ordersConfirmed: day.ordersConfirmed.toString(),
        ordersPaid: day.ordersPaid.toString(),
      })),
      totals: Object.fromEntries(
        fields.map((field) => [field, totals[field].toString()]),
      ) as DashboardSnapshot["totals"],
      productToCartBps: ratio(totals.cartAdditions, totals.productViews),
      checkoutToOrderBps: ratio(totals.ordersConfirmed, totals.checkoutStarts),
      orderToPaidBps: ratio(totals.ordersPaid, totals.ordersConfirmed),
      unreadNotifications,
    };
  }
}
