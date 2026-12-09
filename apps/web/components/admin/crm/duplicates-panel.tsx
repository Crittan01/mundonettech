import { formatCrmMatchReasons } from "@mundonettech/core";
import Link from "next/link";

import { CrmDetectDuplicatesForm, CrmMergeForm } from "@/components/admin/crm-forms";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";

interface CrmMergeCandidateItem {
  readonly id: string;
  readonly version: number;
  readonly matchScore: number;
  readonly matchReasons: unknown;
  readonly resolutionNote: string | null;
  readonly sourceContact: {
    readonly id: string;
    readonly version: number;
    readonly givenName: string | null;
    readonly familyName: string | null;
    readonly email: string | null;
    readonly phoneE164: string | null;
  };
  readonly targetContact: {
    readonly id: string;
    readonly version: number;
    readonly givenName: string | null;
    readonly familyName: string | null;
    readonly email: string | null;
    readonly phoneE164: string | null;
  };
}

export function CrmDuplicatesPanel({
  canWrite,
  canMerge,
  pending,
  reversibleMerges,
}: {
  readonly canWrite: boolean;
  readonly canMerge: boolean;
  readonly pending: readonly CrmMergeCandidateItem[];
  readonly reversibleMerges: readonly CrmMergeCandidateItem[];
}) {
  return (
    <AdminCard
      headingId="crm-duplicates"
      title="Duplicados e identidad"
      description="La fusión y la reversa exigen Anillo 1 y MFA reciente."
      actions={canWrite ? <CrmDetectDuplicatesForm /> : undefined}
    >
      <div className="space-y-4">
        {pending.length === 0 ? (
          <AdminEmptyState
            title="Sin duplicados pendientes"
            description="No hay candidatas de duplicado pendientes."
          />
        ) : (
          pending.map((candidate) => (
            <article
              key={candidate.id}
              className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  Coincidencia {formatPercentageBps(BigInt(candidate.matchScore))} ·{" "}
                  {formatCrmMatchReasons(candidate.matchReasons)}
                </h3>
                <AdminStatusBadge
                  status="PENDING"
                  label="Pendiente de revisión"
                  dot
                  className="shrink-0 whitespace-nowrap"
                />
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <p className="min-w-0">
                  <Link
                    className="font-medium wrap-break-word text-primary underline underline-offset-4"
                    href={`/admin/crm/${candidate.sourceContact.id}`}
                  >
                    Origen: {candidate.sourceContact.givenName} {candidate.sourceContact.familyName}
                  </Link>
                  <br />
                  <span className="font-mono text-xs break-all text-muted-foreground">
                    {candidate.sourceContact.email} · {candidate.sourceContact.phoneE164}
                  </span>
                </p>
                <p className="min-w-0">
                  <Link
                    className="font-medium wrap-break-word text-primary underline underline-offset-4"
                    href={`/admin/crm/${candidate.targetContact.id}`}
                  >
                    Destino: {candidate.targetContact.givenName}{" "}
                    {candidate.targetContact.familyName}
                  </Link>
                  <br />
                  <span className="font-mono text-xs break-all text-muted-foreground">
                    {candidate.targetContact.email} · {candidate.targetContact.phoneE164}
                  </span>
                </p>
              </div>
              {canMerge ? (
                <CrmMergeForm
                  candidateId={candidate.id}
                  version={candidate.version}
                  sourceVersion={candidate.sourceContact.version}
                  targetVersion={candidate.targetContact.version}
                  status="PENDING"
                />
              ) : null}
            </article>
          ))
        )}
        {reversibleMerges.length > 0 ? (
          <div className="space-y-3 pt-2">
            <h3 className="text-xl font-semibold">Fusiones reversibles</h3>
            {reversibleMerges.map((candidate) => (
              <article
                key={candidate.id}
                className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-2xs"
              >
                <p className="text-sm wrap-break-word">
                  <Link
                    className="font-medium text-primary underline underline-offset-4"
                    href={`/admin/crm/${candidate.targetContact.id}`}
                  >
                    {candidate.targetContact.givenName} {candidate.targetContact.familyName}
                  </Link>{" "}
                  conserva el linaje de {candidate.sourceContact.givenName}{" "}
                  {candidate.sourceContact.familyName} · {candidate.resolutionNote}
                </p>
                {canMerge ? (
                  <CrmMergeForm
                    candidateId={candidate.id}
                    version={candidate.version}
                    sourceVersion={candidate.sourceContact.version}
                    targetVersion={candidate.targetContact.version}
                    status="MERGED"
                  />
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </AdminCard>
  );
}
