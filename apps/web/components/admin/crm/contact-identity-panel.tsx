import { crmIdentityKindLabels } from "@mundonettech/core";
import type { ComponentProps } from "react";

import {
  CrmActivityForm,
  CrmContactForm,
  CrmDetectDuplicatesForm,
  CrmVerificationForm,
} from "@/components/admin/crm-forms";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";

import { crmDateFormatter } from "./crm-presenters";

type OrganizationOption = ComponentProps<typeof CrmContactForm>["organizations"][number];

interface ContactIdentityItem {
  readonly id: string;
  readonly kind: keyof typeof crmIdentityKindLabels;
  readonly normalizedValue: string;
  readonly verifiedAt: Date | null;
  readonly retiredAt: Date | null;
}

export function CrmContactIdentityPanel({
  contactId,
  version,
  organizationId,
  identities,
  organizations,
  active,
  canWrite,
}: {
  readonly contactId: string;
  readonly version: number;
  readonly organizationId: string | null;
  readonly identities: readonly ContactIdentityItem[];
  readonly organizations: OrganizationOption[];
  readonly active: boolean;
  readonly canWrite: boolean;
}) {
  return (
    <div className="space-y-6">
      <AdminCard id="identidades" headingId="contact-identities" title="Identidades verificables">
        {identities.length === 0 ? (
          <AdminEmptyState
            title="Sin identidades activas"
            description="No quedan identidades activas asociadas a este contacto."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {identities.map((identity) => (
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
                      identity.retiredAt ? "neutral" : identity.verifiedAt ? "success" : "warning"
                    }
                    label={
                      identity.retiredAt
                        ? "Retirada"
                        : identity.verifiedAt
                          ? "Verificada"
                          : "Sin verificar"
                    }
                    dot
                    className="shrink-0 whitespace-nowrap"
                  />
                </div>
                <p className="mt-1 font-mono text-xs text-foreground">{identity.normalizedValue}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {identity.verifiedAt
                    ? `Verificada ${crmDateFormatter.format(identity.verifiedAt)}`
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
            actions={<CrmDetectDuplicatesForm contactId={contactId} />}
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
                      id: contactId,
                      version,
                      organizationId,
                    }}
                  />
                </div>
              </details>
              <div className="rounded-xl border border-border bg-card p-4">
                <CrmVerificationForm contactId={contactId} version={version} />
              </div>
            </div>
          </AdminCard>

          <AdminCard headingId="contact-activity-form" title="Registrar actividad">
            <CrmActivityForm contactId={contactId} />
          </AdminCard>
        </div>
      ) : null}
    </div>
  );
}
