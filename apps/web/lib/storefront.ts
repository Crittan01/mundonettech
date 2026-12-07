import "server-only";

import {
  buildCanonicalStoreTokens,
  interpolateOptionalCmsText,
  renderCmsBlock,
  resolveStorefrontConfig,
  type CmsTokens,
  type ResolvedAnnouncementBar,
  type ResolvedFooterConfig,
  type ResolvedLegalIdentityConfig,
  type ResolvedPaymentMethodsConfig,
  type ResolvedPoliciesConfig,
  type ResolvedPromoBannerConfig,
  type ResolvedWhatsAppConfig,
} from "@mundonettech/cms";
import { legalConfig } from "@mundonettech/config/legal";
import { storeConfig } from "@mundonettech/config/store";
import { cacheLife, cacheTag } from "next/cache";

import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";

const storefrontLife = { stale: 300, revalidate: 60, expire: 3600 } as const;

export interface PublicLocalDeliveryZoneSummary {
  readonly code: string;
  readonly name: string;
  readonly municipalityCodes: readonly string[];
  readonly baseFeeCents: string;
  readonly freeShippingThresholdCents: string | null;
  readonly cutoffMinutes: number;
  readonly deliveryPromiseMinutes: number;
}

export interface PublicDaneMunicipalityOption {
  readonly code: string;
  readonly name: string;
  readonly departmentCode: string;
  readonly departmentName: string;
}

export interface PublicShippingEstimateConfig {
  readonly standardShippingCents: string;
  readonly deliveryPromiseDays: number;
  readonly deliveryPromiseText: string;
  readonly daneCoverageText: string;
  readonly localDeliveryEnabled: boolean;
  readonly clickAndCollectEnabled: boolean;
  readonly localZones: readonly PublicLocalDeliveryZoneSummary[];
}

export interface StorefrontPublicSettings {
  readonly taxRegime: "NO_RESPONSABLE_IVA" | "RESPONSABLE_IVA";
  readonly privacyPolicyVersion: string;
  readonly codEnabled: boolean;
  readonly deliveryPromiseDays: number;
  readonly whatsappE164: string | null;
  readonly announcementBar: ResolvedAnnouncementBar;
  readonly whatsapp: ResolvedWhatsAppConfig;
  readonly footer: ResolvedFooterConfig;
  readonly paymentMethods: ResolvedPaymentMethodsConfig;
  readonly promoBanner: ResolvedPromoBannerConfig;
  readonly policies: ResolvedPoliciesConfig;
  readonly legalIdentity: ResolvedLegalIdentityConfig;
}

export interface ResolvedHomePromoBanner {
  readonly campaignId: string;
  readonly badge: string | null;
  readonly title: string;
  readonly body: string;
  readonly ctaLabel: string | null;
  readonly ctaHref: string | null;
  readonly source: "cms" | "settings";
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

export function storefrontFallback() {
  return {
    announcementBar: storeConfig.storefront.announcementBar,
    whatsapp: storeConfig.storefront.whatsapp,
    footer: storeConfig.storefront.footer,
    paymentMethods: storeConfig.storefront.paymentMethods,
    promoBanner: storeConfig.storefront.promoBanner,
    policies: storeConfig.storefront.policies,
    legalIdentity: storeConfig.storefront.legalIdentity,
  };
}

export async function getStorefrontPublicSettings(): Promise<StorefrontPublicSettings> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("storefront:settings");

  const stored = await getDatabase().storeSettings.findUnique({
    where: { key: "default" },
    select: {
      taxRegime: true,
      privacyPolicyVersion: true,
      codEnabled: true,
      deliveryPromiseDays: true,
      whatsappE164: true,
      storefrontConfig: true,
    },
  });

  const taxRegime = stored?.taxRegime ?? storeConfig.tax.regime;
  const privacyPolicyVersion =
    stored?.privacyPolicyVersion?.trim() || storeConfig.storefront.privacyPolicyVersion;
  const codEnabled = stored?.codEnabled ?? storeConfig.storefront.codEnabled;
  const deliveryPromiseDays =
    stored?.deliveryPromiseDays ?? storeConfig.checkout.deliveryPromiseDays;
  const hasExplicitWhatsAppConfig =
    typeof stored?.storefrontConfig === "object" &&
    stored.storefrontConfig !== null &&
    !Array.isArray(stored.storefrontConfig) &&
    Object.hasOwn(stored.storefrontConfig, "whatsapp");
  const integrationEnvironment = process.env.INTEGRATION_ENVIRONMENT?.trim();
  const allowPlaceholderWhatsAppFallback =
    integrationEnvironment === "LOCAL" ||
    (!integrationEnvironment && process.env.NODE_ENV !== "production");
  const whatsappE164 =
    stored?.whatsappE164?.trim() ||
    (hasExplicitWhatsAppConfig || !allowPlaceholderWhatsAppFallback
      ? null
      : storeConfig.storefront.whatsappE164);
  const resolved = resolveStorefrontConfig(stored?.storefrontConfig, storefrontFallback());

  return {
    taxRegime,
    privacyPolicyVersion,
    codEnabled,
    deliveryPromiseDays,
    whatsappE164,
    announcementBar: resolved.announcementBar,
    whatsapp: resolved.whatsapp,
    footer: resolved.footer,
    paymentMethods: resolved.paymentMethods,
    promoBanner: resolved.promoBanner,
    policies: resolved.policies,
    legalIdentity: resolved.legalIdentity,
  };
}

export async function getCachedDaneMunicipalityOptions(): Promise<
  readonly PublicDaneMunicipalityOption[]
> {
  "use cache";
  cacheLife("max");
  cacheTag("storefront:settings");

  const departments = await getDatabase().daneDepartment.findMany({
    select: {
      code: true,
      name: true,
      municipalities: {
        select: { code: true, name: true },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });

  return departments.flatMap((department) =>
    department.municipalities.map((municipality) => ({
      code: municipality.code,
      name: municipality.name,
      departmentCode: department.code,
      departmentName: department.name,
    })),
  );
}

export async function getPublicShippingEstimateConfig(): Promise<PublicShippingEstimateConfig> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("storefront:settings", "storefront:shipping");

  const db = getDatabase();
  const [settings, stored, zones] = await Promise.all([
    getStorefrontPublicSettings(),
    db.storeSettings.findUnique({
      where: { key: "default" },
      select: {
        standardShippingCents: true,
        localDeliveryEnabled: true,
        clickAndCollectEnabled: true,
        deliveryPromiseDays: true,
      },
    }),
    db.localDeliveryZone.findMany({
      where: { active: true, deletedAt: null },
      select: {
        code: true,
        name: true,
        municipalityCodes: true,
        baseFeeCents: true,
        freeShippingThresholdCents: true,
        cutoffMinutes: true,
        deliveryPromiseMinutes: true,
      },
      orderBy: [{ baseFeeCents: "asc" }, { code: "asc" }],
      take: 100,
    }),
  ]);

  const localZones: PublicLocalDeliveryZoneSummary[] = zones
    .map((zone) => {
      const codes = Array.isArray(zone.municipalityCodes)
        ? zone.municipalityCodes.filter(
            (entry): entry is string => typeof entry === "string" && /^[0-9]{5}$/.test(entry),
          )
        : [];
      return {
        code: zone.code,
        name: zone.name,
        municipalityCodes: codes,
        baseFeeCents: zone.baseFeeCents.toString(),
        freeShippingThresholdCents: zone.freeShippingThresholdCents?.toString() ?? null,
        cutoffMinutes: zone.cutoffMinutes,
        deliveryPromiseMinutes: zone.deliveryPromiseMinutes,
      };
    })
    .filter((zone) => zone.municipalityCodes.length > 0);

  return {
    standardShippingCents:
      stored?.standardShippingCents.toString() ?? storeConfig.checkout.standardShippingCents,
    deliveryPromiseDays: stored?.deliveryPromiseDays ?? settings.deliveryPromiseDays,
    deliveryPromiseText: settings.policies.deliveryPromiseText,
    daneCoverageText: settings.footer.daneCoverageText,
    localDeliveryEnabled: stored?.localDeliveryEnabled ?? false,
    clickAndCollectEnabled: stored?.clickAndCollectEnabled ?? false,
    localZones,
  };
}

export function buildTokensFromStorefrontSettings(settings: StorefrontPublicSettings): CmsTokens {
  return buildCanonicalStoreTokens({
    storeName: storeConfig.name,
    domain: storeConfig.domain,
    siteUrl: storeConfig.url,
    currency: storeConfig.currency,
    locale: storeConfig.locale,
    timeZone: storeConfig.timeZone,
    supportEmail: settings.footer.supportEmail,
    privacyEmail: settings.legalIdentity.privacyEmail || legalConfig.operator.privacyEmail,
    b2bEmail: settings.legalIdentity.b2bEmail,
    ordersEmail: settings.legalIdentity.ordersEmail,
    whatsappE164: settings.whatsappE164,
    businessHours: settings.footer.businessHours,
    warrantySummary: settings.policies.warrantySummary,
    deliveryPromiseText: settings.policies.deliveryPromiseText,
    deliveryPromiseDays: settings.deliveryPromiseDays,
    daneCoverageText: settings.footer.daneCoverageText,
    privacyPolicyVersion: settings.privacyPolicyVersion,
    taxRegime: settings.taxRegime,
    legalEntityType: settings.legalIdentity.entityType,
    legalHolderName: settings.legalIdentity.holderName,
    legalTaxId: settings.legalIdentity.taxId,
    legalNotificationAddress: settings.legalIdentity.notificationAddress,
    legalCity: settings.legalIdentity.city,
  });
}

export async function getHomePromoBanner(): Promise<ResolvedHomePromoBanner | null> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("storefront:settings");
  cacheTag("storefront:cms");
  cacheTag("cms");
  cacheTag("storefront:home");

  const settings = await getStorefrontPublicSettings();
  const promo = settings.promoBanner;
  if (!promo.enabled) return null;

  if (promo.cmsPageSlug) {
    const db = getDatabase();
    const now = await getDatabaseClock(db);
    const cmsPage = await db.cmsPage.findFirst({
      where: {
        slug: promo.cmsPageSlug,
        status: "PUBLISHED",
        deletedAt: null,
        publishedAt: { lte: now },
      },
      select: {
        slug: true,
        title: true,
        blocks: {
          where: { isVisible: true, blockType: { in: ["CTA", "HERO"] } },
          orderBy: [{ position: "asc" }],
          select: {
            blockType: true,
            versions: {
              where: {
                status: "PUBLISHED",
                effectiveAt: { lte: now },
              },
              orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
              take: 1,
              select: { id: true, content: true },
            },
          },
        },
      },
    });

    if (cmsPage) {
      const tokens = buildTokensFromStorefrontSettings(settings);
      const resolvedPageTitle = interpolateOptionalCmsText(cmsPage.title, tokens) ?? cmsPage.title;
      for (const block of cmsPage.blocks) {
        const latestVersion = block.versions[0];
        if (!latestVersion) continue;
        try {
          if (block.blockType === "CTA") {
            const rendered = renderCmsBlock("CTA", latestVersion.content, tokens, {
              allowExpandedLength: true,
            });
            return {
              campaignId: `cms:${cmsPage.slug}:${latestVersion.id}`,
              badge: promo.badge ?? resolvedPageTitle,
              title: rendered.title,
              body: rendered.body ?? promo.body,
              ctaLabel: rendered.primaryCta?.label ?? promo.ctaLabel,
              ctaHref: rendered.primaryCta?.href ?? promo.ctaHref,
              source: "cms",
            };
          }
          if (block.blockType === "HERO") {
            const rendered = renderCmsBlock("HERO", latestVersion.content, tokens, {
              allowExpandedLength: true,
            });
            return {
              campaignId: `cms:${cmsPage.slug}:${latestVersion.id}`,
              badge: promo.badge ?? resolvedPageTitle,
              title: rendered.heading,
              body: rendered.subheading ?? promo.body,
              ctaLabel: rendered.primaryCta?.label ?? promo.ctaLabel,
              ctaHref: rendered.primaryCta?.href ?? promo.ctaHref,
              source: "cms",
            };
          }
        } catch {
          continue;
        }
      }
    }
  }

  if (!promo.title.trim()) return null;

  return {
    campaignId: `cfg:${promo.id}`,
    badge: promo.badge,
    title: promo.title,
    body: promo.body,
    ctaLabel: promo.ctaLabel,
    ctaHref: promo.ctaHref,
    source: "settings",
  };
}

export async function getStorefrontNavigationData(): Promise<StorefrontNavigationData> {
  "use cache";
  cacheLife(storefrontLife);
  cacheTag("catalog", "storefront:catalog");

  const db = getDatabase();
  const activeProductWhere = {
    status: "ACTIVE" as const,
    deletedAt: null,
    brand: { deletedAt: null },
    category: { deletedAt: null },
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
      orderBy: [{ depth: "asc" }, { position: "asc" }, { name: "asc" }],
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

  const subtreeCounts = new Map<string, number>();
  function computeSubtreeCount(
    categoryId: string,
    directCount: number,
    visited: Set<string>,
  ): number {
    const cached = subtreeCounts.get(categoryId);
    if (cached !== undefined) return cached;
    if (visited.has(categoryId)) return directCount;
    visited.add(categoryId);
    const children = byParent.get(categoryId) ?? [];
    let total = directCount;
    for (const child of children) {
      total += computeSubtreeCount(child.id, child._count.products, visited);
    }
    subtreeCounts.set(categoryId, total);
    return total;
  }

  for (const category of categories) {
    computeSubtreeCount(category.id, category._count.products, new Set());
  }

  const roots = [...(byParent.get(null) ?? [])].sort(
    (left, right) => left.position - right.position || left.name.localeCompare(right.name, "es-CO"),
  );
  const structuredCategories: StorefrontNavCategory[] = roots.slice(0, 12).map((root) => {
    const children = (byParent.get(root.id) ?? []).map((child) => ({
      id: child.id,
      slug: child.slug,
      name: child.name,
      productCount: subtreeCounts.get(child.id) ?? child._count.products,
    }));
    return {
      id: root.id,
      slug: root.slug,
      name: root.name,
      productCount: subtreeCounts.get(root.id) ?? root._count.products,
      children,
    };
  });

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
