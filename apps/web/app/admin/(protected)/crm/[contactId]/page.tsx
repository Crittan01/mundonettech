import {
  crmActivityKindLabels,
  crmContactStatusLabels,
  crmSuppressionReasonLabels,
  crmVerificationLevelLabels,
  hasAdminPermission,
} from "@mundonettech/core";
import { CrmError } from "@mundonettech/db";
import { Briefcase, Fingerprint, LifeBuoy, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { CrmContactCommercePanel } from "@/components/admin/crm/contact-commerce-panel";
import { CrmContactIdentityPanel } from "@/components/admin/crm/contact-identity-panel";
import {
  CrmContactTasksPanel,
  type SerializedContactTask,
} from "@/components/admin/crm/contact-tasks-panel";
import { crmDateFormatter, verificationTone } from "@/components/admin/crm/crm-presenters";
import { CrmSuppressionForm } from "@/components/admin/crm-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { crmSourceLabels } from "@/lib/admin-presenters";
import { bogotaInputValue } from "@/lib/admin-pricing-presenters";
import { crmService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Contacto CRM 360" };

export default async function CrmContactPage({ params }: PageProps<"/admin/crm/[contactId]">) {
  const session = await requireAdminPage("crm:read");
  const { contactId } = await params;
  if (!z.string().uuid().safeParse(contactId).success) notFound();
  const service = crmService(getDatabase());
  const [contact, organizations, assignees] = await Promise.all([
    service.getContact360(contactId).catch((error: unknown) => {
      if (error instanceof CrmError && error.code === "NOT_FOUND") notFound();
      throw error;
    }),
    service.listOrganizations(),
    service.listTaskAssignees(),
  ]);
  const canWrite = hasAdminPermission(session.profile.role, "crm:write");
  const canSuppress = hasAdminPermission(session.profile.role, "crm:suppress");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadB2b = hasAdminPermission(session.profile.role, "b2b:read");
  const active = contact.status === "ACTIVE";
  const postSaleCount =
    (contact.customer?.returnRequests.length ?? 0) +
    (contact.customer?.warrantyClaims.length ?? 0) +
    (contact.customer?.supportTickets.length ?? 0);

  const serializedTasks: SerializedContactTask[] = contact.tasks.map((task) => ({
    id: task.id,
    version: task.version,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueAtFormatted: crmDateFormatter.format(task.dueAt),
    dueAtInput: bogotaInputValue(task.dueAt),
    assignedToAdminUserId: task.assignedToAdminUserId,
    assignedToDisplayName: task.assignedTo?.displayName ?? "Sin asignar",
  }));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        backHref="/admin/crm"
        backLabel="Volver al CRM"
        eyebrow="Ficha CRM 360°"
        title={`${contact.givenName} ${contact.familyName}`}
        badge={
          <>
            <AdminStatusBadge
              status={contact.status}
              label={crmContactStatusLabels[contact.status]}
              dot
            />
            <AdminStatusBadge
              tone={verificationTone(contact.verificationLevel)}
              label={crmVerificationLevelLabels[contact.verificationLevel]}
            />
          </>
        }
        description={
          <span className="break-all">
            {contact.email} · {contact.phoneE164}
          </span>
        }
        meta={
          <div className="space-y-1">
            <p>
              {contact.organization?.legalName ?? "Sin organización"} · fuente{" "}
              {crmSourceLabels[contact.source] ?? contact.source} · versión {contact.version}
            </p>
            <p>
              Revisión de retención: {crmDateFormatter.format(contact.retentionReviewAt)}
              {contact.suppressionReason
                ? ` · ${crmSuppressionReasonLabels[contact.suppressionReason as keyof typeof crmSuppressionReasonLabels] ?? contact.suppressionReason}`
                : ""}
            </p>
            {contact.mergedIntoContactId ? (
              <p className="text-foreground">
                Este registro fue fusionado en{" "}
                <Link
                  className="font-medium text-primary underline underline-offset-4"
                  href={`/admin/crm/${contact.mergedIntoContactId}`}
                >
                  el contacto principal
                </Link>
                .
              </p>
            ) : null}
            {contact.mergedFrom.length > 0 ? (
              <p>
                Linaje absorbido ({contact.mergedFrom.length}):{" "}
                {contact.mergedFrom.map((entry, index) => (
                  <span key={entry.id}>
                    {index > 0 ? ", " : ""}
                    <Link
                      className="text-primary underline underline-offset-4"
                      href={`/admin/crm/${entry.id}`}
                    >
                      {entry.givenName} {entry.familyName}
                    </Link>
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        }
      />

      <section
        aria-label="Resumen 360 del contacto"
        className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Identidades"
          value={contact.identities.length}
          tone="primary"
          hint={crmVerificationLevelLabels[contact.verificationLevel]}
          icon={<Fingerprint className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Pedidos recientes"
          value={contact.customer?.orders.length ?? 0}
          tone="info"
          hint={contact.customer ? "Cuenta vinculada" : "Sin cuenta vinculada"}
          icon={<ShoppingBag className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Oportunidades B2B"
          value={contact.opportunities.length}
          tone={contact.opportunities.length > 0 ? "success" : "neutral"}
          hint={contact.organization?.legalName ?? "Persona natural"}
          icon={<Briefcase className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Posventa / PQR"
          value={postSaleCount}
          tone={postSaleCount > 0 ? "warning" : "neutral"}
          hint={
            contact.customer
              ? `${contact.customer.returnRequests.length} dev. · ${contact.customer.warrantyClaims.length} gar. · ${contact.customer.supportTickets.length} PQR`
              : "Sin historial posventa"
          }
          icon={<LifeBuoy className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {(canWrite || canSuppress) && active ? (
        <CmsStepUp session={session} />
      ) : !canWrite && !canSuppress ? (
        <AdminNoticeBanner tone="info">Vista de solo lectura para tu rol actual.</AdminNoticeBanner>
      ) : null}

      <AdminTabs
        ariaLabel="Secciones de la ficha CRM"
        tabs={[
          {
            id: "identidad",
            label: "Identidad y edición",
            content: (
              <CrmContactIdentityPanel
                contactId={contact.id}
                version={contact.version}
                organizationId={contact.organizationId}
                identities={contact.identities}
                organizations={organizations}
                active={active}
                canWrite={canWrite}
              />
            ),
          },
          {
            id: "actividades",
            label: "Línea de tiempo",
            badge: contact.activities.length,
            content: (
              <AdminCard id="timeline" headingId="contact-timeline" title="Línea de tiempo">
                {contact.activities.length === 0 ? (
                  <AdminEmptyState
                    title="Sin actividades"
                    description="No hay actividades registradas en este contacto."
                  />
                ) : (
                  <ol className="space-y-3">
                    {contact.activities.map((activity) => (
                      <li
                        key={activity.id}
                        className="rounded-xl border border-border bg-secondary/25 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-semibold">
                            {activity.subject ?? crmActivityKindLabels[activity.kind]}
                          </h3>
                          <AdminStatusBadge
                            tone={activity.redactedAt ? "warning" : "neutral"}
                            label={
                              activity.redactedAt
                                ? "Redactada"
                                : crmActivityKindLabels[activity.kind]
                            }
                            className="shrink-0 whitespace-nowrap"
                          />
                        </div>
                        <p className="mt-2 text-sm wrap-break-word whitespace-pre-wrap">
                          {activity.body}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {activity.createdBy.displayName} ·{" "}
                          {crmDateFormatter.format(activity.occurredAt)}
                          {activity.redactedAt ? " · redactada" : ""}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </AdminCard>
            ),
          },
          {
            id: "tareas",
            label: "Tareas",
            badge: contact.tasks.length,
            content: (
              <CrmContactTasksPanel
                contactId={contact.id}
                tasks={serializedTasks}
                assignees={assignees}
                active={active}
                canWrite={canWrite}
              />
            ),
          },
          {
            id: "comercial",
            label: "Comercial y posventa",
            badge: contact.opportunities.length + postSaleCount,
            content: (
              <CrmContactCommercePanel
                opportunities={contact.opportunities}
                customer={contact.customer}
                canReadB2b={canReadB2b}
                canReadOrders={canReadOrders}
              />
            ),
          },
          ...(active && canSuppress
            ? [
                {
                  id: "retencion",
                  label: "Retención y supresión",
                  content: (
                    <AdminCard
                      id="retencion"
                      headingId="contact-retention"
                      title="Retención y supresión"
                    >
                      <CrmSuppressionForm contactId={contact.id} version={contact.version} />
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
