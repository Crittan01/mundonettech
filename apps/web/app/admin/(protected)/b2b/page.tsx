import {
  formatCopCents,
  hasAdminPermission,
  opportunityStatusLabels,
  priceListStatusLabels,
} from "@mundonettech/core";
import { B2bError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import {
  B2bOrganizationAssignmentForm,
  B2bPriceListCreateForm,
  B2bPriceListEditForm,
  B2bPriceListItemForm,
  B2bPriceListStatusForms,
  B2bRemovePriceListItemForm,
  type B2bPriceListFormView,
} from "@/components/admin/b2b-price-list-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { bogotaInputValue } from "@/lib/admin-pricing-presenters";
import { single } from "@/lib/admin-search-params";
import { b2bService } from "@/lib/b2b";
import { crmService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Canal B2B" };

const statusSchema = z
  .enum(["NEW", "QUALIFYING", "PROPOSAL_SENT", "WON", "LOST", "CANCELLED"])
  .optional();
const pageSchema = z.coerce.number().int().min(1).max(100_000);
const listaSchema = z.string().uuid().optional();
const tabSchema = z.enum(["oportunidades", "listas", "organizaciones"]).optional();
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const readonlyPriceListColumns: readonly AdminDataTableColumn[] = [
  { key: "product", header: "Producto", hideOnMobile: true },
  { key: "sku", header: "SKU", mono: true },
  { key: "unitPrice", header: "Precio unitario", align: "right", mono: true },
];

function formView(record: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  version: number;
  validFrom: Date | null;
  validTo: Date | null;
}): B2bPriceListFormView {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    version: record.version,
    validFromInput: bogotaInputValue(record.validFrom),
    validToInput: bogotaInputValue(record.validTo),
  };
}

export default async function B2bPage({ searchParams }: PageProps<"/admin/b2b">) {
  const session = await requireAdminPage("b2b:read");
  const raw = await searchParams;
  const rawStatus = single(raw.status) || undefined;
  const rawPage = single(raw.page);
  const rawLista = single(raw.lista) || undefined;
  const rawTab = single(raw.tab) || undefined;

  const parsedStatus = statusSchema.safeParse(rawStatus);
  const parsedPage = rawPage
    ? pageSchema.safeParse(rawPage)
    : ({ success: true, data: 1 } as const);
  const parsedLista = listaSchema.safeParse(rawLista);
  const parsedTab = tabSchema.safeParse(rawTab);
  const validTab = parsedTab.success ? parsedTab.data : undefined;
  const activeTab: "oportunidades" | "listas" | "organizaciones" =
    validTab ?? (parsedLista.success && parsedLista.data ? "listas" : "oportunidades");
  const paramsValid =
    parsedStatus.success && parsedPage.success && (activeTab !== "listas" || parsedLista.success);

  const validStatus = parsedStatus.success ? parsedStatus.data : undefined;
  const requestedPage = parsedPage.success ? parsedPage.data : 1;
  const validLista = parsedLista.success ? parsedLista.data : undefined;

  const db = getDatabase();
  const service = b2bService(db);
  const canWrite = hasAdminPermission(session.profile.role, "b2b:write");
  const [initialOpportunities, lists, organizations] = await Promise.all([
    service.listOpportunities({
      page: requestedPage,
      pageSize: 25,
      ...(validStatus ? { status: validStatus } : {}),
    }),
    service.listPriceLists(),
    crmService(db).listOrganizations(),
  ]);
  const totalPages = Math.max(
    1,
    Math.ceil(initialOpportunities.total / initialOpportunities.pageSize),
  );
  const clampedPage = Math.min(requestedPage, totalPages);
  const opportunities =
    clampedPage !== initialOpportunities.page
      ? await service.listOpportunities({
          page: clampedPage,
          pageSize: 25,
          ...(validStatus ? { status: validStatus } : {}),
        })
      : initialOpportunities;
  const selectedResult = validLista
    ? await service.getPriceList(validLista).then(
        (record) => ({ record, notFound: false }),
        (error: unknown) => {
          if (error instanceof B2bError && error.code === "NOT_FOUND") {
            return { record: null, notFound: true };
          }
          throw error;
        },
      )
    : null;
  const selected = selectedResult?.record ?? null;
  const selectedNotFound = selectedResult?.notFound ?? false;
  const activeLists = lists.filter((list) => list.status === "ACTIVE").map(formView);
  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    params.set("tab", "oportunidades");
    if (validStatus) params.set("status", validStatus);
    params.set("page", String(page));
    if (validLista) params.set("lista", validLista);
    return `/admin/b2b?${params.toString()}`;
  };
  const listHref = (listId: string) => {
    const params = new URLSearchParams();
    params.set("tab", "listas");
    if (validStatus) params.set("status", validStatus);
    if (opportunities.page > 1) params.set("page", String(opportunities.page));
    params.set("lista", listId);
    return `/admin/b2b?${params.toString()}`;
  };
  const clearFilterParams = new URLSearchParams();
  if (validLista) {
    clearFilterParams.set("tab", "oportunidades");
    clearFilterParams.set("lista", validLista);
  }
  const clearFilterHref = clearFilterParams.size
    ? `/admin/b2b?${clearFilterParams.toString()}`
    : "/admin/b2b";

  const readonlyItemRows: AdminDataTableRow[] =
    selected && !(canWrite && selected.status === "DRAFT")
      ? selected.items.map((item) => ({
          id: item.id,
          mobileTitle: item.variant.product.name,
          mobileSubtitle: <span className="font-mono">{item.variant.sku}</span>,
          cells: {
            product: item.variant.product.name,
            sku: item.variant.sku,
            unitPrice: formatCopCents(item.unitPriceCents),
          },
        }))
      : [];

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Ventas corporativas"
        title="Canal B2B"
        description="Oportunidades, listas de precios y propuestas versionadas con importes enteros, MFA reciente y trazabilidad hasta el pedido."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/crm">CRM 360°</Link>
            </Button>
            {hasAdminPermission(session.profile.role, "pricing:read") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/mayorista">Escalas mayoristas</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section aria-label="Resumen canal B2B" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Oportunidades totales"
          value={opportunities.total}
          tone="primary"
          hint={`Página ${opportunities.page} de ${totalPages}`}
        />
        <AdminKpiCard
          label="Listas de precios"
          value={lists.length}
          tone="info"
          hint={`${activeLists.length} activas disponibles`}
        />
        <AdminKpiCard
          label="Organizaciones"
          value={organizations.length}
          tone="neutral"
          hint="Cuentas corporativas activas"
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <AdminTabs
        ariaLabel="Módulos del canal B2B"
        defaultTabId={activeTab}
        key={activeTab}
        tabs={[
          {
            id: "oportunidades",
            label: "Oportunidades",
            badge: opportunities.total,
            content: (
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
                          <Link
                            href="/empresas"
                            className="text-primary underline underline-offset-4"
                          >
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
                          className="rounded-xl border border-border bg-secondary/25 p-5"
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
                            />
                          </div>
                          <p className="mt-2 text-sm break-all text-muted-foreground">
                            {opportunity.contact.givenName} {opportunity.contact.familyName} ·{" "}
                            {opportunity.contact.email}
                          </p>
                          <p className="mt-2 text-sm">
                            NIT: {opportunity.organization.taxId ?? "No informado"} · Versión
                            comercial {opportunity.currentVersion}
                          </p>
                          <p className="mt-2 line-clamp-2 text-sm break-words text-muted-foreground">
                            {opportunity.requirements}
                          </p>
                          <p className="mt-3 text-xs text-muted-foreground">
                            Registrada {dateFormatter.format(opportunity.createdAt)}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}

                  {paramsValid && (opportunities.page > 1 || opportunities.page < totalPages) ? (
                    <nav
                      aria-label="Paginación de oportunidades B2B"
                      className="flex flex-wrap items-center gap-3"
                    >
                      {opportunities.page > 1 ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={pageHref(opportunities.page - 1)}>Página anterior</Link>
                        </Button>
                      ) : null}
                      {opportunities.page < totalPages ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={pageHref(opportunities.page + 1)}>Página siguiente</Link>
                        </Button>
                      ) : null}
                    </nav>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "listas",
            label: "Listas de precios",
            badge: lists.length,
            content: (
              <AdminCard
                headingId="b2b-price-lists"
                title="Listas de precios"
                description="Los ítems se editan en borrador; activar una lista congela sus precios para nuevas asignaciones."
              >
                <div className="space-y-5">
                  {lists.length === 0 ? (
                    <AdminEmptyState
                      title="Sin listas B2B"
                      description="Aún no hay listas B2B registradas."
                    />
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {lists.map((list) => (
                        <Link
                          key={list.id}
                          href={listHref(list.id)}
                          className="rounded-xl border border-border bg-secondary/25 p-4 transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold">{list.code}</h3>
                            <AdminStatusBadge
                              status={list.status}
                              label={priceListStatusLabels[list.status]}
                              dot
                            />
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{list.name}</p>
                          <p className="mt-2 text-xs text-muted-foreground">
                            {list.itemCount} variantes · {list.organizationCount} organizaciones · v
                            {list.version}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}

                  {canWrite ? (
                    <details className="rounded-xl border border-border bg-secondary/35 p-4">
                      <summary className="cursor-pointer font-semibold">
                        Crear lista de precios
                      </summary>
                      <div className="mt-5">
                        <B2bPriceListCreateForm />
                      </div>
                    </details>
                  ) : null}

                  {selectedNotFound ? (
                    <p role="alert" className="text-sm text-destructive">
                      La lista seleccionada ya no existe.
                    </p>
                  ) : null}

                  {selected ? (
                    <article className="space-y-5 rounded-xl border border-border bg-card p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-xl font-semibold">
                            {selected.code} · {selected.name}
                          </h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {priceListStatusLabels[selected.status]} · control de versión{" "}
                            {selected.version}
                          </p>
                          {selected.validFrom || selected.validTo ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Vigencia:{" "}
                              {selected.validFrom
                                ? dateFormatter.format(selected.validFrom)
                                : "sin inicio"}{" "}
                              —{" "}
                              {selected.validTo
                                ? dateFormatter.format(selected.validTo)
                                : "sin fin"}
                            </p>
                          ) : null}
                        </div>
                        <AdminStatusBadge
                          status={selected.status}
                          label={priceListStatusLabels[selected.status]}
                          dot
                        />
                      </div>

                      {canWrite && selected.status === "DRAFT" ? (
                        <B2bPriceListEditForm
                          key={`${selected.id}:${selected.version}`}
                          record={formView(selected)}
                        />
                      ) : null}
                      {canWrite ? (
                        <B2bPriceListStatusForms key={selected.id} record={formView(selected)} />
                      ) : null}

                      <div className="space-y-3">
                        <h4 className="font-semibold">Variantes ({selected.items.length})</h4>
                        {selected.items.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            La lista no tiene precios todavía.
                          </p>
                        ) : canWrite && selected.status === "DRAFT" ? (
                          <div className="space-y-3">
                            {selected.items.map((item) => (
                              <div key={item.id}>
                                <p className="mb-1 text-sm">{item.variant.product.name}</p>
                                <B2bRemovePriceListItemForm
                                  priceListId={selected.id}
                                  itemId={item.id}
                                  expectedVersion={selected.version}
                                  sku={item.variant.sku}
                                  priceCents={item.unitPriceCents.toString()}
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <AdminDataTable
                            caption="Variantes y precios congelados de la lista B2B"
                            ariaLabel="Tabla de variantes de lista de precios B2B"
                            columns={readonlyPriceListColumns}
                            rows={readonlyItemRows}
                            minWidthClass="min-w-[34rem]"
                          />
                        )}
                        {canWrite && selected.status === "DRAFT" ? (
                          <B2bPriceListItemForm
                            key={selected.id}
                            priceListId={selected.id}
                            expectedVersion={selected.version}
                          />
                        ) : null}
                      </div>
                    </article>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
          ...(canWrite
            ? [
                {
                  id: "organizaciones",
                  label: "Asignación a organizaciones",
                  badge: organizations.length,
                  content: (
                    <AdminCard headingId="b2b-assignments" title="Asignación a organizaciones">
                      <div className="space-y-4">
                        {activeLists.length === 0 ? (
                          <AdminEmptyState
                            title="Sin listas activas"
                            description="Activa una lista con al menos una variante antes de asignarla."
                          />
                        ) : organizations.length === 0 ? (
                          <AdminEmptyState
                            title="Sin organizaciones activas"
                            description="No hay organizaciones activas para asignar."
                          />
                        ) : (
                          organizations.map((organization) => (
                            <B2bOrganizationAssignmentForm
                              key={organization.id}
                              organization={{
                                id: organization.id,
                                legalName: organization.legalName,
                                priceListId: organization.priceListId,
                                version: organization.version,
                              }}
                              activeLists={activeLists}
                            />
                          ))
                        )}
                      </div>
                    </AdminCard>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
