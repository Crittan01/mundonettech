import type { CmsBlockView, CmsPageView } from "@mundonettech/cms";
import { hasAdminPermission } from "@mundonettech/core";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  CmsAddBlockForm,
  CmsNewVersionForm,
  CmsPageForm,
  CmsPublishPageForm,
  CmsPublishVersionForm,
  CmsReorderForm,
  CmsSchedulePageForm,
  CmsScheduleVersionForm,
  CmsVisibilityForm,
} from "@/components/admin/cms-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import { CmsPageRenderer } from "@/components/cms/cms-renderer";
import { getPreviewCmsPage, normalizeCmsSlug } from "@/lib/cms";
import { getCmsOpenGraphImage } from "@/lib/cms-media";
import { getPublicMediaOrigin } from "@/lib/env";
import {
  AdminAuthorizationError,
  getAdminSession,
  type AdminSession,
} from "@/lib/security/admin-auth";
import { getCanonicalStorefrontTokens } from "@/lib/storefront-tokens";

const pageStatusLabels = {
  DRAFT: "Borrador",
  SCHEDULED: "Programada",
  PUBLISHED: "Publicada",
  ARCHIVED: "Archivada",
} as const;

const blockTypeLabels: Record<CmsBlockView["type"], string> = {
  HERO: "Portada principal",
  RICH_TEXT: "Texto editorial",
  IMAGE: "Imagen destacada",
  CTA: "Llamado a la acción",
  PRODUCT_GRID: "Grilla de productos",
  FAQ: "Preguntas frecuentes",
};

export async function CmsLiveEditor({
  slug,
  publicPage,
}: {
  slug: string;
  publicPage: CmsPageView | null;
}) {
  const safeSlug = normalizeCmsSlug(slug);
  if (!safeSlug) notFound();

  let session: AdminSession;
  let page: CmsPageView | null;
  try {
    session = await getAdminSession({ permission: "content:write" });
    page = await getPreviewCmsPage(safeSlug, "content:write");
  } catch (error) {
    if (error instanceof AdminAuthorizationError) redirect(`/pagina/${safeSlug}`);
    throw error;
  }
  if (!page) {
    if (publicPage) redirect(`/pagina/${safeSlug}`);
    notFound();
  }
  const image = getCmsOpenGraphImage(page, getPublicMediaOrigin());
  const tokens = await getCanonicalStorefrontTokens();
  const blockIds = page.blocks.map((block) => block.id);
  const canReadSettings = hasAdminPermission(session.profile.role, "settings:read");

  return (
    <div className="min-w-0 space-y-10" data-live-edit="true">
      <header className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-primary">Edición en vivo</p>
            <h1 className="mt-1 text-3xl font-bold break-words">{page.title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {pageStatusLabels[page.status]} · Las versiones más recientes, incluidos borradores y
              bloques ocultos, solo son visibles en esta sesión editorial.
            </p>
          </div>
          <nav aria-label="Acciones de edición en vivo" className="flex flex-wrap gap-3 text-sm">
            <Link
              href={`/pagina/${page.slug}`}
              className="inline-flex min-h-11 items-center rounded-sm py-3 text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Salir de edición en vivo
            </Link>
            <Link
              href={`/admin/paginas/${page.id}`}
              className="inline-flex min-h-11 items-center rounded-sm py-3 text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Administración completa
            </Link>
          </nav>
        </div>
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-foreground">
          <strong>Recordatorio Ley 1581:</strong> si editas textos de privacidad o cookies, recuerda
          actualizar la versión de la política de privacidad{" "}
          {canReadSettings ? (
            <>
              en{" "}
              <Link
                href="/admin/configuracion#privacyPolicyVersion"
                className="font-semibold text-primary underline underline-offset-4"
              >
                Configuración de tienda
              </Link>
              .
            </>
          ) : (
            "coordinando con un rol con acceso a Configuración de tienda."
          )}
        </p>
        <CmsStepUp session={session} />
        {page.status !== "PUBLISHED" ? (
          <div className="flex flex-wrap items-end gap-4">
            <CmsPublishPageForm pageId={page.id} />
            {page.status === "DRAFT" || page.status === "SCHEDULED" ? (
              <CmsSchedulePageForm pageId={page.id} />
            ) : null}
          </div>
        ) : null}
      </header>

      <CmsPageForm
        page={{
          id: page.id,
          slug: page.slug,
          title: page.sourceTitle ?? page.title,
          seoTitle: page.sourceSeoTitle !== undefined ? page.sourceSeoTitle : page.seoTitle,
          seoDescription:
            page.sourceSeoDescription !== undefined
              ? page.sourceSeoDescription
              : page.seoDescription,
        }}
        openGraphImage={image}
        liveEdit
        tokens={tokens}
      />

      <section aria-labelledby="live-blocks-title" className="min-w-0 space-y-5">
        <div>
          <h2 id="live-blocks-title" className="text-2xl font-bold">
            Edición de bloques
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Guardar crea una versión inmutable nueva. Publica esa versión para llevarla al sitio;
            los cambios nunca modifican el historial.
          </p>
        </div>
        {page.blocks.map((block, index) => {
          const blockLabel = blockTypeLabels[block.type];
          const blockSuffix = ` (${blockLabel}, posición ${block.position + 1})`;
          return (
            <article
              key={block.id}
              className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold">
                  {blockLabel} · posición {block.position + 1} · v{block.version}
                </h3>
                <div className="flex flex-wrap items-end gap-3">
                  {index > 0 ? (
                    <CmsReorderForm
                      pageId={page.id}
                      blockIds={[
                        ...blockIds.slice(0, index - 1),
                        blockIds[index]!,
                        blockIds[index - 1]!,
                        ...blockIds.slice(index + 1),
                      ]}
                      label="Subir"
                      srSuffix={blockSuffix}
                    />
                  ) : null}
                  {index < blockIds.length - 1 ? (
                    <CmsReorderForm
                      pageId={page.id}
                      blockIds={[
                        ...blockIds.slice(0, index),
                        blockIds[index + 1]!,
                        blockIds[index]!,
                        ...blockIds.slice(index + 2),
                      ]}
                      label="Bajar"
                      srSuffix={blockSuffix}
                    />
                  ) : null}
                  <CmsVisibilityForm
                    blockId={block.id}
                    isVisible={block.isVisible}
                    srSuffix={blockSuffix}
                  />
                  {block.versionStatus !== "PUBLISHED" ? (
                    <>
                      <CmsPublishVersionForm versionId={block.versionId} srSuffix={blockSuffix} />
                      <CmsScheduleVersionForm versionId={block.versionId} srSuffix={blockSuffix} />
                    </>
                  ) : null}
                </div>
              </div>
              <CmsNewVersionForm
                blockId={block.id}
                blockType={block.type}
                content={JSON.stringify(block.sourceContent ?? block.content, null, 2)}
                srSuffix={blockSuffix}
                tokens={tokens}
              />
            </article>
          );
        })}
        {page.blocks.length === 0 ? (
          <p className="rounded-xl border border-border p-5 text-muted-foreground">
            No hay bloques versionados todavía. Añade el primer bloque a continuación.
          </p>
        ) : null}
        <details className="rounded-xl border border-border bg-card">
          <summary className="min-h-11 cursor-pointer p-4 font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            Añadir bloque
          </summary>
          <div className="p-4 pt-0">
            <CmsAddBlockForm pageId={page.id} tokens={tokens} />
          </div>
        </details>
      </section>

      <section
        aria-labelledby="live-preview-title"
        className="min-w-0 space-y-6 border-t border-border pt-10"
      >
        <div>
          <h2 id="live-preview-title" className="text-2xl font-bold">
            Vista previa de la última versión
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Esta salida usa el mismo motor de presentación, catálogo y mediateca que la tienda
            pública.
          </p>
        </div>
        <CmsPageRenderer page={page} preview />
      </section>
    </div>
  );
}
