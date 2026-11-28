import "server-only";

import { resolveStorefrontConfig, type ResolvedAnnouncementBar } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { cacheLife, cacheTag } from "next/cache";

import { getDatabase } from "@/lib/db";

const storefrontLife = { stale: 30, revalidate: 60, expire: 3600 } as const;

export interface StorefrontPublicSettings {
  readonly privacyPolicyVersion: string;
  readonly announcementBar: ResolvedAnnouncementBar;
}

export interface StorefrontNavCategoryChild {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly productCount: number;
}

export interface StorefrontNavCategory {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly productCount: number;
  readonly children: readonly StorefrontNavCategoryChild[];
}

export interface StorefrontNavBrand {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly productCount: number;
}

export interface StorefrontNavigationData {
  readonly categories: readonly StorefrontNavCategory[];
  readonly brands: readonly StorefrontNavBrand[];
  readonly totalActiveProducts: number;
}

export async function getStorefrontPublicSettings(): Promise<StorefrontPublicSettings> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("storefront:settings");

  const stored = await getDatabase().storeSettings.findUnique({
    where: { key: "default" },
    select: { privacyPolicyVersion: true, storefrontConfig: true },
  });

  const privacyPolicyVersion =
    stored?.privacyPolicyVersion?.trim() || storeConfig.storefront.privacyPolicyVersion;
  const resolved = resolveStorefrontConfig(stored?.storefrontConfig, {
    announcementBar: storeConfig.storefront.announcementBar,
  });

  return {
    privacyPolicyVersion,
    announcementBar: resolved.announcementBar,
  };
}

export async function getStorefrontNavigationData(): Promise<StorefrontNavigationData> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("catalog");

  const db = getDatabase();
  const activeProductWhere = {
    status: "ACTIVE" as const,
    deletedAt: null,
    variants: { some: { status: "ACTIVE" as const, deletedAt: null } },
  };

  const [categories, brands, totalActiveProducts] = await Promise.all([
    db.category.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        slug: true,
        name: true,
        parentId: true,
        position: true,
        _count: { select: { products: { where: activeProductWhere } } },
      },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      take: 80,
    }),
    db.brand.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        slug: true,
        name: true,
        _count: { select: { products: { where: activeProductWhere } } },
      },
      orderBy: [{ name: "asc" }],
      take: 40,
    }),
    db.product.count({ where: activeProductWhere }),
  ]);

  const byParent = new Map<string | null, typeof categories>();
  for (const category of categories) {
    const list = byParent.get(category.parentId) ?? [];
    list.push(category);
    byParent.set(category.parentId, list);
  }

  const roots = byParent.get(null) ?? [];
  const structuredCategories: StorefrontNavCategory[] = roots
    .map((root) => {
      const children = (byParent.get(root.id) ?? []).map((child) => ({
        id: child.id,
        slug: child.slug,
        name: child.name,
        productCount: child._count.products,
      }));
      const childrenTotal = children.reduce((sum, child) => sum + child.productCount, 0);
      return {
        id: root.id,
        slug: root.slug,
        name: root.name,
        productCount: root._count.products + childrenTotal,
        children,
      };
    })
    .sort(
      (left, right) =>
        right.productCount - left.productCount || left.name.localeCompare(right.name, "es-CO"),
    )
    .slice(0, 12);

  const structuredBrands: StorefrontNavBrand[] = brands
    .map((brand) => ({
      id: brand.id,
      slug: brand.slug,
      name: brand.name,
      productCount: brand._count.products,
    }))
    .sort(
      (left, right) =>
        right.productCount - left.productCount || left.name.localeCompare(right.name, "es-CO"),
    )
    .slice(0, 12);

  return {
    categories: structuredCategories,
    brands: structuredBrands,
    totalActiveProducts,
  };
}
