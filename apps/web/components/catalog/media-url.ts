import type { CatalogMedia } from "@mundonettech/db";
import {
  buildPictureSources,
  type ResponsiveDerivativeDescriptor,
} from "@mundonettech/media/viewers";
import type { CSSProperties } from "react";

const responsiveImageWidths = [480, 768, 1280, 1920] as const;

export interface MediaFramingInput {
  readonly displayFit?: "CONTAIN" | "COVER" | null;
  readonly displayScale?: number | null;
  readonly focalX?: number | null;
  readonly focalY?: number | null;
}

export interface ResolvedMediaFraming {
  readonly displayFit: "CONTAIN" | "COVER";
  readonly displayScale: number;
  readonly scaleFactor: number;
  readonly focalX: number;
  readonly focalY: number;
  readonly focalXPercent: number;
  readonly focalYPercent: number;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function resolveMediaFraming(media: MediaFramingInput): ResolvedMediaFraming {
  const displayFit = media.displayFit === "COVER" ? "COVER" : "CONTAIN";
  const displayScale = Math.round(clampNumber(media.displayScale ?? 100, 70, 150));
  const scaleFactor = displayScale / 100;
  const focalX = clampNumber(media.focalX ?? 0.5, 0, 1);
  const focalY = clampNumber(media.focalY ?? 0.5, 0, 1);
  const focalXPercent = Math.round(focalX * 100);
  const focalYPercent = Math.round(focalY * 100);
  return { displayFit, displayScale, scaleFactor, focalX, focalY, focalXPercent, focalYPercent };
}

export function buildFramedVisualStyle(
  framing: ResolvedMediaFraming,
  interactiveZoom = 1,
  zoomOrigin = "50% 50%",
): CSSProperties {
  const isCover = framing.displayFit === "COVER";
  const containShiftX =
    !isCover && framing.focalXPercent !== 50 ? (50 - framing.focalXPercent) * 0.3 : 0;
  const containShiftY =
    !isCover && framing.focalYPercent !== 50 ? (50 - framing.focalYPercent) * 0.3 : 0;
  const combinedScale = Number((framing.scaleFactor * interactiveZoom).toFixed(3));
  const transforms: string[] = [];
  if (containShiftX !== 0 || containShiftY !== 0) {
    transforms.push(`translate(${containShiftX.toFixed(2)}%, ${containShiftY.toFixed(2)}%)`);
  }
  if (combinedScale !== 1) {
    transforms.push(`scale(${combinedScale})`);
  }
  return {
    objectPosition: `${framing.focalXPercent}% ${framing.focalYPercent}%`,
    ...(transforms.length > 0
      ? {
          transform: transforms.join(" "),
          transformOrigin:
            interactiveZoom > 1
              ? zoomOrigin
              : `${framing.focalXPercent}% ${framing.focalYPercent}%`,
        }
      : {}),
  };
}

export function resolveCatalogThumbnailUrl(
  resolved: ResolvedCatalogImage,
  origin: string | null,
): string {
  if (!origin || resolved.media.mediaType !== "IMAGE") return resolved.src;
  const match = /^(.+\/[0-9a-f]{64}\/)([1-9][0-9]*)\.webp$/.exec(resolved.media.storageKey);
  const prefix = match?.[1];
  const width = resolved.media.width;
  if (!prefix || width === null || Number(match[2]) !== width) return resolved.src;
  const smallest = responsiveImageWidths[0];
  if (width <= smallest) return resolved.src;
  return resolveCatalogMediaUrl(`${prefix}${smallest}.webp`, origin) ?? resolved.src;
}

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
