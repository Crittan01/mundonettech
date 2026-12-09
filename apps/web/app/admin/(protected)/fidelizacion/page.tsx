import {
  hasAdminPermission,
  loyaltyTxnTypeLabels,
  referralRejectionReasonLabels,
  referralStatusLabels,
} from "@mundonettech/core";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LoyaltyLedgerPanel, ReferralsPanel } from "@/components/admin/loyalty/loyalty-panels";
import {
  allowedLoyaltySections,
  loyaltyDateFormatter,
  loyaltyNumberFormatter,
  parsePositivePage,
  referralTone,
  type LoyaltySection,
} from "@/components/admin/loyalty/loyalty-presenters";
import {
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { growthService } from "@/lib/growth";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Fidelización y referidos" };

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
  const seccion: LoyaltySection = allowedLoyaltySections.includes(rawSection as LoyaltySection)
    ? (rawSection as LoyaltySection)
    : "ALL";
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const service = growthService();
  const useSingleAllQuery = requestedPage === 1;
  const overview = await service.getAdminOverview(session.profile.id, {
    tab: useSingleAllQuery ? "ALL" : seccion === "ALL" ? "LOYALTY" : seccion,
    page: requestedPage,
    pageSize: 20,
  });
  const missingTabs: Array<Exclude<LoyaltySection, "ALL">> = useSingleAllQuery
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
    mobileSubtitle: loyaltyDateFormatter.format(entry.createdAt),
    mobileBadge: (
      <AdminStatusBadge
        tone={entry.points >= 0 ? "success" : "warning"}
        label={loyaltyTxnTypeLabels[entry.type]}
      />
    ),
    cells: {
      createdAt: loyaltyDateFormatter.format(entry.createdAt),
      customerEmail: <span className="break-all">{entry.customerEmail}</span>,
      orderNumber: entry.orderNumber,
      type: (
        <AdminStatusBadge
          tone={entry.points >= 0 ? "success" : "warning"}
          label={loyaltyTxnTypeLabels[entry.type]}
        />
      ),
      points: `${entry.points > 0 ? "+" : ""}${loyaltyNumberFormatter.format(entry.points)}`,
      balanceAfter: loyaltyNumberFormatter.format(entry.balanceAfter),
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
      mobileSubtitle: loyaltyDateFormatter.format(referral.createdAt),
      mobileBadge: badge,
      cells: {
        code: <span className="font-medium">{referral.code}</span>,
        referrerEmail: <span className="break-all">{referral.referrerEmail}</span>,
        referredEmail: <span className="break-all">{referral.referredEmail}</span>,
        status: badge,
        orderNumber: referral.orderNumber ?? "—",
        createdAt: loyaltyDateFormatter.format(referral.createdAt),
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
          value={loyaltyNumberFormatter.format(BigInt(overview.totals.points))}
          tone="primary"
        />
        <AdminKpiCard
          label="Cuentas con saldo"
          value={loyaltyNumberFormatter.format(overview.totals.customers)}
          tone="info"
        />
        <AdminKpiCard
          label="Referidos con recompensa vigente"
          value={loyaltyNumberFormatter.format(overview.totals.referrals)}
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
            badge: loyaltyNumberFormatter.format(overview.totals.loyaltyTxns),
            content: (
              <LoyaltyLedgerPanel
                rows={loyaltyRows}
                total={overview.totals.loyaltyTxns}
                page={loyaltyPage}
                totalPages={loyaltyTotalPages}
              />
            ),
          },
          {
            id: "referrals",
            label: "Referidos",
            badge: loyaltyNumberFormatter.format(overview.totals.totalReferrals),
            content: (
              <ReferralsPanel
                rows={referralRows}
                total={overview.totals.totalReferrals}
                page={referralPage}
                totalPages={referralTotalPages}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
