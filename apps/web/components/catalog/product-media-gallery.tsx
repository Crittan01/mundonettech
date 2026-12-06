"use client";

import type { CatalogMedia } from "@mundonettech/db";
import { buildSpinFrames, type SpinFrame } from "@mundonettech/media/viewers";
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Maximize2,
  Play,
  QrCode,
  Rotate3d,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { resolveCatalogMediaUrl, resolveResponsiveImageSources } from "./media-url";

const ArQrDialog = dynamic(
  () => import("@/components/catalog/ar-qr-dialog").then(({ default: Dialog }) => Dialog),
  { ssr: false },
);
const ProductLightbox = dynamic(
  () => import("@/components/catalog/product-lightbox").then(({ default: Lightbox }) => Lightbox),
  { ssr: false },
);
const Spin360 = dynamic(() => import("@mundonettech/media/viewers").then((mod) => mod.Spin360));
const Model3d = dynamic(() => import("@mundonettech/media/viewers").then((mod) => mod.Model3d));

const ZOOM_LEVELS = [1, 1.5, 2, 2.5] as const;

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveMediaFraming(media: CatalogMedia) {
  const displayFit = media.displayFit ?? "CONTAIN";
  const displayScale = Math.round(clampNumber(media.displayScale ?? 100, 70, 150));
  const scaleFactor = displayScale / 100;
  const focalX = clampNumber(media.focalX ?? 0.5, 0, 1);
  const focalY = clampNumber(media.focalY ?? 0.5, 0, 1);
  const focalXPercent = Math.round(focalX * 100);
  const focalYPercent = Math.round(focalY * 100);
  return { displayFit, displayScale, scaleFactor, focalX, focalY, focalXPercent, focalYPercent };
}

function buildFramedVisualStyle(
  framing: ReturnType<typeof resolveMediaFraming>,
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

function resolveSpin360Frames(
  media: CatalogMedia,
  origin: string,
  fallbackWidth: number,
  fallbackHeight: number,
): SpinFrame[] {
  if (media.frames.length >= 2 && media.frames.every((frame) => frame.derivatives.length > 0)) {
    try {
      return buildSpinFrames(
        media.frames.map((frame) => ({
          frame: frame.frame,
          derivatives: frame.derivatives,
        })),
        {
          baseUrl: origin,
          sizes: "(min-width: 1024px) 45vw, 100vw",
        },
      );
    } catch {
      return [];
    }
  }
  return media.frames
    .map((frame) => {
      const src = frame.key ? resolveCatalogMediaUrl(frame.key, origin) : null;
      return src ? { src, width: fallbackWidth, height: fallbackHeight } : null;
    })
    .filter((frame): frame is SpinFrame => frame !== null);
}

const galleryImageSizes = "(min-width: 1024px) 45vw, 100vw";

function interactiveLabel(mediaType: CatalogMedia["mediaType"]): string {
  switch (mediaType) {
    case "VIDEO":
      return "Video";
    case "SPIN_360":
      return "Vista 360°";
    case "MODEL_3D":
      return "Vista 3D / AR";
    case "GAUSSIAN_SPLAT":
      return "Vista volumétrica";
    default:
      return "Foto";
  }
}

function InteractiveIcon({
  mediaType,
  className = "size-4 shrink-0 text-primary",
}: {
  readonly mediaType: CatalogMedia["mediaType"];
  readonly className?: string;
}) {
  if (mediaType === "VIDEO") return <Play className={className} aria-hidden="true" />;
  if (mediaType === "SPIN_360") return <Rotate3d className={className} aria-hidden="true" />;
  return <Box className={className} aria-hidden="true" />;
}

function MediaItem({
  media,
  origin,
  priority,
  zoomLevel = 1,
  zoomOrigin = "50% 50%",
  inLightbox = false,
  onToggleZoom,
}: {
  readonly media: CatalogMedia;
  readonly origin: string;
  readonly priority: boolean;
  readonly zoomLevel?: number;
  readonly zoomOrigin?: string;
  readonly inLightbox?: boolean;
  readonly onToggleZoom?: () => void;
}) {
  const src = resolveCatalogMediaUrl(media.storageKey, origin);
  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <p
          role="alert"
          className="rounded-xl border border-destructive bg-card p-4 text-sm text-destructive"
        >
          No pudimos cargar este recurso multimedia.
        </p>
      </div>
    );
  }
  const width = media.width ?? 960;
  const height = media.height ?? 720;
  const framing = resolveMediaFraming(media);
  const isCover = framing.displayFit === "COVER";
  const zoomed = zoomLevel > 1;

  if (media.mediaType === "IMAGE") {
    const picture = resolveResponsiveImageSources(media, origin, galleryImageSizes);
    if (inLightbox) {
      const lightboxWidthPct = Math.round(zoomLevel * 100);
      const imageClass = zoomed
        ? "h-auto w-full rounded-xl object-contain cursor-zoom-out"
        : `h-auto w-full rounded-xl object-contain transition-transform duration-200 ${
            onToggleZoom ? "cursor-zoom-in" : ""
          }`;
      return (
        <picture
          className="block rounded-xl"
          style={zoomed ? { width: `${lightboxWidthPct}%`, maxWidth: "none" } : undefined}
          onClick={onToggleZoom}
        >
          {picture?.sources.map((source) => (
            <source
              key={source.type}
              type={source.type}
              srcSet={source.srcSet}
              {...(source.sizes ? { sizes: source.sizes } : {})}
            />
          ))}
          <Image
            src={src}
            alt={media.altText}
            width={width}
            height={height}
            sizes={galleryImageSizes}
            loading="eager"
            fetchPriority="high"
            className={imageClass}
            unoptimized
          />
        </picture>
      );
    }

    const visualStyle = buildFramedVisualStyle(framing, zoomLevel, zoomOrigin);
    const stageImageClass = `h-full w-full transition-transform duration-200 motion-reduce:transition-none ${
      isCover ? "object-cover" : "object-contain"
    } ${zoomed ? "cursor-zoom-out" : onToggleZoom ? "cursor-zoom-in" : ""}`;

    return (
      <div
        className={`relative h-full w-full overflow-hidden ${
          isCover || zoomed ? "" : "p-6 sm:p-10 short-landscape:p-3"
        }`}
        onClick={onToggleZoom}
      >
        <picture className="relative block h-full w-full overflow-hidden rounded-xl">
          {picture?.sources.map((source) => (
            <source
              key={source.type}
              type={source.type}
              srcSet={source.srcSet}
              {...(source.sizes ? { sizes: source.sizes } : {})}
            />
          ))}
          <Image
            src={src}
            alt={media.altText}
            fill
            sizes={galleryImageSizes}
            preload={priority && !picture}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            style={visualStyle}
            className={stageImageClass}
            unoptimized
          />
        </picture>
      </div>
    );
  }

  if (media.mediaType === "VIDEO") {
    const poster = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
    const videoStyle = buildFramedVisualStyle(framing, 1);
    return (
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden bg-brand-surface ${
          inLightbox ? "aspect-[4/3] rounded-xl" : "h-full"
        }`}
      >
        <video
          controls
          playsInline
          preload="metadata"
          {...(poster ? { poster } : {})}
          style={videoStyle}
          className={`h-full w-full ${isCover ? "object-cover" : "object-contain"}`}
          aria-label={media.altText}
        >
          <source src={src} />
          Tu navegador no puede reproducir este video.
        </video>
      </div>
    );
  }

  if (media.mediaType === "SPIN_360") {
    const frames = resolveSpin360Frames(media, origin, width, height);
    const spinNode = (
      <Spin360
        frames={frames}
        alt={media.altText}
        embedded
        displayFit={framing.displayFit}
        displayScale={framing.displayScale}
        focalX={framing.focalX}
        focalY={framing.focalY}
      />
    );
    return inLightbox ? (
      <div className="mnt-store-stage relative aspect-[4/3] w-full overflow-hidden rounded-xl">
        {spinNode}
      </div>
    ) : (
      spinNode
    );
  }

  if (media.mediaType === "MODEL_3D") {
    const posterSrc = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
    const usdzSrc = media.usdzKey ? resolveCatalogMediaUrl(media.usdzKey, origin) : null;
    const modelNode = (
      <Model3d
        glbSrc={src}
        {...(posterSrc ? { posterSrc, posterWidth: width, posterHeight: height } : {})}
        {...(usdzSrc ? { usdzSrc } : {})}
        alt={media.altText}
        autoLoad
        embedded
        displayScale={framing.displayScale}
        focalX={framing.focalX}
        focalY={framing.focalY}
      />
    );
    return inLightbox ? (
      <div className="mnt-store-stage relative aspect-[4/3] w-full overflow-hidden rounded-xl">
        {modelNode}
      </div>
    ) : (
      modelNode
    );
  }

  const poster = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
  const posterStyle = buildFramedVisualStyle(framing, 1);
  return poster ? (
    <div
      className={`relative w-full overflow-hidden ${
        inLightbox ? "aspect-[4/3] rounded-xl" : "h-full"
      } ${isCover ? "" : "p-6 sm:p-10"}`}
    >
      <Image
        src={poster}
        alt={media.altText}
        fill
        sizes={galleryImageSizes}
        style={posterStyle}
        className={isCover ? "object-cover" : "object-contain"}
        unoptimized
      />
    </div>
  ) : (
    <div className="flex h-full w-full items-center justify-center p-6">
      <p className="text-sm text-muted-foreground">
        Vista volumétrica no disponible en este navegador.
      </p>
    </div>
  );
}

export function ProductMediaGallery({
  media,
  origin,
  productName,
  selectedVariantId = null,
  priorityFirstImage = true,
  topRightAction,
}: {
  media: readonly CatalogMedia[];
  origin: string | null;
  productName: string;
  selectedVariantId?: string | null;
  priorityFirstImage?: boolean;
  topRightAction?: ReactNode;
}) {
  const visibleMedia = selectedVariantId
    ? media.filter((item) => item.variantId === null || item.variantId === selectedVariantId)
    : media;
  const imageItems = visibleMedia.filter((item) => item.mediaType === "IMAGE");
  const interactiveItems = visibleMedia.filter((item) => item.mediaType !== "IMAGE");
  const galleryItems = [...imageItems, ...interactiveItems];

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [syncedVariantId, setSyncedVariantId] = useState<string | null>(selectedVariantId);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [arQrOpen, setArQrOpen] = useState(false);
  const galleryTrackRef = useRef<HTMLDivElement | null>(null);
  const arQrTriggerRef = useRef<HTMLButtonElement | null>(null);
  const initialQueryAppliedRef = useRef(false);

  if (syncedVariantId !== selectedVariantId) {
    setSyncedVariantId(selectedVariantId);
    const variantImageIndex = selectedVariantId
      ? imageItems.findIndex((item) => item.variantId === selectedVariantId)
      : -1;
    const variantAnyIndex = selectedVariantId
      ? galleryItems.findIndex((item) => item.variantId === selectedVariantId)
      : -1;
    setSelectedIndex(
      variantImageIndex >= 0 ? variantImageIndex : variantAnyIndex >= 0 ? variantAnyIndex : 0,
    );
    setZoomIndex(0);
    setZoomOrigin("50% 50%");
  }

  const safeIndex =
    galleryItems.length > 0 ? Math.max(0, Math.min(selectedIndex, galleryItems.length - 1)) : 0;
  const activeItem = galleryItems[safeIndex];
  const isActiveImage = activeItem?.mediaType === "IMAGE";
  const isActiveVideo = activeItem?.mediaType === "VIDEO";
  const isActiveModel3d = activeItem?.mediaType === "MODEL_3D";
  const model3dIndex = galleryItems.findIndex((item) => item.mediaType === "MODEL_3D");
  const safeImageIndex = isActiveImage
    ? Math.max(0, Math.min(safeIndex, imageItems.length - 1))
    : 0;
  const activeImageId = isActiveImage ? activeItem.id : undefined;
  const firstImageId = imageItems[0]?.id;
  const zoomLevel = ZOOM_LEVELS[zoomIndex] ?? 1;
  const isZoomed = zoomIndex > 0;
  const canZoomIn = zoomIndex < ZOOM_LEVELS.length - 1;
  const canZoomOut = zoomIndex > 0;

  useEffect(() => {
    if (initialQueryAppliedRef.current || model3dIndex < 0 || typeof window === "undefined") return;
    initialQueryAppliedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("vista") === "3d") {
      queueMicrotask(() => setSelectedIndex(model3dIndex));
    }
  }, [model3dIndex]);

  useEffect(() => {
    const track = galleryTrackRef.current;
    if (!track || !activeImageId) return;
    const targetLeft = safeImageIndex * track.clientWidth;
    if (Math.abs(track.scrollLeft - targetLeft) > 1) {
      track.scrollTo({ left: targetLeft, behavior: "auto" });
    }
  }, [activeImageId, safeImageIndex]);

  function resetZoom() {
    setZoomIndex(0);
    setZoomOrigin("50% 50%");
  }

  function zoomIn() {
    setZoomIndex((prev) => Math.min(ZOOM_LEVELS.length - 1, prev + 1));
  }

  function zoomOut() {
    setZoomIndex((prev) => {
      const next = Math.max(0, prev - 1);
      if (next === 0) setZoomOrigin("50% 50%");
      return next;
    });
  }

  function toggleQuickZoom() {
    if (isZoomed) {
      resetZoom();
    } else {
      setZoomIndex(1);
    }
  }

  function selectItem(index: number) {
    resetZoom();
    setSelectedIndex(index);
  }

  function openLightboxAt(index: number) {
    setLightboxIndex(Math.max(0, Math.min(index, galleryItems.length - 1)));
  }

  return (
    <section aria-label={`Galería de ${productName}`} className="w-full min-w-0 space-y-3">
      {galleryItems.length === 0 ? (
        <div className="relative flex aspect-[4/3] items-center justify-center rounded-[24px] border border-border bg-secondary p-8 text-center text-muted-foreground">
          {topRightAction ? (
            <div className="absolute top-3.5 right-3.5 z-10">{topRightAction}</div>
          ) : null}
          Aún no hay imágenes publicadas para este producto.
        </div>
      ) : !origin ? (
        <div className="relative flex aspect-[4/3] items-center justify-center rounded-[24px] border border-border bg-card p-5 text-sm text-muted-foreground">
          {topRightAction ? (
            <div className="absolute top-3.5 right-3.5 z-10">{topRightAction}</div>
          ) : null}
          <p role="status">Las imágenes de este producto no están disponibles en este momento.</p>
        </div>
      ) : activeItem ? (
        <>
          <div className="space-y-2.5 lg:flex lg:items-start lg:gap-4 lg:space-y-0">
            <div
              data-testid="pdp-media-stage"
              className="group/stage mnt-store-stage relative aspect-[4/3] w-full min-w-0 overflow-hidden rounded-[24px] border border-border/80 shadow-xs lg:order-2 lg:flex-1 short-landscape:mx-auto short-landscape:h-[70svh] short-landscape:max-h-[70svh] short-landscape:w-[93.333333svh] short-landscape:max-w-full"
              onMouseMove={(event) => {
                if (!isZoomed || !isActiveImage) return;
                const rect = event.currentTarget.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const x = Math.max(
                  0,
                  Math.min(100, Math.round(((event.clientX - rect.left) / rect.width) * 100)),
                );
                const y = Math.max(
                  0,
                  Math.min(100, Math.round(((event.clientY - rect.top) / rect.height) * 100)),
                );
                setZoomOrigin(`${x}% ${y}%`);
              }}
            >
              {isActiveImage && imageItems.length > 1 ? (
                <span
                  data-testid="pdp-gallery-position"
                  aria-live="polite"
                  aria-atomic="true"
                  className="mnt-store-glass-bar absolute top-3.5 left-3.5 z-20 rounded-full border border-border/90 px-2.5 py-1 font-mono text-xs font-semibold text-foreground tabular-nums sm:hidden short-landscape:inline-flex"
                >
                  {safeImageIndex + 1}/{imageItems.length}
                </span>
              ) : null}

              {!isActiveImage ? (
                <span
                  data-testid="pdp-active-media-badge"
                  className="mnt-store-glass-bar absolute top-3.5 left-3.5 z-20 inline-flex items-center gap-1.5 rounded-full border border-border/90 px-3 py-1 text-xs font-semibold text-foreground"
                >
                  <InteractiveIcon
                    mediaType={activeItem.mediaType}
                    className="size-3.5 text-primary"
                  />
                  <span>{interactiveLabel(activeItem.mediaType)}</span>
                </span>
              ) : null}

              <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-2">
                {isActiveVideo ? (
                  <button
                    type="button"
                    onClick={() => openLightboxAt(safeIndex)}
                    aria-label="Abrir galería en pantalla completa"
                    data-testid="pdp-open-lightbox"
                    className="mnt-store-glass-bar inline-flex size-11 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-10"
                  >
                    <Maximize2 className="size-4" aria-hidden="true" />
                  </button>
                ) : null}
                {topRightAction ?? null}
              </div>

              {!isActiveVideo ? (
                <div className="absolute right-3.5 bottom-3.5 z-20 flex items-center gap-2">
                  {isActiveImage ? (
                    <div
                      role="group"
                      aria-label="Controles de zoom"
                      className="mnt-store-glass-bar inline-flex items-center rounded-full border border-border/90 p-0.5"
                    >
                      <button
                        type="button"
                        onClick={zoomOut}
                        disabled={!canZoomOut}
                        aria-label="Alejar imagen"
                        data-testid="pdp-zoom-out"
                        className="inline-flex size-11 items-center justify-center rounded-full text-foreground outline-hidden transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 lg:size-9"
                      >
                        <ZoomOut className="size-4" aria-hidden="true" />
                      </button>
                      {isZoomed ? (
                        <button
                          type="button"
                          onClick={resetZoom}
                          aria-label={`Restablecer zoom (${Math.round(zoomLevel * 100)}%)`}
                          data-testid="pdp-zoom-level"
                          className="px-1.5 font-mono text-[11px] font-semibold text-foreground tabular-nums outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {Math.round(zoomLevel * 100)}%
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={zoomIn}
                        disabled={!canZoomIn}
                        aria-label="Acercar imagen"
                        data-testid="pdp-zoom-in"
                        className="inline-flex size-11 items-center justify-center rounded-full text-foreground outline-hidden transition-colors hover:bg-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 lg:size-9"
                      >
                        <ZoomIn className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                  {isActiveModel3d ? (
                    <button
                      ref={arQrTriggerRef}
                      type="button"
                      onClick={() => setArQrOpen(true)}
                      aria-haspopup="dialog"
                      data-testid="pdp-ar-qr-trigger"
                      className="mnt-store-glass-bar hidden min-h-10 items-center gap-1.5 rounded-full border border-border/90 px-3 text-xs font-medium text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
                    >
                      <QrCode className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Ver en AR</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openLightboxAt(safeIndex)}
                    aria-label="Abrir galería en pantalla completa"
                    data-testid="pdp-open-lightbox"
                    className="mnt-store-glass-bar inline-flex size-11 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-10"
                  >
                    <Maximize2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {isActiveImage && galleryItems.length > 1 && !isZoomed ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      selectItem((safeIndex - 1 + galleryItems.length) % galleryItems.length)
                    }
                    aria-label="Vista anterior"
                    data-testid="pdp-gallery-prev"
                    className="mnt-store-glass-bar absolute top-1/2 left-3 z-20 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground opacity-0 outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring hover-fine:inline-flex hover-fine:group-focus-within/stage:opacity-100 hover-fine:group-hover/stage:opacity-100"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectItem((safeIndex + 1) % galleryItems.length)}
                    aria-label="Siguiente vista"
                    data-testid="pdp-gallery-next"
                    className="mnt-store-glass-bar absolute top-1/2 right-3 z-20 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground opacity-0 outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring hover-fine:inline-flex hover-fine:group-focus-within/stage:opacity-100 hover-fine:group-hover/stage:opacity-100"
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </>
              ) : null}

              {isActiveImage ? (
                <div
                  ref={galleryTrackRef}
                  data-testid="pdp-gallery-track"
                  role="group"
                  aria-label="Vistas del producto"
                  tabIndex={0}
                  className="mnt-scrollbar-none flex h-full w-full max-w-full min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  onScroll={(event) => {
                    const width = event.currentTarget.clientWidth;
                    if (width <= 0) return;
                    const nextIndex = Math.max(
                      0,
                      Math.min(
                        imageItems.length - 1,
                        Math.round(event.currentTarget.scrollLeft / width),
                      ),
                    );
                    if (nextIndex !== safeImageIndex) selectItem(nextIndex);
                  }}
                >
                  {imageItems.map((item, index) => (
                    <div
                      key={`${selectedVariantId ?? "all"}-${item.id}`}
                      role="group"
                      aria-label={`Imagen ${index + 1} de ${imageItems.length}`}
                      className="h-full w-full shrink-0 snap-center"
                    >
                      <MediaItem
                        media={item}
                        origin={origin}
                        priority={priorityFirstImage && item.id === firstImageId}
                        zoomLevel={index === safeImageIndex ? zoomLevel : 1}
                        zoomOrigin={zoomOrigin}
                        onToggleZoom={toggleQuickZoom}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={`${selectedVariantId ?? "all"}-${activeItem.id}`}
                  data-testid="pdp-active-interactive-media"
                  data-media-type={activeItem.mediaType}
                  className="h-full w-full"
                >
                  <MediaItem media={activeItem} origin={origin} priority={false} />
                </div>
              )}
            </div>

            {isActiveImage && imageItems.length > 1 ? (
              <div
                data-testid="pdp-gallery-dots"
                className="flex items-center justify-center gap-0.5 sm:hidden short-landscape:hidden"
              >
                {imageItems.map((item, index) => {
                  const isSelected = index === safeImageIndex;
                  return (
                    <button
                      key={`dot-${item.id}`}
                      type="button"
                      onClick={() => selectItem(index)}
                      aria-current={isSelected ? "true" : undefined}
                      aria-label={`Ver imagen ${index + 1} de ${imageItems.length}`}
                      className="inline-flex size-11 items-center justify-center rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        aria-hidden="true"
                        className={`block h-2 rounded-full transition-all duration-150 motion-reduce:transition-none ${
                          isSelected ? "w-5 bg-primary" : "w-2 bg-border"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}

            {interactiveItems.length > 0 && galleryItems.length > 1 ? (
              <div
                data-testid="pdp-media-mode-rail"
                className="mnt-scrollbar-none flex items-center gap-2 overflow-x-auto pb-1 sm:hidden"
              >
                {imageItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => selectItem(0)}
                    aria-current={isActiveImage ? "true" : undefined}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                      isActiveImage
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:border-primary/60"
                    }`}
                  >
                    <ImageIcon className="size-3.5" aria-hidden="true" />
                    <span>{imageItems.length > 1 ? `Fotos (${imageItems.length})` : "Foto"}</span>
                  </button>
                ) : null}
                {interactiveItems.map((item, idx) => {
                  const itemIndex = imageItems.length + idx;
                  const isSelected = itemIndex === safeIndex;
                  return (
                    <button
                      key={`mobile-mode-${item.id}`}
                      type="button"
                      onClick={() => selectItem(itemIndex)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:border-primary/60"
                      }`}
                    >
                      <InteractiveIcon
                        mediaType={item.mediaType}
                        className={`size-3.5 shrink-0 ${isSelected ? "text-primary-foreground" : "text-primary"}`}
                      />
                      <span>{interactiveLabel(item.mediaType)}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {galleryItems.length > 1 ? (
              <div
                data-testid="pdp-thumbnail-rail"
                className="mnt-scrollbar-none hidden flex-wrap items-center gap-2.5 sm:flex lg:order-1 lg:max-h-[70svh] lg:w-20 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:overflow-y-auto short-landscape:hidden"
              >
                {imageItems.map((item, index) => {
                  const thumbSrc = resolveCatalogMediaUrl(item.storageKey, origin);
                  const thumbPicture = resolveResponsiveImageSources(item, origin, "64px");
                  const isSelected = index === safeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectItem(index)}
                      aria-current={isSelected ? "true" : undefined}
                      aria-label={`Ver imagen ${index + 1} de ${imageItems.length}`}
                      className={`mnt-store-stage relative size-16 shrink-0 overflow-hidden rounded-2xl border p-1 outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelected
                          ? "border-primary ring-2 ring-primary/30"
                          : "border-border/80 hover:border-primary/60"
                      }`}
                    >
                      {thumbSrc ? (
                        <picture className="relative block h-full w-full">
                          {thumbPicture?.sources.map((source) => (
                            <source
                              key={source.type}
                              type={source.type}
                              srcSet={source.srcSet}
                              {...(source.sizes ? { sizes: source.sizes } : {})}
                            />
                          ))}
                          <Image
                            src={thumbSrc}
                            alt=""
                            fill
                            sizes="64px"
                            className="object-contain p-1"
                            unoptimized
                          />
                        </picture>
                      ) : (
                        <span className="text-xs text-muted-foreground">{index + 1}</span>
                      )}
                    </button>
                  );
                })}

                {interactiveItems.map((item, idx) => {
                  const itemIndex = imageItems.length + idx;
                  const isSelected = itemIndex === safeIndex;
                  const label = interactiveLabel(item.mediaType);
                  const posterSrc =
                    item.mediaType === "VIDEO" && item.posterKey
                      ? resolveCatalogMediaUrl(item.posterKey, origin)
                      : null;
                  return (
                    <button
                      key={`thumb-${item.id}`}
                      type="button"
                      onClick={() => selectItem(itemIndex)}
                      aria-current={isSelected ? "true" : undefined}
                      aria-label={`Ver ${label.toLowerCase()}: ${item.altText || productName}`}
                      data-testid={`pdp-media-thumb-${item.mediaType.toLowerCase()}`}
                      className={`relative inline-flex h-16 shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-2xl border px-3 text-xs font-semibold outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring lg:w-full lg:flex-col lg:gap-1 lg:px-1.5 lg:text-center ${
                        isSelected
                          ? "border-primary bg-primary/10 text-primary ring-2 ring-primary/30"
                          : "border-border bg-studio-canvas text-foreground hover:border-primary/60 hover:bg-card"
                      }`}
                    >
                      {posterSrc ? (
                        <>
                          <Image
                            src={posterSrc}
                            alt=""
                            fill
                            sizes="64px"
                            className="object-cover opacity-55"
                            unoptimized
                          />
                          <span className="relative z-10 inline-flex size-7 items-center justify-center rounded-full bg-brand-surface/85 text-brand-surface-foreground shadow-xs">
                            <Play className="size-3.5 fill-current" aria-hidden="true" />
                          </span>
                        </>
                      ) : (
                        <>
                          <InteractiveIcon mediaType={item.mediaType} />
                          <span className="leading-tight">{label}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {arQrOpen ? (
            <ArQrDialog
              productName={productName}
              onClose={() => {
                setArQrOpen(false);
                arQrTriggerRef.current?.focus();
              }}
            />
          ) : null}

          {lightboxIndex !== null ? (
            <ProductLightbox
              items={galleryItems}
              activeIndex={lightboxIndex}
              productName={productName}
              onChangeIndex={setLightboxIndex}
              onClose={() => setLightboxIndex(null)}
              renderMedia={(item, { zoomLevel: lightboxZoomLevel, onToggleZoom }) => (
                <MediaItem
                  media={item}
                  origin={origin}
                  priority
                  zoomLevel={lightboxZoomLevel}
                  inLightbox
                  onToggleZoom={onToggleZoom}
                />
              )}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
