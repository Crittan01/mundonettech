import { opportunityStatusLabels } from "@mundonettech/core";
import Link from "next/link";

import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import { b2bDateFormatter } from "./b2b-presenters";

interface OpportunityCardItem {
  readonly id: string;
  readonly status: keyof typeof opportunityStatusLabels;
  readonly currentVersion: number;
  readonly requirements: string;
  readonly createdAt: Date;
  readonly organization: { readonly legalName: string; readonly taxId: string | null };
  readonly contact: {
    readonly givenName: string | null;
    readonly familyName: string | null;
    readonly email: string | null;
  };
}

export function B2bOpportunitiesPanel({
  opportunities,
  totalPages,
  validStatus,
  validLista,
  paramsValid,
  clearFilterHref,
  prevPageHref,
  nextPageHref,
}: {
  readonly opportunities: {
    readonly items: readonly OpportunityCardItem[];
    readonly total: number;
    readonly page: number;
  };
  readonly totalPages: number;
  readonly validStatus?: string | undefined;
  readonly validLista?: string | undefined;
  readonly paramsValid: boolean;
  readonly clearFilterHref: string;
  readonly prevPageHref: string | null;
  readonly nextPageHref: string | null;
}) {
  return (
    <AdminCard
      headingId="b2b-opportunities"
      title={`Oportunidades (${opportunities.total})`}
      description={`Página ${opportunities.page} de ${totalPages}.`}
    >
      <div className="space-y-4">
        <AdminFilterBar
          action="/admin/b2b"
          formKey={`${validStatus ?? ""}|${validLista ?? ""}`}
          clearHref={validStatus || !paramsValid ? clearFilterHref : undefined}
          clearLabel="Limpiar filtro"
        >
          <input type="hidden" name="tab" value="oportunidades" />
          {validLista ? <input type="hidden" name="lista" value={validLista} /> : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="b2b-status">Estado</Label>
            <Select
              id="b2b-status"
              name="status"
              fullWidth={false}
              defaultValue={validStatus ?? ""}
            >
              <option value="">Todos</option>
              {Object.entries(opportunityStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>

        {!paramsValid ? (
          <p role="alert" className="text-sm text-destructive">
            Los filtros o la página no son válidos.
          </p>
        ) : opportunities.items.length === 0 ? (
          <AdminEmptyState
            title="Sin oportunidades para estos filtros"
            description={
              <>
                La captura pública está disponible en{" "}
                <Link href="/empresas" className="text-primary underline underline-offset-4">
                  /empresas
                </Link>
                .
              </>
            }
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {opportunities.items.map((opportunity) => (
              <article
                key={opportunity.id}
                className="rounded-xl border border-border bg-card p-5 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold">
                    <Link
                      href={`/admin/b2b/${opportunity.id}`}
                      className="text-primary underline underline-offset-4"
                    >
                      {opportunity.organization.legalName}
                    </Link>
                  </h3>
                  <AdminStatusBadge
                    status={opportunity.status}
                    label={opportunityStatusLabels[opportunity.status]}
                    dot
                    className="shrink-0 whitespace-nowrap"
                  />
                </div>
                <p className="mt-2 text-sm break-all text-muted-foreground">
                  {opportunity.contact.givenName} {opportunity.contact.familyName} ·{" "}
                  {opportunity.contact.email}
                </p>
                <p className="mt-2 text-sm">
                  NIT: {opportunity.organization.taxId ?? "No informado"} · Versión comercial{" "}
                  {opportunity.currentVersion}
                </p>
                <p className="mt-2 line-clamp-2 text-sm wrap-break-word text-muted-foreground">
                  {opportunity.requirements}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  Registrada {b2bDateFormatter.format(opportunity.createdAt)}
                </p>
              </article>
            ))}
          </div>
        )}

        {paramsValid && (prevPageHref || nextPageHref) ? (
          <nav
            aria-label="Paginación de oportunidades B2B"
            className="flex flex-wrap items-center gap-3"
          >
            {prevPageHref ? (
              <Button asChild variant="outline" size="sm">
                <Link href={prevPageHref}>Página anterior</Link>
              </Button>
            ) : null}
            {nextPageHref ? (
              <Button asChild variant="outline" size="sm">
                <Link href={nextPageHref}>Página siguiente</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </AdminCard>
  );
}
