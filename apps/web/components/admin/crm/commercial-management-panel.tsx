"use client";

import { Building2, UserPlus } from "lucide-react";
import { useState, type ComponentProps } from "react";

import { CrmContactForm, CrmOrganizationForm } from "@/components/admin/crm-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

type OrganizationItem = ComponentProps<typeof CrmOrganizationForm>["organizations"][number];

type ManagementDrawer = "contact" | "organization" | null;

export function CrmCommercialManagementPanel({
  organizations,
}: {
  readonly organizations: OrganizationItem[];
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<ManagementDrawer>(null);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <AdminCard
          headingId="crm-create-contact"
          title="Contactos CRM"
          description="Registra nuevos contactos vinculados a personas u organizaciones con validación inmediata y cifrado/enmascarado en servidor."
          actions={
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer("contact")}
            >
              <UserPlus className="mr-1.5 size-3.5" aria-hidden="true" />
              Crear contacto
            </Button>
          }
        >
          <p className="text-sm text-muted-foreground">
            Cada alta normaliza correo, teléfono E.164 y documento, y calcula automáticamente la
            fecha de revisión de retención (Ley 1581).
          </p>
        </AdminCard>

        <AdminCard
          headingId="crm-create-org"
          title="Organizaciones"
          badge={<AdminStatusBadge label={String(organizations.length)} tone="neutral" />}
          description="Administra razones sociales, nombres comerciales y NITs para vincular contactos y canal B2B."
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer("organization")}
            >
              <Building2 className="mr-1.5 size-3.5" aria-hidden="true" />
              Gestionar organizaciones
            </Button>
          }
        >
          {organizations.length === 0 ? (
            <AdminEmptyState
              title="Sin organizaciones registradas"
              description="Crea la primera razón social para asignarla a contactos y listas B2B."
            />
          ) : (
            <ul className="space-y-2.5">
              {organizations.slice(0, 6).map((org) => (
                <li
                  key={org.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/25 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{org.legalName}</p>
                    {org.commercialName ? (
                      <p className="truncate text-xs text-muted-foreground">{org.commercialName}</p>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    NIT {org.taxId} · v{org.version}
                  </span>
                </li>
              ))}
              {organizations.length > 6 ? (
                <li className="text-xs text-muted-foreground">
                  Y {organizations.length - 6} organizaciones más en «Gestionar organizaciones».
                </li>
              ) : null}
            </ul>
          )}
        </AdminCard>
      </div>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow="Gestión comercial CRM"
        title={drawer === "contact" ? "Crear contacto" : "Organizaciones"}
        subtitle={
          drawer === "contact"
            ? "Alta validada con normalización E.164, control de duplicados y MFA reciente."
            : "Crea o actualiza razones sociales y NITs con control optimista de versión."
        }
        testId={drawer === "contact" ? "crm-contact-drawer" : "crm-organization-drawer"}
      >
        {drawer === "contact" ? (
          <CrmContactForm organizations={organizations} />
        ) : drawer === "organization" ? (
          <CrmOrganizationForm organizations={organizations} />
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
