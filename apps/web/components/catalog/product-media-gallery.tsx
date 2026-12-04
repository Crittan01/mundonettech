"use client";

import type { CatalogMedia } from "@mundonettech/db";
import { buildSpinFrames, type SpinFrame } from "@mundonettech/media/viewers";
import { Box, ChevronLeft, ChevronRight, Maximize2, Rotate3d, ZoomIn, ZoomOut } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState } from "react";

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
        className="relative block aspect-[4/3] w-full overflow-hidden rounded-xl"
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
        preload="none"
        {...(poster ? { poster } : {})}
        className="w-full rounded-xl"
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
}: {
  media: readonly CatalogMedia[];
  origin: string | null;
  productName: string;
  selectedVariantId?: string | null;
  priorityFirstImage?: boolean;
}) {
  const visibleMedia = selectedVariantId
    ? media.filter((item) => item.variantId === null || item.variantId === selectedVariantId)
    : media;
  const imageItems = visibleMedia.filter((item) => item.mediaType === "IMAGE");
  const interactiveItems = visibleMedia.filter((item) => item.mediaType !== "IMAGE");
  const lightboxItems = [...imageItems, ...interactiveItems];

  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [syncedVariantId, setSyncedVariantId] = useState<string | null>(selectedVariantId);
  const [zoomed, setZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (syncedVariantId !== selectedVariantId) {
    setSyncedVariantId(selectedVariantId);
    const variantImageIndex = selectedVariantId
      ? imageItems.findIndex((item) => item.variantId === selectedVariantId)
      : -1;
    setSelectedImageIndex(variantImageIndex >= 0 ? variantImageIndex : 0);
    setZoomed(false);
    setZoomOrigin("50% 50%");
  }

  const safeImageIndex =
    imageItems.length > 0 ? Math.max(0, Math.min(selectedImageIndex, imageItems.length - 1)) : 0;
  const activeImage = imageItems[safeImageIndex];
  const firstImageId = imageItems[0]?.id;

  function openLightboxForMediaId(mediaId: string) {
    const idx = lightboxItems.findIndex((item) => item.id === mediaId);
    setLightboxIndex(idx >= 0 ? idx : 0);
  }

  return (
    <section aria-label={`Galería de ${productName}`} className="space-y-4">
      {visibleMedia.length === 0 ? (
        <div className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-border bg-secondary p-8 text-center text-muted-foreground">
          Aún no hay imágenes publicadas para este producto.
        </div>
      ) : !origin ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground"
        >
          Las imágenes de este producto no están disponibles en este momento.
        </p>
      ) : (
        <>
          {activeImage ? (
            <div className="space-y-3.5">
              <div
                className="mnt-store-stage relative overflow-hidden rounded-[26px] border border-border/80 p-5 shadow-xs sm:p-6"
                onMouseMove={(event) => {
                  if (!zoomed) return;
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
                <div className="absolute top-3.5 right-3.5 z-10 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setZoomed((prev) => !prev)}
                    aria-pressed={zoomed}
                    aria-label={zoomed ? "Desactivar zoom" : "Activar zoom en imagen"}
                    data-testid="pdp-zoom-toggle"
                    className="mnt-store-glass-bar inline-flex size-10 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {zoomed ? (
                      <ZoomOut className="size-4" aria-hidden="true" />
                    ) : (
                      <ZoomIn className="size-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openLightboxForMediaId(activeImage.id)}
                    aria-label="Abrir galería en pantalla completa"
                    data-testid="pdp-open-lightbox"
                    className="mnt-store-glass-bar inline-flex size-10 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Maximize2 className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {imageItems.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomed(false);
                        setSelectedImageIndex(
                          (safeImageIndex - 1 + imageItems.length) % imageItems.length,
                        );
                      }}
                      aria-label="Imagen anterior"
                      className="mnt-store-glass-bar absolute top-1/2 left-3.5 z-10 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomed(false);
                        setSelectedImageIndex((safeImageIndex + 1) % imageItems.length);
                      }}
                      aria-label="Siguiente imagen"
                      className="mnt-store-glass-bar absolute top-1/2 right-3.5 z-10 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-border/90 text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </>
                ) : null}

                <MediaItem
                  key={`${selectedVariantId ?? "all"}-${activeImage.id}`}
                  media={activeImage}
                  origin={origin}
                  priority={priorityFirstImage && activeImage.id === firstImageId}
                  zoomed={zoomed}
                  zoomOrigin={zoomOrigin}
                  onToggleZoom={() => setZoomed((prev) => !prev)}
                />
              </div>

              {imageItems.length > 1 || interactiveItems.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  {imageItems.map((item, index) => {
                    const thumbSrc = resolveCatalogMediaUrl(item.storageKey, origin);
                    const thumbPicture = resolveResponsiveImageSources(item, origin, "64px");
                    const isSelected = index === safeImageIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setZoomed(false);
                          setSelectedImageIndex(index);
                        }}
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

                  {interactiveItems.map((item) => (
                    <button
                      key={`jump-${item.id}`}
                      type="button"
                      onClick={() => openLightboxForMediaId(item.id)}
                      className="inline-flex h-16 items-center gap-1.5 rounded-2xl border border-border bg-studio-canvas px-3.5 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary/60 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {item.mediaType === "SPIN_360" ? (
                        <Rotate3d className="size-4 text-primary" aria-hidden="true" />
                      ) : (
                        <Box className="size-4 text-primary" aria-hidden="true" />
                      )}
                      <span>
                        {item.mediaType === "SPIN_360"
                          ? "Vista 360°"
                          : item.mediaType === "MODEL_3D"
                            ? "Vista 3D / AR"
                            : item.mediaType === "VIDEO"
                              ? "Video"
                              : "Vista volumétrica"}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {interactiveItems.map((item) => (
            <div
              key={`${selectedVariantId ?? "all"}-${item.id}`}
              className="mnt-store-surface overflow-hidden rounded-[24px] border border-border/80 p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-foreground">
                  {item.mediaType === "SPIN_360"
                    ? "Recorrido interactivo 360°"
                    : item.mediaType === "MODEL_3D"
                      ? "Modelo tridimensional 3D / AR"
                      : item.mediaType === "VIDEO"
                        ? "Video de producto"
                        : "Vista volumétrica"}
                </span>
                <button
                  type="button"
                  onClick={() => openLightboxForMediaId(item.id)}
                  aria-label={`Ampliar ${item.altText || productName} en pantalla completa`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-input bg-secondary/70 px-2.5 text-xs font-medium text-foreground outline-hidden hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Maximize2 className="size-3.5" aria-hidden="true" />
                  <span>Pantalla completa</span>
                </button>
              </div>
              <MediaItem media={item} origin={origin} priority={false} />
            </div>
          ))}

          {lightboxIndex !== null ? (
            <ProductLightbox
              items={lightboxItems}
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
      )}
    </section>
  );
}
