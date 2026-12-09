import type { MetaCatalogIssueCode } from "@mundonettech/core";
import type { MetaCapiEventStatus } from "@mundonettech/db";
import type { MetaCapiEventView } from "@mundonettech/integrations";
import Link from "next/link";

import { MetaCapiDashboard } from "@/components/admin/meta-capi-dashboard";
import { MetaCatalogRefreshButton } from "@/components/admin/meta-catalog-refresh-button";
import { AdminCard, AdminFilterBar, AdminStatusBadge } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

const numberFormatter = new Intl.NumberFormat("es-CO");

const feedIssueLabels: Record<MetaCatalogIssueCode, string> = {
  INVALID_ID: "Identificador de variante inválido",
  INVALID_GROUP: "Identificador de grupo inválido",
  INVALID_TITLE: "Título ausente o inválido",
  INVALID_DESCRIPTION: "Descripción ausente o inválida",
  INVALID_LINK: "Enlace de producto inválido",
  MISSING_IMAGE: "Falta una imagen pública real",
  INVALID_IMAGE: "La imagen no tiene una URL segura",
  INVALID_BRAND: "Marca ausente o inválida",
  INVALID_PRICE: "Precio inválido",
  INVALID_INVENTORY: "Inventario inválido",
  INVALID_GTIN: "GTIN inválido; se omite el identificador",
  INVALID_WEIGHT: "Peso logístico inválido",
};

const capiStatusOptions: readonly (readonly [MetaCapiEventStatus, string])[] = [
  ["PENDING", "Estado: Pendiente"],
  ["DISPATCHING", "Estado: Despachando"],
  ["SENT", "Estado: Recibido por Meta"],
  ["SKIPPED", "Estado: Descartado sin envío"],
  ["FAILED", "Estado: Fallo determinista"],
  ["UNCERTAIN", "Estado: Resultado incierto"],
];

interface MetaIntegrationsPanelData {
  readonly feed: {
    readonly accepted: number;
    readonly issues: ReadonlyArray<{ readonly id: string; readonly code: MetaCatalogIssueCode }>;
  };
  readonly metaEventsPage: {
    readonly items: readonly MetaCapiEventView[];
    readonly total: number;
    readonly page: number;
    readonly totalPages: number;
  };
  readonly cursor: string | undefined;
}

function metaHref(options: {
  cursor?: string | undefined;
  capiEstado: MetaCapiEventStatus | "ALL";
  capiPagina: number;
}): string {
  const params = new URLSearchParams();
  params.set("tab", "meta");
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.capiEstado !== "ALL") params.set("capiEstado", options.capiEstado);
  if (options.capiPagina > 1) params.set("capiPagina", String(options.capiPagina));
  return `/admin/integraciones?${params.toString()}`;
}

export function MetaIntegrationsPanel({
  data,
  canWrite,
  capiEstado,
}: {
  readonly data: MetaIntegrationsPanelData | null;
  readonly canWrite: boolean;
  readonly capiEstado: MetaCapiEventStatus | "ALL";
}) {
  if (!data) {
    return (
      <div className="min-w-0 space-y-6">
        <AdminCard
          id="meta-mfa-gate"
          headingId="meta-mfa-gate-title"
          title="Catálogo de Meta y eventos CAPI protegidos"
          badge={<AdminStatusBadge label="MFA requerido" tone="warning" dot />}
        >
          <p className="text-sm text-muted-foreground">
            Confirma tu autenticador en la sección superior (
            <a
              href="#admin-step-up-prompt"
              className="font-medium text-primary underline underline-offset-4"
            >
              verificación reciente de dos pasos
            </a>
            ) para consultar el diagnóstico del feed de Meta y los eventos Conversions API.
          </p>
        </AdminCard>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6">
      <AdminCard
        id="meta-feed"
        headingId="meta-feed-title"
        title="Catálogo de Meta"
        description="CSV por variante con precio COP, inventario, enlaces e identificadores reales. Las variantes sin imagen pública no se anuncian; nunca se fabrican datos para completarlas."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/feeds/meta-catalog"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-primary underline underline-offset-4"
            >
              Abrir feed CSV
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
            {canWrite ? <MetaCatalogRefreshButton /> : null}
          </div>
        }
      >
        <div className="space-y-4">
          <p role="status" className="text-sm font-medium text-foreground">
            {data.feed.accepted} variantes elegibles · {data.feed.issues.length} observaciones de
            validación
          </p>
          {data.feed.issues.length > 0 ? (
            <details className="rounded-xl border border-border bg-secondary/40 p-4 text-sm">
              <summary className="cursor-pointer font-medium text-foreground">
                Revisar observaciones del catálogo
              </summary>
              <ul className="mt-3 space-y-2">
                {data.feed.issues.map((issue, index) => (
                  <li key={`${issue.id}-${issue.code}-${index}`} className="break-all">
                    <span className="font-mono text-xs">{issue.id}</span> ·{" "}
                    {Object.hasOwn(feedIssueLabels, issue.code)
                      ? feedIssueLabels[issue.code]
                      : "Observación de validación"}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="text-sm text-muted-foreground">
              Todas las variantes activas superan la validación.
            </p>
          )}
        </div>
      </AdminCard>

      <AdminCard
        id="meta-capi"
        headingId="meta-capi-title"
        title={`Eventos Meta Conversions API (${numberFormatter.format(data.metaEventsPage.total)})`}
        description="El evento de compra se deriva del pago real y usa un identificador único por orden. La revocación cancela envíos pendientes; los resultados inciertos solo continúan tras conciliación con MFA."
      >
        <div className="space-y-4">
          <AdminFilterBar
            action="/admin/integraciones"
            formKey={`${capiEstado}|${data.cursor ?? ""}`}
            clearHref={
              capiEstado !== "ALL"
                ? metaHref({
                    cursor: data.cursor,
                    capiEstado: "ALL",
                    capiPagina: 1,
                  })
                : undefined
            }
            clearLabel="Limpiar"
          >
            <input type="hidden" name="tab" value="meta" />
            {data.cursor ? <input type="hidden" name="cursor" value={data.cursor} /> : null}
            <Select
              name="capiEstado"
              defaultValue={capiEstado}
              aria-label="Filtrar eventos Meta CAPI por estado"
              fullWidth={false}
            >
              <option value="ALL">Todos los estados</option>
              {capiStatusOptions.map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
          </AdminFilterBar>

          <MetaCapiDashboard events={[...data.metaEventsPage.items]} canWrite={canWrite} />

          {data.metaEventsPage.total > 0 ? (
            <nav
              aria-label="Paginación de eventos Meta CAPI"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4"
            >
              <span className="text-sm text-muted-foreground">
                Página {data.metaEventsPage.page} de {data.metaEventsPage.totalPages} ·{" "}
                {numberFormatter.format(data.metaEventsPage.total)}{" "}
                {data.metaEventsPage.total === 1 ? "evento" : "eventos"}
              </span>
              <div className="flex gap-2">
                {data.metaEventsPage.page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={metaHref({
                        cursor: data.cursor,
                        capiEstado,
                        capiPagina: data.metaEventsPage.page - 1,
                      })}
                    >
                      Anterior
                    </Link>
                  </Button>
                ) : null}
                {data.metaEventsPage.page < data.metaEventsPage.totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={metaHref({
                        cursor: data.cursor,
                        capiEstado,
                        capiPagina: data.metaEventsPage.page + 1,
                      })}
                    >
                      Siguiente
                    </Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>
    </div>
  );
}
