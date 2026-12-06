import { z } from "zod";

import {
  resolveCatalogCardImages,
  resolveCatalogThumbnailUrl,
} from "@/components/catalog/media-url";
import { searchCatalog } from "@/lib/catalog";
import { getPublicMediaOrigin } from "@/lib/env";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const controlCharsPattern = /[\u0000-\u001f\u007f]/;
const querySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !controlCharsPattern.test(value), "Invalid control characters.");

const rateState = globalThis as typeof globalThis & {
  __quickSearchWindow?: {
    readonly startedAt: number;
    globalCount: number;
    readonly perClient: Map<string, number>;
  };
};

function acceptRate(clientKey: string): boolean {
  const now = Date.now();
  if (!rateState.__quickSearchWindow || now - rateState.__quickSearchWindow.startedAt >= 60_000) {
    rateState.__quickSearchWindow = {
      startedAt: now,
      globalCount: 1,
      perClient: new Map([[clientKey, 1]]),
    };
    return true;
  }
  const window = rateState.__quickSearchWindow;
  if (window.globalCount >= 6_000) return false;
  const current = window.perClient.get(clientKey) ?? 0;
  if (current >= 60) return false;
  if (!window.perClient.has(clientKey) && window.perClient.size >= 5_000) return false;
  window.globalCount += 1;
  window.perClient.set(clientKey, current + 1);
  return true;
}

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "GET" } },
  );
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function GET(request: Request) {
  let clientKey: string;
  try {
    const context = await getRequestSecurityContext();
    clientKey = Buffer.from(context.ipHash).toString("hex");
  } catch {
    return Response.json({ error: "Search is unavailable." }, { status: 503, headers });
  }

  if (!acceptRate(clientKey)) {
    return Response.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { ...headers, "Retry-After": "60" } },
    );
  }

  const url = new URL(request.url);
  const rawQuery = url.searchParams.get("q") ?? "";
  if (controlCharsPattern.test(rawQuery)) {
    return Response.json({ error: "Invalid search query." }, { status: 400, headers });
  }
  const parsed = querySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return Response.json({ items: [], total: 0 }, { status: 200, headers });
  }

  const normalizedQuery = parsed.data.replace(/\s+/g, " ").toLowerCase();

  try {
    const result = await searchCatalog({ q: normalizedQuery, pageSize: 6, sort: "relevance" });
    const mediaOrigin = getPublicMediaOrigin();
    const items = result.items.map((product) => {
      const { primary } = resolveCatalogCardImages(product.media, product.name, mediaOrigin);
      return {
        id: product.id,
        slug: product.slug,
        name: product.name,
        brandName: product.brand.name,
        categoryName: product.category.name,
        minPriceCents: product.priceCents,
        maxPriceCents: product.maxPriceCents,
        inStock: product.available > 0,
        thumbnailUrl: primary ? resolveCatalogThumbnailUrl(primary, mediaOrigin) : null,
        thumbnailAlt: primary?.alt || product.name,
        displayFit: primary?.media.displayFit ?? "CONTAIN",
        displayScale: primary?.media.displayScale ?? 100,
        focalX: primary?.media.focalX ?? 0.5,
        focalY: primary?.media.focalY ?? 0.5,
      };
    });
    return Response.json({ items, total: result.total }, { status: 200, headers });
  } catch {
    return Response.json({ error: "Search could not be completed." }, { status: 500, headers });
  }
}
