import { CmsMediaService, CmsNotFoundError, CmsValidationError } from "@mundonettech/cms";
import { hasAdminPermission, maskEmail, maskName } from "@mundonettech/core";
import { Image as ImageIcon, Layers, Sparkles } from "lucide-react";
import { z } from "zod";

import {
  CmsMediaUploadTrigger,
  MediaLibraryWorkspace,
  type SerializedCmsMediaItem,
} from "@/components/admin/cms/media-library-workspace";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { resolveCatalogMediaUrl } from "@/components/catalog/media-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDatabase } from "@/lib/db";
import { getPublicMediaOrigin } from "@/lib/env";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Mediateca CMS" };

const byteFormatter = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
const numberFormatter = new Intl.NumberFormat("es-CO");

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${byteFormatter.format(bytes)} B`;
  if (bytes < 1024 * 1024) return `${byteFormatter.format(bytes / 1024)} KB`;
  return `${byteFormatter.format(bytes / (1024 * 1024))} MB`;
}

function mediaHref(q: string, cursor?: string): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (cursor) params.set("cursor", cursor);
  const qs = params.toString();
  return qs ? `/admin/medios?${qs}` : "/admin/medios";
}

export default async function CmsMediaPage({ searchParams }: PageProps<"/admin/medios">) {
  const session = await requireAdminPage("content:read");
  const raw = await searchParams;
  const q =
    typeof raw.q === "string"
      ? raw.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 120)
      : "";
  const rawCursor =
    typeof raw.cursor === "string" && raw.cursor.trim() ? raw.cursor.trim() : undefined;
  const db = getDatabase();
  const mediaService = new CmsMediaService(db, null);

  let cursorWarning: string | null = null;
  let activeCursor = rawCursor;
  let result: Awaited<ReturnType<CmsMediaService["list"]>>;
  const totalMediaCount = await db.cmsMedia.count({ where: { deletedAt: null } });

  if (q) {
    const pageLimit = 24;
    const where = {
      deletedAt: null,
      OR: [
        { originalFilename: { contains: q, mode: "insensitive" as const } },
        { altText: { contains: q, mode: "insensitive" as const } },
      ],
    };
    if (activeCursor) {
      const validUuid = z.string().uuid().safeParse(activeCursor).success;
      const cursorRow = validUuid
        ? await db.cmsMedia.findFirst({
            where: { id: activeCursor, ...where },
            select: { id: true },
          })
        : null;
      if (!cursorRow) {
        cursorWarning =
          "El marcador de paginación ya no es válido; te mostramos el inicio de la mediateca.";
        activeCursor = undefined;
      }
    }
    const rows = await db.cmsMedia.findMany({
      where,
      include: { createdBy: { select: { id: true, displayName: true, email: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageLimit + 1,
      ...(activeCursor ? { cursor: { id: activeCursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, pageLimit).map((media) => ({
      ...media,
      createdBy: {
        ...media.createdBy,
        displayName: maskName(media.createdBy.displayName),
        email: maskEmail(media.createdBy.email),
      },
    }));
    result = {
      items: page,
      nextCursor: rows.length > pageLimit ? (page.at(-1)?.id ?? null) : null,
    };
  } else {
    try {
      result = await mediaService.list({
        limit: 24,
        ...(activeCursor ? { cursor: activeCursor } : {}),
      });
    } catch (error) {
      if (error instanceof CmsValidationError || error instanceof CmsNotFoundError) {
        cursorWarning =
          "El marcador de paginación ya no es válido; te mostramos el inicio de la mediateca.";
        activeCursor = undefined;
        result = await mediaService.list({ limit: 24 });
      } else {
        throw error;
      }
    }
  }

  const canWrite = hasAdminPermission(session.profile.role, "content:write");
  const origin = getPublicMediaOrigin();
  const serializedItems: SerializedCmsMediaItem[] = result.items.map((media) => ({
    id: media.id,
    src: resolveCatalogMediaUrl(media.storageKey, origin),
    altText: media.altText,
    originalFilename: media.originalFilename,
    width: media.width,
    height: media.height,
    mimeType: media.mimeType,
    byteSizeLabel: formatByteSize(media.byteSize),
    derivativeCount: Array.isArray(media.derivatives) ? media.derivatives.length : 0,
    authorMaskedEmail: media.createdBy.email,
  }));
  const totalDerivativesInView = serializedItems.reduce(
    (sum, item) => sum + item.derivativeCount,
    0,
  );

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        backHref="/admin/paginas"
        backLabel="Volver al contenido"
        eyebrow="Activos digitales"
        title="Mediateca"
        description="Imágenes procesadas de forma segura, almacenadas en R2 y auditadas."
        actions={canWrite ? <CmsMediaUploadTrigger /> : undefined}
      />

      <section aria-label="Resumen de mediateca" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Activos en biblioteca"
          value={numberFormatter.format(totalMediaCount)}
          hint="Imágenes activas en Cloudflare R2"
          icon={<ImageIcon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="En esta vista"
          value={numberFormatter.format(serializedItems.length)}
          tone="info"
          hint={q ? `Filtrado por «${q}»` : "Hasta 24 activos por página"}
          icon={<Layers className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Derivados optimizados"
          value={numberFormatter.format(totalDerivativesInView)}
          tone="success"
          hint="Formatos AVIF/WebP en los activos visibles"
          icon={<Sparkles className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {cursorWarning ? (
        <AdminNoticeBanner tone="destructive" role="alert">
          {cursorWarning}
        </AdminNoticeBanner>
      ) : null}

      {raw.archived === "1" ? (
        <AdminNoticeBanner tone="success" role="status">
          Activo archivado sin borrar su objeto ni el historial editorial.
        </AdminNoticeBanner>
      ) : null}

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">Vista de solo lectura.</AdminNoticeBanner>
      )}

      <AdminFilterBar
        action="/admin/medios"
        formKey={q}
        clearHref={q ? "/admin/medios" : undefined}
        clearLabel="Limpiar"
      >
        <div className="min-w-60 flex-1">
          <label htmlFor="cms-media-q" className="sr-only">
            Buscar en la mediateca
          </label>
          <Input
            id="cms-media-q"
            name="q"
            defaultValue={q}
            maxLength={120}
            placeholder="Nombre de archivo o texto alternativo"
          />
        </div>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {serializedItems.length ? (
        <MediaLibraryWorkspace items={serializedItems} canWrite={canWrite} />
      ) : (
        <AdminEmptyState
          title={q ? "No hay activos con estos criterios" : "La mediateca está vacía"}
          description={
            q
              ? "Prueba con otro término o limpia el filtro de búsqueda."
              : "Sube una imagen real para crear sus derivados AVIF/WebP."
          }
        />
      )}

      <AdminPagination
        mode="cursor"
        ariaLabel="Paginación de mediateca"
        firstHref={activeCursor ? mediaHref(q) : undefined}
        firstLabel="Volver al inicio"
        nextHref={result.nextCursor ? mediaHref(q, result.nextCursor) : undefined}
      />
    </div>
  );
}
