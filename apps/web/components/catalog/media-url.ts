import type { CatalogMedia } from "@mundonettech/db";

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

export function resolvePrimaryCatalogImage(
  mediaList: readonly CatalogMedia[],
  fallbackAlt: string,
  origin: string | null,
): { src: string; alt: string } | null {
  if (!origin) return null;
  for (const media of mediaList) {
    if (media.mediaType === "IMAGE") {
      const src = resolveCatalogMediaUrl(media.storageKey, origin);
      if (src) return { src, alt: media.altText || fallbackAlt };
    }
  }
  for (const media of mediaList) {
    if (media.posterKey) {
      const src = resolveCatalogMediaUrl(media.posterKey, origin);
      if (src) return { src, alt: media.altText || fallbackAlt };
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
        if (src) return { src, alt: media.altText || fallbackAlt };
      }
    }
  }
  return null;
}
