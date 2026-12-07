import {
  crmTaskPriorityLabels,
  crmTaskStatusLabels,
  crmVerificationLevelLabels,
  formatCrmMatchReasons,
  hasAdminPermission,
} from "@mundonettech/core";
import { CrmError, type ContactVerificationLevel } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  CrmContactForm,
  CrmDetectDuplicatesForm,
  CrmMergeForm,
  CrmOrganizationForm,
} from "@/components/admin/crm-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { crmMergeService, crmService } from "@/lib/crm";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "CRM 360" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const qSchema = z.string().trim().max(320).optional();
const statusSchema = z.enum(["ACTIVE", "MERGED", "ANONYMIZED"]).optional();
const tasksSchema = z.enum(["all", "mine"]).optional();
const cursorSchema = z.string().uuid().optional();

const contactColumns: readonly AdminDataTableColumn[] = [
  { key: "contact", header: "Contacto", hideOnMobile: true },
  { key: "organization", header: "Organización" },
  { key: "verification", header: "Verificación", hideOnMobile: true },
  { key: "activity", header: "Actividad" },
  { key: "retention", header: "Revisión retención" },
];

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function crmHref(options: {
  q?: string;
  status?: "ACTIVE" | "MERGED" | "ANONYMIZED";
  tasks?: "all" | "mine";
  cursor?: string;
  tareasPagina?: number;
}): string {
  const params = new URLSearchParams();
  if (options.q) params.set("q", options.q);
  if (options.status) params.set("status", options.status);
  if (options.tasks) params.set("tasks", options.tasks);
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.tareasPagina && options.tareasPagina > 1) {
    params.set("tareasPagina", String(options.tareasPagina));
  }
  const qs = params.toString();
  return qs ? `/admin/crm?${qs}` : "/admin/crm";
}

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
            {dateFormatter.format(contact.retentionReviewAt)}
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
          value={numberFormatter.format(contacts.items.length)}
          tone="primary"
          hint={contacts.nextCursor ? "Hay más páginas disponibles" : "Lote actual completo"}
        />
        <AdminKpiCard
          label="Tareas abiertas"
          value={numberFormatter.format(tasksResult.total)}
          tone={tasksResult.total > 0 ? "warning" : "success"}
          hint={query.tasks === "mine" ? "Asignadas a ti" : "Toda la cola abierta"}
        />
        <AdminKpiCard
          label="Organizaciones"
          value={numberFormatter.format(organizations.length)}
          tone="info"
          hint="Cuentas jurídicas activas"
        />
        <AdminKpiCard
          label="Duplicados pendientes"
          value={canMerge ? numberFormatter.format(pending.length) : "Solo Anillo 1"}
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
              <AdminCard headingId="crm-search" title="Contactos">
                <div className="space-y-4">
                  <AdminFilterBar
                    action="/admin/crm"
                    formKey={`${query.q ?? ""}|${query.status ?? "ACTIVE"}`}
                    clearHref={hasContactFilters ? "/admin/crm" : undefined}
                  >
                    <div className="w-full space-y-2 sm:w-auto sm:min-w-64 sm:flex-1">
                      <Label htmlFor="crm-q">Buscar</Label>
                      <Input
                        id="crm-q"
                        name="q"
                        defaultValue={query.q ?? ""}
                        maxLength={320}
                        placeholder="Nombre, organización, correo, teléfono o documento"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="crm-status">Estado</Label>
                      <Select
                        id="crm-status"
                        name="status"
                        fullWidth={false}
                        defaultValue={query.status ?? "ACTIVE"}
                      >
                        <option value="ACTIVE">Activos</option>
                        <option value="MERGED">Fusionados</option>
                        <option value="ANONYMIZED">Anonimizados</option>
                      </Select>
                    </div>
                    <Button type="submit" variant="outline">
                      Filtrar
                    </Button>
                  </AdminFilterBar>

                  {!filterValid ? (
                    <p role="alert" className="text-sm text-destructive">
                      Los filtros o el cursor no son válidos.
                    </p>
                  ) : null}

                  {filterValid && contacts.items.length === 0 ? (
                    <AdminEmptyState
                      title="Sin contactos"
                      description="No hay contactos para estos filtros."
                    />
                  ) : filterValid ? (
                    <AdminDataTable
                      caption="Listado de contactos CRM con PII enmascarada"
                      ariaLabel="Tabla de contactos CRM"
                      columns={contactColumns}
                      rows={contactRows}
                    />
                  ) : null}

                  {rawCursor || contacts.nextCursor ? (
                    <nav
                      aria-label="Paginación de contactos CRM"
                      className="flex flex-wrap items-center gap-3"
                    >
                      {rawCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={firstPageHref}>Primera página</Link>
                        </Button>
                      ) : null}
                      {contacts.nextCursor ? (
                        <Button asChild variant="outline" size="sm">
                          <Link
                            href={crmHref({
                              ...(query.q ? { q: query.q } : {}),
                              ...(query.status ? { status: query.status } : {}),
                              cursor: contacts.nextCursor,
                            })}
                          >
                            Página siguiente
                          </Link>
                        </Button>
                      ) : null}
                    </nav>
                  ) : null}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "tareas",
            label: "Tareas",
            badge: tasksResult.total,
            content: (
              <AdminCard
                headingId="crm-task-queue"
                title={`Cola operativa de tareas (${numberFormatter.format(tasksResult.total)})`}
              >
                <div className="space-y-4">
                  <AdminFilterBar
                    action="/admin/crm"
                    formKey={query.tasks ?? "all"}
                    clearHref={
                      hasTaskFilters
                        ? crmHref({
                            ...(query.q ? { q: query.q } : {}),
                            ...(query.status ? { status: query.status } : {}),
                            tasks: "all",
                          })
                        : undefined
                    }
                    clearLabel="Ver todas"
                  >
                    {query.q ? <input type="hidden" name="q" value={query.q} /> : null}
                    {query.status ? (
                      <input type="hidden" name="status" value={query.status} />
                    ) : null}
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="crm-tasks">Cola de tareas</Label>
                      <Select
                        id="crm-tasks"
                        name="tasks"
                        fullWidth={false}
                        defaultValue={query.tasks ?? "all"}
                      >
                        <option value="all">Todas las abiertas</option>
                        <option value="mine">Asignadas a mí</option>
                      </Select>
                    </div>
                    <Button type="submit" variant="outline">
                      Filtrar tareas
                    </Button>
                  </AdminFilterBar>

                  {tasksResult.items.length === 0 ? (
                    <AdminEmptyState
                      title="Cola de tareas al día"
                      description="No hay tareas pendientes o en curso para este filtro."
                    />
                  ) : (
                    <div className="space-y-4">
                      <div className="grid gap-3 lg:grid-cols-2">
                        {tasksResult.items.map((task) => (
                          <article
                            key={task.id}
                            className="rounded-xl border border-border bg-card p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <h3 className="font-semibold">
                                <Link
                                  className="text-primary underline underline-offset-4"
                                  href={`/admin/crm/${task.contactId}`}
                                >
                                  {task.title}
                                </Link>
                              </h3>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <AdminStatusBadge
                                  status={task.status}
                                  label={crmTaskStatusLabels[task.status]}
                                />
                                <AdminStatusBadge
                                  tone={taskPriorityTone(task.priority)}
                                  label={`Prioridad ${crmTaskPriorityLabels[task.priority]}`}
                                />
                                {task.isOverdue ? (
                                  <AdminStatusBadge tone="destructive" label="Vencida" dot />
                                ) : null}
                              </div>
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">
                              Contacto: {task.contact.givenName} {task.contact.familyName} · Vence{" "}
                              {dateFormatter.format(task.dueAt)} ·{" "}
                              {task.assignedTo?.displayName ?? "Sin asignar"}
                            </p>
                          </article>
                        ))}
                      </div>
                      <nav
                        aria-label="Paginación de tareas CRM"
                        className="flex flex-wrap items-center justify-between gap-3"
                      >
                        <span className="text-sm text-muted-foreground">
                          Página {tasksResult.page} de {tasksResult.totalPages} ·{" "}
                          {numberFormatter.format(tasksResult.total)}{" "}
                          {tasksResult.total === 1 ? "tarea" : "tareas"}
                        </span>
                        <div className="flex gap-2">
                          {tasksResult.page > 1 ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={crmHref({
                                  ...(query.q ? { q: query.q } : {}),
                                  ...(query.status ? { status: query.status } : {}),
                                  tasks: query.tasks ?? "all",
                                  ...(effectiveCursor ? { cursor: effectiveCursor } : {}),
                                  tareasPagina: tasksResult.page - 1,
                                })}
                              >
                                Anterior
                              </Link>
                            </Button>
                          ) : null}
                          {tasksResult.page < tasksResult.totalPages ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={crmHref({
                                  ...(query.q ? { q: query.q } : {}),
                                  ...(query.status ? { status: query.status } : {}),
                                  tasks: query.tasks ?? "all",
                                  ...(effectiveCursor ? { cursor: effectiveCursor } : {}),
                                  tareasPagina: tasksResult.page + 1,
                                })}
                              >
                                Siguiente
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </nav>
                    </div>
                  )}
                </div>
              </AdminCard>
            ),
          },
          ...(canWrite
            ? [
                {
                  id: "gestion",
                  label: "Gestión comercial",
                  content: (
                    <AdminCard headingId="crm-create" title="Gestión comercial">
                      <div className="space-y-4">
                        <details className="rounded-xl border border-border bg-secondary/35 p-4">
                          <summary className="cursor-pointer font-semibold">Crear contacto</summary>
                          <div className="mt-4">
                            <CrmContactForm organizations={organizations} />
                          </div>
                        </details>
                        <details className="rounded-xl border border-border bg-secondary/35 p-4">
                          <summary className="cursor-pointer font-semibold">Organizaciones</summary>
                          <div className="mt-4">
                            <CrmOrganizationForm organizations={organizations} />
                          </div>
                        </details>
                      </div>
                    </AdminCard>
                  ),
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
                              className="space-y-4 rounded-xl border border-border bg-card p-5"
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
                                />
                              </div>
                              <div className="grid gap-3 text-sm sm:grid-cols-2">
                                <p className="min-w-0">
                                  <Link
                                    className="font-medium break-words text-primary underline underline-offset-4"
                                    href={`/admin/crm/${candidate.sourceContact.id}`}
                                  >
                                    Origen: {candidate.sourceContact.givenName}{" "}
                                    {candidate.sourceContact.familyName}
                                  </Link>
                                  <br />
                                  <span className="font-mono text-xs break-all text-muted-foreground">
                                    {candidate.sourceContact.email} ·{" "}
                                    {candidate.sourceContact.phoneE164}
                                  </span>
                                </p>
                                <p className="min-w-0">
                                  <Link
                                    className="font-medium break-words text-primary underline underline-offset-4"
                                    href={`/admin/crm/${candidate.targetContact.id}`}
                                  >
                                    Destino: {candidate.targetContact.givenName}{" "}
                                    {candidate.targetContact.familyName}
                                  </Link>
                                  <br />
                                  <span className="font-mono text-xs break-all text-muted-foreground">
                                    {candidate.targetContact.email} ·{" "}
                                    {candidate.targetContact.phoneE164}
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
                                className="space-y-3 rounded-xl border border-border bg-card p-5"
                              >
                                <p className="text-sm break-words">
                                  <Link
                                    className="font-medium text-primary underline underline-offset-4"
                                    href={`/admin/crm/${candidate.targetContact.id}`}
                                  >
                                    {candidate.targetContact.givenName}{" "}
                                    {candidate.targetContact.familyName}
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
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
