"use client";

import ImageModule from "next/image.js";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";

import { isSafeMediaUrl, isSafeSrcSet, type SpinFrame } from "./responsive-sources.js";

const Image = (
  typeof ImageModule === "object" && ImageModule !== null && "default" in ImageModule
    ? (ImageModule as { default: unknown }).default
    : ImageModule
) as typeof import("next/image").default;

function isValidFrame(frame: SpinFrame): boolean {
  if (
    !Number.isSafeInteger(frame.width) ||
    !Number.isSafeInteger(frame.height) ||
    frame.width < 1 ||
    frame.height < 1 ||
    !isSafeMediaUrl(frame.src)
  ) {
    return false;
  }
  if (frame.srcSet !== undefined && !isSafeSrcSet(frame.srcSet)) return false;
  if (frame.sources !== undefined) {
    for (const source of frame.sources) {
      if (!isSafeSrcSet(source.srcSet)) return false;
    }
  }
  return true;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeDragPixelsPerFrame(stageWidth: number, frameCount: number): number {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0 || frameCount < 2) {
    return 20;
  }
  // Dragging across ~85% of the stage width completes one full 360° turn.
  return clampNumber((stageWidth * 0.85) / frameCount, 6, 36);
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Spin360({
  frames,
  alt,
  className = "",
  embedded = false,
  displayFit = "CONTAIN",
  displayScale = 100,
  focalX = null,
  focalY = null,
}: {
  frames: readonly SpinFrame[];
  alt: string;
  className?: string;
  embedded?: boolean;
  displayFit?: "CONTAIN" | "COVER";
  displayScale?: number;
  focalX?: number | null;
  focalY?: number | null;
}) {
  const framesKey = useMemo(() => frames.map((entry) => entry.src).join("\0"), [frames]);
  const [syncedFramesKey, setSyncedFramesKey] = useState(framesKey);
  const [current, setCurrent] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [showLoadingStatus, setShowLoadingStatus] = useState(false);
  const [error, setError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [interacted, setInteracted] = useState(false);
  const startX = useRef<number | null>(null);
  const lastStep = useRef(0);
  const dragPixelsPerFrameRef = useRef(20);
  const dragSamplesRef = useRef<Array<{ x: number; t: number }>>([]);
  const inertiaRafRef = useRef<number | null>(null);
  const fullPreloadTimersRef = useRef<number[]>([]);
  const fullPreloadStartedRef = useRef(false);
  const currentIndexRef = useRef(0);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const prefetchedUrls = useRef<Set<string>>(new Set());

  if (syncedFramesKey !== framesKey) {
    setSyncedFramesKey(framesKey);
    setCurrent(0);
    setLoaded(false);
    setShowLoadingStatus(false);
    setError(false);
    setRetryCount(0);
    setInteracted(false);
  }

  function stopInertia(): void {
    if (inertiaRafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  }

  function clearFullPreloadTimers(): void {
    if (typeof window === "undefined") return;
    for (const timer of fullPreloadTimersRef.current) {
      window.clearTimeout(timer);
    }
    fullPreloadTimersRef.current = [];
  }

  useEffect(() => {
    prefetchedUrls.current.clear();
    fullPreloadStartedRef.current = false;
    stopInertia();
    clearFullPreloadTimers();
    return () => {
      stopInertia();
      clearFullPreloadTimers();
    };
  }, [framesKey]);

  const validFrames = useMemo(
    () => frames.length >= 2 && frames.length <= 120 && frames.every(isValidFrame),
    [frames],
  );

  const safeIndex = validFrames ? current % frames.length : 0;
  const frame = validFrames ? frames[safeIndex]! : null;

  useEffect(() => {
    currentIndexRef.current = safeIndex;
  }, [safeIndex]);

  useEffect(() => {
    const img = imageRef.current;
    if (!img || !frame) return;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        setLoaded(true);
        setShowLoadingStatus(false);
        setError(false);
      } else {
        setError(true);
        setLoaded(false);
        setShowLoadingStatus(false);
      }
    }
  }, [frame, safeIndex, retryCount]);

  useEffect(() => {
    if (loaded || error || !frame) return;
    const timer = window.setTimeout(() => {
      setShowLoadingStatus(true);
    }, 180);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loaded, error, frame, safeIndex, retryCount]);

  if (!validFrames || !frame) {
    return (
      <div
        className={`flex h-full w-full items-center justify-center rounded-xl border border-border bg-background p-5 text-center text-sm text-foreground ${className}`.trim()}
        role="alert"
      >
        La vista 360° no está disponible.
      </div>
    );
  }

  function selectFrame(nextIndex: number): void {
    const normalized = ((nextIndex % frames.length) + frames.length) % frames.length;
    if (normalized === currentIndexRef.current) return;
    currentIndexRef.current = normalized;
    setInteracted(true);
    setCurrent(normalized);
    setLoaded(false);
    setShowLoadingStatus(false);
    setError(false);
  }

  function move(direction: number): void {
    selectFrame(currentIndexRef.current + direction);
  }

  function retryFrame(): void {
    stopInertia();
    setError(false);
    setLoaded(false);
    setShowLoadingStatus(false);
    setRetryCount((value) => value + 1);
  }

  function prefetchFrameAt(index: number): void {
    if (typeof window === "undefined") return;
    const candidate = frames[((index % frames.length) + frames.length) % frames.length];
    if (!candidate || prefetchedUrls.current.has(candidate.src)) return;
    prefetchedUrls.current.add(candidate.src);
    const preload = new window.Image();
    const webpSource = candidate.sources?.find((source) => source.type === "image/webp");
    const preferredSizes = webpSource?.sizes ?? candidate.sizes;
    if (preferredSizes) preload.sizes = preferredSizes;
    const preferredSrcSet = webpSource?.srcSet ?? candidate.srcSet;
    if (preferredSrcSet) preload.srcset = preferredSrcSet;
    preload.src = candidate.src;
  }

  function prefetchNeighbor(offset: number): void {
    prefetchFrameAt(currentIndexRef.current + offset);
  }

  function prefetchAdjacent(primaryDirection: number): void {
    prefetchNeighbor(primaryDirection);
    prefetchNeighbor(-primaryDirection);
  }

  function preloadFullSequence(): void {
    if (typeof window === "undefined" || fullPreloadStartedRef.current || frames.length < 4) {
      return;
    }
    fullPreloadStartedRef.current = true;
    const originIndex = currentIndexRef.current;
    const orderedOffsets: number[] = [];
    const half = Math.ceil(frames.length / 2);
    for (let distance = 1; distance <= half; distance += 1) {
      orderedOffsets.push(distance);
      if (distance * 2 < frames.length) {
        orderedOffsets.push(-distance);
      }
    }
    // Load in gentle staggered batches of 4 so the active frame stays responsive.
    const batchSize = 4;
    for (let batchStart = 0; batchStart < orderedOffsets.length; batchStart += batchSize) {
      const batch = orderedOffsets.slice(batchStart, batchStart + batchSize);
      const delayMs = Math.floor(batchStart / batchSize) * 45;
      const timer = window.setTimeout(() => {
        for (const offset of batch) {
          prefetchFrameAt(originIndex + offset);
        }
      }, delayMs);
      fullPreloadTimersRef.current.push(timer);
    }
  }

  function startMomentumCoast(initialVelocityPxPerMs: number): void {
    if (
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function" ||
      prefersReducedMotion() ||
      frames.length < 6
    ) {
      return;
    }
    const clampedVelocity = clampNumber(initialVelocityPxPerMs, -2.8, 2.8);
    if (Math.abs(clampedVelocity) < 0.25) return;

    const pxPerFrame = dragPixelsPerFrameRef.current;
    let velocity = clampedVelocity;
    let residualPx = 0;
    let lastTimestamp = performance.now();

    const tick = (now: number): void => {
      const dt = Math.min(48, Math.max(4, now - lastTimestamp));
      lastTimestamp = now;
      residualPx += velocity * dt;
      const steps = Math.trunc(residualPx / pxPerFrame);
      if (steps !== 0) {
        residualPx -= steps * pxPerFrame;
        move(-steps);
        prefetchNeighbor(-Math.sign(steps));
      }
      velocity *= Math.pow(0.91, dt / 16);
      if (Math.abs(velocity) < 0.04) {
        inertiaRafRef.current = null;
        return;
      }
      inertiaRafRef.current = window.requestAnimationFrame(tick);
    };

    inertiaRafRef.current = window.requestAnimationFrame(tick);
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>): void {
    stopInertia();
    preloadFullSequence();
    startX.current = event.clientX;
    lastStep.current = 0;
    dragPixelsPerFrameRef.current = computeDragPixelsPerFrame(
      event.currentTarget.clientWidth,
      frames.length,
    );
    dragSamplesRef.current = [{ x: event.clientX, t: performance.now() }];
    if (typeof event.currentTarget.setPointerCapture === "function") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events without active hardware pointerId remain functional.
      }
    }
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (startX.current === null) return;
    const now = performance.now();
    const samples = dragSamplesRef.current;
    samples.push({ x: event.clientX, t: now });
    while (samples.length > 6 || (samples.length > 2 && now - samples[0]!.t > 110)) {
      samples.shift();
    }

    const step = Math.trunc((event.clientX - startX.current) / dragPixelsPerFrameRef.current);
    const difference = step - lastStep.current;
    if (difference !== 0) {
      move(-difference);
      prefetchNeighbor(-Math.sign(difference));
      lastStep.current = step;
    }
  }

  function pointerEnd(): void {
    if (startX.current === null) return;
    startX.current = null;
    const samples = dragSamplesRef.current;
    dragSamplesRef.current = [];
    if (samples.length >= 2) {
      const oldest = samples[0]!;
      const newest = samples[samples.length - 1]!;
      const elapsed = newest.t - oldest.t;
      if (elapsed > 8 && elapsed <= 160) {
        startMomentumCoast((newest.x - oldest.x) / elapsed);
      }
    }
    prefetchAdjacent(1);
  }

  const pageStep = Math.max(1, Math.round(frames.length / 8));
  const frameSrc =
    retryCount === 0 ? frame.src : `${frame.src.replace(/#.*$/, "")}#spin-retry=${retryCount}`;
  const angleDegrees = Math.round((safeIndex / frames.length) * 360);
  const scaleFactor = clampNumber(displayScale, 70, 150) / 100;
  const fx = Math.round(clampNumber(focalX ?? 0.5, 0, 1) * 100);
  const fy = Math.round(clampNumber(focalY ?? 0.5, 0, 1) * 100);
  const isCover = displayFit === "COVER";
  const containShiftX = !isCover && fx !== 50 ? (50 - fx) * 0.3 : 0;
  const containShiftY = !isCover && fy !== 50 ? (50 - fy) * 0.3 : 0;
  const transforms: string[] = [];
  if (containShiftX !== 0 || containShiftY !== 0) {
    transforms.push(`translate(${containShiftX.toFixed(2)}%, ${containShiftY.toFixed(2)}%)`);
  }
  if (scaleFactor !== 1) {
    transforms.push(`scale(${scaleFactor})`);
  }
  const imageStyle = {
    objectPosition: `${fx}% ${fy}%`,
    ...(transforms.length > 0
      ? { transform: transforms.join(" "), transformOrigin: `${fx}% ${fy}%` }
      : {}),
  };

  const sliderStage = (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${alt} — vista 360°`}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={angleDegrees}
      aria-valuetext={`Ángulo ${angleDegrees}°`}
      className={`relative h-full w-full cursor-grab touch-pan-y select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset active:cursor-grabbing ${
        isCover ? "" : "p-5 sm:p-8 short-landscape:p-3"
      }`}
      onPointerEnter={() => {
        preloadFullSequence();
      }}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerEnd}
      onPointerCancel={() => {
        startX.current = null;
        dragSamplesRef.current = [];
        stopInertia();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
          event.preventDefault();
          stopInertia();
          move(-1);
          prefetchAdjacent(-1);
        } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
          event.preventDefault();
          stopInertia();
          move(1);
          prefetchAdjacent(1);
        } else if (event.key === "PageDown") {
          event.preventDefault();
          stopInertia();
          move(-pageStep);
          prefetchAdjacent(-1);
        } else if (event.key === "PageUp") {
          event.preventDefault();
          stopInertia();
          move(pageStep);
          prefetchAdjacent(1);
        } else if (event.key === "Home") {
          event.preventDefault();
          stopInertia();
          selectFrame(0);
          prefetchAdjacent(1);
        } else if (event.key === "End") {
          event.preventDefault();
          stopInertia();
          selectFrame(frames.length - 1);
          prefetchAdjacent(-1);
        }
      }}
    >
      <picture key={retryCount} className="relative block h-full w-full overflow-hidden rounded-xl">
        {frame.sources?.map((source) => (
          <source
            key={`${source.type ?? "default"}-${source.srcSet}`}
            srcSet={source.srcSet}
            {...(source.type ? { type: source.type } : {})}
            {...((source.sizes ?? frame.sizes) ? { sizes: source.sizes ?? frame.sizes } : {})}
          />
        ))}
        {!frame.sources && frame.srcSet ? (
          <source srcSet={frame.srcSet} {...(frame.sizes ? { sizes: frame.sizes } : {})} />
        ) : null}
        <Image
          ref={imageRef}
          src={frameSrc}
          alt={alt}
          fill
          sizes={frame.sizes ?? "(min-width: 1024px) 45vw, 100vw"}
          unoptimized
          loading="eager"
          decoding="async"
          draggable={false}
          style={imageStyle}
          onLoad={() => {
            setLoaded(true);
            setShowLoadingStatus(false);
            setError(false);
          }}
          onError={() => {
            setError(true);
            setLoaded(false);
            setShowLoadingStatus(false);
          }}
          className={`pointer-events-none h-full w-full select-none ${
            isCover ? "object-cover" : "object-contain"
          }`}
        />
      </picture>
    </div>
  );

  const rotateControls = (
    <div
      data-testid="spin-360-controls"
      className="absolute bottom-3.5 left-3.5 z-10 inline-flex items-center gap-1 rounded-full border border-border/90 bg-card/85 p-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-md"
    >
      <button
        type="button"
        onClick={() => {
          stopInertia();
          move(-1);
          prefetchAdjacent(-1);
        }}
        className="inline-flex size-9 items-center justify-center rounded-full text-foreground outline-hidden transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-8"
        aria-label="Vista anterior"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>
      <span className="px-1.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground select-none">
        {interacted ? "Giro 360°" : "Arrastra para girar"}
      </span>
      <button
        type="button"
        onClick={() => {
          stopInertia();
          move(1);
          prefetchAdjacent(1);
        }}
        className="inline-flex size-9 items-center justify-center rounded-full text-foreground outline-hidden transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-8"
        aria-label="Vista siguiente"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>
  );

  return (
    <figure className={embedded ? `relative h-full w-full ${className}`.trim() : className}>
      <div
        className={
          embedded
            ? "relative h-full w-full overflow-hidden"
            : "relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border bg-secondary focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
        }
      >
        {sliderStage}
        <p
          role="status"
          aria-live="polite"
          className={
            !loaded && !error && showLoadingStatus
              ? "pointer-events-none absolute top-14 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border/80 bg-card/90 px-3 py-1 text-xs font-medium text-foreground shadow-xs"
              : "sr-only"
          }
        >
          {!loaded && !error && showLoadingStatus ? "Actualizando vista 360°…" : ""}
        </p>
        {rotateControls}
        {error ? (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/95 p-4 text-center text-sm text-foreground"
            role="alert"
          >
            <p>No pudimos cargar este ángulo.</p>
            <button
              type="button"
              onClick={retryFrame}
              className="min-h-11 rounded-full border border-input bg-card px-4 py-2 text-sm font-medium text-foreground hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              Reintentar
            </button>
          </div>
        ) : null}
      </div>
      {!embedded ? <figcaption className="sr-only">Arrastra para girar 360°</figcaption> : null}
    </figure>
  );
}
