"use client";

import { Check, Copy, Pencil, Upload } from "lucide-react";
import Image from "next/image";
import { useMemo, useState } from "react";

import { CmsMediaEditForm, CmsMediaUploadForm } from "@/components/admin/cms-forms";
import { AdminSlideOver, AdminStatusBadge } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedCmsMediaItem {
  readonly id: string;
  readonly src: string | null;
  readonly altText: string;
  readonly originalFilename: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly mimeType: string;
  readonly byteSizeLabel: string;
  readonly derivativeCount: number;
  readonly authorMaskedEmail: string;
}

export function CmsMediaUploadTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        data-testid="cms-media-upload-open"
        onClick={() => setOpen(true)}
      >
        <Upload className="size-4" aria-hidden="true" />
        <span>Subir imagen</span>
      </Button>
      <AdminSlideOver
        open={open}
        onClose={() => setOpen(false)}
        width="lg"
        eyebrow="Activos digitales CMS"
        title="Subir imagen a la mediateca"
        subtitle="Se generan derivados AVIF/WebP seguros, se valida el binario y se registra en auditoría."
        testId="cms-media-upload-drawer"
        closeLabel="Cerrar carga de imagen"
      >
        <CmsMediaUploadForm />
      </AdminSlideOver>
    </>
  );
}

export function MediaLibraryWorkspace({
  items,
  canWrite,
}: {
  readonly items: readonly SerializedCmsMediaItem[];
  readonly canWrite: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedMedia = useMemo(
    () => (selectedId ? (items.find((item) => item.id === selectedId) ?? null) : null),
    [items, selectedId],
  );

  async function copyAssetId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  }

  return (
    <>
      <section aria-label="Activos CMS" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((media) => (
          <article
            key={media.id}
            data-testid={`cms-media-card-${media.id}`}
            className="mnt-admin-surface flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card"
          >
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden border-b border-border/70 bg-secondary/50">
              {media.src ? (
                <Image
                  src={media.src}
                  alt={media.altText}
                  width={media.width ?? 640}
                  height={media.height ?? 480}
                  className="h-full w-full object-contain"
                  unoptimized
                />
              ) : (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  Configura el origen multimedia para visualizar este activo.
                </p>
              )}
            </div>

            <div className="flex flex-1 flex-col justify-between gap-3 p-4">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold break-all text-foreground">
                    {media.originalFilename}
                  </h2>
                  <AdminStatusBadge
                    tone="info"
                    label={`${media.derivativeCount} ${media.derivativeCount === 1 ? "derivado" : "derivados"}`}
                  />
                </div>
                <p className="line-clamp-2 text-xs text-muted-foreground">{media.altText}</p>
                <p className="text-[11px] text-muted-foreground">
                  {media.mimeType} · {media.byteSizeLabel} · {media.authorMaskedEmail}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/65 pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void copyAssetId(media.id)}
                >
                  {copiedId === media.id ? (
                    <>
                      <Check className="size-3.5 text-success" aria-hidden="true" />
                      <span>ID copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      <span>Copiar ID</span>
                    </>
                  )}
                </Button>
                {canWrite ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`cms-media-edit-${media.id}`}
                    onClick={() => setSelectedId(media.id)}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    <span>Gestionar</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </article>
        ))}
      </section>

      <AdminSlideOver
        open={selectedMedia !== null}
        onClose={() => setSelectedId(null)}
        width="md"
        eyebrow="Gestionar activo CMS"
        title={selectedMedia ? selectedMedia.originalFilename : ""}
        subtitle={
          selectedMedia
            ? `${selectedMedia.mimeType} · ${selectedMedia.byteSizeLabel} · ${selectedMedia.authorMaskedEmail}`
            : undefined
        }
        testId="cms-media-edit-drawer"
        closeLabel="Cerrar gestión de activo"
      >
        {selectedMedia ? (
          <div className="space-y-5">
            {selectedMedia.src ? (
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-border bg-secondary/50">
                <Image
                  src={selectedMedia.src}
                  alt={selectedMedia.altText}
                  width={selectedMedia.width ?? 640}
                  height={selectedMedia.height ?? 480}
                  className="h-full w-full object-contain"
                  unoptimized
                />
              </div>
            ) : null}
            <div className="rounded-xl border border-border/80 bg-secondary/35 p-3.5">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Identificador del activo (para bloques HERO / IMAGE)
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <code className="font-mono text-xs break-all text-foreground select-all">
                  {selectedMedia.id}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void copyAssetId(selectedMedia.id)}
                >
                  {copiedId === selectedMedia.id ? "Copiado" : "Copiar"}
                </Button>
              </div>
            </div>
            <CmsMediaEditForm
              key={selectedMedia.id}
              mediaId={selectedMedia.id}
              altText={selectedMedia.altText}
              filename={selectedMedia.originalFilename}
            />
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
