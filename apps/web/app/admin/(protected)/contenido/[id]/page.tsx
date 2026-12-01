import { CmsService, type CmsBlockType } from "@mundonettech/cms";
import { hasAdminPermission, maskEmail, maskName } from "@mundonettech/core";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CmsDetailTabs } from "@/components/admin/cms-detail-tabs";
import {
  CmsAddBlockForm,
  CmsArchivePageForm,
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
import {
  AdminCard,
  AdminEmptyState,
  AdminPageHeader,
  AdminStatusBadge,
  StorefrontVisibilityChip,
  type StorefrontVisibilityState,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { getPreviewCmsPage } from "@/lib/cms";
import { getCmsOpenGraphImage } from "@/lib/cms-media";
import { getDatabase } from "@/lib/db";
import { getPublicMediaOrigin } from "@/lib/env";
import { requireAdminPage } from "@/lib/security/admin-auth";
import { getCanonicalStorefrontTokens } from "@/lib/storefront-tokens";

export const metadata = { title: "Editar contenido" };

const pageStatusLabels = {
  DRAFT: "Borrador",
  SCHEDULED: "Programada",
  PUBLISHED: "Publicada",
  ARCHIVED: "Archivada",
} as const;

const versionStatusLabels = {
  DRAFT: "Borrador",
  SCHEDULED: "Programada",
  PUBLISHED: "Publicada",
} as const;

const blockTypeLabels: Record<CmsBlockType, string> = {
  HERO: "Portada principal",
  RICH_TEXT: "Texto editorial",
  IMAGE: "Imagen destacada",
  CTA: "Llamado a la acción",
  PRODUCT_GRID: "Grilla de productos",
  FAQ: "Preguntas frecuentes",
};

const bogotaFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

function cmsVisibilityState(
  status: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED",
): StorefrontVisibilityState {
  if (status === "PUBLISHED") return "LIVE";
  return status;
}

export default async function CmsPageDetail({
  params,
  searchParams,
}: PageProps<"/admin/contenido/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await requireAdminPage("content:read");
  const page = await new CmsService(getDatabase()).getPage(id);
  if (!page) notFound();

  const canWrite = hasAdminPermission(session.profile.role, "content:write");
  const ids = page.blocks.map((block) => block.id);
  const justCreated = query.created === "1";
  const [previewPage, tokens] = await Promise.all([
    getPreviewCmsPage(page.slug),
    getCanonicalStorefrontTokens(),
  ]);
  const openGraphImage = previewPage
    ? getCmsOpenGraphImage(previewPage, getPublicMediaOrigin())
    : null;

  const pagePanel = (
    <div className="min-w-0 space-y-6">
      {canWrite ? (
        <AdminCard headingId="cms-page-form" title="Metadatos y SEO">
          <CmsPageForm
            page={{
              id: page.id,
              slug: page.slug,
              title: page.title,
              seoTitle: page.seoTitle,
              seoDescription: page.seoDescription,
            }}
            openGraphImage={openGraphImage}
            tokens={tokens}
          />
        </AdminCard>
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">
            Vista de solo lectura: tu rol no permite modificar contenido.
          </p>
        </AdminCard>
      )}
      {canWrite ? (
        <AdminCard headingId="cms-page-actions" title="Publicación y estado">
          <div className="flex flex-wrap gap-4">
            <CmsPublishPageForm pageId={page.id} />
            {page.status === "DRAFT" || page.status === "SCHEDULED" ? (
              <CmsSchedulePageForm pageId={page.id} />
            ) : null}
            {page.status !== "ARCHIVED" ? <CmsArchivePageForm pageId={page.id} /> : null}
          </div>
        </AdminCard>
      ) : null}
    </div>
  );

  const blocksPanel = (
    <div className="min-w-0 space-y-6">
      <AdminCard headingId="blocks-title" title="Bloques y versiones">
        <div className="space-y-5">
          {page.blocks.map((block, index) => {
            const latest = block.versions[0];
            const blockLabel =
              blockTypeLabels[block.blockType as CmsBlockType] ?? String(block.blockType);
            const blockSuffix = ` (${blockLabel}, posición ${block.position + 1})`;
            return (
              <article
                key={block.id}
                id={`block-${block.id}`}
                className="min-w-0 scroll-mt-24 space-y-5 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold">
                        {blockLabel} · posición {block.position + 1}
                      </h3>
                      <AdminStatusBadge
                        tone={block.isVisible ? "success" : "neutral"}
                        label={block.isVisible ? "Visible" : "Oculto"}
                        dot
                      />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {block.versions.length} versiones
                    </p>
                  </div>
                  {canWrite ? (
                    <div className="flex flex-wrap gap-2">
                      {index > 0 ? (
                        <CmsReorderForm
                          pageId={page.id}
                          blockIds={[
                            ...ids.slice(0, index - 1),
                            ids[index]!,
                            ids[index - 1]!,
                            ...ids.slice(index + 1),
                          ]}
                          label="Subir"
                          srSuffix={blockSuffix}
                        />
                      ) : null}
                      {index < ids.length - 1 ? (
                        <CmsReorderForm
                          pageId={page.id}
                          blockIds={[
                            ...ids.slice(0, index),
                            ids[index + 1]!,
                            ids[index]!,
                            ...ids.slice(index + 2),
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
                    </div>
                  ) : null}
                </div>
                {block.blockType === "HERO" || block.blockType === "IMAGE" ? (
                  <p className="text-xs text-muted-foreground">
                    Para asociar una imagen, copia su identificador desde la{" "}
                    <Link
                      href="/admin/contenido/medios"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      Mediateca
                    </Link>
                    .
                  </p>
                ) : null}
                {latest ? (
                  <div className="min-w-0 space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span>Versión {latest.version}</span>
                      <AdminStatusBadge
                        status={latest.status}
                        label={versionStatusLabels[latest.status]}
                        dot
                      />
                      {latest.effectiveAt ? (
                        <span className="text-xs text-muted-foreground">
                          vigencia {bogotaFormatter.format(latest.effectiveAt)}
                        </span>
                      ) : null}
                    </div>
                    <pre
                      tabIndex={0}
                      role="region"
                      aria-label="Contenido del bloque en formato JSON"
                      className="max-h-80 overflow-auto rounded-lg bg-secondary p-4 text-xs whitespace-pre-wrap outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {JSON.stringify(latest.content, null, 2)}
                    </pre>
                    {canWrite ? (
                      <>
                        <CmsNewVersionForm
                          blockId={block.id}
                          blockType={block.blockType as CmsBlockType}
                          content={JSON.stringify(latest.content, null, 2)}
                          srSuffix={blockSuffix}
                          tokens={tokens}
                        />
                        {latest.status !== "PUBLISHED" ? (
                          <div className="flex flex-wrap items-end gap-4">
                            <CmsPublishVersionForm versionId={latest.id} srSuffix={blockSuffix} />
                            <CmsScheduleVersionForm versionId={latest.id} srSuffix={blockSuffix} />
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No hay versiones registradas.</p>
                )}
                {block.versions.length > 1 ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">
                      Historial inmutable de versiones ({block.versions.length})
                    </summary>
                    <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                      {block.versions.map((version) => (
                        <li key={version.id}>
                          v{version.version} · {versionStatusLabels[version.status]}
                          {version.effectiveAt
                            ? ` (vigencia ${bogotaFormatter.format(version.effectiveAt)})`
                            : ""}{" "}
                          · {maskName(version.createdBy.displayName)} (
                          {maskEmail(version.createdBy.email)}) ·{" "}
                          {bogotaFormatter.format(version.createdAt)}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </article>
            );
          })}
          {page.blocks.length === 0 ? (
            <AdminEmptyState
              title="Sin bloques"
              description="La página no tiene bloques todavía."
            />
          ) : null}
        </div>
      </AdminCard>
      {canWrite ? (
        <AdminCard padding="none">
          <details>
            <summary className="cursor-pointer p-5 font-semibold">Añadir bloque</summary>
            <div className="p-5 pt-0">
              <CmsAddBlockForm pageId={page.id} tokens={tokens} />
            </div>
          </details>
        </AdminCard>
      ) : null}
    </div>
  );

  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        backHref="/admin/contenido"
        backLabel="Volver al contenido"
        eyebrow="Edición editorial"
        title={page.title}
        badge={
          <StorefrontVisibilityChip
            state={cmsVisibilityState(page.status)}
            publicHref={page.status === "PUBLISHED" ? `/pagina/${page.slug}` : undefined}
          />
        }
        meta={
          <>
            <span className="font-mono break-all">/pagina/{page.slug}</span> ·{" "}
            {pageStatusLabels[page.status]}
            {page.publishedAt
              ? ` · publicada ${bogotaFormatter.format(page.publishedAt)}`
              : page.scheduledFor
                ? ` · programada ${bogotaFormatter.format(page.scheduledFor)}`
                : ""}
          </>
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/contenido/medios">Mediateca</Link>
            </Button>
            {canWrite ? (
              <>
                {page.status === "PUBLISHED" ? (
                  <form method="post" action="/api/admin/live-edit/enable">
                    <input type="hidden" name="returnTo" value={`/pagina/${page.slug}`} />
                    <Button type="submit" variant="outline" size="sm">
                      Editar en tienda
                    </Button>
                  </form>
                ) : null}
                <Button asChild size="sm">
                  <Link href={`/pagina/${page.slug}?liveEdit=1`}>Abrir edición en vivo</Link>
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {justCreated ? (
        <AdminCard padding="compact">
          <p role="status" className="text-sm font-medium text-foreground">
            Página creada en borrador con su primer bloque versionado y cambio registrado en
            auditoría.
          </p>
        </AdminCard>
      ) : null}

      <AdminCard padding="compact" data-testid="cms-privacy-version-notice">
        <p className="text-sm text-foreground">
          <strong className="font-semibold">
            {/(privacidad|cookies|datos|legal)/i.test(`${page.slug} ${page.title}`)
              ? "Atención · página de privacidad/legal:"
              : "Recordatorio Ley 1581:"}
          </strong>{" "}
          si actualizas textos vinculados al aviso de privacidad o uso de cookies, actualiza la
          versión de la política de privacidad{" "}
          {hasAdminPermission(session.profile.role, "settings:read") ? (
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
            "coordinando con un rol autorizado en Configuración de tienda."
          )}
        </p>
      </AdminCard>

      {canWrite ? <CmsStepUp session={session} /> : null}
      <CmsDetailTabs
        pageContent={pagePanel}
        blocksContent={blocksPanel}
        blockCount={page.blocks.length}
      />
    </div>
  );
}
