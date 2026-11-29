import { createHash } from "node:crypto";

import { normalizeEmail } from "@mundonettech/core";

import { queryCatalogAvailability, toCatalogMedia } from "./catalog-service.js";
import type { CatalogMedia, CatalogVariantOptionItem } from "./catalog-types.js";
import type { Prisma, PrismaClient } from "./generated/client.js";
import {
  acquireOperationLocks,
  assertUuid,
  inInventoryTransaction,
  isSellableVariant,
} from "./inventory-shared.js";

export type CatalogEngagementErrorCode = "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" | "VALIDATION";

export class CatalogEngagementError extends Error {
  constructor(
    readonly code: CatalogEngagementErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CatalogEngagementError";
  }
}

export interface WishlistProductEntry {
  readonly id: string;
  readonly variantId: string;
  readonly createdAt: string;
  readonly sku: string;
  readonly priceCents: string;
  readonly compareAtPriceCents: string | null;
  readonly available: number;
  readonly options: readonly CatalogVariantOptionItem[];
  readonly product: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly shortDescription: string | null;
    readonly brand: { readonly slug: string; readonly name: string };
    readonly category: { readonly slug: string; readonly name: string };
    readonly media: readonly CatalogMedia[];
  };
}

export interface BackInStockInput {
  readonly variantId: string;
  readonly email: string;
  readonly consentAccepted: boolean;
  readonly customerId?: string | null;
  readonly ipHash: Uint8Array;
  readonly userAgentHash?: Uint8Array | null;
}

export type WishlistToggleMode = "toggle" | "add" | "remove";

const MAX_WISHLIST_ITEMS = 200;
const emailSyntaxPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireUuid(value: string, field: string): string {
  try {
    return assertUuid(value, field);
  } catch {
    throw new CatalogEngagementError("VALIDATION", `${field} must be a valid UUID.`);
  }
}

function requireEmail(raw: string): string {
  try {
    const normalized = normalizeEmail(raw);
    if (!emailSyntaxPattern.test(normalized) || normalized.length > 320) {
      throw new Error("invalid");
    }
    return normalized;
  } catch {
    throw new CatalogEngagementError("VALIDATION", "Email address is not valid.");
  }
}

function tryNormalizeEmail(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  try {
    const normalized = normalizeEmail(raw);
    if (!emailSyntaxPattern.test(normalized) || normalized.length > 320) return null;
    return normalized;
  } catch {
    return null;
  }
}

export async function cancelAndAnonymizeBackInStockForEmailsInTransaction(
  tx: Prisma.TransactionClient,
  emails: readonly (string | null | undefined)[],
  options: {
    readonly anonymizedEmail: string;
    readonly customerId?: string | null;
    readonly now: Date;
  },
): Promise<number> {
  const uniqueEmails = new Set<string>();
  for (const raw of emails) {
    const normalized = tryNormalizeEmail(raw);
    if (normalized) uniqueEmails.add(normalized);
  }
  const orConditions: Prisma.BackInStockSubscriptionWhereInput[] = [];
  if (options.customerId) {
    orConditions.push({ customerId: options.customerId });
  }
  if (uniqueEmails.size > 0) {
    orConditions.push({ email: { in: [...uniqueEmails].sort() } });
  }
  if (orConditions.length === 0) return 0;

  const updated = await tx.backInStockSubscription.updateMany({
    where: { OR: orConditions },
    data: {
      customerId: null,
      email: options.anonymizedEmail,
      status: "CANCELLED",
      cancelledAt: options.now,
    },
  });
  return updated.count;
}

async function lockSellableVariantForShare(
  tx: Prisma.TransactionClient,
  variantId: string,
): Promise<boolean> {
  const target = await tx.productVariant.findUnique({
    where: { id: variantId },
    select: {
      id: true,
      product: { select: { id: true, brandId: true, categoryId: true } },
    },
  });
  if (!target) return false;
  const brandRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Brand"
    WHERE "id" = ${target.product.brandId}::uuid AND "deletedAt" IS NULL
    FOR SHARE
  `;
  if (!brandRows[0]) return false;
  const categoryRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Category"
    WHERE "id" = ${target.product.categoryId}::uuid AND "deletedAt" IS NULL
    FOR SHARE
  `;
  if (!categoryRows[0]) return false;
  const productRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Product"
    WHERE "id" = ${target.product.id}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
    FOR SHARE
  `;
  if (!productRows[0]) return false;
  const variantRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ProductVariant"
    WHERE "id" = ${variantId}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
    FOR SHARE
  `;
  if (!variantRows[0]) return false;

  const locked = await tx.productVariant.findUnique({
    where: { id: variantId },
    include: {
      product: {
        include: {
          brand: { select: { deletedAt: true } },
          category: { select: { deletedAt: true } },
        },
      },
    },
  });
  return locked !== null && isSellableVariant(locked);
}

export class CatalogEngagementService {
  constructor(private readonly db: PrismaClient) {}

  async listWishlistVariantIds(customerId: string): Promise<string[]> {
    const validCustomerId = requireUuid(customerId, "customerId");
    const customer = await this.db.customer.findFirst({
      where: { id: validCustomerId, status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    if (!customer) {
      throw new CatalogEngagementError("FORBIDDEN", "Customer account is not active.");
    }
    const items = await this.db.wishlistItem.findMany({
      where: {
        customerId: validCustomerId,
        variant: {
          status: "ACTIVE",
          deletedAt: null,
          product: {
            status: "ACTIVE",
            deletedAt: null,
            brand: { deletedAt: null },
            category: { deletedAt: null },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { variantId: true },
    });
    return items.map((item) => item.variantId);
  }

  async listWishlistItems(customerId: string): Promise<WishlistProductEntry[]> {
    const validCustomerId = requireUuid(customerId, "customerId");
    const customer = await this.db.customer.findFirst({
      where: { id: validCustomerId, status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    if (!customer) {
      throw new CatalogEngagementError("FORBIDDEN", "Customer account is not active.");
    }
    const rows = await this.db.wishlistItem.findMany({
      where: {
        customerId: validCustomerId,
        variant: {
          status: "ACTIVE",
          deletedAt: null,
          product: {
            status: "ACTIVE",
            deletedAt: null,
            brand: { deletedAt: null },
            category: { deletedAt: null },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        variant: {
          omit: { costCents: true },
          include: {
            optionLinks: {
              include: { optionDefinition: true, optionValue: true },
              orderBy: [{ optionDefinition: { position: "asc" } }, { id: "asc" }],
            },
            product: {
              include: {
                brand: { select: { slug: true, name: true } },
                category: { select: { slug: true, name: true } },
                media: {
                  where: { status: "READY", deletedAt: null },
                  orderBy: [{ position: "asc" }, { id: "asc" }],
                },
              },
            },
          },
        },
      },
    });
    if (rows.length === 0) return [];
    const availability = await queryCatalogAvailability(
      this.db,
      rows.map((row) => row.variantId),
    );
    return rows.map((row) => {
      const { variant } = row;
      const compareAtPriceCents =
        variant.compareAtPriceCents !== null && variant.compareAtPriceCents > variant.priceCents
          ? variant.compareAtPriceCents.toString()
          : null;
      const filteredMedia = variant.product.media
        .filter((media) => media.variantId === null || media.variantId === variant.id)
        .map(toCatalogMedia);
      return {
        id: row.id,
        variantId: variant.id,
        createdAt: row.createdAt.toISOString(),
        sku: variant.sku,
        priceCents: variant.priceCents.toString(),
        compareAtPriceCents,
        available: availability.get(variant.id) ?? 0,
        options: variant.optionLinks.map((link) => ({
          key: link.optionDefinition.key,
          name: link.optionDefinition.name,
          displayType: link.optionDefinition.displayType,
          label: link.optionValue.label,
          value: link.optionValue.value,
          hexColor: link.optionValue.hexColor,
        })),
        product: {
          id: variant.product.id,
          slug: variant.product.slug,
          name: variant.product.name,
          shortDescription: variant.product.shortDescription,
          brand: { slug: variant.product.brand.slug, name: variant.product.brand.name },
          category: { slug: variant.product.category.slug, name: variant.product.category.name },
          media: filteredMedia,
        },
      };
    });
  }

  async toggleWishlistItem(
    customerId: string,
    variantId: string,
    mode: WishlistToggleMode = "toggle",
  ): Promise<{ readonly saved: boolean; readonly variantId: string; readonly totalCount: number }> {
    const validCustomerId = requireUuid(customerId, "customerId");
    const validVariantId = requireUuid(variantId, "variantId");
    if (mode !== "toggle" && mode !== "add" && mode !== "remove") {
      throw new CatalogEngagementError("VALIDATION", "Wishlist toggle mode is invalid.");
    }

    return inInventoryTransaction(this.db, async (tx) => {
      const activeCustomerRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Customer"
        WHERE "id" = ${validCustomerId}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
        FOR SHARE
      `;
      if (!activeCustomerRows[0]) {
        throw new CatalogEngagementError("FORBIDDEN", "Customer account is not active.");
      }
      await acquireOperationLocks(tx, [`wishlist:${validCustomerId}`]);

      const sellableWishlistWhere: Prisma.WishlistItemWhereInput = {
        customerId: validCustomerId,
        variant: {
          status: "ACTIVE",
          deletedAt: null,
          product: {
            status: "ACTIVE",
            deletedAt: null,
            brand: { deletedAt: null },
            category: { deletedAt: null },
          },
        },
      };

      const existing = await tx.wishlistItem.findUnique({
        where: { customerId_variantId: { customerId: validCustomerId, variantId: validVariantId } },
        select: { id: true },
      });

      if (mode === "remove" || (mode === "toggle" && existing)) {
        if (existing) {
          await tx.wishlistItem.delete({ where: { id: existing.id } });
        }
        const totalCount = await tx.wishlistItem.count({ where: sellableWishlistWhere });
        return { saved: false, variantId: validVariantId, totalCount };
      }

      const sellable = await lockSellableVariantForShare(tx, validVariantId);
      if (!sellable) {
        throw new CatalogEngagementError(
          "NOT_FOUND",
          "The requested variant is not available in the catalog.",
        );
      }

      if (!existing) {
        let currentCount = await tx.wishlistItem.count({
          where: { customerId: validCustomerId },
        });
        if (currentCount >= MAX_WISHLIST_ITEMS) {
          await tx.wishlistItem.deleteMany({
            where: {
              customerId: validCustomerId,
              NOT: {
                variant: {
                  status: "ACTIVE",
                  deletedAt: null,
                  product: {
                    status: "ACTIVE",
                    deletedAt: null,
                    brand: { deletedAt: null },
                    category: { deletedAt: null },
                  },
                },
              },
            },
          });
          currentCount = await tx.wishlistItem.count({ where: sellableWishlistWhere });
          if (currentCount >= MAX_WISHLIST_ITEMS) {
            throw new CatalogEngagementError(
              "CONFLICT",
              `Wishlist limit of ${MAX_WISHLIST_ITEMS} items has been reached.`,
            );
          }
        }
        await tx.wishlistItem.createMany({
          data: [{ customerId: validCustomerId, variantId: validVariantId }],
          skipDuplicates: true,
        });
      }

      const totalCount = await tx.wishlistItem.count({ where: sellableWishlistWhere });
      return { saved: true, variantId: validVariantId, totalCount };
    });
  }

  async subscribeBackInStock(input: BackInStockInput): Promise<{
    readonly id: string;
    readonly status: "SUBSCRIBED" | "ALREADY_SUBSCRIBED";
    readonly variantId: string;
  }> {
    const validVariantId = requireUuid(input.variantId, "variantId");
    const normalizedEmail = requireEmail(input.email);
    if (input.consentAccepted !== true) {
      throw new CatalogEngagementError(
        "VALIDATION",
        "Ley 1581 consent is required to subscribe for restock notifications.",
      );
    }
    if (!(input.ipHash instanceof Uint8Array) || input.ipHash.byteLength !== 32) {
      throw new CatalogEngagementError("VALIDATION", "ipHash must be a 32-byte SHA-256 digest.");
    }
    if (
      input.userAgentHash !== undefined &&
      input.userAgentHash !== null &&
      (!(input.userAgentHash instanceof Uint8Array) || input.userAgentHash.byteLength !== 32)
    ) {
      throw new CatalogEngagementError(
        "VALIDATION",
        "userAgentHash must be a 32-byte SHA-256 digest.",
      );
    }
    const requestedCustomerId = input.customerId
      ? requireUuid(input.customerId, "customerId")
      : null;

    return inInventoryTransaction(this.db, async (tx) => {
      let activeCustomerId: string | null = null;
      if (requestedCustomerId) {
        const customerRows = await tx.$queryRaw<Array<{ id: string; email: string }>>`
          SELECT "id", "email" FROM "Customer"
          WHERE "id" = ${requestedCustomerId}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
          FOR SHARE
        `;
        const customer = customerRows[0];
        if (customer && tryNormalizeEmail(customer.email) === normalizedEmail) {
          activeCustomerId = customer.id;
        }
      }

      await acquireOperationLocks(tx, [`back-in-stock:${validVariantId}:${normalizedEmail}`]);

      const sellable = await lockSellableVariantForShare(tx, validVariantId);
      if (!sellable) {
        throw new CatalogEngagementError(
          "NOT_FOUND",
          "The requested variant is not available in the catalog.",
        );
      }

      const availability = await queryCatalogAvailability(tx, [validVariantId]);
      const available = availability.get(validVariantId) ?? 0;
      if (available > 0) {
        throw new CatalogEngagementError("CONFLICT", "This variant is currently in stock.");
      }

      const existing = await tx.backInStockSubscription.findFirst({
        where: { variantId: validVariantId, email: normalizedEmail, status: "ACTIVE" },
        select: { id: true },
      });
      if (existing) {
        return { id: existing.id, status: "ALREADY_SUBSCRIBED", variantId: validVariantId };
      }

      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
      const now = nowRows[0]!.now;
      const consentProofHash = createHash("sha256")
        .update(
          JSON.stringify({
            purpose: "BACK_IN_STOCK",
            variantId: validVariantId,
            email: normalizedEmail,
            ipHex: Buffer.from(input.ipHash).toString("hex"),
            uaHex: input.userAgentHash ? Buffer.from(input.userAgentHash).toString("hex") : null,
            acceptedAt: now.toISOString(),
          }),
        )
        .digest();

      const inserted = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "BackInStockSubscription" (
          "id",
          "customerId",
          "variantId",
          "email",
          "consentProofHash",
          "status",
          "notificationCount",
          "subscribedAt",
          "updatedAt"
        )
        VALUES (
          gen_random_uuid(),
          ${activeCustomerId}::uuid,
          ${validVariantId}::uuid,
          ${normalizedEmail},
          ${consentProofHash},
          'ACTIVE'::"SubscriptionStatus",
          0,
          ${now},
          ${now}
        )
        ON CONFLICT ("variantId", "email") WHERE "status" = 'ACTIVE' DO NOTHING
        RETURNING "id"
      `;
      if (inserted[0]) {
        return { id: inserted[0].id, status: "SUBSCRIBED", variantId: validVariantId };
      }
      const raced = await tx.backInStockSubscription.findFirst({
        where: { variantId: validVariantId, email: normalizedEmail, status: "ACTIVE" },
        select: { id: true },
      });
      if (raced) {
        return { id: raced.id, status: "ALREADY_SUBSCRIBED", variantId: validVariantId };
      }
      throw new CatalogEngagementError("CONFLICT", "Could not persist back-in-stock subscription.");
    });
  }
}
