import {
  hasAdminPermission,
  loyaltyTxnTypeLabels,
  referralRejectionReasonLabels,
  referralStatusLabels,
} from "@mundonettech/core";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { growthService } from "@/lib/growth";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Fidelización y referidos" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedSections = ["ALL", "LOYALTY", "REFERRALS"] as const;
type GrowthSection = (typeof allowedSections)[number];

const loyaltyColumns: readonly AdminDataTableColumn[] = [
  { key: "createdAt", header: "Fecha", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "orderNumber", header: "Pedido", mono: true },
  { key: "type", header: "Movimiento", hideOnMobile: true },
  { key: "points", header: "Puntos", align: "right", mono: true, sortable: true },
  { key: "balanceAfter", header: "Saldo", align: "right", mono: true, sortable: true },
];

const referralColumns: readonly AdminDataTableColumn[] = [
  { key: "code", header: "Código", mono: true, hideOnMobile: true },
  { key: "referrerEmail", header: "Referidor" },
  { key: "referredEmail", header: "Referido" },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "orderNumber", header: "Pedido", mono: true },
  { key: "createdAt", header: "Atribución", sortable: true },
];

type ReferralStatusKey = keyof typeof referralStatusLabels;

function referralTone(status: ReferralStatusKey): AdminStatusTone {
  switch (status) {
    case "QUALIFIED":
      return "success";
    case "REJECTED":
      return "destructive";
    case "REVERSED":
      return "warning";
    case "ATTRIBUTED":
      return "info";
  }
}

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function growthHref(seccion: GrowthSection, pagina: number): string {
  const params = new URLSearchParams();
  if (seccion !== "ALL") params.set("seccion", seccion);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `/admin/fidelizacion?${qs}` : "/admin/fidelizacion";
}

function GrowthPagination({
  section,
  label,
  page,
  totalPages,
  total,
}: {
  readonly section: Exclude<GrowthSection, "ALL">;
  readonly label: string;
  readonly page: number;
  readonly totalPages: number;
  readonly total: number;
}) {
  if (total === 0) return null;
  return (
    <nav
      aria-label={`Paginación de ${label}`}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <span className="text-sm text-muted-foreground">
        Página {page} de {totalPages}
      </span>
      <div className="flex flex-wrap gap-2">
        {page > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={growthHref(section, page - 1)}>Anterior</Link>
          </Button>
        ) : null}
        {page < totalPages ? (
          <Button asChild variant="outline" size="sm">
            <Link href={growthHref(section, page + 1)}>Siguiente</Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}

export default async function GrowthAdminPage({ searchParams }: PageProps<"/admin/fidelizacion">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const rawSection = single(raw.seccion)?.trim() ?? "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina));
  if (rawSection === "CARTS") {
    redirect(
      requestedPage > 1
        ? `/admin/carritos-abandonados?pagina=${requestedPage}`
        : "/admin/carritos-abandonados",
    );
  }
  const seccion: GrowthSection = allowedSections.includes(rawSection as GrowthSection)
    ? (rawSection as GrowthSection)
    : "ALL";
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const service = growthService();
  const useSingleAllQuery = requestedPage === 1;
  const overview = await service.getAdminOverview(session.profile.id, {
    tab: useSingleAllQuery ? "ALL" : seccion === "ALL" ? "LOYALTY" : seccion,
    page: requestedPage,
    pageSize: 20,
  });
  const missingTabs: Array<Exclude<GrowthSection, "ALL">> = useSingleAllQuery
    ? []
    : seccion === "ALL"
      ? ["REFERRALS"]
      : (["LOYALTY", "REFERRALS"] as const).filter((candidate) => {
          if (candidate === seccion) return false;
          if (candidate === "LOYALTY") return overview.totals.loyaltyTxns > 0;
          return overview.totals.totalReferrals > 0;
        });
  const [singleMissingTab] = missingTabs;
  const supplemental =
    missingTabs.length === 0
      ? null
      : await service.getAdminOverview(session.profile.id, {
          tab: missingTabs.length === 1 && singleMissingTab ? singleMissingTab : "ALL",
          page: seccion === "ALL" ? requestedPage : 1,
          pageSize: 20,
        });
  const { pagination } = overview;
  const loyaltyTotalPages = Math.max(1, Math.ceil(overview.totals.loyaltyTxns / 20));
  const referralTotalPages = Math.max(1, Math.ceil(overview.totals.totalReferrals / 20));
  const loyaltyPage =
    useSingleAllQuery || seccion === "LOYALTY" || seccion === "ALL" ? pagination.page : 1;
  const referralPage =
    useSingleAllQuery || seccion === "REFERRALS"
      ? pagination.page
      : seccion === "ALL"
        ? (supplemental?.pagination.page ?? 1)
        : 1;
  const ledger =
    useSingleAllQuery || seccion === "LOYALTY" || seccion === "ALL"
      ? overview.ledger
      : (supplemental?.ledger ?? []);
  const referrals =
    useSingleAllQuery || seccion === "REFERRALS"
      ? overview.referrals
      : (supplemental?.referrals ?? []);

  const loyaltyRows: AdminDataTableRow[] = ledger.map((entry) => ({
    id: entry.id,
    sortValues: {
      createdAt: entry.createdAt.getTime(),
      points: entry.points,
      balanceAfter: entry.balanceAfter,
    },
    mobileTitle: <span className="break-all">{entry.customerEmail}</span>,
    mobileSubtitle: dateFormatter.format(entry.createdAt),
    mobileBadge: (
      <AdminStatusBadge
        tone={entry.points >= 0 ? "success" : "warning"}
        label={loyaltyTxnTypeLabels[entry.type]}
      />
    ),
    cells: {
      createdAt: dateFormatter.format(entry.createdAt),
      customerEmail: <span className="break-all">{entry.customerEmail}</span>,
      orderNumber: entry.orderNumber,
      type: (
        <AdminStatusBadge
          tone={entry.points >= 0 ? "success" : "warning"}
          label={loyaltyTxnTypeLabels[entry.type]}
        />
      ),
      points: `${entry.points > 0 ? "+" : ""}${numberFormatter.format(entry.points)}`,
      balanceAfter: numberFormatter.format(entry.balanceAfter),
    },
  }));

  const referralRows: AdminDataTableRow[] = referrals.map((referral) => {
    const statusLabel = `${referralStatusLabels[referral.status]}${
      referral.rejectionReason
        ? ` · ${referralRejectionReasonLabels[referral.rejectionReason]}`
        : ""
    }`;
    const badge = <AdminStatusBadge tone={referralTone(referral.status)} label={statusLabel} dot />;
    return {
      id: referral.id,
      sortValues: { createdAt: referral.createdAt.getTime() },
      mobileTitle: <span className="font-mono">{referral.code}</span>,
      mobileSubtitle: dateFormatter.format(referral.createdAt),
      mobileBadge: badge,
      cells: {
        code: <span className="font-medium">{referral.code}</span>,
        referrerEmail: <span className="break-all">{referral.referrerEmail}</span>,
        referredEmail: <span className="break-all">{referral.referredEmail}</span>,
        status: badge,
        orderNumber: referral.orderNumber ?? "—",
        createdAt: dateFormatter.format(referral.createdAt),
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Retención y crecimiento"
        title="Fidelización y referidos"
        description="Libro inmutable de puntos y atribuciones verificables de referidos. Vista protegida por MFA y permisos CRM; los correos permanecen enmascarados en el servidor."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/crm">Abrir consola CRM 360°</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/segmentos">Administrar segmentos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/lifecycle">Administrar recorridos de ciclo de vida</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/carritos-abandonados">Carritos abandonados</Link>
            </Button>
            {canReadFinance ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/analitica-rfm">Ver analítica RFM/LTV</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Puntos vigentes"
          value={numberFormatter.format(BigInt(overview.totals.points))}
          tone="primary"
        />
        <AdminKpiCard
          label="Cuentas con saldo"
          value={numberFormatter.format(overview.totals.customers)}
          tone="info"
        />
        <AdminKpiCard
          label="Referidos con recompensa vigente"
          value={numberFormatter.format(overview.totals.referrals)}
          tone="success"
        />
      </div>

      <AdminTabs
        key={seccion}
        ariaLabel="Secciones de fidelización"
        defaultTabId={seccion === "REFERRALS" ? "referrals" : "loyalty"}
        tabs={[
          {
            id: "loyalty",
            label: "Movimientos",
            badge: numberFormatter.format(overview.totals.loyaltyTxns),
            content: (
              <AdminCard
                headingId="admin-ledger"
                title={`Movimientos recientes (${numberFormatter.format(overview.totals.loyaltyTxns)})`}
                description={
                  overview.totals.loyaltyTxns > 0
                    ? `Mostrando ${numberFormatter.format(loyaltyRows.length)} de ${numberFormatter.format(overview.totals.loyaltyTxns)}`
                    : undefined
                }
              >
                <div className="space-y-4">
                  <FieldHelpHint
                    id="loyalty-impact"
                    description="El registro es inmutable y solo agrega nuevos movimientos: las capturas otorgan puntos y las anulaciones o devoluciones completadas los revierten con trazabilidad."
                    impact="Saldo del cliente, beneficios y conciliación financiera."
                  />
                  {loyaltyRows.length === 0 ? (
                    <AdminEmptyState
                      title="Sin movimientos de lealtad"
                      description={
                        overview.totals.loyaltyTxns > 0
                          ? `No hay más movimientos de lealtad en la página ${loyaltyPage} (${numberFormatter.format(overview.totals.loyaltyTxns)} en total).`
                          : "No hay movimientos de lealtad registrados todavía."
                      }
                    />
                  ) : (
                    <AdminDataTable
                      caption="Últimos movimientos del libro de lealtad"
                      ariaLabel="Tabla de movimientos recientes de lealtad"
                      columns={loyaltyColumns}
                      rows={loyaltyRows}
                      minWidthClass="min-w-[58rem]"
                    />
                  )}
                  <GrowthPagination
                    section="LOYALTY"
                    label="movimientos de lealtad"
                    page={Math.min(loyaltyPage, loyaltyTotalPages)}
                    totalPages={loyaltyTotalPages}
                    total={overview.totals.loyaltyTxns}
                  />
                </div>
              </AdminCard>
            ),
          },
          {
            id: "referrals",
            label: "Referidos",
            badge: numberFormatter.format(overview.totals.totalReferrals),
            content: (
              <AdminCard
                headingId="admin-referrals"
                title={`Referidos verificables (${numberFormatter.format(overview.totals.totalReferrals)})`}
                description={
                  overview.totals.totalReferrals > 0
                    ? `Mostrando ${numberFormatter.format(referralRows.length)} de ${numberFormatter.format(overview.totals.totalReferrals)}`
                    : undefined
                }
              >
                <div className="space-y-4">
                  <FieldHelpHint
                    id="referrals-impact"
                    description="Solo califica la primera compra pagada elegible de una cuenta activa; autorreferidos y segundas compras quedan rechazados."
                    impact="Recompensas, atribución y prevención de fraude."
                  />
                  {referralRows.length === 0 ? (
                    <AdminEmptyState
                      title="Sin referidos"
                      description={
                        overview.totals.totalReferrals > 0
                          ? `No hay más referidos en la página ${referralPage} (${numberFormatter.format(overview.totals.totalReferrals)} en total).`
                          : "No hay atribuciones de referidos registradas."
                      }
                    />
                  ) : (
                    <AdminDataTable
                      caption="Atribuciones y recompensas del programa de referidos"
                      ariaLabel="Tabla de referidos verificables"
                      columns={referralColumns}
                      rows={referralRows}
                      minWidthClass="min-w-[58rem]"
                    />
                  )}
                  <GrowthPagination
                    section="REFERRALS"
                    label="referidos"
                    page={Math.min(referralPage, referralTotalPages)}
                    totalPages={referralTotalPages}
                    total={overview.totals.totalReferrals}
                  />
                </div>
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
