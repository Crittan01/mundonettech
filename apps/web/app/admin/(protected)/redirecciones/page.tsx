import { hasAdminPermission } from "@mundonettech/core";
import { UrlRedirectService } from "@mundonettech/db";
import type { Metadata } from "next";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { CreateRedirectForm, EditRedirectForm } from "@/components/admin/redirect-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata: Metadata = { title: "Redirecciones" };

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
  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        backHref="/admin/paginas"
        backLabel="Volver al contenido"
        eyebrow="Rutas y SEO"
        title="Redirecciones persistentes"
        description="Rutas locales seguras, control automático de ciclos y actualización inmediata en la tienda."
        actions={
          <Button asChild variant="outline">
            <Link href="/sitemap.xml">Ver sitemap</Link>
          </Button>
        }
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      {canWrite ? (
        <AdminCard padding="none">
          <details>
            <summary className="cursor-pointer p-5 font-semibold">Crear redirección</summary>
            <div className="p-4 pt-0 sm:p-5 sm:pt-0">
              <CreateRedirectForm edges={activeEdges} />
            </div>
          </details>
        </AdminCard>
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">
            Vista de solo lectura: tu rol no permite modificar redirecciones.
          </p>
        </AdminCard>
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

      {result.items.length ? (
        <section aria-label="Redirecciones registradas" className="space-y-4">
          {result.items.map((redirect) => (
            <article
              key={redirect.id}
              className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <h2 className="font-mono text-sm font-semibold break-all">
                    {redirect.fromPath} → {redirect.toPath}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Actualizada {bogotaFormatter.format(redirect.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminStatusBadge tone="info" label={`HTTP ${redirect.statusCode}`} />
                  <AdminStatusBadge
                    status={redirect.active ? "ACTIVE" : "INACTIVE"}
                    label={redirect.active ? "Activa" : "Inactiva"}
                    dot
                  />
                </div>
              </div>
              {canWrite ? (
                <details className="mt-4 border-t border-border pt-4">
                  <summary className="cursor-pointer text-sm font-medium">Editar</summary>
                  <div className="mt-4 min-w-0">
                    <EditRedirectForm
                      redirect={{
                        id: redirect.id,
                        fromPath: redirect.fromPath,
                        toPath: redirect.toPath,
                        statusCode: redirect.statusCode,
                        active: redirect.active,
                      }}
                      edges={activeEdges}
                    />
                  </div>
                </details>
              ) : null}
            </article>
          ))}
        </section>
      ) : (
        <AdminEmptyState
          title="No hay redirecciones con estos criterios"
          description="Cambia los filtros o crea una ruta si tu rol lo permite."
        />
      )}

      {result.total > 0 ? (
        <nav
          aria-label="Paginación de redirecciones"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={redirectHref(q, active, result.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={redirectHref(q, active, result.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
