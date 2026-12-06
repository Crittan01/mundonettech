"use client";

import ImageModule from "next/image.js";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type DetailedHTMLProps,
  type HTMLAttributes,
  type KeyboardEvent,
} from "react";

import { isSafeMediaUrl } from "./responsive-sources.js";

const Image = (
  typeof ImageModule === "object" && ImageModule !== null && "default" in ImageModule
    ? (ImageModule as { default: unknown }).default
    : ImageModule
) as typeof import("next/image").default;

type ViewerStatus = "idle" | "loading" | "ready" | "error";
type ModelViewerProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
  src: string;
  "ios-src"?: string;
  poster?: string;
  ar?: boolean;
  "ar-modes"?: string;
  "camera-controls"?: boolean;
  "camera-orbit"?: string;
  "field-of-view"?: string;
  "interaction-prompt"?: "auto" | "none";
  "interpolation-decay"?: string;
  "shadow-intensity"?: string;
  "shadow-softness"?: string;
  exposure?: string;
  loading?: "eager" | "lazy";
};
const ModelViewer = "model-viewer" as unknown as ComponentType<ModelViewerProps>;

const loadTimeoutMs = 20_000;

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  mediaQuery.addEventListener("change", onStoreChange);
  return () => mediaQuery.removeEventListener("change", onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export async function loadModelViewerElement(): Promise<void> {
  await import("@google/model-viewer");
}

export function Model3d({
  glbSrc,
  usdzSrc,
  posterSrc,
  posterWidth = 800,
  posterHeight = 600,
  alt,
  className = "",
  autoLoad = false,
  embedded = false,
  displayScale = 100,
  focalX = null,
  focalY = null,
}: {
  glbSrc: string;
  usdzSrc?: string;
  posterSrc?: string;
  posterWidth?: number;
  posterHeight?: number;
  alt: string;
  className?: string;
  autoLoad?: boolean;
  embedded?: boolean;
  displayScale?: number;
  focalX?: number | null;
  focalY?: number | null;
}) {
  const safeSources =
    isSafeMediaUrl(glbSrc) &&
    (usdzSrc === undefined || isSafeMediaUrl(usdzSrc)) &&
    (posterSrc === undefined || isSafeMediaUrl(posterSrc));
  const initialStatus: ViewerStatus = autoLoad && safeSources ? "loading" : "idle";
  const sourceKey = `${glbSrc}\0${usdzSrc ?? ""}\0${autoLoad ? "1" : "0"}`;
  const [syncedSourceKey, setSyncedSourceKey] = useState(sourceKey);
  const [status, setStatus] = useState<ViewerStatus>(initialStatus);
  const [elementReady, setElementReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
  const viewer = useRef<HTMLElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<"viewer" | "idle" | null>(null);

  if (syncedSourceKey !== sourceKey) {
    setSyncedSourceKey(sourceKey);
    setStatus(initialStatus);
    setElementReady(false);
    setAttempt(0);
    setFailedAttempts(0);
  }

  const modelSrc =
    failedAttempts === 0 ? glbSrc : `${glbSrc.replace(/#.*$/, "")}#model-retry=${failedAttempts}`;

  useEffect(() => {
    if (status !== "loading" || !safeSources) return;
    let active = true;
    void import("@google/model-viewer")
      .then(() => {
        if (active) setElementReady(true);
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [status, attempt, safeSources]);

  useEffect(() => {
    const element = viewer.current as (HTMLElement & { loaded?: boolean }) | null;
    if (!element || !elementReady || status !== "loading") return;
    if (element.loaded === true) {
      setStatus("ready");
      return;
    }
    const loaded = () => setStatus("ready");
    const failed = () => setStatus("error");
    element.addEventListener("load", loaded);
    element.addEventListener("error", failed);
    const timer = window.setTimeout(() => {
      setStatus((current) => (current === "loading" ? "error" : current));
    }, loadTimeoutMs);
    return () => {
      window.clearTimeout(timer);
      element.removeEventListener("load", loaded);
      element.removeEventListener("error", failed);
    };
  }, [elementReady, status, attempt, modelSrc]);

  useEffect(() => {
    if (status === "idle" && pendingFocusRef.current === "idle") {
      pendingFocusRef.current = null;
      startButtonRef.current?.focus();
    } else if (status === "loading" && pendingFocusRef.current === "viewer") {
      backButtonRef.current?.focus();
    } else if (status === "ready" && pendingFocusRef.current === "viewer") {
      pendingFocusRef.current = null;
      viewer.current?.focus();
    } else if (status === "error" && pendingFocusRef.current === "viewer") {
      pendingFocusRef.current = null;
      retryButtonRef.current?.focus();
    }
  }, [status]);

  if (!safeSources) {
    return (
      <section
        className={embedded ? `h-full w-full ${className}`.trim() : className}
        aria-label={alt}
      >
        <div
          className="flex h-full w-full items-center justify-center rounded-xl border border-border bg-background p-5 text-center text-sm text-foreground"
          role="alert"
        >
          El modelo 3D no está disponible.
        </div>
      </section>
    );
  }

  function start(): void {
    pendingFocusRef.current = "viewer";
    if (status === "error") setFailedAttempts((value) => value + 1);
    setElementReady(false);
    setAttempt((value) => value + 1);
    setStatus("loading");
  }

  function resetToPoster(): void {
    pendingFocusRef.current = "idle";
    setStatus("idle");
  }

  function handleViewerKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape" && !autoLoad) {
      event.preventDefault();
      resetToPoster();
    }
  }

  // Map admin framing controls cleanly onto 3D camera distance and angle:
  // displayScale 70..150 -> field-of-view 43deg (more breathing room) .. 20deg (closer).
  const clampedScale = clampNumber(displayScale, 70, 150);
  const fieldOfViewDeg = Math.round(30 * (100 / clampedScale));
  const fx = clampNumber(focalX ?? 0.5, 0, 1);
  const fy = clampNumber(focalY ?? 0.5, 0, 1);
  const yawDeg = Math.round((fx - 0.5) * 90);
  const pitchDeg = Math.round(75 + (fy - 0.5) * 40);
  const cameraOrbit = `${yawDeg}deg ${pitchDeg}deg 105%`;
  const fieldOfView = `${fieldOfViewDeg}deg`;

  function resetCameraView(): void {
    const element = viewer.current as
      | (HTMLElement & {
          cameraOrbit?: string;
          fieldOfView?: string;
          resetTurntableRotation?: (theta?: number) => void;
          jumpCameraToGoal?: () => void;
        })
      | null;
    if (!element) return;
    element.cameraOrbit = cameraOrbit;
    element.fieldOfView = fieldOfView;
    element.resetTurntableRotation?.(0);
    element.jumpCameraToGoal?.();
  }

  if (embedded && autoLoad) {
    return (
      <section
        className={`relative h-full w-full overflow-hidden ${className}`.trim()}
        aria-label={alt}
        onKeyDown={handleViewerKeyDown}
      >
        {elementReady && (status === "loading" || status === "ready") ? (
          <ModelViewer
            key={attempt}
            ref={viewer}
            src={modelSrc}
            {...(usdzSrc ? { "ios-src": usdzSrc } : {})}
            {...(posterSrc ? { poster: posterSrc } : {})}
            ar
            ar-modes={usdzSrc ? "webxr scene-viewer quick-look" : "webxr scene-viewer"}
            camera-controls
            camera-orbit={cameraOrbit}
            field-of-view={fieldOfView}
            interaction-prompt="none"
            {...(prefersReducedMotion ? { "interpolation-decay": "0" } : {})}
            shadow-intensity="0.85"
            shadow-softness="0.85"
            exposure="1.05"
            loading="eager"
            tabIndex={0}
            aria-label={alt}
            style={{ backgroundColor: "transparent" }}
            className="block h-full w-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        ) : posterSrc && status !== "error" ? (
          <div className="relative h-full w-full p-5 sm:p-8 short-landscape:p-3">
            <Image
              src={posterSrc}
              alt={alt}
              fill
              sizes="(min-width: 1024px) 45vw, 100vw"
              unoptimized
              loading="eager"
              decoding="async"
              className="object-contain opacity-85"
            />
          </div>
        ) : (
          <div className="h-full w-full" />
        )}

        {status === "idle" || status === "loading" ? (
          <p
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute bottom-3.5 left-3.5 z-10 inline-flex items-center gap-2 rounded-full border border-border/90 bg-card/85 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm backdrop-blur-md"
          >
            <span
              aria-hidden="true"
              className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
            />
            <span>Cargando vista 3D…</span>
          </p>
        ) : status === "ready" ? (
          <div className="absolute bottom-3.5 left-3.5 z-10 flex items-center gap-1.5 rounded-full border border-border/90 bg-card/85 py-1 pr-1.5 pl-3 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur-md">
            <span data-testid="model-3d-hint" className="select-none">
              Arrastra para girar · Rueda para zoom
            </span>
            <button
              type="button"
              onClick={resetCameraView}
              data-testid="model-3d-reset-camera"
              aria-label="Restablecer vista 3D"
              className="inline-flex min-h-7 items-center rounded-full border border-border/70 bg-secondary/70 px-2.5 text-[11px] font-medium text-foreground outline-hidden transition-colors hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              Centrar
            </button>
          </div>
        ) : null}

        {status === "error" ? (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/95 p-5 text-center text-sm text-foreground"
            role="alert"
          >
            <p>No pudimos cargar el modelo 3D. Revisa tu conexión.</p>
            <button
              ref={retryButtonRef}
              type="button"
              onClick={start}
              className="min-h-11 rounded-full border border-input bg-card px-4 py-2 text-sm font-medium text-foreground hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              Reintentar
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section className={className} aria-label={alt}>
      {status === "idle" ? (
        <div className="space-y-4 rounded-xl border border-border bg-secondary p-6 text-center">
          {posterSrc ? (
            <Image
              src={posterSrc}
              alt={alt}
              width={posterWidth}
              height={posterHeight}
              unoptimized
              loading="lazy"
              decoding="async"
              className="mx-auto max-h-80 w-auto object-contain"
            />
          ) : null}
          <p className="text-sm text-muted-foreground">
            Carga el modelo solo cuando quieras explorarlo. Incluye controles de cámara
            {usdzSrc ? " y realidad aumentada" : ""}.
          </p>
          <button
            ref={startButtonRef}
            type="button"
            onClick={start}
            className="min-h-11 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
          >
            Explorar en 3D{usdzSrc ? " / AR" : ""}
          </button>
        </div>
      ) : null}
      {status === "loading" || status === "ready" ? (
        <div
          onKeyDown={handleViewerKeyDown}
          className="aspect-[4/3] overflow-hidden rounded-xl border border-border bg-secondary focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
        >
          {elementReady ? (
            <ModelViewer
              key={attempt}
              ref={viewer}
              src={modelSrc}
              {...(usdzSrc ? { "ios-src": usdzSrc } : {})}
              {...(posterSrc ? { poster: posterSrc } : {})}
              ar
              ar-modes={usdzSrc ? "webxr scene-viewer quick-look" : "webxr scene-viewer"}
              camera-controls
              camera-orbit={cameraOrbit}
              field-of-view={`${fieldOfViewDeg}deg`}
              interaction-prompt="none"
              {...(prefersReducedMotion ? { "interpolation-decay": "0" } : {})}
              shadow-intensity="0.85"
              loading="eager"
              tabIndex={0}
              aria-label={alt}
              style={{ backgroundColor: "transparent" }}
              className="block h-full w-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset"
            />
          ) : posterSrc ? (
            <div className="flex h-full items-center justify-center p-6">
              <Image
                src={posterSrc}
                alt={alt}
                width={posterWidth}
                height={posterHeight}
                unoptimized
                loading="eager"
                decoding="async"
                className="mx-auto max-h-72 w-auto object-contain opacity-80"
              />
            </div>
          ) : (
            <div className="h-full" />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background px-4 py-2">
            {status === "loading" ? (
              <p className="text-sm text-muted-foreground" role="status">
                Cargando modelo 3D…
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Arrastra o usa las flechas del teclado para girar; pulsa Escape para salir.
              </p>
            )}
            <button
              ref={backButtonRef}
              type="button"
              onClick={resetToPoster}
              className="min-h-11 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
            >
              Volver a vista fija
            </button>
          </div>
        </div>
      ) : null}
      {status === "error" ? (
        <div
          className="space-y-3 rounded-xl border border-border bg-background p-5 text-center text-foreground"
          role="alert"
        >
          <p>No pudimos cargar el modelo 3D. Revisa tu conexión.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              ref={retryButtonRef}
              type="button"
              onClick={start}
              className="min-h-11 rounded-md border border-input bg-background px-4 py-2 text-sm text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={resetToPoster}
              className="min-h-11 rounded-md border border-input bg-background px-4 py-2 text-sm text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
            >
              Volver a vista fija
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
