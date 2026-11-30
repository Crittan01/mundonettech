import { adminHelpGuides, adminNavigation, adminRing, adminRoleMatrix } from "@mundonettech/core";
import { AdminHelpService } from "@mundonettech/db";

import { AdminHelpClient } from "@/components/admin/admin-help-client";
import { AdminKpiCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import { roleLabels } from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Centro de ayuda y novedades" };

const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function AdminHelpPage() {
  const session = await requireAdminPage("dashboard:read");
  const releaseNotes = await new AdminHelpService(getDatabase()).listReleaseNotesForAdmin(
    session.profile.id,
  );
  const navigation = adminNavigation(session.profile.role);
  const roleMatrix = adminRoleMatrix();
  const ring = adminRing(session.profile.role);

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Operación asistida"
        title="Centro de ayuda y novedades"
        description="Consulta guías paso a paso por área, novedades dirigidas a tu rol y la matriz completa de permisos de los ocho perfiles."
        badge={
          <AdminStatusBadge
            tone={releaseNotes.unreadCount > 0 ? "primary" : "success"}
            label={
              releaseNotes.unreadCount > 0
                ? `${releaseNotes.unreadCount} novedades pendientes`
                : "Novedades al día"
            }
            dot
          />
        }
        meta={`Tu perfil: ${roleLabels[session.profile.role]} · Anillo ${ring} · Pulsa ? en cualquier módulo para abrir la guía contextual.`}
      />

      <section aria-label="Resumen de ayuda" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Novedades sin leer"
          value={numberFormatter.format(releaseNotes.unreadCount)}
          tone={releaseNotes.unreadCount > 0 ? "primary" : "success"}
          hint={`${numberFormatter.format(releaseNotes.notes.length)} disponibles para tu rol`}
        />
        <AdminKpiCard
          label="Playbooks operativos"
          value={numberFormatter.format(adminHelpGuides.length)}
          tone="info"
          hint="Cobertura integral del backoffice"
        />
        <AdminKpiCard
          label="Módulos autorizados"
          value={numberFormatter.format(navigation.length)}
          tone="neutral"
          hint={`Anillo ${ring} · MFA aal2 activo`}
        />
      </section>

      <AdminHelpClient
        currentRole={session.profile.role}
        allowedHrefs={navigation.map((item) => item.href)}
        notes={releaseNotes.notes}
        unreadCount={releaseNotes.unreadCount}
        guides={adminHelpGuides}
        roleMatrix={roleMatrix}
      />
    </div>
  );
}
