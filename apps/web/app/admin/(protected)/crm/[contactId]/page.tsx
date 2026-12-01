import {
  crmActivityKindLabels,
  crmContactStatusLabels,
  crmIdentityKindLabels,
  crmSuppressionReasonLabels,
  crmTaskPriorityLabels,
  crmTaskStatusLabels,
  crmVerificationLevelLabels,
  formatCopCents,
  hasAdminPermission,
  opportunityStatusLabels,
} from "@mundonettech/core";
import { CrmError, type ContactVerificationLevel } from "@mundonettech/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  CrmActivityForm,
  CrmContactForm,
  CrmDetectDuplicatesForm,
  CrmSuppressionForm,
  CrmTaskForm,
  CrmVerificationForm,
} from "@/components/admin/crm-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminTabs,
  AdminStatusBadge,
} from "@/components/admin/ui";
import {
  crmSourceLabels,
  fulfillmentStatusLabels,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/lib/admin-presenters";
import { bogotaInputValue } from "@/lib/admin-pricing-presenters";
import { crmService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Contacto CRM 360" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const customerStatusLabels: Record<string, string> = {
  ACTIVE: "Activa",
  GUEST: "Invitado",
  ANONYMIZED: "Anonimizada",
};

function verificationTone(level: ContactVerificationLevel): "success" | "info" | "warning" {
  switch (level) {
    case "IDENTITY_VERIFIED":
    case "DUAL_CHANNEL_VERIFIED":
      return "success";
    case "SINGLE_CHANNEL_VERIFIED":
      return "info";
    case "UNVERIFIED":
      return "warning";
  }
}

function taskPriorityTone(priority: string): "destructive" | "warning" | "info" | "neutral" {
  if (priority === "URGENT") return "destructive";
  if (priority === "HIGH") return "warning";
  if (priority === "NORMAL") return "info";
  return "neutral";
}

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

  return (
    <div className="space-y-8">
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
              Revisión de retención: {dateFormatter.format(contact.retentionReviewAt)}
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
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          label="Identidades"
          value={contact.identities.length}
          tone="primary"
          hint={crmVerificationLevelLabels[contact.verificationLevel]}
        />
        <AdminKpiCard
          label="Pedidos recientes"
          value={contact.customer?.orders.length ?? 0}
          tone="info"
          hint={contact.customer ? "Cuenta vinculada" : "Sin cuenta vinculada"}
        />
        <AdminKpiCard
          label="Oportunidades B2B"
          value={contact.opportunities.length}
          tone={contact.opportunities.length > 0 ? "success" : "neutral"}
          hint={contact.organization?.legalName ?? "Persona natural"}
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
        />
      </section>

      {(canWrite || canSuppress) && active ? (
        <CmsStepUp session={session} />
      ) : !canWrite && !canSuppress ? (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      ) : null}

      <AdminTabs
        ariaLabel="Secciones de la ficha CRM"
        tabs={[
          {
            id: "identidad",
            label: "Identidad y edición",
            content: (
              <div className="space-y-6">
                <AdminCard
                  id="identidades"
                  headingId="contact-identities"
                  title="Identidades verificables"
                >
                  {contact.identities.length === 0 ? (
                    <AdminEmptyState
                      title="Sin identidades activas"
                      description="No quedan identidades activas asociadas a este contacto."
                    />
                  ) : (
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {contact.identities.map((identity) => (
                        <li
                          key={identity.id}
                          className="rounded-xl border border-border bg-secondary/30 p-3.5 text-sm break-all"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {crmIdentityKindLabels[identity.kind]}
                            </span>
                            <AdminStatusBadge
                              tone={
                                identity.retiredAt
                                  ? "neutral"
                                  : identity.verifiedAt
                                    ? "success"
                                    : "warning"
                              }
                              label={
                                identity.retiredAt
                                  ? "Retirada"
                                  : identity.verifiedAt
                                    ? "Verificada"
                                    : "Sin verificar"
                              }
                              dot
                            />
                          </div>
                          <p className="mt-1 font-mono text-xs text-foreground">
                            {identity.normalizedValue}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {identity.verifiedAt
                              ? `Verificada ${dateFormatter.format(identity.verifiedAt)}`
                              : "Pendiente de verificación"}
                            {identity.retiredAt ? " · retirada" : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </AdminCard>

                {active && canWrite ? (
                  <div id="edicion" className="space-y-6">
                    <AdminCard
                      headingId="contact-edit"
                      title="Edición y verificación"
                      actions={<CrmDetectDuplicatesForm contactId={contact.id} />}
                    >
                      <div className="space-y-4">
                        <details className="rounded-xl border border-border bg-secondary/35 p-4">
                          <summary className="cursor-pointer font-semibold">
                            Editar datos sin revelar PII
                          </summary>
                          <div className="mt-4">
                            <CrmContactForm
                              organizations={organizations}
                              contact={{
                                id: contact.id,
                                version: contact.version,
                                organizationId: contact.organizationId,
                              }}
                            />
                          </div>
                        </details>
                        <div className="rounded-xl border border-border bg-card p-4">
                          <CrmVerificationForm contactId={contact.id} version={contact.version} />
                        </div>
                      </div>
                    </AdminCard>

                    <AdminCard headingId="contact-activity-form" title="Registrar actividad">
                      <CrmActivityForm contactId={contact.id} />
                    </AdminCard>
                  </div>
                ) : null}
              </div>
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
                            {crmActivityKindLabels[activity.kind]} ·{" "}
                            {activity.subject ?? "Sin asunto"}
                          </h3>
                          <AdminStatusBadge
                            tone={activity.redactedAt ? "warning" : "neutral"}
                            label={
                              activity.redactedAt
                                ? "Redactada"
                                : crmActivityKindLabels[activity.kind]
                            }
                          />
                        </div>
                        <p className="mt-2 text-sm break-words whitespace-pre-wrap">
                          {activity.body}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {activity.createdBy.displayName} ·{" "}
                          {dateFormatter.format(activity.occurredAt)}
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
              <AdminCard id="tareas" headingId="contact-tasks" title="Tareas">
                <div className="space-y-4">
                  {contact.tasks.length === 0 ? (
                    <AdminEmptyState
                      title="Sin tareas asignadas"
                      description="No hay tareas registradas para este contacto."
                    />
                  ) : (
                    <div className="space-y-3">
                      {contact.tasks.map((task) => (
                        <article
                          key={task.id}
                          className="rounded-xl border border-border bg-card p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="font-semibold">
                              {task.title} · {crmTaskStatusLabels[task.status]} ·{" "}
                              {crmTaskPriorityLabels[task.priority]}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <AdminStatusBadge
                                status={task.status}
                                label={crmTaskStatusLabels[task.status]}
                              />
                              <AdminStatusBadge
                                tone={taskPriorityTone(task.priority)}
                                label={crmTaskPriorityLabels[task.priority]}
                              />
                            </div>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Vence {dateFormatter.format(task.dueAt)} ·{" "}
                            {task.assignedTo?.displayName ?? "Sin asignar"} · versión {task.version}
                          </p>
                          {task.description ? (
                            <p className="mt-2 text-sm break-words whitespace-pre-wrap">
                              {task.description}
                            </p>
                          ) : null}
                          {canWrite &&
                          active &&
                          !["COMPLETED", "CANCELLED"].includes(task.status) ? (
                            <details className="mt-3 border-t border-border pt-3">
                              <summary className="cursor-pointer text-sm font-medium">
                                Gestionar tarea
                              </summary>
                              <div className="mt-3">
                                <CrmTaskForm
                                  contactId={contact.id}
                                  assignees={assignees}
                                  task={{
                                    id: task.id,
                                    version: task.version,
                                    title: task.title,
                                    description: task.description,
                                    status: task.status,
                                    priority: task.priority,
                                    dueAt: bogotaInputValue(task.dueAt),
                                    assignedToAdminUserId: task.assignedToAdminUserId,
                                  }}
                                />
                              </div>
                            </details>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )}

                  {canWrite && active ? (
                    <details className="rounded-xl border border-border bg-secondary/35 p-4">
                      <summary className="cursor-pointer font-semibold">Crear tarea</summary>
                      <div className="mt-4">
                        <CrmTaskForm contactId={contact.id} assignees={assignees} />
                      </div>
                    </details>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "comercial",
            label: "Comercial y posventa",
            badge: contact.opportunities.length + postSaleCount,
            content: (
              <AdminCard
                id="comercial"
                headingId="contact-commerce"
                title="Visión comercial y posventa"
              >
                <div className="space-y-5">
                  {contact.opportunities.length > 0 ? (
                    <div className="space-y-2.5">
                      <h3 className="text-base font-semibold">
                        Oportunidades B2B ({contact.opportunities.length})
                      </h3>
                      <ul className="space-y-2">
                        {contact.opportunities.map((opportunity) => (
                          <li
                            key={opportunity.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/25 p-3.5 text-sm"
                          >
                            <div>
                              {canReadB2b ? (
                                <Link
                                  className="font-medium text-primary underline underline-offset-4"
                                  href={`/admin/b2b/${opportunity.id}`}
                                >
                                  Oportunidad B2B
                                </Link>
                              ) : (
                                <span className="font-medium">Oportunidad B2B</span>
                              )}{" "}
                              · versión comercial {opportunity.currentVersion} ·{" "}
                              {dateFormatter.format(opportunity.createdAt)}
                            </div>
                            <AdminStatusBadge
                              status={opportunity.status}
                              label={opportunityStatusLabels[opportunity.status]}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {!contact.customer ? (
                    <AdminEmptyState
                      title="Sin cuenta de comprador"
                      description="Contacto sin cuenta de comprador vinculada."
                    />
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>
                          Comprador{" "}
                          <span className="font-mono break-all">{contact.customer.id}</span>
                        </span>
                        <AdminStatusBadge
                          status={contact.customer.status}
                          label={
                            customerStatusLabels[contact.customer.status] ?? contact.customer.status
                          }
                        />
                        <span className="text-muted-foreground">
                          {contact.customer.orders.length} pedidos recientes ·{" "}
                          {contact.customer.returnRequests.length} devoluciones ·{" "}
                          {contact.customer.warrantyClaims.length} garantías ·{" "}
                          {contact.customer.supportTickets.length} PQR
                        </span>
                      </div>
                      {contact.customer.orders.length === 0 ? (
                        <AdminEmptyState
                          title="Sin pedidos vinculados"
                          description="No hay pedidos vinculados a esta cuenta de comprador."
                        />
                      ) : (
                        <ul className="space-y-2">
                          {contact.customer.orders.map((order) => (
                            <li
                              key={order.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/25 p-3.5 text-sm"
                            >
                              <div>
                                {canReadOrders ? (
                                  <Link
                                    className="font-mono font-medium text-primary underline underline-offset-4"
                                    href={`/admin/pedidos/${order.id}`}
                                  >
                                    {order.orderNumber}
                                  </Link>
                                ) : (
                                  <span className="font-mono font-medium">{order.orderNumber}</span>
                                )}{" "}
                                ·{" "}
                                <span className="font-mono font-semibold tabular-nums">
                                  {formatCopCents(order.totalCents)}
                                </span>{" "}
                                ·{" "}
                                <span className="text-muted-foreground">
                                  {dateFormatter.format(order.createdAt)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <AdminStatusBadge
                                  status={order.orderStatus}
                                  label={orderStatusLabels[order.orderStatus] ?? order.orderStatus}
                                />
                                <AdminStatusBadge
                                  status={order.paymentStatus}
                                  label={
                                    paymentStatusLabels[order.paymentStatus] ?? order.paymentStatus
                                  }
                                />
                                <AdminStatusBadge
                                  status={order.fulfillmentStatus}
                                  label={
                                    fulfillmentStatusLabels[order.fulfillmentStatus] ??
                                    order.fulfillmentStatus
                                  }
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </AdminCard>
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
