import { randomUUID } from "node:crypto";

import {
  copilotActionLabels,
  copilotPriorityLabels,
  copilotReasonLabels,
  formatCopCents,
  hasAdminPermission,
  opportunityProposalStatusLabels,
  opportunityStatusLabels,
} from "@mundonettech/core";
import { B2bError } from "@mundonettech/db";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import {
  B2bCloseOpportunityForm,
  B2bCopilotForm,
  B2bProposalBuilder,
  B2bProposalLifecycleForms,
} from "@/components/admin/b2b-proposal-forms";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminTabs,
  AdminStatusBadge,
  resolveAdminStatusTone,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { crmSourceLabels } from "@/lib/admin-presenters";
import { bogotaInputValue } from "@/lib/admin-pricing-presenters";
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

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const copilotFailureLabels: Record<string, string> = {
  CREDENTIAL_NOT_FOUND: "La credencial seleccionada no existe o no pertenece a este ambiente",
  CREDENTIAL_REVOKED: "La credencial seleccionada fue revocada",
  CREDENTIAL_INVALID: "La credencial de Google Gemini no tiene un formato válido",
  PROVIDER_TIMEOUT: "Google Gemini superó el tiempo máximo de respuesta",
  PROVIDER_RATE_LIMITED: "Límite de solicitudes alcanzado en Google Gemini",
  PROVIDER_REJECTED: "Google Gemini rechazó la solicitud",
  PROVIDER_ERROR: "Error temporal en Google Gemini",
  INVALID_OUTPUT: "La respuesta del modelo no cumplió el contrato estructurado",
  NETWORK_ERROR: "Error de red al consultar Google Gemini",
  UNAUTHORIZED: "Google Gemini rechazó la autenticación de la llave API",
};

const proposalItemColumns: readonly AdminDataTableColumn[] = [
  { key: "title", header: "Producto / Ítem", hideOnMobile: true },
  { key: "sku", header: "SKU", mono: true },
  { key: "quantity", header: "Cantidad", align: "right", mono: true },
  { key: "unitPrice", header: "Valor unitario", align: "right", mono: true },
  { key: "tax", header: "IVA", align: "right", mono: true },
  { key: "lineTotal", header: "Total línea", align: "right", mono: true },
];

function formatCopilotFailure(code: string): string {
  return (
    copilotFailureLabels[code] ??
    "No pudimos completar el análisis con el Copiloto. Inténtalo de nuevo."
  );
}

function defaultExpiry(): string {
  return bogotaInputValue(new Date(Date.now() + 7 * 86_400_000));
}

function copilotOutput(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  const priority =
    typeof root.priority === "string" && root.priority in copilotPriorityLabels
      ? copilotPriorityLabels[root.priority as keyof typeof copilotPriorityLabels]
      : null;
  const action =
    typeof root.nextAction === "string" && root.nextAction in copilotActionLabels
      ? copilotActionLabels[root.nextAction as keyof typeof copilotActionLabels]
      : null;
  const confidence =
    typeof root.confidenceBps === "number" &&
    Number.isSafeInteger(root.confidenceBps) &&
    root.confidenceBps >= 0 &&
    root.confidenceBps <= 10_000
      ? root.confidenceBps
      : null;
  const reasons = Array.isArray(root.reasonCodes)
    ? root.reasonCodes
        .filter(
          (reason): reason is keyof typeof copilotReasonLabels =>
            typeof reason === "string" && reason in copilotReasonLabels,
        )
        .map((reason) => copilotReasonLabels[reason])
    : [];
  return priority && action && confidence !== null
    ? { priority, action, confidence, reasons }
    : null;
}

function copilotRunTone(status: string): AdminStatusTone {
  if (status === "SUCCEEDED") return "success";
  if (status === "FAILED") return "destructive";
  return "info";
}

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
    <div className="space-y-8">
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
        meta={`Registrada ${dateFormatter.format(opportunity.createdAt)} · control de versión ${opportunity.version} · propuesta actual ${opportunity.currentVersion}`}
      />

      <section
        aria-label="Resumen de la oportunidad B2B"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          label="Estado"
          value={opportunityStatusLabels[opportunity.status]}
          tone={statusTone}
          hint={`Versión de control ${opportunity.version}`}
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
        />
        <AdminKpiCard
          label="Versiones emitidas"
          value={opportunity.proposals.length}
          tone="info"
          hint="Propuestas versionadas"
        />
        <AdminKpiCard
          label="Ejecuciones Copiloto"
          value={opportunity.copilotRuns.length}
          tone="neutral"
          hint="Análisis 0-PII"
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
        ariaLabel="Secciones de la oportunidad B2B"
        tabs={[
          {
            id: "necesidad",
            label: "Necesidad comercial",
            content: (
              <AdminCard id="necesidad" headingId="b2b-need" title="Necesidad comercial">
                <p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
                  {opportunity.requirements}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  Fuente: {crmSourceLabels[opportunity.source] ?? opportunity.source} · autorización
                  registrada {dateFormatter.format(opportunity.acceptedAt)}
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
                        defaultExpiry={defaultExpiry()}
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
              <AdminCard
                id="propuestas"
                headingId="proposal-history"
                title={`Versiones (${opportunity.proposals.length})`}
              >
                <div className="space-y-4">
                  {opportunity.proposals.length === 0 ? (
                    <AdminEmptyState
                      title="Sin propuestas todavía"
                      description="Aún no hay propuestas para esta oportunidad."
                    />
                  ) : (
                    opportunity.proposals.map((proposal) => {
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
                                <h3 className="text-lg font-semibold">
                                  Versión {proposal.version} ·{" "}
                                  {opportunityProposalStatusLabels[proposal.status]}
                                </h3>
                                <AdminStatusBadge
                                  status={proposal.status}
                                  label={opportunityProposalStatusLabels[proposal.status]}
                                  dot
                                />
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Creada {dateFormatter.format(proposal.createdAt)} · vence{" "}
                                {dateFormatter.format(proposal.expiresAt)}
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
                            <p className="rounded-xl border border-border bg-card p-3.5 text-sm break-words whitespace-pre-wrap text-muted-foreground">
                              {proposal.commercialNotes}
                            </p>
                          ) : null}

                          {proposal.status === "CONVERTED" ? (
                            <div className="rounded-xl border border-success bg-card p-4 text-sm">
                              <p>
                                Aceptada{" "}
                                {proposal.acceptedAt
                                  ? dateFormatter.format(proposal.acceptedAt)
                                  : ""}{" "}
                                por {proposal.signerName ?? "identidad anonimizada"}.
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
                              opportunityId={opportunity.id}
                              status={proposal.status}
                              expectedOpportunityVersion={opportunity.version}
                            />
                          ) : null}
                        </article>
                      );
                    })
                  )}
                </div>
              </AdminCard>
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
              <AdminCard
                id="copiloto"
                headingId="b2b-copilot"
                title="Copiloto 0-PII"
                description="Clasifica prioridad y siguiente acción usando solo agregados numéricos y estados. No modifica precios ni oportunidades."
              >
                <div className="space-y-4">
                  {canWrite ? (
                    !copilotAuthorized ? (
                      <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
                        Confirma tu autenticador para habilitar el Copiloto 0-PII y leer las
                        credenciales disponibles.
                      </p>
                    ) : credentials.length > 0 ? (
                      <B2bCopilotForm
                        opportunityId={opportunity.id}
                        requestId={randomUUID()}
                        credentials={credentials}
                      />
                    ) : canReadIntegrations ? (
                      <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
                        Configura una credencial Google Gemini en{" "}
                        <Link
                          href="/admin/integraciones"
                          className="text-primary underline underline-offset-4"
                        >
                          Integraciones
                        </Link>{" "}
                        para habilitar el análisis real.
                      </p>
                    ) : (
                      <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
                        Solicita a un rol con permisos de integraciones configurar una credencial
                        Google Gemini activa para habilitar el análisis real.
                      </p>
                    )
                  ) : null}

                  {opportunity.copilotRuns.length === 0 ? (
                    <AdminEmptyState
                      title="Sin ejecuciones"
                      description="No hay ejecuciones del Copiloto."
                    />
                  ) : (
                    <ul className="space-y-3">
                      {opportunity.copilotRuns.map((run) => {
                        const output = copilotOutput(run.output);
                        const runLabel =
                          run.status === "SUCCEEDED"
                            ? "Clasificación completada"
                            : run.status === "FAILED"
                              ? "Ejecución fallida"
                              : "Ejecución solicitada";
                        return (
                          <li
                            key={run.id}
                            className="rounded-xl border border-border bg-secondary/25 p-4 text-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-medium">
                                {runLabel} · <span className="font-mono text-xs">{run.model}</span>
                              </p>
                              <AdminStatusBadge
                                tone={copilotRunTone(run.status)}
                                label={runLabel}
                                dot
                              />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {dateFormatter.format(run.createdAt)}
                            </p>
                            {output ? (
                              <p className="mt-2">
                                Prioridad <strong>{output.priority}</strong> · Siguiente acción:{" "}
                                <strong>{output.action}</strong> · confianza{" "}
                                {formatPercentageBps(BigInt(output.confidence))}
                              </p>
                            ) : null}
                            {output && output.reasons.length > 0 ? (
                              <p className="mt-1 text-muted-foreground">
                                Motivos: {output.reasons.join(", ")}
                              </p>
                            ) : null}
                            {run.failureCode ? (
                              <p className="mt-2 text-destructive">
                                {formatCopilotFailure(run.failureCode)}
                              </p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
