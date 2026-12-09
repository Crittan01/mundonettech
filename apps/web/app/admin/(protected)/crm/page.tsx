import { crmVerificationLevelLabels, hasAdminPermission } from "@mundonettech/core";
import { CrmError } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { CrmCommercialManagementPanel } from "@/components/admin/crm/commercial-management-panel";
import { CrmContactsPanel } from "@/components/admin/crm/contacts-panel";
import {
  crmDateFormatter,
  crmHref,
  crmNumberFormatter,
  parsePositivePage,
  verificationTone,
} from "@/components/admin/crm/crm-presenters";
import { CrmDuplicatesPanel } from "@/components/admin/crm/duplicates-panel";
import { CrmTasksQueuePanel } from "@/components/admin/crm/tasks-queue-panel";
import {
  AdminCard,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { crmMergeService, crmService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "CRM 360" };

const qSchema = z.string().trim().max(320).optional();
const statusSchema = z.enum(["ACTIVE", "MERGED", "ANONYMIZED"]).optional();
const tasksSchema = z.enum(["all", "mine"]).optional();
const cursorSchema = z.string().uuid().optional();

export default async function CrmPage({ searchParams }: PageProps<"/admin/crm">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const rawQ = single(raw.q)?.trim() || undefined;
  const rawStatus = single(raw.status) || undefined;
  const rawTasks = single(raw.tasks) || undefined;
  const rawCursor = single(raw.cursor) || undefined;
  const rawTareasPagina = single(raw.tareasPagina) || undefined;
  const rawTab = single(raw.tab)?.trim().toLowerCase() || undefined;
  const requestedTasksPage = parsePositivePage(rawTareasPagina);

  const parsedQ = qSchema.safeParse(rawQ);
  const parsedStatus = statusSchema.safeParse(rawStatus);
  const parsedTasks = tasksSchema.safeParse(rawTasks);
  const parsedCursor = cursorSchema.safeParse(rawCursor);

  const paramsValid =
    parsedQ.success && parsedStatus.success && parsedTasks.success && parsedCursor.success;
  const query = {
    q: parsedQ.success ? parsedQ.data : undefined,
    status: parsedStatus.success ? parsedStatus.data : undefined,
    tasks: parsedTasks.success ? parsedTasks.data : undefined,
    cursor: parsedCursor.success ? parsedCursor.data : undefined,
  };
  const db = getDatabase();
  const service = crmService(db);
  const canWrite = hasAdminPermission(session.profile.role, "crm:write");
  const canMerge = hasAdminPermission(session.profile.role, "crm:merge");
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  let cursorNotFound = false;
  const [contacts, tasksResult, organizations, pending, merged] = await Promise.all([
    paramsValid
      ? service
          .listContacts({
            ...(query.q ? { query: query.q } : {}),
            status: query.status ?? "ACTIVE",
            ...(query.cursor ? { cursor: query.cursor } : {}),
            limit: 25,
          })
          .catch((error: unknown) => {
            if (error instanceof CrmError && error.code === "NOT_FOUND") {
              cursorNotFound = true;
              return { items: [], nextCursor: null };
            }
            throw error;
          })
      : Promise.resolve({ items: [], nextCursor: null }),
    service.listTasksPage({
      status: "OPEN",
      ...(query.tasks === "mine" ? { assignedToAdminUserId: session.profile.id } : {}),
      page: requestedTasksPage,
      pageSize: 25,
    }),
    service.listOrganizations(),
    canMerge
      ? crmMergeService(db).listCandidates(session.profile.id, "PENDING")
      : Promise.resolve([]),
    canMerge
      ? crmMergeService(db).listCandidates(session.profile.id, "MERGED")
      : Promise.resolve([]),
  ]);
  const filterValid = paramsValid && !cursorNotFound;
  const effectiveCursor = filterValid ? query.cursor : undefined;
  const firstPageHref = crmHref({
    ...(query.q ? { q: query.q } : {}),
    ...(query.status ? { status: query.status } : {}),
  });
  const hasContactFilters =
    Boolean(query.q) ||
    (query.status !== undefined && query.status !== "ACTIVE") ||
    Boolean(rawCursor) ||
    !filterValid;
  const hasTaskFilters = query.tasks === "mine" || Boolean(rawTareasPagina);
  const activeTab =
    rawTab === "tareas" || rawTab === "contactos" || rawTab === "gestion" || rawTab === "duplicados"
      ? rawTab
      : rawTasks || rawTareasPagina
        ? "tareas"
        : "contactos";

  const reversibleMerges = merged.filter((candidate) => candidate.reversible);

  const contactRows: AdminDataTableRow[] = contacts.items.map((contact) => {
    const fullName = `${contact.givenName} ${contact.familyName}`.trim();
    const verificationLabel = crmVerificationLevelLabels[contact.verificationLevel];
    return {
      id: contact.id,
      mobileTitle: (
        <Link
          href={`/admin/crm/${contact.id}`}
          className="text-primary underline underline-offset-4"
        >
          {fullName}
        </Link>
      ),
      mobileSubtitle: (
        <span className="break-all">
          {contact.email} · {contact.phoneE164}
        </span>
      ),
      mobileBadge: (
        <AdminStatusBadge
          tone={verificationTone(contact.verificationLevel)}
          label={verificationLabel}
          dot
        />
      ),
      cells: {
        contact: (
          <div className="min-w-0 space-y-1">
            <Link
              href={`/admin/crm/${contact.id}`}
              className="font-semibold text-primary underline underline-offset-4"
            >
              {fullName}
            </Link>
            <p className="font-mono text-xs break-all text-muted-foreground">
              {contact.email} · {contact.phoneE164}
            </p>
          </div>
        ),
        organization: contact.organization?.legalName ?? "Sin organización",
        verification: (
          <AdminStatusBadge
            tone={verificationTone(contact.verificationLevel)}
            label={verificationLabel}
            dot
          />
        ),
        activity: (
          <span className="text-xs text-muted-foreground">
            {contact.counts.activities} actividades · {contact.counts.tasks} tareas
          </span>
        ),
        retention: (
          <span className="text-xs text-muted-foreground">
            {crmDateFormatter.format(contact.retentionReviewAt)}
          </span>
        ),
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Relación con clientes"
        title="CRM 360°"
        description="Identidades, compradores, organizaciones, actividades y tareas con PII enmascarada, fusión humana reversible y retención Hábeas Data."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/fidelizacion">Ver fidelización y referidos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/segmentos">Administrar segmentos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/lifecycle">Administrar recorridos de ciclo de vida</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/newsletter">Newsletter</Link>
            </Button>
            {canReadFinance ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/analitica-rfm">Ver analítica RFM/LTV</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section
        aria-label="Resumen operativo CRM"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          label="Contactos en vista"
          value={crmNumberFormatter.format(contacts.items.length)}
          tone="primary"
          hint={contacts.nextCursor ? "Hay más páginas disponibles" : "Lote actual completo"}
        />
        <AdminKpiCard
          label="Tareas abiertas"
          value={crmNumberFormatter.format(tasksResult.total)}
          tone={tasksResult.total > 0 ? "warning" : "success"}
          hint={query.tasks === "mine" ? "Asignadas a ti" : "Toda la cola abierta"}
        />
        <AdminKpiCard
          label="Organizaciones"
          value={crmNumberFormatter.format(organizations.length)}
          tone="info"
          hint="Cuentas jurídicas activas"
        />
        <AdminKpiCard
          label="Duplicados pendientes"
          value={canMerge ? crmNumberFormatter.format(pending.length) : "Solo Anillo 1"}
          tone={canMerge && pending.length > 0 ? "warning" : "neutral"}
          hint={
            canMerge
              ? `${reversibleMerges.length} fusiones reversibles`
              : "Requiere permiso de fusión"
          }
        />
      </section>

      {canWrite || canMerge ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <AdminTabs
        key={activeTab}
        defaultTabId={activeTab}
        ariaLabel="Módulos del CRM"
        tabs={[
          {
            id: "contactos",
            label: "Contactos",
            badge: contacts.items.length,
            content: (
              <CrmContactsPanel
                query={query}
                filterValid={filterValid}
                hasContactFilters={hasContactFilters}
                contactRows={contactRows}
                rawCursor={rawCursor}
                nextCursor={contacts.nextCursor}
                firstPageHref={firstPageHref}
              />
            ),
          },
          {
            id: "tareas",
            label: "Tareas",
            badge: tasksResult.total,
            content: (
              <CrmTasksQueuePanel
                query={query}
                hasTaskFilters={hasTaskFilters}
                effectiveCursor={effectiveCursor}
                tasksResult={tasksResult}
              />
            ),
          },
          ...(canWrite
            ? [
                {
                  id: "gestion",
                  label: "Gestión comercial",
                  content: <CrmCommercialManagementPanel organizations={organizations} />,
                },
              ]
            : []),
          ...(canMerge
            ? [
                {
                  id: "duplicados",
                  label: "Duplicados e identidad",
                  badge: pending.length,
                  content: (
                    <>
                      {canMerge ? (
                        <CrmDuplicatesPanel
                          canWrite={canWrite}
                          canMerge={canMerge}
                          pending={pending}
                          reversibleMerges={reversibleMerges}
                        />
                      ) : null}
                    </>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
