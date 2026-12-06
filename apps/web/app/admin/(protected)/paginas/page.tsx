import { CmsService } from "@mundonettech/cms";
import { hasAdminPermission } from "@mundonettech/core";
import Link from "next/link";

import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  StorefrontVisibilityChip,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type StorefrontVisibilityState,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Contenido editorial" };

const bogotaFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

const numberFormatter = new Intl.NumberFormat("es-CO");

const contentColumns: readonly AdminDataTableColumn[] = [
  { key: "title", header: "Página", sortable: true, hideOnMobile: true },
  { key: "slug", header: "Ruta pública", sortable: true, mono: true, hideOnMobile: true },
  { key: "visibility", header: "Visibilidad", sortable: true, hideOnMobile: true },
  { key: "structure", header: "Bloques / Versiones", sortable: true },
  { key: "updatedAt", header: "Actualizada", sortable: true },
];

function cmsVisibilityState(
  status: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED",
): StorefrontVisibilityState {
  if (status === "PUBLISHED") return "LIVE";
  return status;
}

function contentHref(q: string, status: string | undefined, page: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/admin/paginas?${qs}` : "/admin/paginas";
}

export default async function AdminContentPage({ searchParams }: PageProps<"/admin/paginas">) {
  const session = await requireAdminPage("content:read");
  const raw = await searchParams;
  const q =
    typeof raw.q === "string"
      ? raw.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 100)
      : "";
  const status = ["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"].includes(String(raw.status))
    ? (raw.status as "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED")
    : undefined;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(raw.page ?? "1"), 10) || 1));
  const result = await new CmsService(getDatabase()).listPages({
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    page,
    pageSize: 20,
  });
  const canWrite = hasAdminPermission(session.profile.role, "content:write");
  const publishedInPage = result.items.filter((item) => item.status === "PUBLISHED").length;
  const scheduledInPage = result.items.filter((item) => item.status === "SCHEDULED").length;

  const rows: AdminDataTableRow[] = result.items.map((item) => {
    const versionCount = item.blocks.reduce((total, block) => total + block.versions.length, 0);
    const chip = (
      <StorefrontVisibilityChip
        state={cmsVisibilityState(item.status)}
        publicHref={item.status === "PUBLISHED" ? `/pagina/${item.slug}` : undefined}
      />
    );
    return {
      id: item.id,
      mobileTitle: (
        <Link
          href={`/admin/paginas/${item.id}`}
          className="text-primary underline underline-offset-4"
        >
          {item.title}
        </Link>
      ),
      mobileSubtitle: <span className="font-mono break-all">/pagina/{item.slug}</span>,
      mobileBadge: chip,
      sortValues: {
        title: item.title,
        slug: item.slug,
        visibility: item.status,
        structure: item.blocks.length * 1000 + versionCount,
        updatedAt: item.updatedAt.getTime(),
      },
      cells: {
        title: (
          <Link
            href={`/admin/paginas/${item.id}`}
            className="font-semibold text-primary underline underline-offset-4"
          >
            {item.title}
          </Link>
        ),
        slug: <span className="break-all">/pagina/{item.slug}</span>,
        visibility: chip,
        structure: `${item.blocks.length} bloques · ${versionCount} versiones`,
        updatedAt: bogotaFormatter.format(item.updatedAt),
      },
    };
  });

  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        eyebrow="CMS editorial"
        title="Páginas CMS"
        description="Páginas, bloques, versiones y publicación programada."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/medios">Mediateca</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/redirecciones">Redirecciones</Link>
            </Button>
            {canWrite ? (
              <>
                <form method="post" action="/api/admin/live-edit/enable">
                  <input type="hidden" name="returnTo" value="/" />
                  <Button type="submit" variant="outline" data-testid="enable-live-edit-button">
                    Activar modo edición en tienda
                  </Button>
                </form>
                <Button asChild>
                  <Link href="/admin/paginas/nuevo">Crear página</Link>
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <AdminCard padding="compact" data-testid="cms-privacy-version-notice">
        <p className="text-sm text-foreground">
          <strong className="font-semibold">Cumplimiento Ley 1581:</strong> si modificas avisos de
          privacidad, cookies o tratamiento de datos, recuerda actualizar la versión de la política
          de privacidad{" "}
          {hasAdminPermission(session.profile.role, "settings:read") ? (
            <>
              en{" "}
              <Link
                href="/admin/configuracion#privacyPolicyVersion"
                className="font-semibold text-primary underline underline-offset-4"
              >
                Configuración de tienda
              </Link>{" "}
              para solicitar re-consentimiento en la tienda.
            </>
          ) : (
            "coordinando con un rol autorizado en Configuración de tienda para solicitar re-consentimiento."
          )}
        </p>
      </AdminCard>

      <section aria-label="Resumen editorial" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Páginas filtradas"
          value={numberFormatter.format(result.total)}
          tone="primary"
          hint={`Página ${result.page} de ${result.totalPages}`}
        />
        <AdminKpiCard
          label="Publicadas en vista"
          value={numberFormatter.format(publishedInPage)}
          tone={publishedInPage > 0 ? "success" : "neutral"}
          hint="Visibles en tienda"
        />
        <AdminKpiCard
          label="Programadas en vista"
          value={numberFormatter.format(scheduledInPage)}
          tone={scheduledInPage > 0 ? "info" : "neutral"}
          hint="Pendientes de publicación"
        />
      </section>

      <AdminFilterBar
        action="/admin/paginas"
        formKey={`${q}|${status ?? ""}`}
        clearHref={q || status ? "/admin/paginas" : undefined}
        clearLabel="Limpiar"
        summary={`${numberFormatter.format(result.total)} ${result.total === 1 ? "página" : "páginas"}`}
      >
        <LabelledSearch value={q} />
        <Select
          name="status"
          defaultValue={status ?? ""}
          aria-label="Filtrar por estado editorial"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          <option value="DRAFT">Borradores</option>
          <option value="SCHEDULED">Programadas</option>
          <option value="PUBLISHED">Publicadas</option>
          <option value="ARCHIVED">Archivadas</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {result.items.length ? (
        <AdminDataTable
          caption="Listado de páginas editoriales"
          ariaLabel="Páginas editoriales"
          columns={contentColumns}
          rows={rows}
        />
      ) : (
        <AdminEmptyState
          title="No hay páginas con estos criterios"
          description="Cambia los filtros o crea una página si tu rol lo permite."
        />
      )}

      {result.total > 0 ? (
        <nav aria-label="Paginación editorial" className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={contentHref(q, status, result.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={contentHref(q, status, result.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function LabelledSearch({ value }: { value: string }) {
  return (
    <div className="min-w-56 flex-1">
      <label htmlFor="content-search" className="sr-only">
        Buscar contenido
      </label>
      <Input
        id="content-search"
        name="q"
        defaultValue={value}
        maxLength={100}
        placeholder="Título o slug"
      />
    </div>
  );
}
