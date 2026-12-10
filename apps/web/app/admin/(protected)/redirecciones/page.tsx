import { hasAdminPermission } from "@mundonettech/core";
import { UrlRedirectService } from "@mundonettech/db";
import { CheckCircle2, ExternalLink, Route, SlidersHorizontal } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
  RedirectCreateTrigger,
  RedirectsWorkspace,
  type SerializedRedirectRow,
} from "@/components/admin/cms/redirects-workspace";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata: Metadata = { title: "Redirecciones" };

const numberFormatter = new Intl.NumberFormat("es-CO");
const bogotaFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

function redirectHref(q: string, active: boolean | undefined, page: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (active !== undefined) params.set("active", String(active));
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/admin/redirecciones?${qs}` : "/admin/redirecciones";
}

export default async function RedirectsPage({ searchParams }: PageProps<"/admin/redirecciones">) {
  const [session, query] = await Promise.all([requireAdminPage("content:read"), searchParams]);
  const q =
    typeof query.q === "string"
      ? query.q
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 200)
      : "";
  const active = query.active === "true" ? true : query.active === "false" ? false : undefined;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const redirectService = new UrlRedirectService(getDatabase());
  const [result, activeEdges] = await Promise.all([
    redirectService.list({
      ...(q ? { q } : {}),
      ...(active === undefined ? {} : { active }),
      page,
      pageSize: 30,
    }),
    redirectService.listActive(),
  ]);
  const canWrite = hasAdminPermission(session.profile.role, "content:write");

  const serializedRedirects: SerializedRedirectRow[] = result.items.map((redirect) => ({
    id: redirect.id,
    fromPath: redirect.fromPath,
    toPath: redirect.toPath,
    statusCode: redirect.statusCode,
    active: redirect.active,
    updatedAtLabel: bogotaFormatter.format(redirect.updatedAt),
    updatedAtMs: redirect.updatedAt.getTime(),
  }));

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        backHref="/admin/paginas"
        backLabel="Volver al contenido"
        eyebrow="Rutas y SEO"
        title="Redirecciones persistentes"
        description="Rutas locales seguras, control automático de ciclos y actualización inmediata en la tienda."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite ? <RedirectCreateTrigger edges={activeEdges} /> : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/sitemap.xml" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span>Ver sitemap</span>
              </Link>
            </Button>
          </div>
        }
      />

      <section aria-label="Resumen de redirecciones" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Redirecciones filtradas"
          value={numberFormatter.format(result.total)}
          hint={`Página ${numberFormatter.format(result.page)} de ${numberFormatter.format(result.totalPages)}`}
          icon={<Route className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Activas en tienda"
          value={numberFormatter.format(activeEdges.length)}
          tone="success"
          hint="Evaluadas en tiempo real con protección de ciclos"
          icon={<CheckCircle2 className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="En esta página"
          value={numberFormatter.format(serializedRedirects.length)}
          tone="info"
          hint="Abre cualquier regla en panel lateral para editar"
          icon={<SlidersHorizontal className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura: tu rol no permite modificar redirecciones.
        </AdminNoticeBanner>
      )}

      <AdminFilterBar
        action="/admin/redirecciones"
        formKey={`${q}|${active === undefined ? "" : String(active)}`}
        clearHref={q || active !== undefined ? "/admin/redirecciones" : undefined}
        clearLabel="Limpiar"
        summary={`${result.total} ${result.total === 1 ? "redirección" : "redirecciones"}`}
        gridClassName="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:flex sm:flex-wrap"
      >
        <div className="col-span-2 min-w-0 sm:col-span-1 sm:min-w-60 sm:flex-1">
          <label htmlFor="redirect-search" className="sr-only">
            Buscar redirecciones
          </label>
          <Input
            id="redirect-search"
            name="q"
            defaultValue={q}
            maxLength={200}
            placeholder="Ruta de origen o destino"
          />
        </div>
        <Select
          name="active"
          defaultValue={active === undefined ? "" : String(active)}
          aria-label="Filtrar por estado"
          fullWidth={false}
        >
          <option value="">Todos los estados</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {serializedRedirects.length ? (
        <RedirectsWorkspace
          redirects={serializedRedirects}
          edges={activeEdges}
          canWrite={canWrite}
        />
      ) : (
        <AdminEmptyState
          title="No hay redirecciones con estos criterios"
          description="Cambia los filtros o crea una ruta si tu rol lo permite."
        />
      )}

      {result.total > 0 ? (
        <AdminPagination
          ariaLabel="Paginación de redirecciones"
          page={result.page}
          totalPages={result.totalPages}
          previousHref={result.page > 1 ? redirectHref(q, active, result.page - 1) : undefined}
          nextHref={
            result.page < result.totalPages ? redirectHref(q, active, result.page + 1) : undefined
          }
        />
      ) : null}
    </div>
  );
}
