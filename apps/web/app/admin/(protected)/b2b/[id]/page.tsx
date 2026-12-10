import { randomUUID } from "node:crypto";

import { hasAdminPermission, opportunityStatusLabels } from "@mundonettech/core";
import { B2bError } from "@mundonettech/db";
import { Briefcase, FileText, Layers, Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { b2bDateFormatter, defaultProposalExpiry } from "@/components/admin/b2b/b2b-presenters";
import { B2bCopilotPanel } from "@/components/admin/b2b/copilot-panel";
import { B2bProposalsPanel } from "@/components/admin/b2b/proposals-panel";
import { B2bCloseOpportunityForm, B2bProposalBuilder } from "@/components/admin/b2b-proposal-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  resolveAdminStatusTone,
} from "@/components/admin/ui";
import { crmSourceLabels } from "@/lib/admin-presenters";
import { b2bService } from "@/lib/b2b";
import { getDatabase } from "@/lib/db";
import { getIntegrationCredentialVault } from "@/lib/integrations";
import {
  AdminAuthorizationError,
  getAdminSession,
  requireAdminPage,
} from "@/lib/security/admin-auth";

export const metadata = {
  title: "Detalle de oportunidad B2B",
  robots: { index: false, follow: false },
};

export default async function B2bOpportunityPage({ params }: PageProps<"/admin/b2b/[id]">) {
  const session = await requireAdminPage("b2b:read");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  let opportunity;
  try {
    opportunity = await b2bService(getDatabase()).getOpportunity(id);
  } catch (error) {
    if (error instanceof B2bError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const canWrite = hasAdminPermission(session.profile.role, "b2b:write");
  const canReadCrm = hasAdminPermission(session.profile.role, "crm:read");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadIntegrations = hasAdminPermission(session.profile.role, "integrations:read");
  const active = !["WON", "LOST", "CANCELLED"].includes(opportunity.status);
  let copilotAuthorized = false;
  if (canWrite) {
    try {
      await getAdminSession({ permission: "b2b:write", requireRecentMfa: true });
      copilotAuthorized = true;
    } catch (error) {
      if (error instanceof AdminAuthorizationError) {
        if (error.code === "MFA_STALE") {
          copilotAuthorized = false;
        } else if (error.code === "AAL1") {
          redirect("/admin/login/mfa");
        } else {
          redirect(`/admin/login?reason=${error.code === "TIMEOUT" ? "timeout" : "security"}`);
        }
      } else {
        throw error;
      }
    }
  }
  const credentials = copilotAuthorized
    ? (await getIntegrationCredentialVault().forSystemProvider("gemini").list({ limit: 100 })).items
        .filter((credential) => credential.provider === "gemini" && !credential.revokedAt)
        .map((credential, index) => ({
          id: credential.id,
          accountName: `Integración Gemini ${index + 1}`,
        }))
    : [];

  const statusTone = resolveAdminStatusTone(opportunity.status);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        backHref="/admin/b2b"
        backLabel="Volver al canal B2B"
        eyebrow="Oportunidad B2B"
        title={opportunity.organization?.legalName ?? "Organización no disponible"}
        badge={
          <AdminStatusBadge
            status={opportunity.status}
            label={opportunityStatusLabels[opportunity.status]}
            dot
          />
        }
        description={
          <span className="break-all">
            {canReadCrm ? (
              <Link
                href={`/admin/crm/${opportunity.contact.id}`}
                className="text-primary underline underline-offset-4"
              >
                {opportunity.contact.givenName} {opportunity.contact.familyName}
              </Link>
            ) : (
              <>
                {opportunity.contact.givenName} {opportunity.contact.familyName}
              </>
            )}{" "}
            · {opportunity.contact.email} · {opportunity.contact.phoneE164} · NIT{" "}
            {opportunity.organization?.taxId ?? "No informado"}
          </span>
        }
        meta={`Registrada ${b2bDateFormatter.format(opportunity.createdAt)} · control de versión ${opportunity.version} · propuesta actual ${opportunity.currentVersion}`}
      />

      <section
        aria-label="Resumen de la oportunidad B2B"
        className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Estado"
          value={opportunityStatusLabels[opportunity.status]}
          tone={statusTone}
          hint={`Versión de control ${opportunity.version}`}
          icon={<Briefcase className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Propuesta actual"
          value={`v${opportunity.currentVersion}`}
          tone="primary"
          hint={
            opportunity.organization?.priceList?.code
              ? `Lista ${opportunity.organization.priceList.code}`
              : "Tarifa de catálogo"
          }
          icon={<FileText className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Versiones emitidas"
          value={opportunity.proposals.length}
          tone="info"
          hint="Propuestas versionadas"
          icon={<Layers className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Ejecuciones Copiloto"
          value={opportunity.copilotRuns.length}
          tone="neutral"
          hint="Análisis 0-PII"
          icon={<Sparkles className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="info">Vista de solo lectura para tu rol actual.</AdminNoticeBanner>
      )}

      <AdminTabs
        ariaLabel="Secciones de la oportunidad B2B"
        tabs={[
          {
            id: "necesidad",
            label: "Necesidad comercial",
            content: (
              <AdminCard id="necesidad" headingId="b2b-need" title="Necesidad comercial">
                <p className="text-sm wrap-break-word whitespace-pre-wrap text-muted-foreground">
                  {opportunity.requirements}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  Fuente: {crmSourceLabels[opportunity.source] ?? opportunity.source} · autorización
                  registrada {b2bDateFormatter.format(opportunity.acceptedAt)}
                </p>
              </AdminCard>
            ),
          },
          ...(canWrite && active
            ? [
                {
                  id: "nueva-propuesta",
                  label: "Nueva propuesta",
                  content: (
                    <AdminCard
                      id="nueva-propuesta"
                      headingId="b2b-new-proposal"
                      title="Nueva versión de propuesta"
                      description={`La lista asignada es ${
                        opportunity.organization?.priceList?.code ??
                        "ninguna; se usará el precio de catálogo por defecto"
                      }.`}
                    >
                      <B2bProposalBuilder
                        opportunityId={opportunity.id}
                        expectedVersion={opportunity.version}
                        defaultExpiry={defaultProposalExpiry()}
                      />
                    </AdminCard>
                  ),
                },
              ]
            : []),
          {
            id: "propuestas",
            label: "Versiones de propuesta",
            badge: opportunity.proposals.length,
            content: (
              <B2bProposalsPanel
                opportunityId={opportunity.id}
                expectedOpportunityVersion={opportunity.version}
                proposals={opportunity.proposals}
                canWrite={canWrite}
                active={active}
                canReadOrders={canReadOrders}
              />
            ),
          },
          ...(canWrite && active
            ? [
                {
                  id: "cierre",
                  label: "Cierre de oportunidad",
                  content: (
                    <AdminCard headingId="b2b-close" title="Cierre de oportunidad">
                      <B2bCloseOpportunityForm
                        opportunityId={opportunity.id}
                        expectedVersion={opportunity.version}
                      />
                    </AdminCard>
                  ),
                },
              ]
            : []),
          {
            id: "copiloto",
            label: "Copiloto 0-PII",
            badge: opportunity.copilotRuns.length,
            content: (
              <B2bCopilotPanel
                opportunityId={opportunity.id}
                requestId={randomUUID()}
                canWrite={canWrite}
                copilotAuthorized={copilotAuthorized}
                canReadIntegrations={canReadIntegrations}
                credentials={credentials}
                copilotRuns={opportunity.copilotRuns}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
