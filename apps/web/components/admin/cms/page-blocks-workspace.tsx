"use client";

import type { CmsBlockType, CmsTokens } from "@mundonettech/cms";
import { History, Layers, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  CmsAddBlockForm,
  CmsNewVersionForm,
  CmsPublishVersionForm,
  CmsReorderForm,
  CmsScheduleVersionForm,
  CmsVisibilityForm,
} from "@/components/admin/cms-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedCmsVersion {
  readonly id: string;
  readonly version: number;
  readonly status: "DRAFT" | "SCHEDULED" | "PUBLISHED";
  readonly statusLabel: string;
  readonly effectiveAtLabel: string | null;
  readonly createdAtLabel: string;
  readonly authorSummary: string;
}

export interface SerializedCmsBlock {
  readonly id: string;
  readonly blockType: CmsBlockType;
  readonly blockLabel: string;
  readonly position: number;
  readonly isVisible: boolean;
  readonly srSuffix: string;
  readonly previewSummary: string;
  readonly latestVersion: SerializedCmsVersion | null;
  readonly latestContentJson: string | null;
  readonly versions: readonly SerializedCmsVersion[];
}

export function PageBlocksWorkspace({
  pageId,
  blocks,
  canWrite,
  tokens,
}: {
  readonly pageId: string;
  readonly blocks: readonly SerializedCmsBlock[];
  readonly canWrite: boolean;
  readonly tokens: CmsTokens;
}) {
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [addBlockOpen, setAddBlockOpen] = useState(false);
  const blockIds = useMemo(() => blocks.map((block) => block.id), [blocks]);
  const selectedBlock = useMemo(
    () => (selectedBlockId ? (blocks.find((item) => item.id === selectedBlockId) ?? null) : null),
    [blocks, selectedBlockId],
  );

  return (
    <div className="min-w-0 space-y-6">
      <AdminCard
        headingId="blocks-title"
        title="Bloques y versiones"
        description="Ordena la estructura de la página y abre cualquier bloque en el panel lateral para crear nuevas versiones, publicar o consultar su historial inmutable."
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              data-testid="cms-add-block-open"
              onClick={() => setAddBlockOpen(true)}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Añadir bloque</span>
            </Button>
          ) : undefined
        }
      >
        {blocks.length === 0 ? (
          <AdminEmptyState title="Sin bloques" description="La página no tiene bloques todavía." />
        ) : (
          <div className="space-y-3">
            {blocks.map((block, index) => (
              <article
                key={block.id}
                id={`block-${block.id}`}
                className="mnt-admin-surface min-w-0 scroll-mt-24 rounded-xl border border-border/80 bg-secondary/20 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-accent text-primary"
                      >
                        <Layers className="size-3.5" />
                      </span>
                      <h3 className="text-base font-semibold text-foreground">
                        {block.blockLabel} · posición {block.position + 1}
                      </h3>
                      <AdminStatusBadge
                        tone={block.isVisible ? "success" : "neutral"}
                        label={block.isVisible ? "Visible" : "Oculto"}
                        dot
                      />
                      {block.latestVersion ? (
                        <AdminStatusBadge
                          status={block.latestVersion.status}
                          label={`v${block.latestVersion.version} · ${block.latestVersion.statusLabel}`}
                          dot
                        />
                      ) : null}
                    </div>
                    <p className="line-clamp-2 text-sm text-muted-foreground">
                      {block.previewSummary}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {block.versions.length}{" "}
                      {block.versions.length === 1 ? "versión registrada" : "versiones registradas"}
                      {block.latestVersion?.effectiveAtLabel
                        ? ` · vigencia ${block.latestVersion.effectiveAtLabel}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canWrite ? (
                      <>
                        {index > 0 ? (
                          <CmsReorderForm
                            pageId={pageId}
                            blockIds={[
                              ...blockIds.slice(0, index - 1),
                              blockIds[index]!,
                              blockIds[index - 1]!,
                              ...blockIds.slice(index + 1),
                            ]}
                            label="Subir"
                            srSuffix={block.srSuffix}
                          />
                        ) : null}
                        {index < blockIds.length - 1 ? (
                          <CmsReorderForm
                            pageId={pageId}
                            blockIds={[
                              ...blockIds.slice(0, index),
                              blockIds[index + 1]!,
                              blockIds[index]!,
                              ...blockIds.slice(index + 2),
                            ]}
                            label="Bajar"
                            srSuffix={block.srSuffix}
                          />
                        ) : null}
                        <CmsVisibilityForm
                          blockId={block.id}
                          isVisible={block.isVisible}
                          srSuffix={block.srSuffix}
                        />
                      </>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={`cms-block-edit-${block.id}`}
                      onClick={() => setSelectedBlockId(block.id)}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      <span>{canWrite ? "Editar contenido" : "Ver contenido"}</span>
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </AdminCard>

      <AdminSlideOver
        open={selectedBlock !== null}
        onClose={() => setSelectedBlockId(null)}
        width="lg"
        eyebrow="Editor de bloque versionado"
        title={
          selectedBlock
            ? `${selectedBlock.blockLabel} · posición ${selectedBlock.position + 1}`
            : ""
        }
        subtitle={
          selectedBlock?.latestVersion
            ? `Versión actual v${selectedBlock.latestVersion.version} (${selectedBlock.latestVersion.statusLabel}) · ${selectedBlock.versions.length} en historial`
            : undefined
        }
        badge={
          selectedBlock ? (
            <AdminStatusBadge
              tone={selectedBlock.isVisible ? "success" : "neutral"}
              label={selectedBlock.isVisible ? "Visible" : "Oculto"}
              dot
            />
          ) : undefined
        }
        testId="cms-block-editor-drawer"
        closeLabel="Cerrar editor de bloque"
      >
        {selectedBlock ? (
          <div className="space-y-6">
            {selectedBlock.blockType === "HERO" || selectedBlock.blockType === "IMAGE" ? (
              <p className="rounded-xl border border-border/80 bg-secondary/35 p-3 text-xs text-muted-foreground">
                Para asociar una imagen, copia su identificador desde la{" "}
                <Link
                  href="/admin/medios"
                  className="font-semibold text-primary underline underline-offset-4"
                >
                  Mediateca
                </Link>
                .
              </p>
            ) : null}

            {selectedBlock.latestVersion && selectedBlock.latestContentJson ? (
              <div className="space-y-5">
                {canWrite ? (
                  <>
                    <CmsNewVersionForm
                      key={selectedBlock.id}
                      blockId={selectedBlock.id}
                      blockType={selectedBlock.blockType}
                      content={selectedBlock.latestContentJson}
                      srSuffix={selectedBlock.srSuffix}
                      tokens={tokens}
                    />
                    {selectedBlock.latestVersion.status !== "PUBLISHED" ? (
                      <div className="flex flex-wrap items-end gap-4 border-t border-border pt-4">
                        <CmsPublishVersionForm
                          versionId={selectedBlock.latestVersion.id}
                          srSuffix={selectedBlock.srSuffix}
                        />
                        <CmsScheduleVersionForm
                          versionId={selectedBlock.latestVersion.id}
                          srSuffix={selectedBlock.srSuffix}
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}

                <details className="rounded-xl border border-border/80 bg-secondary/25 p-3.5">
                  <summary className="cursor-pointer text-xs font-semibold text-foreground">
                    Ver JSON vigente (v{selectedBlock.latestVersion.version})
                  </summary>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label="Contenido del bloque en formato JSON"
                    className="mt-3 max-h-72 overflow-auto rounded-lg bg-card p-3 font-mono text-xs whitespace-pre-wrap outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {selectedBlock.latestContentJson}
                  </pre>
                </details>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No hay versiones registradas.</p>
            )}

            {selectedBlock.versions.length > 0 ? (
              <section
                aria-label="Historial inmutable de versiones"
                className="space-y-2.5 border-t border-border pt-4"
              >
                <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  <History className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Historial inmutable ({selectedBlock.versions.length})</span>
                </h3>
                <ul className="space-y-2 text-xs">
                  {selectedBlock.versions.map((version) => (
                    <li
                      key={version.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-card px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          v{version.version}
                        </span>
                        <AdminStatusBadge status={version.status} label={version.statusLabel} dot />
                        {version.effectiveAtLabel ? (
                          <span className="text-muted-foreground">
                            vigencia {version.effectiveAtLabel}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-muted-foreground">
                        {version.authorSummary} · {version.createdAtLabel}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </AdminSlideOver>

      <AdminSlideOver
        open={addBlockOpen}
        onClose={() => setAddBlockOpen(false)}
        width="lg"
        eyebrow="Estructura editorial"
        title="Añadir bloque"
        subtitle="El nuevo bloque se crea en borrador con versionado inmutable."
        testId="cms-add-block-drawer"
        closeLabel="Cerrar nuevo bloque"
      >
        <CmsAddBlockForm pageId={pageId} tokens={tokens} />
      </AdminSlideOver>
    </div>
  );
}
