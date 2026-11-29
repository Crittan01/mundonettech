import { createHash } from "node:crypto";

import { normalizeEmail } from "@mundonettech/core";

import { queryCatalogAvailability, toCatalogMedia } from "./catalog-service.js";
import type { CatalogMedia, CatalogVariantOptionItem } from "./catalog-types.js";
import type { PrismaClient } from "./generated/client.js";
import {
  acquireOperationLocks,
  assertUuid,
  hasUniqueViolation,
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
              orderBy: [{ optionDefinition: { position: "asc" } }],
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
      await acquireOperationLocks(tx, [`wishlist:${validCustomerId}`]);
      const customer = await tx.customer.findFirst({
        where: { id: validCustomerId, status: "ACTIVE", deletedAt: null },
        select: { id: true },
      });
      if (!customer) {
        throw new CatalogEngagementError("FORBIDDEN", "Customer account is not active.");
      }

      const existing = await tx.wishlistItem.findUnique({
        where: { customerId_variantId: { customerId: validCustomerId, variantId: validVariantId } },
        select: { id: true },
      });

      if (mode === "remove" || (mode === "toggle" && existing)) {
        if (existing) {
          await tx.wishlistItem.delete({ where: { id: existing.id } });
        }
        const totalCount = await tx.wishlistItem.count({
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
        });
        return { saved: false, variantId: validVariantId, totalCount };
      }

      const variant = await tx.productVariant.findUnique({
        where: { id: validVariantId },
        include: {
          product: {
            include: {
              brand: { select: { deletedAt: true } },
              category: { select: { deletedAt: true } },
            },
          },
        },
      });
      if (!variant || !isSellableVariant(variant)) {
        throw new CatalogEngagementError(
          "NOT_FOUND",
          "The requested variant is not available in the catalog.",
        );
      }

      if (!existing) {
        const currentCount = await tx.wishlistItem.count({
          where: { customerId: validCustomerId },
        });
        if (currentCount >= MAX_WISHLIST_ITEMS) {
          throw new CatalogEngagementError(
            "CONFLICT",
            `Wishlist limit of ${MAX_WISHLIST_ITEMS} items has been reached.`,
          );
        }
        try {
          await tx.wishlistItem.create({
            data: { customerId: validCustomerId, variantId: validVariantId },
          });
        } catch (error) {
          if (!hasUniqueViolation(error)) throw error;
        }
      }

      const totalCount = await tx.wishlistItem.count({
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
      });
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
      await acquireOperationLocks(tx, [`back-in-stock:${validVariantId}:${normalizedEmail}`]);
      const variant = await tx.productVariant.findUnique({
        where: { id: validVariantId },
        include: {
          product: {
            include: {
              brand: { select: { deletedAt: true } },
              category: { select: { deletedAt: true } },
            },
          },
        },
      });
      if (!variant || !isSellableVariant(variant)) {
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

      let activeCustomerId: string | null = null;
      if (requestedCustomerId) {
        const customer = await tx.customer.findFirst({
          where: { id: requestedCustomerId, status: "ACTIVE", deletedAt: null },
          select: { id: true },
        });
        if (customer) activeCustomerId = customer.id;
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

      try {
        const created = await tx.backInStockSubscription.create({
          data: {
            customerId: activeCustomerId,
            variantId: validVariantId,
            email: normalizedEmail,
            consentProofHash,
            status: "ACTIVE",
            notificationCount: 0,
            subscribedAt: now,
          },
          select: { id: true },
        });
        return { id: created.id, status: "SUBSCRIBED", variantId: validVariantId };
      } catch (error) {
        if (hasUniqueViolation(error)) {
          const raced = await tx.backInStockSubscription.findFirst({
            where: { variantId: validVariantId, email: normalizedEmail, status: "ACTIVE" },
            select: { id: true },
          });
          if (raced) {
            return { id: raced.id, status: "ALREADY_SUBSCRIBED", variantId: validVariantId };
          }
        }
        throw error;
      }
    });
  }
}
