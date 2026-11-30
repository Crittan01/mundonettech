import {
  abandonedCartReminderOutcomeLabels,
  formatCopCents,
  hasAdminPermission,
  loyaltyTxnTypeLabels,
  referralRejectionReasonLabels,
  referralStatusLabels,
} from "@mundonettech/core";
import Link from "next/link";

import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminLinkTabs,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminLinkTabItem,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { growthService } from "@/lib/growth";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Fidelización y recuperación" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");
const abandonedStatusLabels = {
  DETECTED: "Detectado",
  RECOVERED: "Recuperado",
  EXPIRED: "Vencido",
} as const;

const allowedSections = ["ALL", "LOYALTY", "REFERRALS", "CARTS"] as const;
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

const cartColumns: readonly AdminDataTableColumn[] = [
  { key: "detectedAt", header: "Detectado", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "cart", header: "Carrito" },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "outcome", header: "Último resultado" },
  { key: "reminderCount", header: "Recordatorios", align: "right", mono: true, sortable: true },
];

function referralTone(status: string): AdminStatusTone {
  if (status === "REWARDED") return "success";
  if (status === "REJECTED" || status === "EXPIRED") return "destructive";
  if (status === "QUALIFIED") return "info";
  return "warning";
}

function abandonedTone(status: string): AdminStatusTone {
  if (status === "RECOVERED") return "success";
  if (status === "EXPIRED") return "destructive";
  return "warning";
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

export default async function GrowthAdminPage({ searchParams }: PageProps<"/admin/fidelizacion">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const rawSection = single(raw.seccion)?.trim() ?? "ALL";
  const seccion: GrowthSection = allowedSections.includes(rawSection as GrowthSection)
    ? (rawSection as GrowthSection)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina));
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const overview = await growthService().getAdminOverview(session.profile.id, {
    tab: seccion,
    page: requestedPage,
    pageSize: 20,
  });
  const { pagination } = overview;
  const showLoyalty = seccion === "ALL" || seccion === "LOYALTY";
  const showReferrals = seccion === "ALL" || seccion === "REFERRALS";
  const showCarts = seccion === "ALL" || seccion === "CARTS";

  const sectionTabItems: AdminLinkTabItem[] = [
    {
      href: growthHref("ALL", 1),
      label: "Todas las secciones",
      active: seccion === "ALL",
    },
    {
      href: growthHref("LOYALTY", 1),
      label: `Movimientos (${numberFormatter.format(overview.totals.loyaltyTxns)})`,
      active: seccion === "LOYALTY",
    },
    {
      href: growthHref("REFERRALS", 1),
      label: `Referidos (${numberFormatter.format(overview.totals.totalReferrals)})`,
      active: seccion === "REFERRALS",
    },
    {
      href: growthHref("CARTS", 1),
      label: `Carritos (${numberFormatter.format(overview.totals.abandonedCarts)})`,
      active: seccion === "CARTS",
    },
  ];

  const loyaltyRows: AdminDataTableRow[] = overview.ledger.map((entry) => ({
    id: entry.id,
    sortValues: {
      createdAt: entry.createdAt.getTime(),
      points: entry.points,
      balanceAfter: entry.balanceAfter,
    },
    mobileTitle: entry.customerEmail,
    mobileSubtitle: dateFormatter.format(entry.createdAt),
    mobileBadge: (
      <AdminStatusBadge
        tone={entry.points >= 0 ? "success" : "warning"}
        label={loyaltyTxnTypeLabels[entry.type]}
      />
    ),
    cells: {
      createdAt: dateFormatter.format(entry.createdAt),
      customerEmail: entry.customerEmail,
      orderNumber: entry.orderNumber,
      type: (
        <AdminStatusBadge
          tone={entry.points >= 0 ? "success" : "warning"}
          label={loyaltyTxnTypeLabels[entry.type]}
        />
      ),
      points: `${entry.points > 0 ? "+" : ""}${entry.points}`,
      balanceAfter: entry.balanceAfter,
    },
  }));

  const referralRows: AdminDataTableRow[] = overview.referrals.map((referral) => {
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
        referrerEmail: referral.referrerEmail,
        referredEmail: referral.referredEmail,
        status: badge,
        orderNumber: referral.orderNumber ?? "—",
        createdAt: dateFormatter.format(referral.createdAt),
      },
    };
  });

  const cartRows: AdminDataTableRow[] = overview.abandonedCarts.map((abandoned) => {
    const badge = (
      <AdminStatusBadge
        tone={abandonedTone(abandoned.status)}
        label={abandonedStatusLabels[abandoned.status]}
        dot
      />
    );
    return {
      id: abandoned.id,
      sortValues: {
        detectedAt: abandoned.detectedAt.getTime(),
        reminderCount: abandoned.reminderCount,
      },
      mobileTitle: abandoned.customerEmail,
      mobileSubtitle: dateFormatter.format(abandoned.detectedAt),
      mobileBadge: badge,
      cells: {
        detectedAt: dateFormatter.format(abandoned.detectedAt),
        customerEmail: abandoned.customerEmail,
        cart: (
          <span className="tabular-nums">
            {abandoned.itemCount} unidades · {formatCopCents(abandoned.totalCents)}
          </span>
        ),
        status: badge,
        outcome: abandoned.lastReminderOutcome
          ? abandonedCartReminderOutcomeLabels[abandoned.lastReminderOutcome]
          : "Sin intento",
        reminderCount: abandoned.reminderCount,
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Retención y crecimiento"
        title="Fidelización y recuperación"
        description="Libro de puntos, referidos verificados y recuperación de carritos. Vista protegida por MFA y permisos CRM; los correos permanecen enmascarados en el DTO de servidor."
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

      <AdminLinkTabs ariaLabel="Filtrar secciones de fidelización" items={sectionTabItems} />

      {showLoyalty ? (
        <AdminCard
          headingId="admin-ledger"
          title={`Movimientos recientes (${numberFormatter.format(overview.totals.loyaltyTxns)})`}
          description={
            overview.totals.loyaltyTxns > 0
              ? `Mostrando ${numberFormatter.format(overview.ledger.length)} de ${numberFormatter.format(overview.totals.loyaltyTxns)}`
              : undefined
          }
        >
          {overview.ledger.length === 0 ? (
            <AdminEmptyState
              description={
                overview.totals.loyaltyTxns > 0
                  ? `No hay más movimientos de lealtad en la página ${pagination.page} (${numberFormatter.format(overview.totals.loyaltyTxns)} en total).`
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
        </AdminCard>
      ) : null}

      {showReferrals ? (
        <AdminCard
          headingId="admin-referrals"
          title={`Referidos verificables (${numberFormatter.format(overview.totals.totalReferrals)})`}
          description={
            overview.totals.totalReferrals > 0
              ? `Mostrando ${numberFormatter.format(overview.referrals.length)} de ${numberFormatter.format(overview.totals.totalReferrals)}`
              : undefined
          }
        >
          {overview.referrals.length === 0 ? (
            <AdminEmptyState
              description={
                overview.totals.totalReferrals > 0
                  ? `No hay más referidos en la página ${pagination.page} (${numberFormatter.format(overview.totals.totalReferrals)} en total).`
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
        </AdminCard>
      ) : null}

      {showCarts ? (
        <AdminCard
          headingId="admin-abandoned"
          title={`Carritos y recordatorios (${numberFormatter.format(overview.totals.abandonedCarts)})`}
          description={
            overview.totals.abandonedCarts > 0
              ? `Mostrando ${numberFormatter.format(overview.abandonedCarts.length)} de ${numberFormatter.format(overview.totals.abandonedCarts)}`
              : undefined
          }
        >
          {overview.abandonedCarts.length === 0 ? (
            <AdminEmptyState
              description={
                overview.totals.abandonedCarts > 0
                  ? `No hay más carritos en la página ${pagination.page} (${numberFormatter.format(overview.totals.abandonedCarts)} en total).`
                  : "No hay carritos abandonados o recuperados registrados."
              }
            />
          ) : (
            <AdminDataTable
              caption="Estado de carritos y recuperación por correo"
              ariaLabel="Tabla de carritos y recordatorios"
              columns={cartColumns}
              rows={cartRows}
              minWidthClass="min-w-[62rem]"
            />
          )}
        </AdminCard>
      ) : null}

      {pagination.total > 0 ? (
        <nav
          aria-label="Paginación de fidelización"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground">
            Página {pagination.page} de {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            {pagination.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={growthHref(seccion, pagination.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {pagination.page < pagination.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={growthHref(seccion, pagination.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
