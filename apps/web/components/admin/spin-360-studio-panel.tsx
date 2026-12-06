"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  processSpinFilesWithStudio,
  sliceSpriteSheetToSpinFrames,
  type StudioProcessOptions,
} from "@/lib/spin-studio-processor";
import {
  extractSpinFramesFromVideo,
  readVideoMetadata,
  type VideoMetadataSummary,
} from "@/lib/video-spin-extractor";

export type SpinInputMode = "manual" | "video" | "sheet";

export interface PreparedSpinPayload {
  readonly frames: readonly File[];
  readonly previewUrls: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly durationSec?: number;
}

function formatSeconds(value: number): string {
  return `${value.toFixed(1)} s`;
}

export function Spin360StudioPanel({
  idPrefix,
  hydrated,
  disabled,
  mode,
  prepared,
  onModeChange,
  onPreparedChange,
  onManualFilesChange,
  onBusyChange,
}: {
  idPrefix: string;
  hydrated: boolean;
  disabled: boolean;
  mode: SpinInputMode;
  prepared: PreparedSpinPayload | null;
  onModeChange: (mode: SpinInputMode) => void;
  onPreparedChange: (next: PreparedSpinPayload | null) => void;
  onManualFilesChange: (files: readonly File[]) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const abortRef = useRef<AbortController | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewDragRef = useRef<{ startX: number; startFrame: number } | null>(null);

  const [processing, setProcessing] = useState<{
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewFrameIndex, setPreviewFrameIndex] = useState(0);
  const [autoPlayPreview, setAutoPlayPreview] = useState(false);

  // Studio normalization options shared across all 3 input modes
  const [autoCenter, setAutoCenter] = useState(true);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(false);
  const [reverseOrder, setReverseOrder] = useState(false);

  // Mode 1: manual photo sequence selection (supports multi-select, drag-drop, and incremental batches)
  const [manualEntries, setManualEntries] = useState<Array<{ file: File; thumbUrl: string }>>([]);
  const [manualTargetCount, setManualTargetCount] = useState<number>(24);
  const [dropActive, setDropActive] = useState(false);
  const manualAddInputRef = useRef<HTMLInputElement | null>(null);
  const latestManualThumbsRef = useRef<string[]>([]);

  // Mode 2: turntable video + trim range
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<VideoMetadataSummary | null>(null);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [loopTrimPreview, setLoopTrimPreview] = useState(false);
  const [spinFrameCount, setSpinFrameCount] = useState(24);

  // Mode 3: sprite sheet grid
  const [sheetFile, setSheetFile] = useState<File | null>(null);
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string | null>(null);
  const [sheetCols, setSheetCols] = useState(6);
  const [sheetRows, setSheetRows] = useState(4);
  const [sheetTotalFrames, setSheetTotalFrames] = useState(24);
  const [sheetOrder, setSheetOrder] = useState<"row-major" | "column-major">("row-major");

  const busy = disabled || processing !== null;

  useEffect(() => {
    onBusyChange(processing !== null);
  }, [processing, onBusyChange]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  useEffect(() => {
    return () => {
      if (sheetPreviewUrl) URL.revokeObjectURL(sheetPreviewUrl);
    };
  }, [sheetPreviewUrl]);

  useEffect(() => {
    return () => {
      for (const url of latestManualThumbsRef.current) URL.revokeObjectURL(url);
      latestManualThumbsRef.current = [];
    };
  }, []);

  function commitManualEntries(next: Array<{ file: File; thumbUrl: string }>): void {
    const keepSet = new Set(next.map((entry) => entry.thumbUrl));
    for (const url of latestManualThumbsRef.current) {
      if (!keepSet.has(url)) URL.revokeObjectURL(url);
    }
    latestManualThumbsRef.current = next.map((entry) => entry.thumbUrl);
    setManualEntries(next);
    onManualFilesChange(next.map((entry) => entry.file));
  }

  useEffect(() => {
    if (!autoPlayPreview || !prepared || prepared.previewUrls.length < 2) return;
    const total = prepared.previewUrls.length;
    const intervalMs = Math.max(70, Math.round(2400 / total));
    const timer = window.setInterval(() => {
      setPreviewFrameIndex((current) => (current + 1) % total);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [autoPlayPreview, prepared]);

  function resetPrepared(): void {
    abortRef.current?.abort();
    abortRef.current = null;
    setAutoPlayPreview(false);
    setPreviewFrameIndex(0);
    setError(null);
    setProcessing(null);
    onPreparedChange(null);
  }

  function studioOptions(): StudioProcessOptions {
    return {
      autoCenter,
      removeWhiteBackground: removeWhiteBg,
      addStudioShadow: removeWhiteBg,
      reverseOrder,
    };
  }

  function applyManualFiles(incoming: File[], append: boolean): void {
    const valid = incoming.filter(
      (file) =>
        file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name),
    );
    if (valid.length === 0) return;
    resetPrepared();
    const added = valid.map((file) => ({ file, thumbUrl: URL.createObjectURL(file) }));
    const merged = append ? [...manualEntries, ...added] : added;
    merged.sort((a, b) =>
      a.file.name.localeCompare(b.file.name, "es", { numeric: true, sensitivity: "base" }),
    );
    const capped = merged.slice(0, 120);
    for (const overflow of merged.slice(120)) URL.revokeObjectURL(overflow.thumbUrl);
    commitManualEntries(capped);
  }

  function moveManualFile(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= manualEntries.length) return;
    resetPrepared();
    const copy = [...manualEntries];
    const item = copy[index];
    const neighbor = copy[target];
    if (!item || !neighbor) return;
    copy[index] = neighbor;
    copy[target] = item;
    commitManualEntries(copy);
  }

  function removeManualFile(index: number): void {
    resetPrepared();
    commitManualEntries(manualEntries.filter((_, idx) => idx !== index));
  }

  function handleSelectMode(nextMode: SpinInputMode): void {
    if (nextMode === mode) return;
    resetPrepared();
    // Sprite sheets almost always come on white studio canvases — enable background cleanup by default.
    if (nextMode === "sheet") {
      setAutoCenter(true);
      setRemoveWhiteBg(true);
    }
    onModeChange(nextMode);
  }

  async function handleVideoSelected(file: File | null): Promise<void> {
    resetPrepared();
    setLoopTrimPreview(false);
    setVideoMeta(null);
    setVideoFile(file);
    setVideoPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    if (!file) {
      setTrimStartSec(0);
      setTrimEndSec(0);
      return;
    }
    try {
      const meta = await readVideoMetadata(file);
      setVideoMeta(meta);
      setTrimStartSec(0);
      setTrimEndSec(Number(meta.durationSec.toFixed(2)));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No pudimos leer la duración del video. Verifica que sea un MP4 o WebM válido.",
      );
    }
  }

  function handleVideoTimeUpdate(): void {
    const el = videoRef.current;
    if (!el || !loopTrimPreview || trimEndSec <= trimStartSec) return;
    if (el.currentTime >= trimEndSec || el.currentTime < trimStartSec - 0.05) {
      el.currentTime = trimStartSec;
      if (el.paused) void el.play().catch(() => {});
    }
  }

  function toggleTrimLoop(): void {
    const el = videoRef.current;
    if (!el || !videoMeta) return;
    if (loopTrimPreview) {
      el.pause();
      setLoopTrimPreview(false);
      return;
    }
    el.currentTime = trimStartSec;
    setLoopTrimPreview(true);
    void el.play().catch(() => {});
  }

  async function handleProcessManualFiles(): Promise<void> {
    if (manualEntries.length < 2 || busy) return;
    resetPrepared();
    const controller = new AbortController();
    abortRef.current = controller;
    setProcessing({ label: "Normalizando cuadro", done: 0, total: manualEntries.length });
    try {
      const result = await processSpinFilesWithStudio(
        manualEntries.map((entry) => entry.file),
        {
          ...studioOptions(),
          onProgress: (done, total) => setProcessing({ label: "Normalizando cuadro", done, total }),
          signal: controller.signal,
        },
      );
      onPreparedChange(result);
      setPreviewFrameIndex(0);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error
          ? err.message
          : "No pudimos procesar la secuencia de fotos seleccionada.",
      );
    } finally {
      setProcessing(null);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  async function handleExtractFromVideo(): Promise<void> {
    if (!videoFile || busy) return;
    resetPrepared();
    const controller = new AbortController();
    abortRef.current = controller;
    setProcessing({ label: "Extrayendo cuadro", done: 0, total: spinFrameCount });
    try {
      const hasTrim = videoMeta !== null && trimEndSec > trimStartSec + 0.05;
      const result = await extractSpinFramesFromVideo(videoFile, {
        frameCount: spinFrameCount,
        ...(hasTrim ? { startSec: trimStartSec, endSec: trimEndSec } : {}),
        studio: studioOptions(),
        onProgress: (done, total) => setProcessing({ label: "Procesando cuadro", done, total }),
        signal: controller.signal,
      });
      onPreparedChange(result);
      setPreviewFrameIndex(0);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error
          ? err.message
          : "No pudimos extraer los fotogramas del video. Verifica que sea un MP4 o WebM válido.",
      );
    } finally {
      setProcessing(null);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  async function handleSliceSpriteSheet(): Promise<void> {
    if (!sheetFile || busy) return;
    resetPrepared();
    const capacity = sheetCols * sheetRows;
    const clampedTotal = Math.max(2, Math.min(120, Math.min(capacity, sheetTotalFrames)));
    const controller = new AbortController();
    abortRef.current = controller;
    setProcessing({ label: "Recortando cuadro", done: 0, total: clampedTotal });
    try {
      const result = await sliceSpriteSheetToSpinFrames(sheetFile, {
        columns: sheetCols,
        rows: sheetRows,
        totalFrames: clampedTotal,
        order: sheetOrder,
        ...studioOptions(),
        onProgress: (done, total) => setProcessing({ label: "Recortando cuadro", done, total }),
        signal: controller.signal,
      });
      onPreparedChange(result);
      setPreviewFrameIndex(0);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(
        err instanceof Error ? err.message : "No pudimos recortar la hoja en grilla seleccionada.",
      );
    } finally {
      setProcessing(null);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function handleRemoveActivePreviewFrame(): void {
    if (!prepared || prepared.frames.length <= 2) return;
    const idx = Math.max(0, Math.min(previewFrameIndex, prepared.frames.length - 1));
    const nextFrames = prepared.frames.filter((_, i) => i !== idx);
    const nextUrls = prepared.previewUrls.filter((_, i) => i !== idx);
    onPreparedChange({
      ...prepared,
      frames: nextFrames,
      previewUrls: nextUrls,
    });
    setPreviewFrameIndex(Math.min(idx, nextFrames.length - 1));
  }

  function handleReversePrepared(): void {
    if (!prepared || prepared.frames.length < 2) return;
    onPreparedChange({
      ...prepared,
      frames: [...prepared.frames].reverse(),
      previewUrls: [...prepared.previewUrls].reverse(),
    });
    setPreviewFrameIndex(0);
  }

  const safePreviewIndex = prepared
    ? Math.max(0, Math.min(previewFrameIndex, prepared.previewUrls.length - 1))
    : 0;
  const activePreviewUrl = prepared?.previewUrls[safePreviewIndex] ?? null;
  const maxGridCapacity = Math.min(120, sheetCols * sheetRows);

  const studioCheckboxes = (
    <fieldset className="rounded-lg border border-border/70 bg-card p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">
        Acabado de estudio (gratis en tu navegador)
      </legend>
      <div className="mt-1 grid gap-2 sm:grid-cols-3">
        <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={autoCenter}
            disabled={busy}
            onChange={(event) => setAutoCenter(event.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-primary"
          />
          <span>
            <strong className="block font-medium">Auto-centrar cuadros</strong>
            <span className="text-muted-foreground">
              Elimina saltos y estabiliza el eje de giro en 4:3.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={removeWhiteBg}
            disabled={busy}
            onChange={(event) => setRemoveWhiteBg(event.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-primary"
          />
          <span>
            <strong className="block font-medium">Limpiar fondo blanco</strong>
            <span className="text-muted-foreground">
              Funde fondos blancos de caja de luz con sombra suave.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={reverseOrder}
            disabled={busy}
            onChange={(event) => setReverseOrder(event.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-primary"
          />
          <span>
            <strong className="block font-medium">Invertir giro</strong>
            <span className="text-muted-foreground">
              Invierte el sentido horario si giraste al revés.
            </span>
          </span>
        </label>
      </div>
    </fieldset>
  );

  return (
    <div className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Origen 360°">
        <Button
          type="button"
          size="sm"
          variant={mode === "manual" ? "default" : "outline"}
          aria-pressed={mode === "manual"}
          disabled={busy}
          onClick={() => handleSelectMode("manual")}
        >
          Secuencia de fotos (recomendado)
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "video" ? "default" : "outline"}
          aria-pressed={mode === "video"}
          disabled={busy}
          onClick={() => handleSelectMode("video")}
        >
          Generar desde video giratorio
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "sheet" ? "default" : "outline"}
          aria-pressed={mode === "sheet"}
          disabled={busy}
          onClick={() => handleSelectMode("sheet")}
          data-testid="admin-spin-mode-sheet"
        >
          Hoja en grilla (Sprite Sheet)
        </Button>
      </div>

      {mode === "manual" ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-foreground">
              Cómo lograr un 360° nítido con fotos reales:
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                Usa trípode fijo, bloqueo de exposición y luz uniforme sobre fondo neutro con 20–25
                % de aire alrededor del producto.
              </li>
              <li>
                Toma 12, 24 o 36 fotos girando en pasos iguales (30°, 15° o 10°). Puedes seleccionar
                todas de una vez (<span className="font-mono">Ctrl + A</span>) o agregarlas por
                partes.
              </li>
            </ul>
          </div>

          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_15rem]">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDropActive(true);
              }}
              onDragLeave={() => setDropActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDropActive(false);
                if (busy) return;
                const dropped = Array.from(event.dataTransfer.files ?? []);
                applyManualFiles(dropped, manualEntries.length > 0);
              }}
              className={`space-y-2 rounded-xl border-2 border-dashed p-4 transition-colors ${
                dropActive
                  ? "border-primary bg-primary/5"
                  : "border-border bg-card/80 hover:border-primary/50"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor={`${idPrefix}-frames`} className="font-semibold text-foreground">
                  Fotogramas ordenados de la secuencia
                </Label>
                <span
                  data-testid="admin-spin-manual-counter"
                  className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums ${
                    manualEntries.length >= 2 &&
                    (manualTargetCount === 0 || manualEntries.length >= manualTargetCount)
                      ? "bg-success/15 text-success"
                      : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {manualTargetCount > 0
                    ? `${manualEntries.length} / ${manualTargetCount} fotos cargadas`
                    : `${manualEntries.length} fotos cargadas`}
                </span>
              </div>
              <Input
                id={`${idPrefix}-frames`}
                name="frames"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                multiple
                required={!prepared && manualEntries.length === 0}
                disabled={busy}
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []);
                  applyManualFiles(picked, false);
                }}
                aria-describedby={`${idPrefix}-frames-help`}
              />
              <input
                ref={manualAddInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                multiple
                disabled={busy}
                className="sr-only"
                aria-label="Agregar más fotos a la secuencia 360°"
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []);
                  applyManualFiles(picked, true);
                  event.target.value = "";
                }}
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!hydrated || busy}
                  onClick={() => manualAddInputRef.current?.click()}
                >
                  + Agregar más fotos
                </Button>
                {manualEntries.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      resetPrepared();
                      commitManualEntries([]);
                    }}
                  >
                    Vaciar lista
                  </Button>
                ) : null}
              </div>
              <p id={`${idPrefix}-frames-help`} className="text-xs text-muted-foreground">
                Arrastra aquí tus imágenes o selecciónalas (entre 2 y 120 fotos en orden de giro).
                Máximo 20 MiB por foto y 100 MiB en total.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-border/70 bg-card p-3.5">
              <Label htmlFor={`${idPrefix}-manual-target`} className="text-xs font-semibold">
                Cantidad objetivo de fotos
              </Label>
              <Select
                id={`${idPrefix}-manual-target`}
                value={String(manualTargetCount)}
                disabled={busy}
                onChange={(event) => setManualTargetCount(Number(event.target.value))}
              >
                <option value="12">12 fotos (cada 30° · ligero)</option>
                <option value="24">24 fotos (cada 15° · recomendado)</option>
                <option value="36">36 fotos (cada 10° · ultra fluido)</option>
                <option value="0">Personalizado (2–120 fotos)</option>
              </Select>
              <p className="text-xs leading-4 text-muted-foreground">
                Guía de captura para verificar que completaste la vuelta entera antes de publicar.
              </p>
            </div>
          </div>

          {manualEntries.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-border/70 bg-card p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Orden de giro ({manualEntries.length} fotos — usa ← / → para reordenar o × para
                quitar):
              </p>
              <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8">
                {manualEntries.map((entry, idx) => (
                  <li
                    key={entry.thumbUrl}
                    className="space-y-1 rounded-lg border border-border/70 bg-secondary/25 p-1.5"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded bg-studio-canvas">
                      <Image
                        src={entry.thumbUrl}
                        alt={`Cuadro ${idx + 1}: ${entry.file.name}`}
                        fill
                        sizes="96px"
                        unoptimized
                        className="object-contain p-0.5"
                      />
                      <span className="absolute top-0.5 left-0.5 rounded bg-card/90 px-1 font-mono text-[10px] font-semibold text-foreground">
                        {idx + 1}
                      </span>
                    </div>
                    <p
                      className="truncate font-mono text-[10px] text-muted-foreground"
                      title={entry.file.name}
                    >
                      {entry.file.name}
                    </p>
                    <div className="flex items-center justify-between gap-0.5">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        onClick={() => moveManualFile(idx, -1)}
                        aria-label={`Mover cuadro ${idx + 1} antes`}
                        className="rounded px-1 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === manualEntries.length - 1}
                        onClick={() => moveManualFile(idx, 1)}
                        aria-label={`Mover cuadro ${idx + 1} después`}
                        className="rounded px-1 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
                      >
                        →
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeManualFile(idx)}
                        aria-label={`Quitar cuadro ${idx + 1}`}
                        className="rounded px-1 text-[11px] text-destructive hover:bg-destructive/10 disabled:opacity-30"
                      >
                        ×
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          {studioCheckboxes}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!hydrated || busy || manualEntries.length < 2}
              onClick={() => void handleProcessManualFiles()}
              data-testid="admin-spin-manual-process-button"
            >
              {processing
                ? `${processing.label} ${processing.done} de ${processing.total}…`
                : manualEntries.length >= 2
                  ? `Aplicar estudio y previsualizar (${manualEntries.length} fotos)`
                  : "Aplicar estudio y previsualizar giro"}
            </Button>
            <span className="text-xs text-muted-foreground">
              Opcional: también puedes publicar las fotos originales directamente sin preprocesar.
            </span>
          </div>
        </div>
      ) : null}

      {mode === "video" ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-foreground">
              Cómo lograr un 360° limpio desde video en base giratoria:
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                Usa trípode fijo, luz uniforme y base giratoria constante; recorta abajo el inicio y
                fin exactos de 1 vuelta completa para que el bucle cierre sin salto.
              </li>
              <li>
                Extrae 12, 24 o 36 cuadros gratis en tu navegador, activa auto-centrado si el
                producto se mueve de eje y revisa la vista previa antes de publicar.
              </li>
            </ul>
          </div>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-spin-video`}>Video corto girando el producto</Label>
              <Input
                id={`${idPrefix}-spin-video`}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                disabled={busy}
                onChange={(event) => void handleVideoSelected(event.target.files?.[0] ?? null)}
                aria-describedby={`${idPrefix}-spin-video-help`}
              />
              <p id={`${idPrefix}-spin-video-help`} className="text-xs text-muted-foreground">
                Graba 6–20 s dando una vuelta completa. Tu navegador extrae los cuadros sin costos
                externos y los envía al pipeline AVIF/WebP en R2.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-spin-count`}>Cantidad de cuadros</Label>
              <Select
                id={`${idPrefix}-spin-count`}
                value={String(spinFrameCount)}
                onChange={(event) => {
                  resetPrepared();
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

          {videoPreviewUrl && videoMeta ? (
            <div
              data-testid="admin-spin-video-trim"
              className="space-y-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">
                  Recorte de vuelta exacta ({formatSeconds(Math.max(0, trimEndSec - trimStartSec))}{" "}
                  de {formatSeconds(videoMeta.durationSec)})
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={toggleTrimLoop}
                >
                  {loopTrimPreview ? "Pausar bucle" : "Probar bucle del recorte"}
                </Button>
              </div>
              <video
                ref={videoRef}
                src={videoPreviewUrl}
                controls
                muted
                playsInline
                onTimeUpdate={handleVideoTimeUpdate}
                className="mx-auto max-h-56 w-full max-w-md rounded-lg border border-border/70 bg-brand-surface object-contain"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`${idPrefix}-trim-start`} className="text-xs">
                      Inicio de vuelta ({formatSeconds(trimStartSec)})
                    </Label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const t = videoRef.current?.currentTime ?? 0;
                        const clamped = Math.max(0, Math.min(t, Math.max(0, trimEndSec - 0.1)));
                        setTrimStartSec(Number(clamped.toFixed(2)));
                        resetPrepared();
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Usar posición actual
                    </button>
                  </div>
                  <input
                    id={`${idPrefix}-trim-start`}
                    type="range"
                    min={0}
                    max={Math.max(0.1, Number((videoMeta.durationSec - 0.1).toFixed(2)))}
                    step={0.05}
                    value={trimStartSec}
                    disabled={busy}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setTrimStartSec(next);
                      if (next >= trimEndSec - 0.1) {
                        setTrimEndSec(
                          Math.min(videoMeta.durationSec, Number((next + 0.2).toFixed(2))),
                        );
                      }
                      if (videoRef.current) videoRef.current.currentTime = next;
                      resetPrepared();
                    }}
                    className="w-full accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`${idPrefix}-trim-end`} className="text-xs">
                      Fin de vuelta ({formatSeconds(trimEndSec)})
                    </Label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const t = videoRef.current?.currentTime ?? videoMeta.durationSec;
                        const clamped = Math.min(
                          videoMeta.durationSec,
                          Math.max(trimStartSec + 0.1, t),
                        );
                        setTrimEndSec(Number(clamped.toFixed(2)));
                        resetPrepared();
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Usar posición actual
                    </button>
                  </div>
                  <input
                    id={`${idPrefix}-trim-end`}
                    type="range"
                    min={0.1}
                    max={Number(videoMeta.durationSec.toFixed(2))}
                    step={0.05}
                    value={trimEndSec}
                    disabled={busy}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setTrimEndSec(next);
                      if (next <= trimStartSec + 0.1) {
                        setTrimStartSec(Math.max(0, Number((next - 0.2).toFixed(2))));
                      }
                      if (videoRef.current) videoRef.current.currentTime = next;
                      resetPrepared();
                    }}
                    className="w-full accent-primary"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {studioCheckboxes}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!hydrated || busy || !videoFile}
              onClick={() => void handleExtractFromVideo()}
              data-testid="admin-spin-extract-button"
            >
              {processing
                ? `${processing.label} ${processing.done} de ${processing.total}…`
                : "Extraer fotogramas del video"}
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "sheet" ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-foreground">
              Importador de hoja en grilla (Sprite Sheet):
            </p>
            <p className="mt-1">
              Si un fabricante te entrega todos los ángulos en una sola imagen en cuadrícula (por
              ejemplo 6 × 4), indícanos columnas y filas: la recortamos, centramos cada ángulo y lo
              publicamos como cuadros individuales optimizados en R2.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor={`${idPrefix}-sheet-file`}>
                Imagen en grilla (JPEG, PNG, WebP o AVIF)
              </Label>
              <Input
                id={`${idPrefix}-sheet-file`}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                disabled={busy}
                onChange={(event) => {
                  resetPrepared();
                  const nextFile = event.target.files?.[0] ?? null;
                  setSheetFile(nextFile);
                  setSheetPreviewUrl((prev) => {
                    if (prev) URL.revokeObjectURL(prev);
                    return nextFile ? URL.createObjectURL(nextFile) : null;
                  });
                }}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-sheet-cols`} className="text-xs">
                  Columnas
                </Label>
                <Select
                  id={`${idPrefix}-sheet-cols`}
                  value={String(sheetCols)}
                  disabled={busy}
                  onChange={(event) => {
                    const nextCols = Math.max(1, Math.min(12, Number(event.target.value) || 1));
                    setSheetCols(nextCols);
                    setSheetTotalFrames(Math.max(2, Math.min(120, nextCols * sheetRows)));
                    resetPrepared();
                  }}
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-sheet-rows`} className="text-xs">
                  Filas
                </Label>
                <Select
                  id={`${idPrefix}-sheet-rows`}
                  value={String(sheetRows)}
                  disabled={busy}
                  onChange={(event) => {
                    const nextRows = Math.max(1, Math.min(12, Number(event.target.value) || 1));
                    setSheetRows(nextRows);
                    setSheetTotalFrames(Math.max(2, Math.min(120, sheetCols * nextRows)));
                    resetPrepared();
                  }}
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-sheet-total`} className="text-xs">
                  Cuadros
                </Label>
                <Select
                  id={`${idPrefix}-sheet-total`}
                  value={String(Math.max(2, Math.min(sheetTotalFrames, maxGridCapacity)))}
                  disabled={busy}
                  onChange={(event) => {
                    const nextTotal = Math.max(
                      2,
                      Math.min(maxGridCapacity, Number(event.target.value) || 2),
                    );
                    setSheetTotalFrames(nextTotal);
                    resetPrepared();
                  }}
                >
                  {Array.from(
                    { length: Math.max(1, maxGridCapacity - 1) },
                    (_, idx) => idx + 2,
                  ).map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-sheet-order`} className="text-xs">
                Orden de lectura de la grilla
              </Label>
              <Select
                id={`${idPrefix}-sheet-order`}
                value={sheetOrder}
                disabled={busy}
                onChange={(event) => {
                  setSheetOrder(event.target.value as "row-major" | "column-major");
                  resetPrepared();
                }}
              >
                <option value="row-major">Fila por fila (izquierda a derecha)</option>
                <option value="column-major">Columna por columna (arriba hacia abajo)</option>
              </Select>
            </div>
          </div>

          {sheetPreviewUrl ? (
            <div className="space-y-2 rounded-xl border border-border bg-card p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Guía de corte ({sheetCols} × {sheetRows} ={" "}
                {Math.min(sheetTotalFrames, maxGridCapacity)} cuadros)
              </p>
              <div className="relative mx-auto max-w-lg overflow-hidden rounded-lg border border-border/70 bg-studio-canvas">
                <Image
                  src={sheetPreviewUrl}
                  alt="Vista previa de grilla de cuadros 360°"
                  width={960}
                  height={720}
                  sizes="512px"
                  unoptimized
                  className="block h-auto w-full"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 grid"
                  style={{
                    gridTemplateColumns: `repeat(${sheetCols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${sheetRows}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: sheetCols * sheetRows }, (_, idx) => (
                    <span key={idx} className="border border-primary/50" />
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {studioCheckboxes}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!hydrated || busy || !sheetFile}
              onClick={() => void handleSliceSpriteSheet()}
              data-testid="admin-spin-sheet-slice-button"
            >
              {processing
                ? `${processing.label} ${processing.done} de ${processing.total}…`
                : "Recortar y previsualizar 360°"}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {prepared && activePreviewUrl ? (
        <div
          data-testid="admin-spin-preview"
          className="space-y-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-xs font-medium text-success">
              {prepared.frames.length} cuadros listos ({prepared.width}×{prepared.height}px
              {prepared.durationSec ? ` · ${prepared.durationSec.toFixed(1)} s` : ""}). Arrastra o
              reproduce para validar el giro antes de publicar.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setAutoPlayPreview((playing) => !playing)}
              >
                {autoPlayPreview ? "Pausar giro" : "Probar giro"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={handleReversePrepared}
              >
                Invertir sentido
              </Button>
              {prepared.frames.length > 2 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={handleRemoveActivePreviewFrame}
                >
                  Quitar cuadro {safePreviewIndex + 1}
                </Button>
              ) : null}
            </div>
          </div>

          <div
            className="mnt-store-stage relative mx-auto aspect-[4/3] w-full max-w-md cursor-grab overflow-hidden rounded-lg border border-border/70 p-4 select-none active:cursor-grabbing"
            onPointerDown={(event) => {
              setAutoPlayPreview(false);
              previewDragRef.current = {
                startX: event.clientX,
                startFrame: safePreviewIndex,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!previewDragRef.current) return;
              const pxPerFrame = Math.max(
                6,
                Math.min(
                  28,
                  (event.currentTarget.clientWidth * 0.85) / prepared.previewUrls.length,
                ),
              );
              const delta = Math.round(
                (event.clientX - previewDragRef.current.startX) / pxPerFrame,
              );
              const total = prepared.previewUrls.length;
              const next = (((previewDragRef.current.startFrame - delta) % total) + total) % total;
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
              alt={`Vista previa 360° cuadro ${safePreviewIndex + 1} de ${prepared.previewUrls.length}`}
              fill
              sizes="448px"
              className="pointer-events-none object-contain p-4"
              unoptimized
            />
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor={`${idPrefix}-spin-preview-slider`}
              className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
            >
              Cuadro {safePreviewIndex + 1}/{prepared.previewUrls.length}
            </label>
            <input
              id={`${idPrefix}-spin-preview-slider`}
              type="range"
              min={0}
              max={prepared.previewUrls.length - 1}
              value={safePreviewIndex}
              onChange={(event) => {
                setAutoPlayPreview(false);
                setPreviewFrameIndex(Number(event.target.value));
              }}
              className="w-full accent-primary"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
