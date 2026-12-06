import { describe, expect, it } from "vitest";

import {
  computeSequenceNormalizationPlan,
  computeSpriteSheetCells,
  detectSubjectBoundsRgba,
  removeWhiteBackdropRgba,
} from "../../apps/web/lib/spin-studio-processor";

function createRgbaBuffer(
  width: number,
  height: number,
  fill: readonly [number, number, number, number] = [255, 255, 255, 255],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    data[o] = fill[0];
    data[o + 1] = fill[1];
    data[o + 2] = fill[2];
    data[o + 3] = fill[3];
  }
  return data;
}

function paintRect(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: readonly [number, number, number, number],
): void {
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const o = (y * width + x) * 4;
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
      data[o + 3] = color[3];
    }
  }
}

describe("Studio 360° pixel processor", () => {
  it("removes border-connected white studio backdrop and large enclosed cavities while preserving subject and small white logos", () => {
    const w = 80;
    const h = 60;
    const rgba = createRgbaBuffer(w, h, [252, 252, 252, 255]);
    // Dark ring-shaped subject (like headphones arch)
    paintRect(rgba, w, 15, 10, 64, 50, [36, 40, 46, 255]);
    // Large enclosed white hole inside the arch (30x24 = 720px > 0.4% of 4800px)
    paintRect(rgba, w, 25, 18, 54, 41, [255, 255, 255, 255]);
    // Tiny 2x2 white logo highlight on the left arm (4px < minCavityPixels)
    paintRect(rgba, w, 18, 20, 19, 21, [255, 255, 255, 255]);

    const removedFraction = removeWhiteBackdropRgba(rgba, w, h);
    expect(removedFraction).toBeGreaterThan(0.5);

    // Corner pixel is keyed transparent
    expect(rgba[3]).toBe(0);
    // Large enclosed arch cavity center is keyed transparent
    expect(rgba[(30 * w + 40) * 4 + 3]).toBe(0);
    // Dark subject body stays fully opaque
    expect(rgba[(12 * w + 40) * 4 + 3]).toBe(255);
    // Tiny white logo inside subject is preserved opaque
    expect(rgba[(20 * w + 18) * 4 + 3]).toBe(255);
  });

  it("detects tight subject bounding box on both transparent and opaque studio frames", () => {
    const w = 100;
    const h = 80;

    // Opaque studio backdrop with off-center product
    const opaque = createRgbaBuffer(w, h, [245, 246, 248, 255]);
    paintRect(opaque, w, 60, 20, 89, 69, [30, 35, 42, 255]);
    const opaqueBounds = detectSubjectBoundsRgba(opaque, w, h);
    expect(opaqueBounds).toEqual({
      minX: 60,
      minY: 20,
      maxX: 89,
      maxY: 69,
      width: 30,
      height: 50,
      hasSubject: true,
    });

    // Transparent alpha cutout
    const transparent = createRgbaBuffer(w, h, [0, 0, 0, 0]);
    paintRect(transparent, w, 12, 14, 31, 53, [40, 40, 40, 255]);
    const alphaBounds = detectSubjectBoundsRgba(transparent, w, h);
    expect(alphaBounds).toEqual({
      minX: 12,
      minY: 14,
      maxX: 31,
      maxY: 53,
      width: 20,
      height: 40,
      hasSubject: true,
    });

    // Empty solid frame gracefully falls back without throwing
    const blank = createRgbaBuffer(w, h, [255, 255, 255, 255]);
    expect(detectSubjectBoundsRgba(blank, w, h).hasSubject).toBe(false);
  });

  it("normalizes a multi-frame sequence with shared scale, horizontal centering, and consistent floor plane", () => {
    const plan = computeSequenceNormalizationPlan(
      [
        // Frame 1: front view (wide, shifted left)
        { minX: 10, minY: 40, maxX: 409, maxY: 439, width: 400, height: 400, hasSubject: true },
        // Frame 2: side profile (narrower, shifted right and slightly lower)
        { minX: 250, minY: 60, maxX: 449, maxY: 459, width: 200, height: 400, hasSubject: true },
      ],
      { canvasWidth: 1200, canvasHeight: 900 },
    );

    expect(plan.placements).toHaveLength(2);
    const [front, side] = plan.placements;
    expect(front).toBeDefined();
    expect(side).toBeDefined();
    // Both frames share identical floor Y (bottom edge) and centered horizontal midpoint
    const frontBottom = front!.destY + front!.destHeight;
    const sideBottom = side!.destY + side!.destHeight;
    expect(frontBottom).toBe(sideBottom);
    const frontMidX = front!.destX + front!.destWidth / 2;
    const sideMidX = side!.destX + side!.destWidth / 2;
    expect(Math.abs(frontMidX - 600)).toBeLessThanOrEqual(1);
    expect(Math.abs(sideMidX - 600)).toBeLessThanOrEqual(1);
    // Side profile stays proportionally half as wide (same sequence scale, never stretched)
    expect(Math.round(front!.destWidth / side!.destWidth)).toBe(2);

    expect(() => computeSequenceNormalizationPlan([])).toThrow(RangeError);
  });
});

describe("Sprite sheet grid slicer math", () => {
  it("computes row-major, column-major, capped totalFrames, and reversed order accurately", () => {
    const rowMajor = computeSpriteSheetCells({
      imageWidth: 1200,
      imageHeight: 800,
      columns: 6,
      rows: 4,
    });
    expect(rowMajor).toHaveLength(24);
    expect(rowMajor[0]).toEqual({
      index: 0,
      row: 0,
      column: 0,
      left: 0,
      top: 0,
      width: 200,
      height: 200,
    });
    expect(rowMajor[5]).toEqual({
      index: 5,
      row: 0,
      column: 5,
      left: 1000,
      top: 0,
      width: 200,
      height: 200,
    });
    expect(rowMajor[6]).toEqual({
      index: 6,
      row: 1,
      column: 0,
      left: 0,
      top: 200,
      width: 200,
      height: 200,
    });
    expect(rowMajor[23]).toEqual({
      index: 23,
      row: 3,
      column: 5,
      left: 1000,
      top: 600,
      width: 200,
      height: 200,
    });

    const colMajor = computeSpriteSheetCells({
      imageWidth: 600,
      imageHeight: 400,
      columns: 3,
      rows: 2,
      totalFrames: 5,
      order: "column-major",
    });
    expect(colMajor).toHaveLength(5);
    expect(colMajor[1]).toMatchObject({ row: 1, column: 0 });
    expect(colMajor[2]).toMatchObject({ row: 0, column: 1 });

    const reversed = computeSpriteSheetCells({
      imageWidth: 400,
      imageHeight: 200,
      columns: 2,
      rows: 1,
      reverse: true,
    });
    expect(reversed[0]).toMatchObject({ column: 1, left: 200 });
    expect(reversed[1]).toMatchObject({ column: 0, left: 0 });
  });

  it("rejects out-of-range grid dimensions or frame counts", () => {
    expect(() =>
      computeSpriteSheetCells({ imageWidth: 1, imageHeight: 100, columns: 2, rows: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSpriteSheetCells({ imageWidth: 400, imageHeight: 400, columns: 0, rows: 2 }),
    ).toThrow(RangeError);
    expect(() =>
      computeSpriteSheetCells({
        imageWidth: 400,
        imageHeight: 400,
        columns: 2,
        rows: 2,
        totalFrames: 5,
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeSpriteSheetCells({
        imageWidth: 400,
        imageHeight: 400,
        columns: 12,
        rows: 12,
        totalFrames: 121,
      }),
    ).toThrow(RangeError);
  });
});
