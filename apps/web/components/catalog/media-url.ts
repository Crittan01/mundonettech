import type { CatalogMedia } from "@mundonettech/db";
import {
  buildPictureSources,
  type ResponsiveDerivativeDescriptor,
} from "@mundonettech/media/viewers";

const responsiveImageWidths = [480, 768, 1280, 1920] as const;

export function resolveCatalogMediaUrl(key: string, origin: string | null): string | null {
  if (
    !origin ||
    origin.trim() !== origin ||
    !key ||
    key.trim() !== key ||
    key.length > 500 ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(key) ||
    key.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    return null;
  }
  try {
    const parsed = new URL(origin);
    const loopback = ["127.0.0.1", "localhost", "[::1]", "::1"].includes(
      parsed.hostname.toLowerCase(),
    );
    if (
      (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const base = parsed.href.replace(/\/$/, "");
    return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
  } catch {
    return null;
  }
}

export function resolveResponsiveImageSources(
  media: Pick<CatalogMedia, "storageKey" | "width" | "height">,
  origin: string | null,
  sizes: string,
): ReturnType<typeof buildPictureSources> | null {
  if (!origin || media.width === null || media.height === null) return null;
  const match = /^(.+\/[0-9a-f]{64}\/)([1-9][0-9]*)\.webp$/.exec(media.storageKey);
  const prefix = match?.[1];
  if (!prefix || Number(match[2]) !== media.width) return null;
  const primaryWidth = media.width;
  const primaryHeight = media.height;
  const widths = [...responsiveImageWidths.filter((width) => width < primaryWidth), primaryWidth];
  const derivatives: ResponsiveDerivativeDescriptor[] = widths.flatMap((width) => {
    const height = Math.max(1, Math.round((width * primaryHeight) / primaryWidth));
    return (["avif", "webp"] as const).map((format) => ({
      format,
      width,
      height,
      key: `${prefix}${width}.${format}`,
    }));
  });
  try {
    return buildPictureSources(derivatives, { baseUrl: origin, sizes });
  } catch {
    return null;
  }
}

export interface ResolvedCatalogImage {
  readonly src: string;
  readonly alt: string;
  readonly media: CatalogMedia;
}

export function resolvePrimaryCatalogImage(
  mediaList: readonly CatalogMedia[],
  fallbackAlt: string,
  origin: string | null,
): { src: string; alt: string } | null {
  const resolved = resolveCatalogCardImages(mediaList, fallbackAlt, origin).primary;
  return resolved ? { src: resolved.src, alt: resolved.alt } : null;
}

export function resolveCatalogCardImages(
  mediaList: readonly CatalogMedia[],
  fallbackAlt: string,
  origin: string | null,
): {
  readonly primary: ResolvedCatalogImage | null;
  readonly secondary: ResolvedCatalogImage | null;
} {
  if (!origin) return { primary: null, secondary: null };
  let primary: ResolvedCatalogImage | null = null;
  let secondary: ResolvedCatalogImage | null = null;

  for (const media of mediaList) {
    if (media.mediaType !== "IMAGE") continue;
    const src = resolveCatalogMediaUrl(media.storageKey, origin);
    if (!src) continue;
    if (!primary) {
      primary = { src, alt: media.altText || fallbackAlt, media };
    } else if (src !== primary.src) {
      secondary = { src, alt: media.altText || fallbackAlt, media };
      break;
    }
  }

  if (primary) {
    return { primary, secondary };
  }

  for (const media of mediaList) {
    if (media.posterKey) {
      const src = resolveCatalogMediaUrl(media.posterKey, origin);
      if (src) {
        return { primary: { src, alt: media.altText || fallbackAlt, media }, secondary: null };
      }
    }
    if (media.mediaType === "SPIN_360") {
      const firstFrame = media.frames[0];
      const fallbackKey =
        firstFrame?.key ??
        firstFrame?.derivatives.find((item) => item.format === "webp")?.key ??
        firstFrame?.derivatives[0]?.key ??
        null;
      if (fallbackKey) {
        const src = resolveCatalogMediaUrl(fallbackKey, origin);
        if (src) {
          return { primary: { src, alt: media.altText || fallbackAlt, media }, secondary: null };
        }
      }
    }
  }

  return { primary: null, secondary: null };
}
