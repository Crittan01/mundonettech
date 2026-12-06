export interface StudioProcessOptions {
  readonly removeWhiteBackground?: boolean;
  readonly whiteThreshold?: number;
  readonly chromaTolerance?: number;
  readonly autoCenter?: boolean;
  readonly addStudioShadow?: boolean;
  readonly reverseOrder?: boolean;
  readonly maxDimension?: number;
}

export interface SubjectBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
  readonly hasSubject: boolean;
}

export interface FramePlacement {
  readonly source: SubjectBounds;
  readonly destX: number;
  readonly destY: number;
  readonly destWidth: number;
  readonly destHeight: number;
  readonly shadowCenterX: number;
  readonly shadowCenterY: number;
  readonly shadowRadiusX: number;
  readonly shadowRadiusY: number;
}

export interface SequenceNormalizationPlan {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly scale: number;
  readonly placements: readonly FramePlacement[];
}

export interface SpriteSheetGridOptions {
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly totalFrames?: number;
  readonly order?: "row-major" | "column-major";
  readonly reverse?: boolean;
}

export interface SpriteSheetCell {
  readonly index: number;
  readonly row: number;
  readonly column: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PreparedSpinSequence {
  readonly frames: readonly File[];
  readonly previewUrls: readonly string[];
  readonly width: number;
  readonly height: number;
}

const DEFAULT_WHITE_THRESHOLD = 234;
const DEFAULT_CHROMA_TOLERANCE = 16;
const DEFAULT_TARGET_WIDTH = 1200;
const DEFAULT_TARGET_HEIGHT = 900;

function isNearWhiteStudioPixel(
  data: Uint8ClampedArray,
  pixelIndex: number,
  whiteThreshold: number,
  chromaTolerance: number,
): boolean {
  const offset = pixelIndex * 4;
  const alpha = data[offset + 3] ?? 255;
  if (alpha <= 12) return true;
  const r = data[offset] ?? 0;
  const g = data[offset + 1] ?? 0;
  const b = data[offset + 2] ?? 0;
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= whiteThreshold && max - min <= chromaTolerance;
}

/**
 * Removes border-connected near-white studio backdrops (and large interior
 * cutouts such as headphone arches or handles) via BFS flood-fill, with 1px
 * edge feathering to prevent harsh white halos. Mutates `rgba` in place and
 * returns the fraction of pixels keyed as background.
 */
export function removeWhiteBackdropRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: { readonly whiteThreshold?: number; readonly chromaTolerance?: number } = {},
): number {
  if (width < 2 || height < 2 || rgba.length < width * height * 4) return 0;

  const whiteThreshold = Math.max(
    180,
    Math.min(252, options.whiteThreshold ?? DEFAULT_WHITE_THRESHOLD),
  );
  const chromaTolerance = Math.max(
    4,
    Math.min(40, options.chromaTolerance ?? DEFAULT_CHROMA_TOLERANCE),
  );
  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const bgMask = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const enqueue = (x: number, y: number): void => {
    const idx = y * width + x;
    if (visited[idx] === 1) return;
    if (!isNearWhiteStudioPixel(rgba, idx, whiteThreshold, chromaTolerance)) return;
    visited[idx] = 1;
    bgMask[idx] = 1;
    queue[tail] = idx;
    tail += 1;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head]!;
    head += 1;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x < width - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < height - 1) enqueue(x, y + 1);
  }

  // Only remove enclosed white cavities if the outer border actually looked like a white studio backdrop.
  if (tail > totalPixels * 0.04) {
    const interiorThreshold = Math.min(252, Math.max(whiteThreshold + 8, 244));
    const minCavityPixels = Math.max(64, Math.round(totalPixels * 0.004));
    const component: number[] = [];

    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x;
        if (visited[idx] === 1) continue;
        if (!isNearWhiteStudioPixel(rgba, idx, interiorThreshold, Math.min(12, chromaTolerance))) {
          continue;
        }
        component.length = 0;
        let cHead = 0;
        visited[idx] = 1;
        component.push(idx);
        while (cHead < component.length) {
          const cur = component[cHead]!;
          cHead += 1;
          const cx = cur % width;
          const cy = (cur - cx) / width;
          const neighbors = [
            cx > 0 ? cur - 1 : -1,
            cx < width - 1 ? cur + 1 : -1,
            cy > 0 ? cur - width : -1,
            cy < height - 1 ? cur + width : -1,
          ];
          for (const neighbor of neighbors) {
            if (
              neighbor >= 0 &&
              visited[neighbor] === 0 &&
              isNearWhiteStudioPixel(rgba, neighbor, whiteThreshold, chromaTolerance)
            ) {
              visited[neighbor] = 1;
              component.push(neighbor);
            }
          }
        }
        if (component.length >= minCavityPixels) {
          for (const pixelIdx of component) {
            bgMask[pixelIdx] = 1;
          }
        }
      }
    }
  }

  let removedCount = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const offset = idx * 4;
      if (bgMask[idx] === 1) {
        rgba[offset + 3] = 0;
        removedCount += 1;
        continue;
      }
      const touchesBackground =
        (x > 0 && bgMask[idx - 1] === 1) ||
        (x < width - 1 && bgMask[idx + 1] === 1) ||
        (y > 0 && bgMask[idx - width] === 1) ||
        (y < height - 1 && bgMask[idx + width] === 1);
      if (touchesBackground) {
        const luma = ((rgba[offset] ?? 0) + (rgba[offset + 1] ?? 0) + (rgba[offset + 2] ?? 0)) / 3;
        if (luma > 185) {
          const feathered = Math.round(Math.max(0, Math.min(255, ((248 - luma) / 63) * 255)));
          rgba[offset + 3] = Math.min(rgba[offset + 3] ?? 255, feathered);
        }
      }
    }
  }

  return removedCount / totalPixels;
}

/**
 * Detects the bounding box of the foreground subject in an RGBA buffer.
 * Uses alpha when transparent pixels exist; otherwise compares against
 * the corner backdrop color so opaque studio frames can still be auto-centered.
 */
export function detectSubjectBoundsRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): SubjectBounds {
  const fullBounds: SubjectBounds = {
    minX: 0,
    minY: 0,
    maxX: Math.max(0, width - 1),
    maxY: Math.max(0, height - 1),
    width,
    height,
    hasSubject: false,
  };
  if (width < 2 || height < 2 || rgba.length < width * height * 4) return fullBounds;

  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  let transparentCorners = 0;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const idx of corners) {
    const o = idx * 4;
    if ((rgba[o + 3] ?? 255) < 30) {
      transparentCorners += 1;
    } else {
      bgR += rgba[o] ?? 255;
      bgG += rgba[o + 1] ?? 255;
      bgB += rgba[o + 2] ?? 255;
    }
  }
  const useAlpha = transparentCorners >= 2;
  const opaqueCornerCount = Math.max(1, corners.length - transparentCorners);
  bgR /= opaqueCornerCount;
  bgG /= opaqueCornerCount;
  bgB /= opaqueCornerCount;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let foregroundCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 4;
      const alpha = rgba[o + 3] ?? 255;
      let isForeground = false;
      if (useAlpha) {
        isForeground = alpha > 24;
      } else {
        const dr = (rgba[o] ?? 0) - bgR;
        const dg = (rgba[o + 1] ?? 0) - bgG;
        const db = (rgba[o + 2] ?? 0) - bgB;
        isForeground = Math.sqrt(dr * dr + dg * dg + db * db) >= 24;
      }
      if (isForeground) {
        foregroundCount += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const totalPixels = width * height;
  if (maxX < minX || maxY < minY || foregroundCount < totalPixels * 0.005) {
    return fullBounds;
  }

  const subjectWidth = maxX - minX + 1;
  const subjectHeight = maxY - minY + 1;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: subjectWidth,
    height: subjectHeight,
    hasSubject: true,
  };
}

/**
 * Computes a sequence-wide uniform scale and floor-aligned horizontal centering
 * plan so the product never wobbles or jumps vertically during 360° rotation.
 */
export function computeSequenceNormalizationPlan(
  boundsList: readonly SubjectBounds[],
  options: { readonly canvasWidth?: number; readonly canvasHeight?: number } = {},
): SequenceNormalizationPlan {
  if (boundsList.length === 0) {
    throw new RangeError("At least one frame is required to compute a normalization plan.");
  }
  const canvasWidth = Math.max(160, Math.round(options.canvasWidth ?? DEFAULT_TARGET_WIDTH));
  const canvasHeight = Math.max(120, Math.round(options.canvasHeight ?? DEFAULT_TARGET_HEIGHT));

  const maxSubjectW = Math.max(...boundsList.map((entry) => Math.max(1, entry.width)));
  const maxSubjectH = Math.max(...boundsList.map((entry) => Math.max(1, entry.height)));

  const targetBoxW = canvasWidth * 0.78;
  const targetBoxH = canvasHeight * 0.76;
  const scale = Math.min(targetBoxW / maxSubjectW, targetBoxH / maxSubjectH);
  const floorY = Math.round((canvasHeight + maxSubjectH * scale) / 2 - canvasHeight * 0.015);

  const placements: FramePlacement[] = boundsList.map((source) => {
    const destWidth = Math.max(1, Math.round(source.width * scale));
    const destHeight = Math.max(1, Math.round(source.height * scale));
    const destX = Math.round((canvasWidth - destWidth) / 2);
    const destY = Math.max(0, Math.min(canvasHeight - destHeight, floorY - destHeight));
    return {
      source,
      destX,
      destY,
      destWidth,
      destHeight,
      shadowCenterX: Math.round(canvasWidth / 2),
      shadowCenterY: Math.min(canvasHeight - 12, Math.round(destY + destHeight - 4)),
      shadowRadiusX: Math.max(24, Math.round(destWidth * 0.42)),
      shadowRadiusY: Math.max(8, Math.round(canvasHeight * 0.028)),
    };
  });

  return {
    canvasWidth,
    canvasHeight,
    scale,
    placements,
  };
}

/**
 * Computes deterministic crop rectangles for a sprite sheet grid (`columns x rows`).
 */
export function computeSpriteSheetCells(options: SpriteSheetGridOptions): SpriteSheetCell[] {
  const { imageWidth, imageHeight, columns, rows } = options;
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth < 2 ||
    imageHeight < 2
  ) {
    throw new RangeError("Sprite sheet dimensions must be at least 2x2 pixels.");
  }
  if (!Number.isSafeInteger(columns) || columns < 1 || columns > 24) {
    throw new RangeError("Columns must be an integer between 1 and 24.");
  }
  if (!Number.isSafeInteger(rows) || rows < 1 || rows > 24) {
    throw new RangeError("Rows must be an integer between 1 and 24.");
  }
  const capacity = columns * rows;
  const totalFrames = options.totalFrames ?? capacity;
  if (
    !Number.isSafeInteger(totalFrames) ||
    totalFrames < 2 ||
    totalFrames > 120 ||
    totalFrames > capacity
  ) {
    throw new RangeError("Total frames must be between 2 and the grid capacity (max 120).");
  }

  const order = options.order ?? "row-major";
  const coords: Array<{ row: number; column: number }> = [];
  if (order === "column-major") {
    for (let col = 0; col < columns; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        if (coords.length < totalFrames) coords.push({ row, column: col });
      }
    }
  } else {
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < columns; col += 1) {
        if (coords.length < totalFrames) coords.push({ row, column: col });
      }
    }
  }

  if (options.reverse) {
    coords.reverse();
  }

  return coords.map(({ row, column }, index) => {
    const left = Math.round((column * imageWidth) / columns);
    const right = Math.round(((column + 1) * imageWidth) / columns);
    const top = Math.round((row * imageHeight) / rows);
    const bottom = Math.round(((row + 1) * imageHeight) / rows);
    return {
      index,
      row,
      column,
      left,
      top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    };
  });
}

async function decodeImageFile(file: File): Promise<{
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new window.Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("No pudimos decodificar la imagen seleccionada."));
      element.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function encodeCanvasFrame(
  canvas: HTMLCanvasElement,
  preserveAlpha: boolean,
): Promise<{
  readonly blob: Blob;
  readonly extension: "webp" | "png" | "jpg";
  readonly mimeType: "image/webp" | "image/png" | "image/jpeg";
}> {
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), "image/webp", 0.92),
  );
  if (webp && webp.type === "image/webp" && webp.size > 0) {
    return { blob: webp, extension: "webp", mimeType: "image/webp" };
  }
  if (preserveAlpha) {
    const png = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/png"),
    );
    if (png && png.size > 0) {
      return { blob: png, extension: "png", mimeType: "image/png" };
    }
  }
  const jpeg = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92),
  );
  if (!jpeg || jpeg.size === 0) {
    throw new Error("No pudimos codificar el fotograma 360°.");
  }
  return { blob: jpeg, extension: "jpg", mimeType: "image/jpeg" };
}

function drawStudioShadow(ctx: CanvasRenderingContext2D, placement: FramePlacement): void {
  ctx.save();
  ctx.translate(placement.shadowCenterX, placement.shadowCenterY);
  ctx.scale(1, placement.shadowRadiusY / placement.shadowRadiusX);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, placement.shadowRadiusX);
  gradient.addColorStop(0, "rgba(15, 23, 42, 0.16)");
  gradient.addColorStop(0.65, "rgba(15, 23, 42, 0.05)");
  gradient.addColorStop(1, "rgba(15, 23, 42, 0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, placement.shadowRadiusX, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

async function processRawCanvasesToSpinSequence(
  rawCanvases: readonly HTMLCanvasElement[],
  options: StudioProcessOptions & {
    readonly onProgress?: (done: number, total: number) => void;
    readonly signal?: AbortSignal;
  },
): Promise<PreparedSpinSequence> {
  const removeWhiteBackground = options.removeWhiteBackground ?? false;
  const autoCenter = options.autoCenter ?? false;
  const addStudioShadow = options.addStudioShadow ?? removeWhiteBackground;
  const ordered = options.reverseOrder ? [...rawCanvases].reverse() : [...rawCanvases];

  const boundsList: SubjectBounds[] = [];
  let keyedAnyBackground = false;

  for (let i = 0; i < ordered.length; i += 1) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const canvas = ordered[i]!;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No pudimos procesar el lienzo de los fotogramas.");
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    if (removeWhiteBackground) {
      const removedFraction = removeWhiteBackdropRgba(imageData.data, canvas.width, canvas.height, {
        ...(options.whiteThreshold !== undefined ? { whiteThreshold: options.whiteThreshold } : {}),
        ...(options.chromaTolerance !== undefined
          ? { chromaTolerance: options.chromaTolerance }
          : {}),
      });
      if (removedFraction > 0.02) {
        keyedAnyBackground = true;
        ctx.putImageData(imageData, 0, 0);
      }
    }

    if (autoCenter) {
      boundsList.push(detectSubjectBoundsRgba(imageData.data, canvas.width, canvas.height));
    }
  }

  const maxDim = Math.max(
    480,
    Math.min(1600, Math.round(options.maxDimension ?? DEFAULT_TARGET_WIDTH)),
  );
  const firstCanvas = ordered[0]!;
  const targetWidth = autoCenter ? maxDim : Math.min(maxDim, firstCanvas.width);
  const targetHeight = autoCenter
    ? Math.round((maxDim * 3) / 4)
    : Math.max(1, Math.round((firstCanvas.height * targetWidth) / Math.max(1, firstCanvas.width)));

  const plan = autoCenter
    ? computeSequenceNormalizationPlan(boundsList, {
        canvasWidth: targetWidth,
        canvasHeight: targetHeight,
      })
    : null;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = plan ? plan.canvasWidth : targetWidth;
  outCanvas.height = plan ? plan.canvasHeight : targetHeight;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("No pudimos inicializar el lienzo de salida 360°.");
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";

  const frames: File[] = [];
  const previewUrls: string[] = [];

  try {
    for (let i = 0; i < ordered.length; i += 1) {
      if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const srcCanvas = ordered[i]!;
      outCtx.clearRect(0, 0, outCanvas.width, outCanvas.height);

      if (plan) {
        const placement = plan.placements[i]!;
        if (addStudioShadow && keyedAnyBackground && placement.source.hasSubject) {
          drawStudioShadow(outCtx, placement);
        }
        outCtx.drawImage(
          srcCanvas,
          placement.source.minX,
          placement.source.minY,
          placement.source.width,
          placement.source.height,
          placement.destX,
          placement.destY,
          placement.destWidth,
          placement.destHeight,
        );
      } else {
        outCtx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
      }

      const encoded = await encodeCanvasFrame(outCanvas, keyedAnyBackground);
      const file = new File(
        [encoded.blob],
        `spin-studio-${String(i + 1).padStart(3, "0")}.${encoded.extension}`,
        { type: encoded.mimeType },
      );
      frames.push(file);
      previewUrls.push(URL.createObjectURL(encoded.blob));
      options.onProgress?.(i + 1, ordered.length);
    }

    return {
      frames,
      previewUrls,
      width: outCanvas.width,
      height: outCanvas.height,
    };
  } catch (error) {
    for (const url of previewUrls) URL.revokeObjectURL(url);
    throw error;
  }
}

export async function processSpinFilesWithStudio(
  inputFiles: readonly File[],
  options: StudioProcessOptions & {
    readonly onProgress?: (done: number, total: number) => void;
    readonly signal?: AbortSignal;
  },
): Promise<PreparedSpinSequence> {
  if (inputFiles.length < 2 || inputFiles.length > 120) {
    throw new RangeError("Selecciona entre 2 y 120 fotogramas para la vista 360°.");
  }
  const rawCanvases: HTMLCanvasElement[] = [];
  for (let i = 0; i < inputFiles.length; i += 1) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const decoded = await decodeImageFile(inputFiles[i]!);
    try {
      const canvas = document.createElement("canvas");
      const cap = Math.max(
        480,
        Math.min(1600, Math.round(options.maxDimension ?? DEFAULT_TARGET_WIDTH)),
      );
      const longest = Math.max(decoded.width, decoded.height);
      const scale = longest > cap ? cap / longest : 1;
      canvas.width = Math.max(2, Math.round(decoded.width * scale));
      canvas.height = Math.max(2, Math.round(decoded.height * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("No pudimos leer los fotogramas seleccionados.");
      ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      rawCanvases.push(canvas);
    } finally {
      decoded.cleanup();
    }
  }
  return processRawCanvasesToSpinSequence(rawCanvases, options);
}

export async function sliceSpriteSheetToSpinFrames(
  sheetFile: File,
  options: StudioProcessOptions & {
    readonly columns: number;
    readonly rows: number;
    readonly totalFrames?: number;
    readonly order?: "row-major" | "column-major";
    readonly onProgress?: (done: number, total: number) => void;
    readonly signal?: AbortSignal;
  },
): Promise<PreparedSpinSequence> {
  const decoded = await decodeImageFile(sheetFile);
  try {
    const cells = computeSpriteSheetCells({
      imageWidth: decoded.width,
      imageHeight: decoded.height,
      columns: options.columns,
      rows: options.rows,
      ...(options.totalFrames !== undefined ? { totalFrames: options.totalFrames } : {}),
      ...(options.order !== undefined ? { order: options.order } : {}),
      ...(options.reverseOrder !== undefined ? { reverse: options.reverseOrder } : {}),
    });

    const rawCanvases: HTMLCanvasElement[] = [];
    for (const cell of cells) {
      if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const canvas = document.createElement("canvas");
      canvas.width = cell.width;
      canvas.height = cell.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("No pudimos recortar la hoja de cuadros.");
      ctx.drawImage(
        decoded.source,
        cell.left,
        cell.top,
        cell.width,
        cell.height,
        0,
        0,
        cell.width,
        cell.height,
      );
      rawCanvases.push(canvas);
    }

    // `reverseOrder` was already applied during cell ordering so avoid reversing twice.
    return await processRawCanvasesToSpinSequence(rawCanvases, {
      ...options,
      reverseOrder: false,
    });
  } finally {
    decoded.cleanup();
  }
}
