import "server-only";

import {
  buildCmsSeo,
  CmsService,
  interpolateOptionalCmsText,
  type CmsPageView,
  type CmsSeoImage,
} from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { cacheLife, cacheTag } from "next/cache";

import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { getAdminSession } from "@/lib/security/admin-auth";
import { getCanonicalStorefrontTokens } from "@/lib/storefront-tokens";

const cmsLife = { stale: 300, revalidate: 60, expire: 3600 } as const;
const safeSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CmsPublicPageLink {
  readonly slug: string;
  readonly title: string;
}

async function cmsService(): Promise<CmsService> {
  return new CmsService(getDatabase(), await getCanonicalStorefrontTokens());
}

export function normalizeCmsSlug(raw: string): string | null {
  const slug = raw.trim().toLowerCase();
  return slug.length > 0 && slug.length <= 160 && safeSlugPattern.test(slug) ? slug : null;
}

async function readPublishedCmsPage(slug: string): Promise<CmsPageView | null> {
  "use cache";
  cacheLife(cmsLife);
  cacheTag("cms", "storefront:cms", "storefront:settings", "cms:media", `cms:page:${slug}`);
  return (await cmsService()).getPublishedPage(slug);
}

export async function getPublicCmsPage(slug: string): Promise<CmsPageView | null> {
  const normalized = normalizeCmsSlug(slug);
  return normalized ? readPublishedCmsPage(normalized) : null;
}

export async function getPublicCmsPageLinks(): Promise<readonly CmsPublicPageLink[]> {
  "use cache";
  cacheLife(cmsLife);
  cacheTag("cms", "storefront:cms", "storefront:settings");
  const db = getDatabase();
  const [now, tokens] = await Promise.all([getDatabaseClock(db), getCanonicalStorefrontTokens()]);
  const pages = await db.cmsPage.findMany({
    where: {
      status: "PUBLISHED",
      deletedAt: null,
      publishedAt: { lte: now },
      blocks: {
        some: {
          isVisible: true,
          versions: { some: { status: "PUBLISHED", effectiveAt: { lte: now } } },
        },
      },
    },
    select: { slug: true, title: true },
    orderBy: [{ title: "asc" }, { slug: "asc" }],
    take: 24,
  });
  return pages.map((page) => ({
    slug: page.slug,
    title: interpolateOptionalCmsText(page.title, tokens) ?? page.title,
  }));
}

export async function getPreviewCmsPage(
  slug: string,
  permission: "content:read" | "content:write" = "content:read",
): Promise<CmsPageView | null> {
  await getAdminSession({ permission });
  const normalized = normalizeCmsSlug(slug);
  return normalized ? (await cmsService()).getPreviewPage(normalized) : null;
}

export function buildCmsPageSeo(page: CmsPageView, image?: CmsSeoImage | null) {
  return buildCmsSeo(
    {
      slug: page.slug,
      title: page.title,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
    },
    {
      name: storeConfig.name,
      url: storeConfig.url,
      description: storeConfig.description,
      locale: storeConfig.locale,
      editorialBasePath: "/pagina",
    },
    image ?? undefined,
  );
}
