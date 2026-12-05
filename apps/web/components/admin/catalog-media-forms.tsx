"use client";

import type { CatalogMedia, CatalogMediaDisplayFit } from "@mundonettech/db";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { ProductMediaGallery } from "@/components/catalog/product-media-gallery";
import { StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { archiveCatalogMediaAction, updateCatalogMediaAction } from "@/lib/actions/admin-catalog";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import {
  AdminMediaUploadError,
  adminMediaUploadMessage,
  uploadAdminMedia,
} from "@/lib/media-upload-client";
import { useHydrated } from "@/lib/use-hydrated";
import {
  extractSpinFramesFromVideo,
  extractVideoPosterFrame,
  type ExtractedSpinFrames,
} from "@/lib/video-spin-extractor";

type MediaKind = "IMAGE" | "VIDEO" | "SPIN_360" | "MODEL_3D";
type SpinInputMode = "video" | "manual";

export function CatalogMediaUploadForm({
  productId,
  variants,
}: {
  productId: string;
  variants: Array<{ id: string; sku: string }>;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const submitting = useRef(false);
  const extractAbortRef = useRef<AbortController | null>(null);
  const previewDragRef = useRef<{ startX: number; startFrame: number } | null>(null);

  const [mediaType, setMediaType] = useState<MediaKind>("IMAGE");
  const [spinMode, setSpinMode] = useState<SpinInputMode>("manual");
  const [spinFrameCount, setSpinFrameCount] = useState<number>(24);
  const [spinSourceVideo, setSpinSourceVideo] = useState<File | null>(null);
  const [extracting, setExtracting] = useState<{ done: number; total: number } | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractedSpin, setExtractedSpin] = useState<ExtractedSpinFrames | null>(null);
  const [previewFrameIndex, setPreviewFrameIndex] = useState(0);

  const [status, setStatus] = useState<{
    phase: "idle" | "uploading" | "success" | "error";
    message: string;
    code: string;
    progress: number | null;
  }>({ phase: "idle", message: "", code: "", progress: null });
  const id = `catalog-media-${productId}`;
  const pending = status.phase === "uploading";
  const busy = pending || extracting !== null;

  function clearExtractedSpin() {
    extractAbortRef.current?.abort();
    extractAbortRef.current = null;
    setExtractedSpin((current) => {
      if (current) {
        for (const url of current.previewUrls) URL.revokeObjectURL(url);
      }
      return null;
    });
    setPreviewFrameIndex(0);
    setExtractError(null);
    setExtracting(null);
  }

  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const urls = extractedSpin?.previewUrls;
    return () => {
      if (!urls) return;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [extractedSpin]);

  async function handleExtractSpinFromVideo() {
    if (!spinSourceVideo || busy) return;
    clearExtractedSpin();
    const controller = new AbortController();
    extractAbortRef.current = controller;
    setExtracting({ done: 0, total: spinFrameCount });
    setExtractError(null);
    try {
      const result = await extractSpinFramesFromVideo(spinSourceVideo, {
        frameCount: spinFrameCount,
        onProgress: (done, total) => setExtracting({ done, total }),
        signal: controller.signal,
      });
      setExtractedSpin(result);
      setPreviewFrameIndex(0);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setExtractError(
        error instanceof Error
          ? error.message
          : "No pudimos extraer los fotogramas del video. Verifica que sea un MP4 o WebM válido.",
      );
    } finally {
      setExtracting(null);
      if (extractAbortRef.current === controller) extractAbortRef.current = null;
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || extracting !== null) return;
    submitting.current = true;
    const form = event.currentTarget;

    try {
      const formData = new FormData(form);

      if (mediaType === "SPIN_360" && spinMode === "video") {
        if (!extractedSpin || extractedSpin.frames.length < 2) {
          setStatus({
            phase: "error",
            message:
              "Primero extrae los fotogramas del video giratorio para previsualizar el recorrido 360° antes de publicar.",
            code: "invalid_upload",
            progress: null,
          });
          return;
        }
        formData.delete("frames");
        for (const frame of extractedSpin.frames) {
          formData.append("frames", frame);
        }
      }

      if (mediaType === "VIDEO") {
        const videoEntry = formData.get("file");
        const posterEntry = formData.get("poster");
        const hasManualPoster = posterEntry instanceof File && posterEntry.size > 0;
        if (!hasManualPoster) {
          formData.delete("poster");
          if (videoEntry instanceof File && videoEntry.size > 0) {
            const autoPoster = await extractVideoPosterFrame(videoEntry);
            if (autoPoster) formData.set("poster", autoPoster);
          }
        }
      }

      setStatus({ phase: "uploading", message: "", code: "", progress: 0 });
      const result = await uploadAdminMedia({
        url: "/api/admin/catalog-media/upload",
        formData,
        onProgress: (progress) =>
          setStatus((current) =>
            current.phase === "uploading" ? { ...current, progress } : current,
          ),
      });
      form.reset();
      clearExtractedSpin();
      setSpinSourceVideo(null);
      setMediaType("IMAGE");
      setStatus({
        phase: "success",
        message: result.reused
          ? "El mismo contenido ya estaba asociado; se reutilizó sin duplicar el registro."
          : "Medio validado, almacenado en R2 y publicado en la ficha del producto.",
        code: "",
        progress: 100,
      });
      router.refresh();
    } catch (error) {
      const code = error instanceof AdminMediaUploadError ? error.code : "upload_failed";
      setStatus({
        phase: "error",
        message: adminMediaUploadMessage(code),
        code,
        progress: null,
      });
    } finally {
      submitting.current = false;
    }
  }

  const activePreviewUrl = extractedSpin?.previewUrls[previewFrameIndex] ?? null;

  return (
    <form
      method="post"
      onSubmit={submit}
      aria-label="Añadir medio del producto"
      aria-busy={busy}
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
      <input type="hidden" name="productId" value={productId} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${id}-type`}>Tipo de medio</Label>
          <Select
            id={`${id}-type`}
            name="mediaType"
            value={mediaType}
            onChange={(event) => {
              const next = event.target.value as MediaKind;
              setMediaType(next);
              clearExtractedSpin();
              setSpinSourceVideo(null);
              setStatus({ phase: "idle", message: "", code: "", progress: null });
            }}
            disabled={!hydrated || busy}
          >
            <option value="IMAGE">Imagen con derivados AVIF/WebP</option>
            <option value="VIDEO">Video de producto (MP4 / WebM)</option>
            <option value="SPIN_360">Vista 360° (desde video o fotogramas)</option>
            <option value="MODEL_3D">Modelo 3D / AR (GLB / USDZ)</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-variant`}>Asociación</Label>
          <Select id={`${id}-variant`} name="variantId" defaultValue="" disabled={busy}>
            <option value="">Producto y todas sus variantes</option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                Variante {variant.sku}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-alt`}>Texto alternativo</Label>
        <Input
          id={`${id}-alt`}
          name="altText"
          defaultValue=""
          required
          maxLength={250}
          disabled={busy}
          aria-describedby={`${id}-alt-help`}
        />
        <p id={`${id}-alt-help`} className="text-sm text-muted-foreground">
          Describe el contenido visual para quienes usan lectores de pantalla.
        </p>
      </div>
      {mediaType === "IMAGE" ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-image`}>Imagen JPEG, PNG, WebP, HEIC o AVIF</Label>
          <Input
            id={`${id}-image`}
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
            required
            disabled={busy}
            aria-describedby={`${id}-image-help`}
          />
          <p id={`${id}-image-help`} className="text-sm text-muted-foreground">
            Máximo 20 MiB. Se eliminan los metadatos y se generan derivados AVIF/WebP.
          </p>
        </div>
      ) : null}
      {mediaType === "VIDEO" ? (
        <div className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4">
          <p className="text-xs leading-5 text-muted-foreground">
            <strong className="font-semibold text-foreground">Guía rápida de video:</strong> graba o
            sube un clip corto de 10–30 s en horizontal (4:3 o 16:9) mostrando uso real, puertos y
            acabados. Solo aparecerá el botón «Video» en la ficha del cliente si publicas este
            archivo.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${id}-video`}>Video MP4 o WebM</Label>
              <Input
                id={`${id}-video`}
                name="file"
                type="file"
                accept="video/mp4,video/webm,.mp4,.webm"
                required
                disabled={busy}
                aria-describedby={`${id}-video-help`}
              />
              <p id={`${id}-video-help`} className="text-sm text-muted-foreground">
                Máximo 50 MiB. Se valida por firma binaria real (MP4/WebM) y se aloja en R2.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-poster`}>Imagen de portada / póster (opcional)</Label>
              <Input
                id={`${id}-poster`}
                name="poster"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                disabled={busy}
                aria-describedby={`${id}-poster-help`}
              />
              <p id={`${id}-poster-help`} className="text-sm text-muted-foreground">
                Máximo 10 MiB. Si la dejas vacía, capturamos automáticamente un cuadro inicial del
                video.
              </p>
            </div>
          </div>
        </div>
      ) : null}
      {mediaType === "SPIN_360" ? (
        <div className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Origen 360°">
            <Button
              type="button"
              size="sm"
              variant={spinMode === "manual" ? "default" : "outline"}
              aria-pressed={spinMode === "manual"}
              disabled={busy}
              onClick={() => {
                setSpinMode("manual");
                clearExtractedSpin();
              }}
            >
              Secuencia de fotos (recomendado)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={spinMode === "video" ? "default" : "outline"}
              aria-pressed={spinMode === "video"}
              disabled={busy}
              onClick={() => {
                setSpinMode("video");
                setExtractError(null);
              }}
            >
              Generar desde video giratorio
            </Button>
          </div>

          {spinMode === "video" ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
                <p className="font-semibold text-foreground">
                  Cómo lograr un 360° nítido desde video:
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  <li>
                    Usa trípode fijo, luz uniforme y base giratoria a velocidad constante (evita
                    grabar a pulso para prevenir desenfoque o saltos).
                  </li>
                  <li>
                    Graba 1 vuelta completa en 6–10 s sobre fondo limpio; extrae 12, 24 o 36 cuadros
                    y revisa la vista previa giratoria antes de publicar.
                  </li>
                </ul>
              </div>
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
                <div className="space-y-2">
                  <Label htmlFor={`${id}-spin-video`}>Video corto girando el producto</Label>
                  <Input
                    id={`${id}-spin-video`}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    disabled={busy}
                    onChange={(event) => {
                      clearExtractedSpin();
                      setSpinSourceVideo(event.target.files?.[0] ?? null);
                    }}
                    aria-describedby={`${id}-spin-video-help`}
                  />
                  <p id={`${id}-spin-video-help`} className="text-xs text-muted-foreground">
                    Graba 6–10 s dando una vuelta completa. Tu navegador extrae los cuadros sin
                    costos externos y los envía al pipeline AVIF/WebP en R2.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${id}-spin-count`}>Cantidad de cuadros</Label>
                  <Select
                    id={`${id}-spin-count`}
                    value={String(spinFrameCount)}
                    onChange={(event) => {
                      clearExtractedSpin();
                      setSpinFrameCount(Number(event.target.value));
                    }}
                    disabled={busy}
                  >
                    <option value="12">12 cuadros (ligero)</option>
                    <option value="24">24 cuadros (recomendado)</option>
                    <option value="36">36 cuadros (ultra fluido)</option>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!hydrated || busy || !spinSourceVideo}
                  onClick={() => void handleExtractSpinFromVideo()}
                  data-testid="admin-spin-extract-button"
                >
                  {extracting
                    ? `Extrayendo cuadro ${extracting.done} de ${extracting.total}…`
                    : "Extraer fotogramas del video"}
                </Button>
                {extractedSpin ? (
                  <p role="status" className="text-xs font-medium text-success">
                    {extractedSpin.frames.length} cuadros listos ({extractedSpin.width}×
                    {extractedSpin.height}px · {extractedSpin.durationSec.toFixed(1)} s). Gira la
                    vista previa para verificar antes de publicar.
                  </p>
                ) : null}
              </div>

              {extractError ? (
                <p role="alert" className="text-sm text-destructive">
                  {extractError}
                </p>
              ) : null}

              {extractedSpin && activePreviewUrl ? (
                <div
                  data-testid="admin-spin-preview"
                  className="space-y-3 rounded-xl border border-border bg-card p-4"
                >
                  <div
                    className="relative mx-auto aspect-[4/3] w-full max-w-md cursor-grab overflow-hidden rounded-lg bg-studio-canvas select-none active:cursor-grabbing"
                    onPointerDown={(event) => {
                      previewDragRef.current = {
                        startX: event.clientX,
                        startFrame: previewFrameIndex,
                      };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (!previewDragRef.current) return;
                      const delta = Math.round(
                        (event.clientX - previewDragRef.current.startX) / 14,
                      );
                      const total = extractedSpin.previewUrls.length;
                      const next =
                        (((previewDragRef.current.startFrame + delta) % total) + total) % total;
                      setPreviewFrameIndex(next);
                    }}
                    onPointerUp={() => {
                      previewDragRef.current = null;
                    }}
                    onPointerCancel={() => {
                      previewDragRef.current = null;
                    }}
                  >
                    <Image
                      src={activePreviewUrl}
                      alt={`Vista previa 360° cuadro ${previewFrameIndex + 1} de ${extractedSpin.previewUrls.length}`}
                      fill
                      sizes="448px"
                      className="pointer-events-none object-contain"
                      unoptimized
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <label
                      htmlFor={`${id}-spin-preview-slider`}
                      className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
                    >
                      Cuadro {previewFrameIndex + 1}/{extractedSpin.previewUrls.length}
                    </label>
                    <input
                      id={`${id}-spin-preview-slider`}
                      type="range"
                      min={0}
                      max={extractedSpin.previewUrls.length - 1}
                      value={previewFrameIndex}
                      onChange={(event) => setPreviewFrameIndex(Number(event.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
                <p className="font-semibold text-foreground">
                  Cómo preparar la secuencia de fotos 360°:
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  <li>
                    Usa fondo neutro, luz uniforme y cámara fija en trípode manteniendo el producto
                    centrado y con la misma orientación en todas las tomas.
                  </li>
                  <li>
                    Toma 8, 12, 24 o 36 fotos girando el producto en pasos iguales (cada 45°, 30° o
                    15°) y nómbralas en orden ascendente (ej.{" "}
                    <span className="font-mono">01.jpg</span>,{" "}
                    <span className="font-mono">02.jpg</span>…).
                  </li>
                </ul>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-frames`}>Fotogramas ordenados de la secuencia</Label>
                <Input
                  id={`${id}-frames`}
                  name="frames"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                  multiple
                  required
                  disabled={busy}
                  aria-describedby={`${id}-frames-help`}
                />
                <p id={`${id}-frames-help`} className="text-sm text-muted-foreground">
                  Selecciona entre 2 y 120 imágenes en orden de giro. Máximo 20 MiB por imagen y 100
                  MiB en total.
                </p>
              </div>
            </div>
          )}
        </div>
      ) : null}
      {mediaType === "MODEL_3D" ? (
        <div className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4">
          <p className="text-xs leading-5 text-muted-foreground">
            <strong className="font-semibold text-foreground">Guía de Modelo 3D / AR:</strong> un{" "}
            <span className="font-mono">.glb</span> bien texturizado ya ofrece rotación 360° libre
            en todos los ejes y realidad aumentada en Android; agrega el{" "}
            <span className="font-mono">.usdz</span> para AR nativo en iPhone. Si no cargas este
            archivo, el cliente no verá opciones 3D/AR.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${id}-glb`}>Modelo GLB 2.0 autocontenido</Label>
              <Input
                id={`${id}-glb`}
                name="glb"
                type="file"
                accept=".glb,model/gltf-binary"
                required
                disabled={busy}
                aria-describedby={`${id}-glb-help`}
              />
              <p id={`${id}-glb-help`} className="text-sm text-muted-foreground">
                Máximo 50 MiB, sin recursos externos ni compresión Draco/Meshopt.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-usdz`}>Modelo USDZ para AR en iOS (opcional)</Label>
              <Input
                id={`${id}-usdz`}
                name="usdz"
                type="file"
                accept=".usdz,model/vnd.usdz+zip"
                disabled={busy}
                aria-describedby={`${id}-usdz-help`}
              />
              <p id={`${id}-usdz-help`} className="text-sm text-muted-foreground">
                Máximo 25 MiB. Se validan la etapa raíz y todas las texturas embebidas.
              </p>
            </div>
          </div>
        </div>
      ) : null}
      <Button type="submit" disabled={!hydrated || busy}>
        {pending ? "Validando, procesando y subiendo…" : "Procesar y publicar medio"}
      </Button>
      {pending ? (
        <div role="status" aria-live="polite" className="space-y-2 text-sm text-muted-foreground">
          <p>
            {status.progress === null
              ? "Subiendo datos; el navegador no puede calcular el progreso."
              : `Carga ${status.progress}% completada. No cierres esta página.`}
          </p>
          {status.progress !== null ? (
            <progress
              aria-label="Progreso de carga del medio"
              max={100}
              value={status.progress}
              className="h-2 w-full"
            />
          ) : null}
        </div>
      ) : null}
      {status.phase === "success" ? (
        <p role="status" className="text-sm font-medium text-success">
          {status.message}
        </p>
      ) : null}
      {status.phase === "error" ? (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{status.message}</p>
          {status.code === "mfa_stale" ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => requestAdminMfaReauth()}
              >
                Reautenticar aquí (sin perder cambios)
              </Button>
            </div>
          ) : null}
          {status.code === "unauthorized" ? (
            <a href="/admin/login?reason=security" className="font-medium text-primary underline">
              Volver a ingresar
            </a>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

interface MediaFramingDraft {
  readonly displayFit: CatalogMediaDisplayFit;
  readonly displayScale: number;
  readonly focalXPercent: number;
  readonly focalYPercent: number;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function CatalogMediaPreviewCard({
  productId,
  productName,
  item,
  origin,
  canWrite,
  archived,
  maxPosition,
}: {
  readonly productId: string;
  readonly productName: string;
  readonly item: CatalogMedia & { readonly position: number };
  readonly origin: string | null;
  readonly canWrite: boolean;
  readonly archived: boolean;
  readonly maxPosition: number;
}) {
  const initialFraming: MediaFramingDraft = {
    displayFit: item.displayFit ?? "CONTAIN",
    displayScale: clampInt(item.displayScale ?? 100, 70, 150),
    focalXPercent: clampInt((item.focalX ?? 0.5) * 100, 0, 100),
    focalYPercent: clampInt((item.focalY ?? 0.5) * 100, 0, 100),
  };
  const [framingDraft, setFramingDraft] = useState<MediaFramingDraft>(initialFraming);
  const framingSyncKey = `${item.id}:${item.displayFit}:${item.displayScale}:${item.focalX ?? ""}:${item.focalY ?? ""}`;
  const [syncedKey, setSyncedKey] = useState(framingSyncKey);

  if (syncedKey !== framingSyncKey) {
    setSyncedKey(framingSyncKey);
    setFramingDraft(initialFraming);
  }

  const previewMedia: CatalogMedia = {
    ...item,
    displayFit: framingDraft.displayFit,
    displayScale: framingDraft.displayScale,
    focalX: framingDraft.focalXPercent / 100,
    focalY: framingDraft.focalYPercent / 100,
  };

  return (
    <div className="space-y-4">
      <div className="mx-auto max-w-2xl">
        <ProductMediaGallery
          media={[previewMedia]}
          origin={origin}
          productName={`${productName}: ${item.altText}`}
          priorityFirstImage={false}
        />
      </div>
      {canWrite && !archived ? (
        <CatalogMediaEditForm
          productId={productId}
          mediaId={item.id}
          mediaType={item.mediaType}
          altText={item.altText}
          position={item.position}
          maxPosition={maxPosition}
          framing={framingDraft}
          onFramingChange={setFramingDraft}
        />
      ) : null}
    </div>
  );
}

function CatalogMediaEditForm({
  productId,
  mediaId,
  mediaType = "IMAGE",
  altText,
  position,
  maxPosition,
  framing,
  onFramingChange,
}: {
  productId: string;
  mediaId: string;
  mediaType?: CatalogMedia["mediaType"];
  altText: string;
  position: number;
  maxPosition: number;
  framing?: MediaFramingDraft;
  onFramingChange?: (next: MediaFramingDraft) => void;
}) {
  const [state, action, pending] = useActionState(updateCatalogMediaAction, initialActionState);
  const hydrated = useHydrated();
  const [internalFraming, setInternalFraming] = useState<MediaFramingDraft>(
    framing ?? {
      displayFit: "CONTAIN",
      displayScale: 100,
      focalXPercent: 50,
      focalYPercent: 50,
    },
  );
  const activeFraming = framing ?? internalFraming;
  const setFraming = onFramingChange ?? setInternalFraming;

  const values = state.status === "error" ? state.values : undefined;
  const currentAlt = values?.altText ?? altText;
  const currentPosition = values?.position ?? String(position);
  const is3d = mediaType === "MODEL_3D";
  const isDefaultFraming =
    activeFraming.displayFit === "CONTAIN" &&
    activeFraming.displayScale === 100 &&
    activeFraming.focalXPercent === 50 &&
    activeFraming.focalYPercent === 50;

  return (
    <div className="space-y-3">
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          startTransition(() => action(formData));
        }}
        aria-busy={pending}
        className="space-y-4"
      >
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="mediaId" value={mediaId} />
        <input
          type="hidden"
          name="displayFit"
          value={is3d ? "CONTAIN" : activeFraming.displayFit}
        />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <div className="space-y-2">
            <Label htmlFor={`media-alt-${mediaId}`}>Texto alternativo</Label>
            <Input
              key={`media-alt-${mediaId}-${currentAlt}`}
              id={`media-alt-${mediaId}`}
              name="altText"
              defaultValue={currentAlt}
              required
              maxLength={250}
              disabled={pending}
            />
          </div>
          <StrictIntegerInput
            key={`media-position-${mediaId}-${currentPosition}`}
            id={`media-position-${mediaId}`}
            name="position"
            label="Posición"
            defaultValue={currentPosition}
            required
            disabled={pending}
            min={0}
            max={maxPosition}
          />
        </div>

        <fieldset
          disabled={pending}
          className="space-y-3 rounded-xl border border-border/80 bg-secondary/30 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-xs font-semibold text-foreground">
              Encuadre en galería 4:3 (vista previa en vivo)
            </legend>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!hydrated || pending || isDefaultFraming}
              onClick={() =>
                setFraming({
                  displayFit: "CONTAIN",
                  displayScale: 100,
                  focalXPercent: 50,
                  focalYPercent: 50,
                })
              }
            >
              Restablecer encuadre
            </Button>
          </div>

          {!is3d ? (
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Modo de ajuste en marco"
            >
              <Button
                type="button"
                size="sm"
                variant={activeFraming.displayFit === "CONTAIN" ? "default" : "outline"}
                aria-pressed={activeFraming.displayFit === "CONTAIN"}
                disabled={!hydrated || pending}
                onClick={() => setFraming({ ...activeFraming, displayFit: "CONTAIN" })}
              >
                Ajustar completo
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeFraming.displayFit === "COVER" ? "default" : "outline"}
                aria-pressed={activeFraming.displayFit === "COVER"}
                disabled={!hydrated || pending}
                onClick={() => setFraming({ ...activeFraming, displayFit: "COVER" })}
              >
                Llenar marco
              </Button>
              <span className="text-xs text-muted-foreground">
                {activeFraming.displayFit === "CONTAIN"
                  ? "Muestra el producto completo sin recortes."
                  : "Rellena todo el marco 4:3 usando el punto focal."}
              </span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              El modelo 3D siempre se muestra completo; ajusta la escala y el encuadre para definir
              la distancia y posición inicial de cámara.
            </p>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={`media-scale-${mediaId}`} className="text-xs">
                  Escala / aire
                </Label>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {activeFraming.displayScale}%
                </span>
              </div>
              <input
                id={`media-scale-${mediaId}`}
                name="displayScale"
                type="range"
                min={70}
                max={150}
                step={5}
                value={activeFraming.displayScale}
                onChange={(event) =>
                  setFraming({ ...activeFraming, displayScale: Number(event.target.value) })
                }
                disabled={!hydrated || pending}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={`media-focal-x-${mediaId}`} className="text-xs">
                  Posición horizontal
                </Label>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {activeFraming.focalXPercent}%
                </span>
              </div>
              <input
                id={`media-focal-x-${mediaId}`}
                name="focalXPercent"
                type="range"
                min={0}
                max={100}
                step={1}
                value={activeFraming.focalXPercent}
                onChange={(event) =>
                  setFraming({ ...activeFraming, focalXPercent: Number(event.target.value) })
                }
                disabled={!hydrated || pending}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={`media-focal-y-${mediaId}`} className="text-xs">
                  Posición vertical
                </Label>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {activeFraming.focalYPercent}%
                </span>
              </div>
              <input
                id={`media-focal-y-${mediaId}`}
                name="focalYPercent"
                type="range"
                min={0}
                max={100}
                step={1}
                value={activeFraming.focalYPercent}
                onChange={(event) =>
                  setFraming({ ...activeFraming, focalYPercent: Number(event.target.value) })
                }
                disabled={!hydrated || pending}
                className="w-full accent-primary"
              />
            </div>
          </div>
        </fieldset>

        <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : "Guardar cambios y encuadre"}
          <span className="sr-only"> ({altText})</span>
        </Button>
        <FormMessage state={state} />
      </form>
      <ArchiveCatalogMediaForm productId={productId} mediaId={mediaId} altText={altText} />
    </div>
  );
}

function ArchiveCatalogMediaForm({
  productId,
  mediaId,
  altText,
}: {
  productId: string;
  mediaId: string;
  altText: string;
}) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await archiveCatalogMediaAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);
  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => event.preventDefault()}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="mediaId" value={mediaId} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hydrated || pending}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Archivando…" : "Archivar medio"}
        <span className="sr-only"> ({altText})</span>
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Archivar medio del producto"
        description={`¿Deseas retirar «${altText}» de la ficha pública? El objeto en almacenamiento y su historial en auditoría se conservarán intactos.`}
        confirmLabel="Archivar medio"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !formRef.current) return;
          const formData = new FormData(formRef.current);
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}
