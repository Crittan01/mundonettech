import { CmsService, type CmsBlockType } from "@mundonettech/cms";
import { hasAdminPermission, maskEmail, maskName } from "@mundonettech/core";
import { FileText, History, Layers } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CmsDetailTabs } from "@/components/admin/cms-detail-tabs";
import {
  CmsArchivePageForm,
  CmsPageForm,
  CmsPublishPageForm,
  CmsSchedulePageForm,
} from "@/components/admin/cms-forms";
import {
  PageBlocksWorkspace,
  type SerializedCmsBlock,
} from "@/components/admin/cms/page-blocks-workspace";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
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

const numberFormatter = new Intl.NumberFormat("es-CO");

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

function summarizeBlockContent(content: unknown): string {
  if (content && typeof content === "object" && !Array.isArray(content)) {
    const record = content as Record<string, unknown>;
    for (const key of ["heading", "title", "subheading", "body", "label", "altText", "markdown"]) {
      const candidate = record[key];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        const clean = candidate.replace(/\s+/g, " ").trim();
        return clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;
      }
    }
    const keys = Object.keys(record);
    if (keys.length > 0) {
      return `Bloque estructurado (${keys.slice(0, 4).join(", ")}${keys.length > 4 ? "…" : ""})`;
    }
  }
  return "Sin vista previa resumida — abre el editor lateral para ver o actualizar el contenido.";
}

export default async function CmsPageDetail({
  params,
  searchParams,
}: PageProps<"/admin/paginas/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await requireAdminPage("content:read");
  const page = await new CmsService(getDatabase()).getPage(id);
  if (!page) notFound();

  const canWrite = hasAdminPermission(session.profile.role, "content:write");
  const justCreated = query.created === "1";
  const [previewPage, tokens] = await Promise.all([
    getPreviewCmsPage(page.slug),
    getCanonicalStorefrontTokens(),
  ]);
  const openGraphImage = previewPage
    ? getCmsOpenGraphImage(previewPage, getPublicMediaOrigin())
    : null;

  const totalVersionsCount = page.blocks.reduce((sum, block) => sum + block.versions.length, 0);
  const visibleBlocksCount = page.blocks.filter((block) => block.isVisible).length;

  const serializedBlocks: SerializedCmsBlock[] = page.blocks.map((block) => {
    const latest = block.versions[0] ?? null;
    const blockLabel = blockTypeLabels[block.blockType as CmsBlockType] ?? String(block.blockType);
    const srSuffix = ` (${blockLabel}, posición ${block.position + 1})`;
    const versions = block.versions.map((version) => ({
      id: version.id,
      version: version.version,
      status: version.status,
      statusLabel: versionStatusLabels[version.status],
      effectiveAtLabel: version.effectiveAt ? bogotaFormatter.format(version.effectiveAt) : null,
      createdAtLabel: bogotaFormatter.format(version.createdAt),
      authorSummary: `${maskName(version.createdBy.displayName)} (${maskEmail(version.createdBy.email)})`,
    }));
    return {
      id: block.id,
      blockType: block.blockType as CmsBlockType,
      blockLabel,
      position: block.position,
      isVisible: block.isVisible,
      srSuffix,
      previewSummary: latest ? summarizeBlockContent(latest.content) : "Sin versiones registradas.",
      latestVersion: versions[0] ?? null,
      latestContentJson: latest ? JSON.stringify(latest.content, null, 2) : null,
      versions,
    };
  });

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
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura: tu rol no permite modificar contenido.
        </AdminNoticeBanner>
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
    <PageBlocksWorkspace
      pageId={page.id}
      blocks={serializedBlocks}
      canWrite={canWrite}
      tokens={tokens}
    />
  );

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        backHref="/admin/paginas"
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
              <Link href="/admin/medios">Mediateca</Link>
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

      <section aria-label="Resumen editorial de la página" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Estado editorial"
          value={pageStatusLabels[page.status]}
          hint={`/pagina/${page.slug}`}
          icon={<FileText className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Bloques visibles"
          value={`${numberFormatter.format(visibleBlocksCount)} / ${numberFormatter.format(page.blocks.length)}`}
          tone={visibleBlocksCount > 0 ? "success" : "warning"}
          hint="Ordenables y versionados por separado"
          icon={<Layers className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Versiones registradas"
          value={numberFormatter.format(totalVersionsCount)}
          tone="info"
          hint="Historial inmutable auditable por bloque"
          icon={<History className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {justCreated ? (
        <AdminNoticeBanner tone="success" role="status">
          Página creada en borrador con su primer bloque versionado y cambio registrado en
          auditoría.
        </AdminNoticeBanner>
      ) : null}

      <AdminNoticeBanner
        tone={
          /(privacidad|cookies|datos|legal)/i.test(`${page.slug} ${page.title}`)
            ? "warning"
            : "info"
        }
        data-testid="cms-privacy-version-notice"
      >
        <strong className="font-semibold text-foreground">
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
      </AdminNoticeBanner>

      {canWrite ? <CmsStepUp session={session} /> : null}
      <CmsDetailTabs
        pageContent={pagePanel}
        blocksContent={blocksPanel}
        blockCount={page.blocks.length}
      />
    </div>
  );
}
