import { formatCopCents, hasAdminPermission, priceListStatusLabels } from "@mundonettech/core";
import { B2bError } from "@mundonettech/db";
import { Briefcase, Building2, Tags } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import {
  b2bDateFormatter,
  toB2bPriceListFormView,
  type SerializedPriceListCard,
  type SerializedSelectedPriceList,
} from "@/components/admin/b2b/b2b-presenters";
import { B2bOpportunitiesPanel } from "@/components/admin/b2b/opportunities-panel";
import { B2bPriceListsPanel } from "@/components/admin/b2b/price-lists-panel";
import { B2bOrganizationAssignmentForm } from "@/components/admin/b2b-price-list-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminTabs,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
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
  const activeLists = lists.filter((list) => list.status === "ACTIVE").map(toB2bPriceListFormView);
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

  const serializedLists: SerializedPriceListCard[] = lists.map((list) => ({
    id: list.id,
    code: list.code,
    name: list.name,
    status: list.status,
    statusLabel: priceListStatusLabels[list.status],
    itemCount: list.itemCount,
    organizationCount: list.organizationCount,
    version: list.version,
    href: listHref(list.id),
  }));

  const serializedSelected: SerializedSelectedPriceList | null = selected
    ? {
        id: selected.id,
        code: selected.code,
        name: selected.name,
        status: selected.status,
        statusLabel: priceListStatusLabels[selected.status],
        version: selected.version,
        validityLabel:
          selected.validFrom || selected.validTo
            ? `Vigencia: ${selected.validFrom ? b2bDateFormatter.format(selected.validFrom) : "sin inicio"} — ${selected.validTo ? b2bDateFormatter.format(selected.validTo) : "sin fin"}`
            : null,
        formView: toB2bPriceListFormView(selected),
        items: selected.items.map((item) => ({
          id: item.id,
          productName: item.variant.product.name,
          sku: item.variant.sku,
          unitPriceCents: item.unitPriceCents.toString(),
          formattedUnitPrice: formatCopCents(item.unitPriceCents),
        })),
      }
    : null;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Ventas corporativas"
        title="Canal B2B"
        description="Oportunidades, listas de precios y propuestas versionadas con importes enteros, MFA reciente y trazabilidad hasta el pedido."
        actions={
          hasAdminPermission(session.profile.role, "pricing:read") ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/mayorista">Escalas mayoristas</Link>
            </Button>
          ) : undefined
        }
      />

      <section aria-label="Resumen canal B2B" className="grid gap-3.5 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Oportunidades totales"
          value={opportunities.total}
          tone="primary"
          hint={`Página ${opportunities.page} de ${totalPages}`}
          icon={<Briefcase className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Listas de precios"
          value={lists.length}
          tone="info"
          hint={`${activeLists.length} activas disponibles`}
          icon={<Tags className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Organizaciones"
          value={organizations.length}
          tone="neutral"
          hint="Cuentas corporativas activas"
          icon={<Building2 className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="info">Vista de solo lectura para tu rol actual.</AdminNoticeBanner>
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
              <B2bOpportunitiesPanel
                opportunities={opportunities}
                totalPages={totalPages}
                validStatus={validStatus}
                validLista={validLista}
                paramsValid={paramsValid}
                clearFilterHref={clearFilterHref}
                prevPageHref={opportunities.page > 1 ? pageHref(opportunities.page - 1) : null}
                nextPageHref={
                  opportunities.page < totalPages ? pageHref(opportunities.page + 1) : null
                }
              />
            ),
          },
          {
            id: "listas",
            label: "Listas de precios",
            badge: lists.length,
            content: (
              <B2bPriceListsPanel
                lists={serializedLists}
                selected={serializedSelected}
                selectedNotFound={selectedNotFound}
                canWrite={canWrite}
              />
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
