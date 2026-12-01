"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, startTransition, useActionState, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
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

type MediaKind = "IMAGE" | "SPIN_360" | "MODEL_3D";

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
  const [mediaType, setMediaType] = useState<MediaKind>("IMAGE");
  const [status, setStatus] = useState<{
    phase: "idle" | "uploading" | "success" | "error";
    message: string;
    code: string;
    progress: number | null;
  }>({ phase: "idle", message: "", code: "", progress: null });
  const id = `catalog-media-${productId}`;
  const pending = status.phase === "uploading";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = event.currentTarget;
    setStatus({ phase: "uploading", message: "", code: "", progress: 0 });
    try {
      const result = await uploadAdminMedia({
        url: "/api/admin/catalog-media/upload",
        formData: new FormData(form),
        onProgress: (progress) =>
          setStatus((current) =>
            current.phase === "uploading" ? { ...current, progress } : current,
          ),
      });
      form.reset();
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

  return (
    <form
      method="post"
      onSubmit={submit}
      aria-label="Añadir medio del producto"
      aria-busy={pending}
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
            onChange={(event) => setMediaType(event.target.value as MediaKind)}
            disabled={!hydrated || pending}
          >
            <option value="IMAGE">Imagen con derivados AVIF/WebP</option>
            <option value="SPIN_360">Secuencia 360°</option>
            <option value="MODEL_3D">Modelo 3D / AR</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-variant`}>Asociación</Label>
          <Select id={`${id}-variant`} name="variantId" defaultValue="" disabled={pending}>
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
          disabled={pending}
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
            disabled={pending}
            aria-describedby={`${id}-image-help`}
          />
          <p id={`${id}-image-help`} className="text-sm text-muted-foreground">
            Máximo 20 MiB. Se eliminan los metadatos y se generan derivados AVIF/WebP.
          </p>
        </div>
      ) : null}
      {mediaType === "SPIN_360" ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-frames`}>Fotogramas ordenados de la secuencia</Label>
          <Input
            id={`${id}-frames`}
            name="frames"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
            multiple
            required
            disabled={pending}
            aria-describedby={`${id}-frames-help`}
          />
          <p id={`${id}-frames-help`} className="text-sm text-muted-foreground">
            Selecciona entre 2 y 120 imágenes en orden de giro. Máximo 20 MiB por imagen y 100 MiB
            en total.
          </p>
        </div>
      ) : null}
      {mediaType === "MODEL_3D" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${id}-glb`}>Modelo GLB 2.0 autocontenido</Label>
            <Input
              id={`${id}-glb`}
              name="glb"
              type="file"
              accept=".glb,model/gltf-binary"
              required
              disabled={pending}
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
              disabled={pending}
              aria-describedby={`${id}-usdz-help`}
            />
            <p id={`${id}-usdz-help`} className="text-sm text-muted-foreground">
              Máximo 25 MiB. Se validan la etapa raíz y todas las texturas embebidas.
            </p>
          </div>
        </div>
      ) : null}
      <Button type="submit" disabled={!hydrated || pending}>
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

export function CatalogMediaEditForm({
  productId,
  mediaId,
  altText,
  position,
  maxPosition,
}: {
  productId: string;
  mediaId: string;
  altText: string;
  position: number;
  maxPosition: number;
}) {
  const [state, action, pending] = useActionState(updateCatalogMediaAction, initialActionState);
  const hydrated = useHydrated();
  const values = state.status === "error" ? state.values : undefined;
  const currentAlt = values?.altText ?? altText;
  const currentPosition = values?.position ?? String(position);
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
        className="space-y-3"
      >
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="mediaId" value={mediaId} />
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
        <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : "Guardar texto y orden"}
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
