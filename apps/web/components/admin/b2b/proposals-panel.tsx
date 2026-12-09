import { formatCopCents, opportunityProposalStatusLabels } from "@mundonettech/core";
import Link from "next/link";

import { B2bProposalLifecycleForms } from "@/components/admin/b2b-proposal-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminStatusBadge,
  type AdminDataTableRow,
} from "@/components/admin/ui";

import { b2bDateFormatter, proposalItemColumns } from "./b2b-presenters";

interface ProposalItemRecord {
  readonly id: string;
  readonly titleSnapshot: string;
  readonly skuSnapshot: string;
  readonly quantity: number;
  readonly unitPriceCents: bigint;
  readonly taxCents: bigint;
  readonly lineTotalCents: bigint;
}

interface ProposalRecord {
  readonly id: string;
  readonly version: number;
  readonly status: keyof typeof opportunityProposalStatusLabels;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly priceListCodeSnapshot: string | null;
  readonly priceListVersionSnapshot: number | null;
  readonly subtotalCents: bigint;
  readonly discountCents: bigint;
  readonly taxCents: bigint;
  readonly shippingCents: bigint;
  readonly totalCents: bigint;
  readonly commercialNotes: string | null;
  readonly acceptedAt: Date | null;
  readonly signerName: string | null;
  readonly orderId: string | null;
  readonly items: readonly ProposalItemRecord[];
}

export function B2bProposalsPanel({
  opportunityId,
  expectedOpportunityVersion,
  proposals,
  canWrite,
  active,
  canReadOrders,
}: {
  readonly opportunityId: string;
  readonly expectedOpportunityVersion: number;
  readonly proposals: readonly ProposalRecord[];
  readonly canWrite: boolean;
  readonly active: boolean;
  readonly canReadOrders: boolean;
}) {
  return (
    <AdminCard
      id="propuestas"
      headingId="proposal-history"
      title={`Versiones (${proposals.length})`}
    >
      <div className="space-y-4">
        {proposals.length === 0 ? (
          <AdminEmptyState
            title="Sin propuestas todavía"
            description="Aún no hay propuestas para esta oportunidad."
          />
        ) : (
          proposals.map((proposal) => {
            const itemRows: AdminDataTableRow[] = proposal.items.map((item) => ({
              id: item.id,
              mobileTitle: item.titleSnapshot,
              mobileSubtitle: <span className="font-mono">{item.skuSnapshot}</span>,
              cells: {
                title: item.titleSnapshot,
                sku: item.skuSnapshot,
                quantity: item.quantity,
                unitPrice: formatCopCents(item.unitPriceCents),
                tax: formatCopCents(item.taxCents),
                lineTotal: formatCopCents(item.lineTotalCents),
              },
            }));

            return (
              <article
                key={proposal.id}
                className="space-y-5 rounded-xl border border-border bg-secondary/20 p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold">Versión {proposal.version}</h3>
                      <AdminStatusBadge
                        status={proposal.status}
                        label={opportunityProposalStatusLabels[proposal.status]}
                        dot
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Creada {b2bDateFormatter.format(proposal.createdAt)} · vence{" "}
                      {b2bDateFormatter.format(proposal.expiresAt)}
                    </p>
                    {proposal.priceListCodeSnapshot ? (
                      <p className="text-xs text-muted-foreground">
                        Lista {proposal.priceListCodeSnapshot} · instantánea v
                        {proposal.priceListVersionSnapshot}
                      </p>
                    ) : null}
                  </div>
                  <p className="font-mono text-xl font-bold tabular-nums">
                    {formatCopCents(proposal.totalCents)}
                  </p>
                </div>

                <AdminDataTable
                  caption={`Ítems de la propuesta versión ${proposal.version}`}
                  ariaLabel={`Ítems de la propuesta versión ${proposal.version}`}
                  columns={proposalItemColumns}
                  rows={itemRows}
                  minWidthClass="min-w-[42rem]"
                />

                <dl className="grid gap-3 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Subtotal</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                      {formatCopCents(proposal.subtotalCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Descuento</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                      −{formatCopCents(proposal.discountCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Impuestos</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                      {formatCopCents(proposal.taxCents)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Envío</dt>
                    <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                      {formatCopCents(proposal.shippingCents)}
                    </dd>
                  </div>
                </dl>

                {proposal.commercialNotes ? (
                  <p className="rounded-xl border border-border bg-card p-3.5 text-sm wrap-break-word whitespace-pre-wrap text-muted-foreground">
                    {proposal.commercialNotes}
                  </p>
                ) : null}

                {proposal.status === "CONVERTED" ? (
                  <div className="rounded-xl border border-success bg-card p-4 text-sm">
                    <p>
                      Aceptada{" "}
                      {proposal.acceptedAt ? b2bDateFormatter.format(proposal.acceptedAt) : ""} por{" "}
                      {proposal.signerName ?? "identidad anonimizada"}.
                    </p>
                    {proposal.orderId && canReadOrders ? (
                      <Link
                        href={`/admin/pedidos/${proposal.orderId}`}
                        className="mt-2 inline-flex font-medium text-primary underline underline-offset-4"
                      >
                        Abrir pedido convertido
                      </Link>
                    ) : null}
                  </div>
                ) : null}

                {canWrite && active ? (
                  <B2bProposalLifecycleForms
                    proposalId={proposal.id}
                    opportunityId={opportunityId}
                    status={proposal.status}
                    expectedOpportunityVersion={expectedOpportunityVersion}
                  />
                ) : null}
              </article>
            );
          })
        )}
      </div>
    </AdminCard>
  );
}
