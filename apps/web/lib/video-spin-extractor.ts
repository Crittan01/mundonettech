import { processSpinFilesWithStudio, type StudioProcessOptions } from "./spin-studio-processor";

export interface SpinSampleOptions {
  readonly durationSec: number;
  readonly startSec?: number;
  readonly endSec?: number;
  readonly frameCount: number;
}

export interface VideoMetadataSummary {
  readonly durationSec: number;
  readonly width: number;
  readonly height: number;
}

export interface FitDimensions {
  readonly width: number;
  readonly height: number;
}

export interface ExtractedSpinFrames {
  readonly frames: readonly File[];
  readonly previewUrls: readonly string[];
  readonly durationSec: number;
  readonly width: number;
  readonly height: number;
}

const DEFAULT_MAX_DIMENSION = 1200;
const SEEK_TIMEOUT_MS = 10_000;

export function computeSpinSampleTimestamps(options: SpinSampleOptions): number[] {
  const { durationSec, frameCount } = options;
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new RangeError("Video duration must be a positive finite number.");
  }
  if (!Number.isSafeInteger(frameCount) || frameCount < 2 || frameCount > 120) {
    throw new RangeError("Frame count must be an integer between 2 and 120.");
  }
  const safeEndCap = Math.max(0.01, durationSec - 0.02);
  const start = Math.max(0, Math.min(options.startSec ?? 0, safeEndCap));
  const rawEnd = options.endSec === undefined ? durationSec : options.endSec;
  const end = Math.max(start + 0.01, Math.min(rawEnd, durationSec));
  const span = Math.max(0.01, end - start);

  const timestamps: number[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const raw = start + (index / frameCount) * span;
    const clamped = Math.min(safeEndCap, Math.max(0, raw));
    timestamps.push(Number(clamped.toFixed(4)));
  }
  return timestamps;
}

export function computeFitDimensions(
  videoWidth: number,
  videoHeight: number,
  maxDimension = DEFAULT_MAX_DIMENSION,
): FitDimensions {
  if (
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    throw new RangeError("Video dimensions must be positive numbers.");
  }
  const safeMax = Math.max(64, Math.min(2048, Math.round(maxDimension)));
  const longest = Math.max(videoWidth, videoHeight);
  if (longest <= safeMax) {
    return {
      width: Math.max(2, Math.round(videoWidth)),
      height: Math.max(2, Math.round(videoHeight)),
    };
  }
  const scale = safeMax / longest;
  return {
    width: Math.max(2, Math.round(videoWidth * scale)),
    height: Math.max(2, Math.round(videoHeight * scale)),
  };
}

function waitForEvent(
  target: HTMLVideoElement,
  eventName: string,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout waiting for video ${eventName}.`));
    }, SEEK_TIMEOUT_MS);

    function onSuccess() {
      cleanup();
      resolve();
    }
    function onError() {
      cleanup();
      reject(new Error("Could not decode video stream."));
    }
    function onAbort() {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    }
    function cleanup() {
      window.clearTimeout(timer);
      target.removeEventListener(eventName, onSuccess);
      target.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    }

    target.addEventListener(eventName, onSuccess, { once: true });
    target.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function seekVideo(
  video: HTMLVideoElement,
  timeSec: number,
  signal?: AbortSignal,
): Promise<void> {
  if (Math.abs(video.currentTime - timeSec) < 0.005 && video.readyState >= 2) {
    return;
  }
  const seeked = waitForEvent(video, "seeked", signal);
  video.currentTime = timeSec;
  await seeked;
}

async function canvasToFrameBlob(canvas: HTMLCanvasElement): Promise<{
  readonly blob: Blob;
  readonly extension: "webp" | "jpg";
  readonly mimeType: "image/webp" | "image/jpeg";
}> {
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), "image/webp", 0.9),
  );
  if (webp && webp.type === "image/webp" && webp.size > 0) {
    return { blob: webp, extension: "webp", mimeType: "image/webp" };
  }
  const jpeg = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.9),
  );
  if (!jpeg || jpeg.size === 0) {
    throw new Error("Could not encode extracted video frame.");
  }
  return { blob: jpeg, extension: "jpg", mimeType: "image/jpeg" };
}

async function loadVideoElement(
  file: File,
  signal?: AbortSignal,
): Promise<{
  readonly video: HTMLVideoElement;
  readonly revoke: () => void;
}> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous";
  video.src = objectUrl;

  const revoke = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  };

  try {
    await waitForEvent(video, "loadeddata", signal);
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error("El video no reportó una duración válida.");
    }
    if (video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new Error("El video no tiene dimensiones de cuadro válidas.");
    }
    return { video, revoke };
  } catch (error) {
    revoke();
    throw error;
  }
}

export async function readVideoMetadata(
  file: File,
  signal?: AbortSignal,
): Promise<VideoMetadataSummary> {
  const { video, revoke } = await loadVideoElement(file, signal);
  try {
    return {
      durationSec: video.duration,
      width: video.videoWidth,
      height: video.videoHeight,
    };
  } finally {
    revoke();
  }
}

export async function extractSpinFramesFromVideo(
  file: File,
  options: {
    readonly frameCount: number;
    readonly startSec?: number;
    readonly endSec?: number;
    readonly maxDimension?: number;
    readonly studio?: StudioProcessOptions;
    readonly onProgress?: (done: number, total: number) => void;
    readonly signal?: AbortSignal;
  },
): Promise<ExtractedSpinFrames> {
  const { video, revoke } = await loadVideoElement(file, options.signal);
  const previewUrls: string[] = [];
  const wantsStudio = Boolean(
    options.studio &&
    (options.studio.autoCenter ||
      options.studio.removeWhiteBackground ||
      options.studio.reverseOrder),
  );
  try {
    const dimensions = computeFitDimensions(
      video.videoWidth,
      video.videoHeight,
      options.maxDimension ?? DEFAULT_MAX_DIMENSION,
    );
    const timestamps = computeSpinSampleTimestamps({
      durationSec: video.duration,
      frameCount: options.frameCount,
      ...(options.startSec !== undefined ? { startSec: options.startSec } : {}),
      ...(options.endSec !== undefined ? { endSec: options.endSec } : {}),
    });

    const canvas = document.createElement("canvas");
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("No pudimos inicializar el lienzo para extraer fotogramas.");
    }

    const frames: File[] = [];
    const totalSteps = wantsStudio ? timestamps.length * 2 : timestamps.length;
    for (let index = 0; index < timestamps.length; index += 1) {
      if (options.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const timeSec = timestamps[index] ?? 0;
      await seekVideo(video, timeSec, options.signal);
      context.clearRect(0, 0, dimensions.width, dimensions.height);
      context.drawImage(video, 0, 0, dimensions.width, dimensions.height);
      const encoded = await canvasToFrameBlob(canvas);
      const frameFile = new File(
        [encoded.blob],
        `spin-frame-${String(index + 1).padStart(3, "0")}.${encoded.extension}`,
        { type: encoded.mimeType },
      );
      frames.push(frameFile);
      if (!wantsStudio) {
        previewUrls.push(URL.createObjectURL(encoded.blob));
      }
      options.onProgress?.(index + 1, totalSteps);
    }

    if (wantsStudio && options.studio) {
      const processed = await processSpinFilesWithStudio(frames, {
        ...options.studio,
        ...(options.maxDimension !== undefined ? { maxDimension: options.maxDimension } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        onProgress: (done) => options.onProgress?.(timestamps.length + done, totalSteps),
      });
      return {
        frames: processed.frames,
        previewUrls: processed.previewUrls,
        durationSec: video.duration,
        width: processed.width,
        height: processed.height,
      };
    }

    return {
      frames,
      previewUrls,
      durationSec: video.duration,
      width: dimensions.width,
      height: dimensions.height,
    };
  } catch (error) {
    for (const url of previewUrls) URL.revokeObjectURL(url);
    throw error;
  } finally {
    revoke();
  }
}

export async function extractVideoPosterFrame(
  file: File,
  options: { readonly maxDimension?: number; readonly signal?: AbortSignal } = {},
): Promise<File | null> {
  try {
    const { video, revoke } = await loadVideoElement(file, options.signal);
    try {
      const dimensions = computeFitDimensions(
        video.videoWidth,
        video.videoHeight,
        options.maxDimension ?? DEFAULT_MAX_DIMENSION,
      );
      const sampleTime = Math.min(0.25, Math.max(0, video.duration * 0.1));
      await seekVideo(video, sampleTime, options.signal);
      const canvas = document.createElement("canvas");
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(video, 0, 0, dimensions.width, dimensions.height);
      const encoded = await canvasToFrameBlob(canvas);
      return new File([encoded.blob], `video-poster.${encoded.extension}`, {
        type: encoded.mimeType,
      });
    } finally {
      revoke();
    }
  } catch {
    return null;
  }
}
