"use client";

import { loadModelViewerElement } from "@mundonettech/media/viewers";
import Image from "next/image";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentType,
  type DetailedHTMLProps,
  type HTMLAttributes,
  type Ref,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  evaluateModelScaleMeters,
  formatModelDimensionsCm,
  inspectGlbClientBuffer,
  type GlbClientInspectionResult,
  type ModelScaleAssessment,
} from "@/lib/model-3d-studio";

const MAX_USDZ_BYTES = 25 * 1024 * 1024;
const DEFAULT_CAMERA_ORBIT = "0deg 75deg 105%";
const DEFAULT_FOV = "30deg";

type ModelViewerElementHandle = HTMLElement & {
  loaded?: boolean;
  cameraOrbit?: string;
  fieldOfView?: string;
  jumpCameraToGoal?: () => void;
  resetTurntableRotation?: (theta?: number) => void;
  getDimensions?: () => { x: number; y: number; z: number };
  toBlob?: (options?: {
    mimeType?: string;
    qualityArgument?: number;
    idealAspect?: boolean;
  }) => Promise<Blob>;
  prepareUSDZ?: () => Promise<string>;
};

type ModelViewerPreviewProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
  src: string;
  "camera-controls"?: boolean;
  "camera-orbit"?: string;
  "field-of-view"?: string;
  "interaction-prompt"?: "auto" | "none";
  "shadow-intensity"?: string;
  loading?: "eager" | "lazy";
};

const ModelViewer = "model-viewer" as unknown as ComponentType<ModelViewerPreviewProps>;

export interface Model3dStudioHandle {
  readonly prepareBeforeSubmit: (options: {
    readonly hasManualUsdz: boolean;
    readonly hasManualPoster: boolean;
  }) => Promise<{
    readonly usdzFile: File | null;
    readonly posterFile: File | null;
  }>;
  readonly reset: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

export function Model3dStudioPanel({
  ref,
  idPrefix,
  hydrated,
  disabled,
  onBusyChange,
}: {
  ref?: Ref<Model3dStudioHandle>;
  idPrefix: string;
  hydrated: boolean;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const viewerRef = useRef<ModelViewerElementHandle | null>(null);
  const [viewerDefined, setViewerDefined] = useState(false);
  const [glbUrl, setGlbUrl] = useState<string | null>(null);
  const [inspection, setInspection] = useState<GlbClientInspectionResult | null>(null);
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [scaleAssessment, setScaleAssessment] = useState<ModelScaleAssessment | null>(null);

  const [hasManualUsdz, setHasManualUsdz] = useState(false);
  const [autoGenerateUsdz, setAutoGenerateUsdz] = useState(true);
  const [generatedUsdz, setGeneratedUsdz] = useState<File | null>(null);
  const [usdzStatus, setUsdzStatus] = useState<string | null>(null);

  const [hasManualPoster, setHasManualPoster] = useState(false);
  const [generatedPoster, setGeneratedPoster] = useState<{ file: File; url: string } | null>(null);
  const [workingLabel, setWorkingLabel] = useState<string | null>(null);

  const latestPosterUrlRef = useRef<string | null>(null);
  const latestGlbUrlRef = useRef<string | null>(null);

  const busy = disabled || workingLabel !== null;

  useEffect(() => {
    onBusyChange(workingLabel !== null);
  }, [workingLabel, onBusyChange]);

  useEffect(() => {
    return () => {
      if (latestGlbUrlRef.current) URL.revokeObjectURL(latestGlbUrlRef.current);
      if (latestPosterUrlRef.current) URL.revokeObjectURL(latestPosterUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!glbUrl || viewerDefined) return;
    let active = true;
    void loadModelViewerElement()
      .then(() => {
        if (active) setViewerDefined(true);
      })
      .catch(() => {
        if (active) setPreviewState("error");
      });
    return () => {
      active = false;
    };
  }, [glbUrl, viewerDefined]);

  useEffect(() => {
    const element = viewerRef.current;
    if (!element || !viewerDefined || !glbUrl) return;

    const handleLoaded = () => {
      setPreviewState("ready");
      if (typeof element.getDimensions === "function") {
        const dims = element.getDimensions();
        setScaleAssessment(evaluateModelScaleMeters(dims));
      }
    };
    const handleError = () => {
      setPreviewState("error");
    };

    if (element.loaded) {
      queueMicrotask(handleLoaded);
      return;
    }

    element.addEventListener("load", handleLoaded);
    element.addEventListener("error", handleError);
    return () => {
      element.removeEventListener("load", handleLoaded);
      element.removeEventListener("error", handleError);
    };
  }, [viewerDefined, glbUrl]);

  function clearGeneratedPoster(): void {
    if (latestPosterUrlRef.current) {
      URL.revokeObjectURL(latestPosterUrlRef.current);
      latestPosterUrlRef.current = null;
    }
    setGeneratedPoster(null);
  }

  function resetAll(): void {
    if (latestGlbUrlRef.current) {
      URL.revokeObjectURL(latestGlbUrlRef.current);
      latestGlbUrlRef.current = null;
    }
    clearGeneratedPoster();
    setGlbUrl(null);
    setInspection(null);
    setPreviewState("idle");
    setScaleAssessment(null);
    setHasManualUsdz(false);
    setGeneratedUsdz(null);
    setUsdzStatus(null);
    setHasManualPoster(false);
    setWorkingLabel(null);
  }

  async function capturePosterFromViewer(): Promise<File | null> {
    const element = viewerRef.current;
    if (!element || previewState !== "ready" || typeof element.toBlob !== "function") {
      return null;
    }
    try {
      const blob = await element.toBlob({
        mimeType: "image/webp",
        qualityArgument: 0.9,
        idealAspect: true,
      });
      if (!blob || blob.size === 0) return null;
      const mimeType = blob.type === "image/png" ? "image/png" : "image/webp";
      const ext = mimeType === "image/png" ? "png" : "webp";
      const file = new File([blob], `model-3d-poster.${ext}`, { type: mimeType });
      clearGeneratedPoster();
      const url = URL.createObjectURL(blob);
      latestPosterUrlRef.current = url;
      setGeneratedPoster({ file, url });
      return file;
    } catch {
      return null;
    }
  }

  async function convertGlbToUsdzFromViewer(): Promise<File | null> {
    const element = viewerRef.current;
    if (!element || previewState !== "ready" || typeof element.prepareUSDZ !== "function") {
      return null;
    }
    let objectUrl: string | null = null;
    try {
      objectUrl = await element.prepareUSDZ();
      if (!objectUrl) return null;
      const response = await fetch(objectUrl);
      const blob = await response.blob();
      if (!blob || blob.size < 22) return null;
      if (blob.size > MAX_USDZ_BYTES) {
        setUsdzStatus(
          `El USDZ generado pesó ${formatFileSize(blob.size)} y supera el límite de 25 MiB; se publicará solo el GLB (Android/Web).`,
        );
        return null;
      }
      const file = new File([blob], "model.usdz", { type: "model/vnd.usdz+zip" });
      setGeneratedUsdz(file);
      setUsdzStatus(`USDZ listo para AR en iPhone (${formatFileSize(file.size)}).`);
      return file;
    } catch {
      setUsdzStatus(
        "No pudimos convertir este GLB a USDZ en el navegador; se publicará el GLB y podrás adjuntar un USDZ manual si lo deseas.",
      );
      return null;
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      async prepareBeforeSubmit({ hasManualUsdz: manualUsdz, hasManualPoster: manualPoster }) {
        let posterFile: File | null = manualPoster ? null : (generatedPoster?.file ?? null);
        let usdzFile: File | null = manualUsdz ? null : generatedUsdz;

        if (previewState === "ready") {
          if (!manualPoster && !posterFile) {
            setWorkingLabel("Capturando póster 4:3 del modelo 3D…");
            posterFile = await capturePosterFromViewer();
          }
          if (!manualUsdz && autoGenerateUsdz && !usdzFile) {
            setWorkingLabel("Generando archivo USDZ para AR en iPhone…");
            usdzFile = await convertGlbToUsdzFromViewer();
          }
          setWorkingLabel(null);
        }

        return { usdzFile, posterFile };
      },
      reset: resetAll,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewState, generatedPoster, generatedUsdz, autoGenerateUsdz],
  );

  async function handleGlbSelected(file: File | null): Promise<void> {
    if (latestGlbUrlRef.current) {
      URL.revokeObjectURL(latestGlbUrlRef.current);
      latestGlbUrlRef.current = null;
    }
    clearGeneratedPoster();
    setGeneratedUsdz(null);
    setUsdzStatus(null);
    setScaleAssessment(null);

    if (!file) {
      setGlbUrl(null);
      setInspection(null);
      setPreviewState("idle");
      return;
    }

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = inspectGlbClientBuffer(bytes);
      setInspection(result);
      if (!result.ok) {
        setGlbUrl(null);
        setPreviewState("error");
        return;
      }
      const nextUrl = URL.createObjectURL(file);
      latestGlbUrlRef.current = nextUrl;
      setGlbUrl(nextUrl);
      setPreviewState("loading");
    } catch {
      setInspection({ ok: false, message: "No pudimos leer el archivo GLB seleccionado." });
      setGlbUrl(null);
      setPreviewState("error");
    }
  }

  function handleResetCamera(): void {
    const element = viewerRef.current;
    if (!element) return;
    element.cameraOrbit = DEFAULT_CAMERA_ORBIT;
    element.fieldOfView = DEFAULT_FOV;
    element.resetTurntableRotation?.(0);
    element.jumpCameraToGoal?.();
  }

  async function handleManualCapturePoster(): Promise<void> {
    if (busy || previewState !== "ready") return;
    setWorkingLabel("Capturando póster 4:3…");
    try {
      await capturePosterFromViewer();
    } finally {
      setWorkingLabel(null);
    }
  }

  async function handleManualConvertUsdz(): Promise<void> {
    if (busy || previewState !== "ready") return;
    setWorkingLabel("Generando archivo USDZ para iPhone…");
    try {
      await convertGlbToUsdzFromViewer();
    } finally {
      setWorkingLabel(null);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-border/80 bg-secondary/35 p-4">
      <div className="rounded-lg border border-border/70 bg-card p-3 text-xs leading-5 text-muted-foreground">
        <p className="font-semibold text-foreground">
          Cómo obtener un modelo 3D / AR real sin costos recurrentes:
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          <li>
            <strong className="font-medium text-foreground">Escaneo con celular:</strong> captura el
            producto real con Object Capture (Mac/iPhone Pro), Scaniverse o Polycam y exporta en{" "}
            <span className="font-mono">.glb</span> a escala real en metros.
          </li>
          <li>
            <strong className="font-medium text-foreground">
              Archivo de fabricante / Blender:
            </strong>{" "}
            exporta glTF binario (<span className="font-mono">.glb</span>) autocontenido sin
            compresión Draco ni Meshopt. Si no cargas este medio, el cliente no verá la opción
            3D/AR.
          </li>
        </ul>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-glb`}>Modelo GLB 2.0 autocontenido</Label>
          <Input
            id={`${idPrefix}-glb`}
            name="glb"
            type="file"
            accept=".glb,model/gltf-binary"
            required
            disabled={busy}
            onChange={(event) => void handleGlbSelected(event.target.files?.[0] ?? null)}
            aria-describedby={`${idPrefix}-glb-help`}
          />
          <p id={`${idPrefix}-glb-help`} className="text-xs text-muted-foreground">
            Máximo 50 MiB, sin recursos externos ni compresión Draco/Meshopt. Activa 3D interactivo
            y AR en Android automáticamente.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-usdz`}>Modelo USDZ para AR en iOS (opcional)</Label>
          <Input
            id={`${idPrefix}-usdz`}
            name="usdz"
            type="file"
            accept=".usdz,model/vnd.usdz+zip"
            disabled={busy}
            onChange={(event) => {
              const picked = Boolean(event.target.files?.[0]);
              setHasManualUsdz(picked);
              if (picked) {
                setGeneratedUsdz(null);
                setUsdzStatus("Se usará el archivo USDZ manual seleccionado.");
              } else {
                setUsdzStatus(null);
              }
            }}
            aria-describedby={`${idPrefix}-usdz-help`}
          />
          <p id={`${idPrefix}-usdz-help`} className="text-xs text-muted-foreground">
            Máximo 25 MiB. Si lo dejas vacío, podemos generarlo automáticamente desde tu GLB en tu
            navegador.
          </p>
        </div>
      </div>

      {inspection && !inspection.ok ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          {inspection.message}
        </p>
      ) : null}

      {inspection && inspection.ok ? (
        <div
          data-testid="admin-model-3d-preview"
          className="space-y-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                Vista previa 3D antes de publicar
              </p>
              <p className="font-mono text-[11px] text-muted-foreground">
                glTF {inspection.gltfVersion} · {formatFileSize(inspection.byteSize)} ·{" "}
                {inspection.meshCount} malla{inspection.meshCount === 1 ? "" : "s"} ·{" "}
                {inspection.textureCount} textura{inspection.textureCount === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!hydrated || busy || previewState !== "ready"}
                onClick={handleResetCamera}
              >
                Restablecer ángulo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!hydrated || busy || previewState !== "ready"}
                onClick={() => void handleManualCapturePoster()}
                data-testid="admin-model-capture-poster"
              >
                Capturar póster 4:3
              </Button>
            </div>
          </div>

          <div className="mnt-store-stage relative mx-auto aspect-[4/3] w-full max-w-lg overflow-hidden rounded-xl border border-border/70">
            {viewerDefined && glbUrl ? (
              <ModelViewer
                ref={viewerRef}
                src={glbUrl}
                camera-controls
                camera-orbit={DEFAULT_CAMERA_ORBIT}
                field-of-view={DEFAULT_FOV}
                interaction-prompt="none"
                shadow-intensity="0.85"
                loading="eager"
                aria-label="Vista previa interactiva del modelo 3D"
                style={{ backgroundColor: "transparent" }}
                className="block h-full w-full"
              />
            ) : null}
            {previewState === "loading" ? (
              <p
                role="status"
                className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-border/80 bg-card/90 px-3 py-1 text-xs font-medium text-foreground shadow-xs"
              >
                Cargando vista previa 3D…
              </p>
            ) : null}
          </div>

          {scaleAssessment ? (
            <div
              data-testid="admin-model-scale-badge"
              className={`rounded-lg border p-3 text-xs ${
                scaleAssessment.status === "ok"
                  ? "border-success/35 bg-success/10 text-foreground"
                  : "border-warning/50 bg-warning/10 text-foreground"
              }`}
            >
              <p className="font-semibold">
                Dimensiones reales detectadas (AR): {formatModelDimensionsCm(scaleAssessment)}
              </p>
              <p className="mt-0.5 text-muted-foreground">{scaleAssessment.message}</p>
            </div>
          ) : null}

          <div className="grid gap-3 border-t border-border/60 pt-3 md:grid-cols-2">
            <div className="space-y-2">
              <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={autoGenerateUsdz}
                  disabled={busy || hasManualUsdz}
                  onChange={(event) => setAutoGenerateUsdz(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-input accent-primary"
                />
                <span>
                  <strong className="block font-medium">
                    Generar `.usdz` para AR en iPhone automáticamente
                  </strong>
                  <span className="text-muted-foreground">
                    {hasManualUsdz
                      ? "Desactivado porque ya adjuntaste un archivo USDZ manual."
                      : "Convierte el GLB en tu navegador ($0 externo) para habilitar Apple Quick Look."}
                  </span>
                </span>
              </label>
              {!hasManualUsdz ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!hydrated || busy || previewState !== "ready"}
                    onClick={() => void handleManualConvertUsdz()}
                    data-testid="admin-model-generate-usdz"
                  >
                    {generatedUsdz ? "Regenerar USDZ" : "Probar conversión a USDZ"}
                  </Button>
                </div>
              ) : null}
              {usdzStatus ? (
                <p role="status" className="text-xs font-medium text-muted-foreground">
                  {usdzStatus}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-model-poster`} className="text-xs">
                Imagen de portada / póster 4:3 (opcional)
              </Label>
              <Input
                id={`${idPrefix}-model-poster`}
                name="poster"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                disabled={busy}
                onChange={(event) => {
                  const picked = Boolean(event.target.files?.[0]);
                  setHasManualPoster(picked);
                  if (picked) clearGeneratedPoster();
                }}
              />
              <p className="text-xs text-muted-foreground">
                {hasManualPoster
                  ? "Se usará tu imagen de portada manual."
                  : "Si la dejas vacía, capturamos automáticamente un póster WebP desde el visor 3D."}
              </p>
              {generatedPoster && !hasManualPoster ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-secondary/25 p-2">
                  <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded bg-studio-canvas">
                    <Image
                      src={generatedPoster.url}
                      alt="Póster 4:3 capturado del modelo 3D"
                      fill
                      sizes="64px"
                      unoptimized
                      className="object-contain"
                    />
                  </div>
                  <p className="text-xs text-success">
                    Póster capturado ({formatFileSize(generatedPoster.file.size)}) listo para
                    publicar.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {workingLabel ? (
            <p role="status" className="text-xs font-medium text-primary">
              {workingLabel}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
