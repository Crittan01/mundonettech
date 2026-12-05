import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { CatalogMedia } from "../../packages/db/dist/index.js";
import { inspectVideoMagic } from "../../packages/media/src/video-safety";
import { ProductMediaGallery } from "../../apps/web/components/catalog/product-media-gallery";
import {
  computeFitDimensions,
  computeSpinSampleTimestamps,
} from "../../apps/web/lib/video-spin-extractor";

function makeMp4Bytes(majorBrand = "isom", compatBrand = "mp42"): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes[3] = 24;
  bytes.set(Buffer.from("ftyp", "ascii"), 4);
  bytes.set(Buffer.from(majorBrand, "ascii"), 8);
  bytes.set(Buffer.from(compatBrand, "ascii"), 16);
  return bytes;
}

function makeWebmBytes(docType = "webm"): Uint8Array {
  const docBytes = Buffer.from(docType, "ascii");
  const bytes = new Uint8Array(16 + docBytes.length);
  bytes[0] = 0x1a;
  bytes[1] = 0x45;
  bytes[2] = 0xdf;
  bytes[3] = 0xa3;
  bytes[8] = 0x42;
  bytes[9] = 0x82;
  bytes[10] = 0x80 | docBytes.length;
  bytes.set(docBytes, 11);
  return bytes;
}

function makeMedia(overrides: Partial<CatalogMedia> = {}): CatalogMedia {
  return {
    id: "m-1",
    variantId: null,
    mediaType: "IMAGE",
    storageKey: "catalog/demo/frontal.webp",
    altText: "Vista frontal",
    width: 1200,
    height: 900,
    displayFit: "CONTAIN",
    displayScale: 100,
    focalX: null,
    focalY: null,
    frames: [],
    posterKey: null,
    usdzKey: null,
    ...overrides,
  };
}

describe("Video magic-byte safety validator", () => {
  it("accepts valid MP4 and WebM signatures", () => {
    expect(inspectVideoMagic(makeMp4Bytes("isom", "mp42"))).toEqual({
      format: "mp4",
      mimeType: "video/mp4",
      byteSize: 24,
    });
    expect(inspectVideoMagic(makeMp4Bytes("mp42", "avc1")).format).toBe("mp4");
    expect(inspectVideoMagic(makeWebmBytes("webm"))).toEqual({
      format: "webm",
      mimeType: "video/webm",
      byteSize: 20,
    });
  });

  it("rejects empty, oversized, image ISOBMFF (HEIC/AVIF), Matroska, and HTML/SVG payloads", () => {
    expect(() => inspectVideoMagic(new Uint8Array(0))).toThrow();
    expect(() => inspectVideoMagic(makeMp4Bytes(), { maxBytes: 10 })).toThrow();
    expect(() => inspectVideoMagic(makeMp4Bytes("heic", "mif1"))).toThrow();
    expect(() => inspectVideoMagic(makeMp4Bytes("avif", "mif1"))).toThrow();
    expect(() => inspectVideoMagic(makeWebmBytes("matroska"))).toThrow();
    expect(() => inspectVideoMagic(Buffer.from("<svg><script>alert(1)</script></svg>"))).toThrow();
    expect(() => inspectVideoMagic(Buffer.from("<html>not a video</html>"))).toThrow();
  });
});

describe("Client Video-to-360° sampling math", () => {
  it("computes evenly spaced timestamps without duplicating the loop seam", () => {
    const timestamps = computeSpinSampleTimestamps({
      durationSec: 12,
      frameCount: 24,
    });
    expect(timestamps).toHaveLength(24);
    expect(timestamps[0]).toBe(0);
    expect(timestamps[1]).toBe(0.5);
    expect(timestamps[23]).toBe(11.5);
    expect(new Set(timestamps).size).toBe(24);
  });

  it("respects custom start/end trim and rejects invalid parameters", () => {
    const trimmed = computeSpinSampleTimestamps({
      durationSec: 10,
      startSec: 2,
      endSec: 8,
      frameCount: 6,
    });
    expect(trimmed).toEqual([2, 3, 4, 5, 6, 7]);
    expect(() => computeSpinSampleTimestamps({ durationSec: 0, frameCount: 12 })).toThrow();
    expect(() => computeSpinSampleTimestamps({ durationSec: 10, frameCount: 1 })).toThrow();
    expect(() => computeSpinSampleTimestamps({ durationSec: 10, frameCount: 121 })).toThrow();
  });

  it("preserves aspect ratio while capping longest dimension", () => {
    expect(computeFitDimensions(1920, 1080, 1200)).toEqual({ width: 1200, height: 675 });
    expect(computeFitDimensions(1080, 1920, 1200)).toEqual({ width: 675, height: 1200 });
    expect(computeFitDimensions(800, 600, 1200)).toEqual({ width: 800, height: 600 });
    expect(() => computeFitDimensions(0, 600, 1200)).toThrow();
  });
});

describe("Unified modular ProductMediaGallery", () => {
  const origin = "https://media.example.test";

  it("shows only photos when no video, 360° or 3D assets exist", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [makeMedia({ id: "img-1" }), makeMedia({ id: "img-2", altText: "Vista lateral" })],
        origin,
        productName: "Power Bank 24000",
      }),
    );
    expect(html).toContain('data-testid="pdp-media-stage"');
    expect(html).toContain('data-testid="pdp-thumbnail-rail"');
    expect(html).not.toContain('data-testid="pdp-media-mode-rail"');
    expect(html).not.toContain('data-testid="pdp-media-thumb-video"');
    expect(html).not.toContain('data-testid="pdp-media-thumb-spin_360"');
    expect(html).not.toContain('data-testid="pdp-media-thumb-model_3d"');
    expect(html).not.toContain("Recorrido interactivo 360°");
    expect(html).not.toContain("Modelo tridimensional 3D / AR");
  });

  it("unifies photos, video, 360°, and 3D/AR into one stage with zero segregated cards below", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [
          makeMedia({ id: "img-1", altText: "Frontal" }),
          makeMedia({
            id: "vid-1",
            mediaType: "VIDEO",
            storageKey: "catalog/demo/video.mp4",
            posterKey: "catalog/demo/poster.webp",
            altText: "Video real",
          }),
          makeMedia({
            id: "spin-1",
            mediaType: "SPIN_360",
            storageKey: "catalog/demo/spin-01.webp",
            altText: "Giro 360",
            frames: [
              { frame: 0, key: "catalog/demo/spin-01.webp", altText: null, derivatives: [] },
              { frame: 1, key: "catalog/demo/spin-02.webp", altText: null, derivatives: [] },
            ],
          }),
          makeMedia({
            id: "glb-1",
            mediaType: "MODEL_3D",
            storageKey: "catalog/demo/model.glb",
            usdzKey: "catalog/demo/model.usdz",
            altText: "Modelo 3D",
          }),
        ],
        origin,
        productName: "Audífonos Pro",
      }),
    );

    expect(html).toContain('data-testid="pdp-media-stage"');
    expect(html).toContain('data-testid="pdp-media-mode-rail"');
    expect(html).toContain('data-testid="pdp-media-thumb-video"');
    expect(html).toContain('data-testid="pdp-media-thumb-spin_360"');
    expect(html).toContain('data-testid="pdp-media-thumb-model_3d"');
    // Must never render duplicate segregated interactive cards below the gallery
    expect(html).not.toContain("Recorrido interactivo 360°");
    expect(html).not.toContain("Modelo tridimensional 3D / AR");
  });

  it("omits 360° and 3D controls completely when a product only has photos and video", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [
          makeMedia({ id: "img-1", altText: "Frontal" }),
          makeMedia({
            id: "vid-1",
            mediaType: "VIDEO",
            storageKey: "catalog/demo/video.mp4",
            altText: "Video unboxing",
          }),
        ],
        origin,
        productName: "Mouse MX",
      }),
    );

    expect(html).toContain('data-testid="pdp-media-thumb-video"');
    expect(html).not.toContain('data-testid="pdp-media-thumb-spin_360"');
    expect(html).not.toContain('data-testid="pdp-media-thumb-model_3d"');
    expect(html).not.toContain("Vista 360°");
    expect(html).not.toContain("Vista 3D / AR");
  });

  it("enforces uniform 4:3 stage, hidden scrollbars, hover-only desktop arrows, dual zoom +/- and framing controls", () => {
    const html = renderToStaticMarkup(
      createElement(ProductMediaGallery, {
        media: [
          makeMedia({
            id: "img-1",
            altText: "Frontal encuadrada",
            displayFit: "COVER",
            displayScale: 120,
            focalX: 0.25,
            focalY: 0.75,
          }),
          makeMedia({ id: "img-2", altText: "Lateral" }),
        ],
        origin,
        productName: "Audífonos Studio",
      }),
    );

    expect(html).toContain("aspect-[4/3]");
    expect(html).toContain("mnt-scrollbar-none");
    expect(html).toContain('data-testid="pdp-zoom-out"');
    expect(html).toContain('data-testid="pdp-zoom-in"');
    expect(html).toContain('data-testid="pdp-gallery-prev"');
    expect(html).toContain("hover-fine:group-hover/stage:opacity-100");
    expect(html).toContain("object-cover");
    expect(html).toContain("object-position:25% 75%");
    expect(html).toContain("scale(1.2)");
  });
});
