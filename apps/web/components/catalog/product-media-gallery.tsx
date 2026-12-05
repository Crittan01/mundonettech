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
  Rotate3d,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { resolveCatalogMediaUrl, resolveResponsiveImageSources } from "./media-url";

const ProductLightbox = dynamic(
  () => import("@/components/catalog/product-lightbox").then(({ default: Lightbox }) => Lightbox),
  { ssr: false },
);
const Spin360 = dynamic(() => import("@mundonettech/media/viewers").then((mod) => mod.Spin360));
const Model3d = dynamic(() => import("@mundonettech/media/viewers").then((mod) => mod.Model3d));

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
  zoomed = false,
  zoomOrigin = "50% 50%",
  inLightbox = false,
  onToggleZoom,
}: {
  readonly media: CatalogMedia;
  readonly origin: string;
  readonly priority: boolean;
  readonly zoomed?: boolean;
  readonly zoomOrigin?: string;
  readonly inLightbox?: boolean;
  readonly onToggleZoom?: () => void;
}) {
  const src = resolveCatalogMediaUrl(media.storageKey, origin);
  if (!src) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-destructive bg-card p-4 text-sm text-destructive"
      >
        No pudimos cargar este recurso multimedia.
      </p>
    );
  }
  const width = media.width ?? 960;
  const height = media.height ?? 720;
  if (media.mediaType === "IMAGE") {
    const picture = resolveResponsiveImageSources(media, origin, galleryImageSizes);
    if (inLightbox) {
      const pictureClass = zoomed
        ? "block w-[150%] max-w-none rounded-xl"
        : "block overflow-hidden rounded-xl";
      const imageClass = zoomed
        ? "h-auto w-full rounded-xl object-contain cursor-zoom-out"
        : `h-auto w-full rounded-xl object-contain transition-transform duration-200 ${
            onToggleZoom ? "cursor-zoom-in" : ""
          }`;
      return (
        <picture className={pictureClass} onClick={onToggleZoom}>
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

    const stageImageClass = `h-full w-full rounded-xl object-contain transition-transform duration-200 motion-reduce:transition-none ${
      zoomed ? "scale-150 cursor-zoom-out" : onToggleZoom ? "cursor-zoom-in" : ""
    }`;

    return (
      <picture
        className="relative block aspect-[4/3] w-full overflow-hidden rounded-xl short-landscape:mx-auto short-landscape:h-[70svh] short-landscape:max-h-[70svh] short-landscape:w-[93.333333svh] short-landscape:max-w-full"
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
          fill
          sizes={galleryImageSizes}
          preload={priority && !picture}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          style={zoomed ? { transformOrigin: zoomOrigin } : undefined}
          className={stageImageClass}
          unoptimized
        />
      </picture>
    );
  }
  if (media.mediaType === "VIDEO") {
    const poster = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
    return (
      <video
        controls
        playsInline
        preload="none"
        {...(poster ? { poster } : {})}
        className="aspect-[4/3] w-full rounded-xl bg-brand-surface object-contain"
        aria-label={media.altText}
      >
        <source src={src} />
        Tu navegador no puede reproducir este video.
      </video>
    );
  }
  if (media.mediaType === "SPIN_360") {
    const frames = resolveSpin360Frames(media, origin, width, height);
    return <Spin360 frames={frames} alt={media.altText} />;
  }
  if (media.mediaType === "MODEL_3D") {
    const posterSrc = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
    const usdzSrc = media.usdzKey ? resolveCatalogMediaUrl(media.usdzKey, origin) : null;
    return (
      <Model3d
        glbSrc={src}
        {...(posterSrc ? { posterSrc, posterWidth: width, posterHeight: height } : {})}
        {...(usdzSrc ? { usdzSrc } : {})}
        alt={media.altText}
      />
    );
  }
  const poster = media.posterKey ? resolveCatalogMediaUrl(media.posterKey, origin) : null;
  return poster ? (
    <Image
      src={poster}
      alt={media.altText}
      width={width}
      height={height}
      className="h-auto w-full rounded-xl object-contain"
      unoptimized
    />
  ) : (
    <p className="text-sm text-muted-foreground">
      Vista volumétrica no disponible en este navegador.
    </p>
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
  const [zoomed, setZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const galleryTrackRef = useRef<HTMLDivElement | null>(null);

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
    setZoomed(false);
    setZoomOrigin("50% 50%");
  }

  const safeIndex =
    galleryItems.length > 0 ? Math.max(0, Math.min(selectedIndex, galleryItems.length - 1)) : 0;
  const activeItem = galleryItems[safeIndex];
  const isActiveImage = activeItem?.mediaType === "IMAGE";
  const safeImageIndex = isActiveImage
    ? Math.max(0, Math.min(safeIndex, imageItems.length - 1))
    : 0;
  const activeImageId = isActiveImage ? activeItem.id : undefined;
  const firstImageId = imageItems[0]?.id;

  useEffect(() => {
    const track = galleryTrackRef.current;
    if (!track || !activeImageId) return;
    const targetLeft = safeImageIndex * track.clientWidth;
    if (Math.abs(track.scrollLeft - targetLeft) > 1) {
      track.scrollTo({ left: targetLeft, behavior: "auto" });
    }
  }, [activeImageId, safeImageIndex]);

  function selectItem(index: number) {
    setZoomed(false);
    setZoomOrigin("50% 50%");
    setSelectedIndex(index);
  }

  function openLightboxAt(index: number) {
    setLightboxIndex(Math.max(0, Math.min(index, galleryItems.length - 1)));
  }

  return (
    <section aria-label={`Galería de ${productName}`} className="w-full min-w-0 space-y-3">
      {galleryItems.length === 0 ? (
        <div className="relative flex aspect-[4/3] items-center justify-center rounded-2xl border border-border bg-secondary p-8 text-center text-muted-foreground">
          {topRightAction ? (
            <div className="absolute top-3.5 right-3.5 z-10">{topRightAction}</div>
          ) : null}
          Aún no hay imágenes publicadas para este producto.
        </div>
      ) : !origin ? (
        <div className="relative rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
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
              className="mnt-store-stage relative min-w-0 overflow-hidden rounded-[24px] border border-border/80 p-4 shadow-xs sm:p-6 lg:order-2 lg:flex-1 short-landscape:p-3"
              onMouseMove={(event) => {
                if (!zoomed || !isActiveImage) return;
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
                  className="mnt-store-glass-bar absolute top-3.5 left-3.5 z-10 rounded-full border border-border/90 px-2.5 py-1 font-mono text-xs font-semibold text-foreground tabular-nums sm:hidden short-landscape:inline-flex"
                >
                  {safeImageIndex + 1}/{imageItems.length}
                </span>
              ) : null}

              {!isActiveImage ? (
                <span
                  data-testid="pdp-active-media-badge"
                  className="mnt-store-glass-bar absolute top-3.5 left-3.5 z-10 inline-flex items-center gap-1.5 rounded-full border border-border/90 px-3 py-1 text-xs font-semibold text-foreground"
                >
                  <InteractiveIcon
                    mediaType={activeItem.mediaType}
                    className="size-3.5 text-primary"
                  />
                  <span>{interactiveLabel(activeItem.mediaType)}</span>
                </span>
              ) : null}

              {topRightAction ? (
                <div className="absolute top-3.5 right-3.5 z-10">{topRightAction}</div>
              ) : null}

              <div className="absolute right-3.5 bottom-3.5 z-10 flex items-center gap-2">
                {isActiveImage ? (
                  <button
                    type="button"
                    onClick={() => setZoomed((prev) => !prev)}
                    aria-pressed={zoomed}
                    aria-label={zoomed ? "Desactivar zoom" : "Activar zoom en imagen"}
                    data-testid="pdp-zoom-toggle"
                    className="mnt-store-glass-bar inline-flex size-11 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-10"
                  >
                    {zoomed ? (
                      <ZoomOut className="size-4" aria-hidden="true" />
                    ) : (
                      <ZoomIn className="size-4" aria-hidden="true" />
                    )}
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

              {isActiveImage && galleryItems.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      selectItem((safeIndex - 1 + galleryItems.length) % galleryItems.length)
                    }
                    aria-label="Vista anterior"
                    className="mnt-store-glass-bar absolute top-1/2 left-3.5 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-10"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectItem((safeIndex + 1) % galleryItems.length)}
                    aria-label="Siguiente vista"
                    className="mnt-store-glass-bar absolute top-1/2 right-3.5 z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring lg:size-10"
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
                  className="flex w-full max-w-full min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
                      className="w-full shrink-0 snap-center"
                    >
                      <MediaItem
                        media={item}
                        origin={origin}
                        priority={priorityFirstImage && item.id === firstImageId}
                        zoomed={zoomed && index === safeImageIndex}
                        zoomOrigin={zoomOrigin}
                        onToggleZoom={() => setZoomed((prev) => !prev)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={`${selectedVariantId ?? "all"}-${activeItem.id}`}
                  data-testid="pdp-active-interactive-media"
                  data-media-type={activeItem.mediaType}
                  className="flex min-h-[260px] w-full flex-col justify-center pt-9 pb-12 sm:min-h-[340px]"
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
                className="flex items-center gap-2 overflow-x-auto pb-1 sm:hidden"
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
                className="hidden flex-wrap items-center gap-2.5 sm:flex lg:order-1 lg:max-h-[70svh] lg:w-20 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:overflow-y-auto short-landscape:hidden"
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
                      className={`mnt-store-stage relative size-16 overflow-hidden rounded-2xl border p-1 outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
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
                      className={`relative inline-flex h-16 items-center justify-center gap-1.5 overflow-hidden rounded-2xl border px-3 text-xs font-semibold outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring lg:w-full lg:flex-col lg:gap-1 lg:px-1.5 lg:text-center ${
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

          {lightboxIndex !== null ? (
            <ProductLightbox
              items={galleryItems}
              activeIndex={lightboxIndex}
              productName={productName}
              onChangeIndex={setLightboxIndex}
              onClose={() => setLightboxIndex(null)}
              renderMedia={(item, { zoomed: lightboxZoomed, onToggleZoom }) => (
                <MediaItem
                  media={item}
                  origin={origin}
                  priority
                  zoomed={lightboxZoomed}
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
