import {
  adminKeyboardShortcuts,
  adminNavigation,
  adminRing,
  adminRoles,
  getConsolidatedGlossaryForRole,
  getModuleGuideById,
  getModuleGuidesForRole,
  getOnboardingForRole,
  getPlaybookById,
  getPlaybooksForRole,
  getQuickRulesForRole,
  getRoleDetailMatrix,
  type AdminHelpCenterTab,
  type AdminRoleValue,
} from "@mundonettech/core";
import { AdminHelpService } from "@mundonettech/db";
import { z } from "zod";

import { AdminHelpClient } from "@/components/admin/admin-help-client";
import {
  AdminModuleGuideView,
  AdminPlaybookDetailView,
} from "@/components/admin/help/admin-help-detail-views";
import { AdminKpiCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import { roleLabels } from "@/lib/admin-presenters";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Centro de ayuda y novedades" };

const numberFormatter = new Intl.NumberFormat("es-CO");

const helpTabSchema = z.enum(["dia-1", "flujos", "modulos", "referencia", "novedades"]);

const helpSearchParamsSchema = z.object({
  tab: helpTabSchema.optional(),
  q: z.string().trim().max(80).optional(),
  area: z.string().trim().max(40).optional(),
  guia: z.string().trim().max(80).optional(),
  flujo: z.string().trim().max(80).optional(),
  rol: z.string().trim().max(40).optional(),
});

function pickSingleParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function isAdminRoleValue(value: string | undefined): value is AdminRoleValue {
  if (!value) return false;
  return (adminRoles as readonly string[]).includes(value);
}

function buildBackHref(tab: AdminHelpCenterTab, roleParam?: string): string {
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (roleParam) params.set("rol", roleParam);
  return `/admin/ayuda?${params.toString()}`;
}

export default async function AdminHelpPage({ searchParams }: PageProps<"/admin/ayuda">) {
  const session = await requireAdminPage("dashboard:read");
  const raw = await searchParams;
  const parsedResult = helpSearchParamsSchema.safeParse({
    tab: pickSingleParam(raw.tab),
    q: pickSingleParam(raw.q),
    area: pickSingleParam(raw.area),
    guia: pickSingleParam(raw.guia),
    flujo: pickSingleParam(raw.flujo),
    rol: pickSingleParam(raw.rol),
  });
  const parsed = parsedResult.success ? parsedResult.data : {};

  const actualRole = session.profile.role;
  const requestedRole = isAdminRoleValue(parsed.rol) ? parsed.rol : undefined;
  const effectiveRole: AdminRoleValue =
    actualRole === "SUPERADMIN" && requestedRole ? requestedRole : actualRole;
  const isSimulatingRole = actualRole === "SUPERADMIN" && effectiveRole !== "SUPERADMIN";
  const roleParam = isSimulatingRole ? effectiveRole : undefined;

  const navigation = adminNavigation(effectiveRole);
  const allowedHrefs = navigation.map((item) => item.href);
  const ring = adminRing(effectiveRole);
  const onboarding = getOnboardingForRole(effectiveRole);
  const modules = getModuleGuidesForRole(effectiveRole);
  const playbooks = getPlaybooksForRole(effectiveRole);

  const selectedModule = parsed.guia ? getModuleGuideById(parsed.guia, effectiveRole) : null;
  const selectedPlaybook =
    !selectedModule && parsed.flujo ? getPlaybookById(parsed.flujo, effectiveRole) : null;

  const helpService = new AdminHelpService(getDatabase());
  const detailGuideId = selectedModule?.id ?? selectedPlaybook?.id ?? null;

  const [releaseNotes, progressList, detailFeedback] = await Promise.all([
    helpService.listReleaseNotesForAdmin(session.profile.id, { previewRole: effectiveRole }),
    isSimulatingRole ? Promise.resolve([]) : helpService.listHelpProgress(session.profile.id),
    detailGuideId && !isSimulatingRole
      ? helpService.getHelpFeedback(session.profile.id, detailGuideId)
      : Promise.resolve(null),
  ]);

  if (selectedModule) {
    const progress = progressList.find((item) => item.guideId === selectedModule.id) ?? null;
    const relatedModules = selectedModule.relatedModuleIds
      .map((id) => getModuleGuideById(id, effectiveRole))
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .map((item) => ({ id: item.id, title: item.title }));
    const relatedPlaybooks = selectedModule.relatedPlaybookIds
      .map((id) => getPlaybookById(id, effectiveRole))
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .map((item) => ({ id: item.id, title: item.title }));

    return (
      <AdminModuleGuideView
        guide={selectedModule}
        effectiveRole={effectiveRole}
        backHref={buildBackHref("modulos", roleParam)}
        relatedModules={relatedModules}
        relatedPlaybooks={relatedPlaybooks}
        initialProgress={progress}
        initialFeedback={detailFeedback}
        isSimulatingRole={isSimulatingRole}
        roleParam={roleParam}
      />
    );
  }

  if (selectedPlaybook) {
    const progress = progressList.find((item) => item.guideId === selectedPlaybook.id) ?? null;
    const seenRelated = new Set<string>();
    const relatedModules = selectedPlaybook.steps
      .map((step) => modules.find((mod) => mod.route === step.route) ?? null)
      .filter((item): item is NonNullable<typeof item> => {
        if (!item || seenRelated.has(item.id)) return false;
        seenRelated.add(item.id);
        return true;
      })
      .map((item) => ({ id: item.id, title: item.title }));

    return (
      <AdminPlaybookDetailView
        playbook={selectedPlaybook}
        effectiveRole={effectiveRole}
        allowedHrefs={allowedHrefs}
        backHref={buildBackHref("flujos", roleParam)}
        relatedModules={relatedModules}
        initialProgress={progress}
        initialFeedback={detailFeedback}
        isSimulatingRole={isSimulatingRole}
        roleParam={roleParam}
      />
    );
  }

  const quickRules = getQuickRulesForRole(effectiveRole);
  const roleDetailMatrix = getRoleDetailMatrix();
  const glossary = getConsolidatedGlossaryForRole(effectiveRole);

  const trackableIds = [onboarding.id, ...playbooks.map((p) => p.id), ...modules.map((m) => m.id)];
  const completedSet = new Set(
    progressList.filter((item) => item.completedAt !== null).map((item) => item.guideId),
  );
  const completedCount = trackableIds.filter((id) => completedSet.has(id)).length;
  const trainingPct =
    trackableIds.length > 0 ? Math.round((completedCount / trackableIds.length) * 100) : 0;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Capacitación y operación asistida"
        title="Centro de ayuda y novedades"
        description="Aprende tu rutina del Día 1, recorre flujos E2E, domina los módulos autorizados para tu rol y revisa las novedades operativas."
        badge={
          <AdminStatusBadge
            tone={
              isSimulatingRole ? "warning" : releaseNotes.unreadCount > 0 ? "primary" : "success"
            }
            label={
              isSimulatingRole
                ? `Simulando: ${roleLabels[effectiveRole]}`
                : releaseNotes.unreadCount > 0
                  ? `${releaseNotes.unreadCount} novedades pendientes`
                  : "Novedades al día"
            }
            dot
          />
        }
        meta={`Perfil activo: ${roleLabels[effectiveRole]} · Anillo ${ring} · Pulsa ? en cualquier módulo para abrir la guía contextual.`}
      />

      <section
        aria-label="Resumen de capacitación y ayuda"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          label="Avance de capacitación"
          value={`${numberFormatter.format(trainingPct)}%`}
          tone={trainingPct === 100 ? "success" : trainingPct > 0 ? "primary" : "neutral"}
          hint={
            isSimulatingRole
              ? "Vista simulada en solo lectura"
              : `${numberFormatter.format(completedCount)} de ${numberFormatter.format(trackableIds.length)} guías completadas`
          }
        />
        <AdminKpiCard
          label="Módulos autorizados"
          value={numberFormatter.format(modules.length)}
          tone="info"
          hint={`Anillo ${ring} · ${roleLabels[effectiveRole]}`}
        />
        <AdminKpiCard
          label="Flujos E2E de tu rol"
          value={numberFormatter.format(playbooks.length)}
          tone="neutral"
          hint="Procesos de punta a punta con permisos"
        />
        <AdminKpiCard
          label="Novedades sin leer"
          value={numberFormatter.format(releaseNotes.unreadCount)}
          tone={releaseNotes.unreadCount > 0 ? "primary" : "success"}
          hint={`${numberFormatter.format(releaseNotes.notes.length)} disponibles para este rol`}
        />
      </section>

      <AdminHelpClient
        actualRole={actualRole}
        effectiveRole={effectiveRole}
        initialTab={parsed.tab ?? "dia-1"}
        initialQuery={parsed.q ?? ""}
        initialArea={parsed.area}
        allowedHrefs={allowedHrefs}
        onboarding={onboarding}
        playbooks={playbooks}
        modules={modules}
        quickRules={quickRules}
        roleDetailMatrix={roleDetailMatrix}
        shortcuts={adminKeyboardShortcuts}
        glossary={glossary}
        notes={releaseNotes.notes}
        unreadCount={releaseNotes.unreadCount}
        progressList={progressList}
      />
    </div>
  );
}
