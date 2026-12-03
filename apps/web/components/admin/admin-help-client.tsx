"use client";

import {
  adminHelpAreaLabels,
  adminRoles,
  canRoleWriteModule,
  normalizeHelpQuery,
  type AdminGlossaryEntry,
  type AdminHelpCenterTab,
  type AdminModuleGuide,
  type AdminQuickRule,
  type AdminRoleDetailRow,
  type AdminRoleOnboarding,
  type AdminRolePlaybook,
  type AdminRoleValue,
  type AdminShortcutEntry,
} from "@mundonettech/core";
import type { AdminHelpProgressView, AdminReleaseNoteView } from "@mundonettech/db";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  GraduationCap,
  Keyboard,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useMemo, useState } from "react";

import { AdminInteractiveGuide } from "@/components/admin/help/admin-interactive-guide";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { initialActionState } from "@/lib/action-state";
import { markAllReleaseNotesReadAction, markReleaseNoteReadAction } from "@/lib/actions/admin-help";
import { roleLabels } from "@/lib/admin-presenters";

const bogotaFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

function buildHelpHref(options: {
  tab?: AdminHelpCenterTab | undefined;
  guia?: string | undefined;
  flujo?: string | undefined;
  rol?: string | undefined;
  q?: string | undefined;
}): string {
  const params = new URLSearchParams();
  if (options.tab) params.set("tab", options.tab);
  if (options.guia) params.set("guia", options.guia);
  if (options.flujo) params.set("flujo", options.flujo);
  if (options.rol) params.set("rol", options.rol);
  if (options.q?.trim()) params.set("q", options.q.trim());
  const qs = params.toString();
  return qs ? `/admin/ayuda?${qs}` : "/admin/ayuda";
}

function MarkReleaseNoteReadForm({
  releaseNoteId,
  title,
}: {
  readonly releaseNoteId: string;
  readonly title: string;
}) {
  const [state, action, pending] = useActionState(markReleaseNoteReadAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="space-y-1.5">
      <input type="hidden" name="releaseNoteId" value={releaseNoteId} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="rounded-full"
        disabled={pending}
        data-testid={`mark-release-read-${releaseNoteId}`}
      >
        {pending ? "Marcando…" : "Marcar como leída"}
        <span className="sr-only">: {title}</span>
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

function MarkAllReleaseNotesReadForm() {
  const [state, action, pending] = useActionState(
    markAllReleaseNotesReadAction,
    initialActionState,
  );
  return (
    <form action={action} aria-busy={pending} className="space-y-2">
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="rounded-full"
        disabled={pending}
        data-testid="mark-all-releases-read"
      >
        <CheckCheck className="mr-1.5 size-4" aria-hidden="true" />
        <span>{pending ? "Marcando…" : "Marcar todas como leídas"}</span>
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

const matrixColumns: readonly AdminDataTableColumn[] = [
  { key: "role", header: "Rol", sortable: true, hideOnMobile: true },
  { key: "ring", header: "Anillo", sortable: true, hideOnMobile: true },
  { key: "scope", header: "Alcance operativo y PII" },
  { key: "finance", header: "Visibilidad financiera", hideOnMobile: true },
  { key: "counts", header: "Módulos / Permisos", sortable: true, align: "right", mono: true },
];

export function AdminHelpClient({
  actualRole,
  effectiveRole,
  initialTab,
  initialQuery,
  initialArea,
  allowedHrefs,
  onboarding,
  playbooks,
  modules,
  quickRules,
  roleDetailMatrix,
  shortcuts,
  glossary,
  notes,
  unreadCount,
  progressList,
}: {
  readonly actualRole: AdminRoleValue;
  readonly effectiveRole: AdminRoleValue;
  readonly initialTab: AdminHelpCenterTab;
  readonly initialQuery: string;
  readonly initialArea?: string | undefined;
  readonly allowedHrefs: readonly string[];
  readonly onboarding: AdminRoleOnboarding;
  readonly playbooks: readonly AdminRolePlaybook[];
  readonly modules: readonly AdminModuleGuide[];
  readonly quickRules: readonly AdminQuickRule[];
  readonly roleDetailMatrix: readonly AdminRoleDetailRow[];
  readonly shortcuts: readonly AdminShortcutEntry[];
  readonly glossary: readonly AdminGlossaryEntry[];
  readonly notes: readonly AdminReleaseNoteView[];
  readonly unreadCount: number;
  readonly progressList: readonly AdminHelpProgressView[];
}) {
  const router = useRouter();
  const isSuperadmin = actualRole === "SUPERADMIN";
  const isSimulatingRole = isSuperadmin && effectiveRole !== "SUPERADMIN";
  const roleParam = isSimulatingRole ? effectiveRole : undefined;

  const [query, setQuery] = useState(initialQuery);
  const [selectedGroup, setSelectedGroup] = useState(initialArea ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "completed">("all");

  const allowedHrefSet = useMemo(() => new Set(allowedHrefs), [allowedHrefs]);
  const progressByGuideId = useMemo(
    () => new Map(progressList.map((item) => [item.guideId, item])),
    [progressList],
  );
  const completedIds = useMemo(
    () =>
      new Set(progressList.filter((item) => item.completedAt !== null).map((item) => item.guideId)),
    [progressList],
  );

  const trackableIds = useMemo(
    () => [onboarding.id, ...playbooks.map((p) => p.id), ...modules.map((m) => m.id)],
    [modules, onboarding.id, playbooks],
  );
  const completedTrackableCount = useMemo(
    () => trackableIds.filter((id) => completedIds.has(id)).length,
    [completedIds, trackableIds],
  );
  const trainingPct =
    trackableIds.length > 0 ? Math.round((completedTrackableCount / trackableIds.length) * 100) : 0;

  const terms = useMemo(() => normalizeHelpQuery(query).split(/\s+/).filter(Boolean), [query]);

  const moduleGroups = useMemo(() => {
    const seen = new Map<string, string>();
    for (const mod of modules) {
      if (!seen.has(mod.groupId)) seen.set(mod.groupId, mod.groupTitle);
    }
    return [...seen.entries()];
  }, [modules]);

  const filteredModules = useMemo(() => {
    return modules.filter((mod) => {
      if (selectedGroup && mod.groupId !== selectedGroup) return false;
      const done = completedIds.has(mod.id);
      if (statusFilter === "completed" && !done) return false;
      if (statusFilter === "pending" && done) return false;
      if (terms.length === 0) return true;
      const haystack = normalizeHelpQuery(
        [
          mod.title,
          mod.groupTitle,
          mod.route,
          mod.summary,
          mod.purpose,
          ...mod.keywords,
          ...mod.concepts.map((c) => `${c.term} ${c.definition}`),
          ...mod.procedures.map((p) => `${p.title} ${p.goal}`),
        ].join(" "),
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [completedIds, modules, selectedGroup, statusFilter, terms]);

  const filteredPlaybooks = useMemo(() => {
    if (terms.length === 0) return playbooks;
    return playbooks.filter((pb) => {
      const haystack = normalizeHelpQuery(
        [
          pb.title,
          pb.summary,
          pb.trigger,
          adminHelpAreaLabels[pb.area],
          ...pb.keywords,
          ...pb.steps.map((s) => `${s.title} ${s.moduleLabel} ${s.action}`),
        ].join(" "),
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [playbooks, terms]);

  const filteredRules = useMemo(() => {
    if (terms.length === 0) return quickRules;
    return quickRules.filter((rule) => {
      const haystack = normalizeHelpQuery(
        `${rule.category} ${rule.label} ${rule.value} ${rule.detail}`,
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [quickRules, terms]);

  const filteredGlossary = useMemo(() => {
    if (terms.length === 0) return glossary;
    return glossary.filter((entry) => {
      const haystack = normalizeHelpQuery(`${entry.term} ${entry.definition}`);
      return terms.every((term) => haystack.includes(term));
    });
  }, [glossary, terms]);

  const matrixRows: AdminDataTableRow[] = useMemo(
    () =>
      roleDetailMatrix.map((row) => {
        const isCurrent = row.role === effectiveRole;
        const roleBadge = (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{roleLabels[row.role]}</span>
            {isCurrent ? (
              <AdminStatusBadge
                tone="primary"
                label={isSimulatingRole ? "Rol simulado" : "Tu rol"}
                dot
              />
            ) : null}
          </div>
        );
        return {
          id: row.role,
          mobileTitle: roleBadge,
          mobileSubtitle: `Anillo ${row.ring} · ${row.moduleCount} módulos · ${row.permissionCount} permisos`,
          mobileBadge: <AdminStatusBadge tone="neutral" label="MFA aal2" />,
          sortValues: {
            role: roleLabels[row.role],
            ring: row.ring,
            counts: row.permissionCount,
          },
          cells: {
            role: roleBadge,
            ring: <span className="font-mono text-xs tabular-nums">Anillo {row.ring}</span>,
            scope: (
              <div className="space-y-1 text-xs leading-5">
                <p className="font-medium text-foreground">{row.primaryScope}</p>
                <p className="text-muted-foreground">
                  <strong className="text-foreground">PII:</strong> {row.piiAccess}
                </p>
                <p className="text-muted-foreground">
                  <strong className="text-foreground">Escala a:</strong> {row.escalatesTo}
                </p>
              </div>
            ),
            finance: (
              <span className="text-xs leading-5 text-muted-foreground">
                {row.financialVisibility}
              </span>
            ),
            counts: (
              <span className="font-mono text-xs tabular-nums">
                {row.moduleCount} / {row.permissionCount}
              </span>
            ),
          },
        };
      }),
    [effectiveRole, isSimulatingRole, roleDetailMatrix],
  );

  const onboardingProgress = progressByGuideId.get(onboarding.id) ?? null;

  return (
    <div className="space-y-6">
      {isSimulatingRole ? (
        <div
          role="status"
          data-testid="help-role-simulation-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 px-5 py-3.5 text-sm text-foreground"
        >
          <div className="flex items-center gap-2.5">
            <Eye className="size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Estás previsualizando el programa de capacitación como{" "}
              <strong>{roleLabels[effectiveRole]}</strong> (Anillo {onboarding.ring}). El guardado
              de progreso y valoración está pausado en simulación.
            </span>
          </div>
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <Link href="/admin/ayuda">Volver a mi perfil ({roleLabels[actualRole]})</Link>
          </Button>
        </div>
      ) : null}

      <AdminCard padding="compact">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-60 flex-1 space-y-1.5">
            <label
              htmlFor="admin-help-guide-search"
              className="text-xs font-semibold text-muted-foreground"
            >
              Buscar en tu capacitación (módulos, flujos, reglas y glosario)
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="admin-help-guide-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ej. retracto, WAC, 3.500 UVT, serial, privacyPolicyVersion…"
                className="rounded-full pr-9 pl-10"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute top-1/2 right-1.5 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-hidden transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {isSuperadmin ? (
            <div className="w-full space-y-1.5 sm:w-72">
              <label
                htmlFor="admin-help-role-simulator"
                className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
              >
                <Eye className="size-3.5 text-primary" aria-hidden="true" />
                <span>Simular vista de rol (SUPERADMIN)</span>
              </label>
              <Select
                id="admin-help-role-simulator"
                data-testid="help-role-simulator-select"
                value={effectiveRole}
                onChange={(event) => {
                  const chosen = event.target.value as AdminRoleValue;
                  router.push(
                    buildHelpHref({
                      rol: chosen === "SUPERADMIN" ? undefined : chosen,
                      q: query || undefined,
                    }),
                  );
                }}
              >
                {adminRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]} {role === actualRole ? "(tu rol)" : ""}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>
      </AdminCard>

      <AdminTabs
        ariaLabel="Secciones del centro de ayuda"
        defaultTabId={initialTab}
        tabs={[
          {
            id: "dia-1",
            label: "Día 1 y Rutina",
            badge: (
              <span
                data-testid="help-training-pct-badge"
                className="rounded-full bg-primary px-2 py-0.5 font-mono text-[11px] font-bold text-primary-foreground tabular-nums"
              >
                {trainingPct}%
              </span>
            ),
            content: (
              <div className="space-y-6">
                <AdminCard
                  title={onboarding.title}
                  description={onboarding.mission}
                  badge={
                    <AdminStatusBadge
                      tone={trainingPct === 100 ? "success" : "primary"}
                      label={`${completedTrackableCount} de ${trackableIds.length} guías completadas`}
                      dot
                    />
                  }
                >
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs leading-5">
                      <p className="font-bold text-foreground">Política de privacidad y PII</p>
                      <p className="mt-1 text-muted-foreground">{onboarding.privacyScope}</p>
                    </div>
                    <div className="rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs leading-5">
                      <p className="font-bold text-foreground">Visibilidad financiera del rol</p>
                      <p className="mt-1 text-muted-foreground">{onboarding.financialVisibility}</p>
                    </div>
                  </div>
                </AdminCard>

                <AdminInteractiveGuide
                  guideId={onboarding.id}
                  title={`Inducción Día 1 · ${roleLabels[effectiveRole]}`}
                  version={onboarding.version}
                  steps={onboarding.steps}
                  initialProgress={onboardingProgress}
                  readOnly={isSimulatingRole}
                  defaultExpanded
                />

                <div className="grid gap-4 lg:grid-cols-3">
                  {onboarding.routineBlocks.map((block) => (
                    <AdminCard
                      key={block.id}
                      title={block.title}
                      description={block.windowLabel}
                      badge={<AdminStatusBadge tone="info" label={block.windowLabel} />}
                    >
                      <ul className="space-y-2.5">
                        {block.items.map((item) => (
                          <li
                            key={`${block.id}-${item.label}`}
                            className="space-y-1.5 rounded-xl border border-border/80 bg-secondary/35 p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-bold text-foreground">{item.label}</p>
                              {allowedHrefSet.has(item.route) ? (
                                <Link
                                  href={item.route}
                                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <span>Abrir</span>
                                  <ExternalLink className="size-3" aria-hidden="true" />
                                </Link>
                              ) : null}
                            </div>
                            <p className="text-xs leading-5 text-muted-foreground">{item.detail}</p>
                          </li>
                        ))}
                      </ul>
                    </AdminCard>
                  ))}
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <section
                    aria-labelledby="day1-dont-touch"
                    className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5"
                  >
                    <h3
                      id="day1-dont-touch"
                      className="flex items-center gap-2 text-sm font-bold text-foreground"
                    >
                      <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
                      <span>Qué NO tocar en tu rol</span>
                    </h3>
                    <ul className="list-disc space-y-1.5 pl-4 text-xs leading-5 text-foreground/90">
                      {onboarding.dontTouch.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section
                    aria-labelledby="day1-escalate"
                    className="space-y-3 rounded-2xl border border-warning/40 bg-warning/10 p-5"
                  >
                    <h3
                      id="day1-escalate"
                      className="flex items-center gap-2 text-sm font-bold text-foreground"
                    >
                      <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
                      <span>Cuándo escalar a otro equipo o Anillo 1</span>
                    </h3>
                    <ul className="list-disc space-y-1.5 pl-4 text-xs leading-5 text-foreground/90">
                      {onboarding.escalateWhen.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                </div>
              </div>
            ),
          },
          {
            id: "flujos",
            label: "Flujos E2E",
            badge: (
              <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                {filteredPlaybooks.length}
              </span>
            ),
            content:
              filteredPlaybooks.length > 0 ? (
                <div className="grid gap-4 lg:grid-cols-2">
                  {filteredPlaybooks.map((playbook) => {
                    const progress = progressByGuideId.get(playbook.id);
                    const done = Boolean(progress?.completedAt);
                    const ownedSteps = playbook.steps.filter((s) =>
                      s.ownerRoles.includes(effectiveRole),
                    ).length;
                    return (
                      <AdminCard
                        key={playbook.id}
                        title={playbook.title}
                        description={playbook.summary}
                        badge={
                          <AdminStatusBadge
                            tone={done ? "success" : progress ? "info" : "neutral"}
                            label={
                              done
                                ? "Completado"
                                : progress
                                  ? `Paso ${progress.currentStep + 1} de ${playbook.steps.length}`
                                  : `${playbook.steps.length} pasos`
                            }
                            dot
                          />
                        }
                        actions={
                          <Button asChild size="sm" variant="outline" className="rounded-full">
                            <Link
                              href={buildHelpHref({ flujo: playbook.id, rol: roleParam })}
                              data-testid={`open-playbook-${playbook.id}`}
                            >
                              <span>Abrir flujo</span>
                              <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        }
                      >
                        <div className="space-y-3 text-xs">
                          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5 font-medium text-foreground">
                              <Workflow className="size-3 text-primary" aria-hidden="true" />
                              {adminHelpAreaLabels[playbook.area]}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5">
                              <Clock className="size-3" aria-hidden="true" />
                              {playbook.durationHint}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                              {ownedSteps} {ownedSteps === 1 ? "paso tuyo" : "pasos tuyos"}
                            </span>
                          </div>
                          <p className="text-muted-foreground">
                            <strong className="text-foreground">Disparador:</strong>{" "}
                            {playbook.trigger}
                          </p>
                        </div>
                      </AdminCard>
                    );
                  })}
                </div>
              ) : (
                <AdminEmptyState
                  title="Sin flujos E2E coincidentes"
                  description="Prueba otro término en el buscador superior."
                />
              ),
          },
          {
            id: "modulos",
            label: "Módulos",
            badge: (
              <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                {filteredModules.length}
              </span>
            ),
            content: (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Filtrar por grupo"
                  >
                    <button
                      type="button"
                      aria-pressed={selectedGroup === ""}
                      onClick={() => setSelectedGroup("")}
                      className={`min-h-9 rounded-full border px-3 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                        selectedGroup === ""
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:border-primary"
                      }`}
                    >
                      Todos ({modules.length})
                    </button>
                    {moduleGroups.map(([groupId, groupTitle]) => (
                      <button
                        key={groupId}
                        type="button"
                        aria-pressed={selectedGroup === groupId}
                        onClick={() => setSelectedGroup(groupId)}
                        className={`min-h-9 rounded-full border px-3 text-xs font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                          selectedGroup === groupId
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-foreground hover:border-primary"
                        }`}
                      >
                        {groupTitle}
                      </button>
                    ))}
                  </div>
                  <div className="w-full sm:w-48">
                    <label htmlFor="admin-help-module-status" className="sr-only">
                      Filtrar por estado de avance
                    </label>
                    <Select
                      id="admin-help-module-status"
                      value={statusFilter}
                      onChange={(event) =>
                        setStatusFilter(event.target.value as "all" | "pending" | "completed")
                      }
                    >
                      <option value="all">Todos los estados</option>
                      <option value="pending">Pendientes</option>
                      <option value="completed">Completados</option>
                    </Select>
                  </div>
                </div>

                {filteredModules.length > 0 ? (
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filteredModules.map((mod) => {
                      const canWrite = canRoleWriteModule(mod, effectiveRole);
                      const done = completedIds.has(mod.id);
                      return (
                        <article
                          key={mod.id}
                          data-testid={`module-guide-card-${mod.id}`}
                          className="mnt-admin-surface flex flex-col justify-between gap-4 rounded-2xl border border-border/80 bg-card p-5 hover:border-primary/40"
                        >
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                                <BookOpen className="size-3 text-primary" aria-hidden="true" />
                                {mod.groupTitle}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {done ? (
                                  <AdminStatusBadge tone="success" label="Completado" dot />
                                ) : null}
                                <AdminStatusBadge
                                  tone={canWrite ? "info" : "neutral"}
                                  label={canWrite ? "Escritura" : "Lectura"}
                                />
                              </div>
                            </div>
                            <h3 className="text-base font-bold text-foreground">{mod.title}</h3>
                            <p className="text-xs leading-5 text-muted-foreground">{mod.summary}</p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              {mod.route}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                            <Button asChild size="sm" className="rounded-full">
                              <Link
                                href={buildHelpHref({ guia: mod.id, rol: roleParam })}
                                data-testid={`open-module-guide-${mod.id}`}
                              >
                                <GraduationCap className="mr-1.5 size-3.5" aria-hidden="true" />
                                <span>Abrir guía</span>
                              </Link>
                            </Button>
                            <Button asChild variant="outline" size="sm" className="rounded-full">
                              <Link href={mod.route}>
                                <span>Ir al módulo</span>
                                <ExternalLink className="ml-1 size-3" aria-hidden="true" />
                              </Link>
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <AdminEmptyState
                    title="Sin módulos coincidentes"
                    description="Ajusta el grupo, el estado o limpia el buscador para ver tus módulos autorizados."
                  />
                )}
              </div>
            ),
          },
          {
            id: "referencia",
            label: "Referencia y RBAC",
            badge: (
              <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                {roleDetailMatrix.length}
              </span>
            ),
            content: (
              <div className="space-y-6">
                <AdminCard
                  title="Reglas operativas rápidas para tu rol"
                  description="Umbrales legales, seguridad MFA y exactitud financiera que debes tener siempre presentes."
                  headingId="ref-rules-heading"
                >
                  {filteredRules.length > 0 ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      {filteredRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="space-y-2 rounded-2xl border border-border/80 bg-secondary/35 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                              <Scale className="size-3 text-primary" aria-hidden="true" />
                              {rule.category}
                            </span>
                            <span className="rounded-full border border-primary/20 bg-accent px-2.5 py-0.5 font-mono text-xs font-bold text-accent-foreground">
                              {rule.value}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-foreground">{rule.label}</p>
                          <p className="text-xs leading-5 text-muted-foreground">{rule.detail}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <AdminEmptyState
                      title="Sin reglas coincidentes"
                      description="Limpia la búsqueda para consultar todas las reglas operativas."
                    />
                  )}
                </AdminCard>

                <AdminCard
                  title="Matriz RBAC de los 8 roles y 3 anillos"
                  description="Alcance real, exposición PII enmascarada, visibilidad financiera y ruta de escalamiento."
                  headingId="ref-matrix-heading"
                >
                  <AdminDataTable
                    caption="Matriz de permisos y alcance por rol y anillo RBAC"
                    ariaLabel="Matriz de roles administrativos"
                    columns={matrixColumns}
                    rows={matrixRows}
                  />
                </AdminCard>

                <div className="grid gap-6 lg:grid-cols-2">
                  <AdminCard title="Atajos de teclado del panel" headingId="ref-shortcuts-heading">
                    <ul className="space-y-2.5">
                      {shortcuts.map((shortcut) => (
                        <li
                          key={shortcut.label}
                          className="flex items-start justify-between gap-3 rounded-xl border border-border/80 bg-secondary/35 p-3"
                        >
                          <div className="space-y-0.5">
                            <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                              <Keyboard className="size-3.5 text-primary" aria-hidden="true" />
                              <span>{shortcut.label}</span>
                            </p>
                            <p className="text-xs leading-5 text-muted-foreground">
                              {shortcut.description}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap gap-1">
                            {shortcut.keys.map((key) => (
                              <kbd
                                key={key}
                                className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground"
                              >
                                {key}
                              </kbd>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </AdminCard>

                  <AdminCard
                    title={`Glosario operativo (${filteredGlossary.length})`}
                    description="Consolidado automáticamente desde tus módulos autorizados."
                    headingId="ref-glossary-heading"
                  >
                    {filteredGlossary.length > 0 ? (
                      <dl className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                        {filteredGlossary.map((entry) => (
                          <div
                            key={entry.term}
                            className="space-y-1.5 rounded-xl border border-border/80 bg-secondary/35 p-3"
                          >
                            <dt className="text-xs font-bold text-foreground">{entry.term}</dt>
                            <dd className="text-xs leading-5 text-muted-foreground">
                              {entry.definition}
                            </dd>
                            <dd className="flex flex-wrap gap-1.5 pt-0.5">
                              {entry.sources.map((src) => (
                                <Link
                                  key={src.guideId}
                                  href={buildHelpHref({ guia: src.guideId, rol: roleParam })}
                                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-[11px] font-semibold text-primary outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {src.guideTitle}
                                </Link>
                              ))}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <AdminEmptyState
                        title="Sin términos coincidentes"
                        description="Prueba otro término para consultar el glosario."
                      />
                    )}
                  </AdminCard>
                </div>
              </div>
            ),
          },
          {
            id: "novedades",
            label: "Novedades",
            badge:
              unreadCount > 0 ? (
                <span
                  data-testid="help-tab-unread-count"
                  className="rounded-full bg-primary px-2 py-0.5 font-mono text-[11px] font-bold text-primary-foreground tabular-nums"
                >
                  {unreadCount}
                </span>
              ) : undefined,
            content: (
              <AdminCard
                headingId="release-notes-title"
                title="Novedades operativas por rol"
                description={`Mostrando actualizaciones dirigidas a ${roleLabels[effectiveRole]}.`}
                actions={
                  !isSimulatingRole && unreadCount > 0 ? <MarkAllReleaseNotesReadForm /> : undefined
                }
              >
                {notes.length > 0 ? (
                  <ul className="space-y-4">
                    {notes.map((note) => {
                      const isRead = note.readAt !== null;
                      return (
                        <li
                          key={note.id}
                          data-testid={`release-note-${note.slug}`}
                          className="rounded-2xl border border-border/80 bg-secondary/35 p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <AdminStatusBadge
                                  tone={isRead ? "neutral" : "primary"}
                                  label={isRead ? "Leída" : "Nueva"}
                                  dot
                                />
                                <span className="rounded-full border border-border bg-card px-2.5 py-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                                  v{note.version}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {adminHelpAreaLabels[note.area]}
                                </span>
                              </div>
                              <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
                                <Sparkles
                                  className="size-4 shrink-0 text-primary"
                                  aria-hidden="true"
                                />
                                <span>{note.title}</span>
                              </h3>
                              <p className="text-sm leading-6 text-muted-foreground">
                                {note.summary}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Publicada el {bogotaFormatter.format(new Date(note.publishedAt))}
                                {note.readAt
                                  ? ` · Leída el ${bogotaFormatter.format(new Date(note.readAt))}`
                                  : ""}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5">
                              {allowedHrefSet.has(note.href) ? (
                                <Button
                                  asChild
                                  variant="outline"
                                  size="sm"
                                  className="rounded-full"
                                >
                                  <Link href={note.href}>
                                    <span>Abrir módulo</span>
                                    <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                                  </Link>
                                </Button>
                              ) : null}
                              {!isSimulatingRole && !isRead ? (
                                <MarkReleaseNoteReadForm
                                  releaseNoteId={note.id}
                                  title={note.title}
                                />
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <AdminEmptyState
                    title="Sin novedades registradas"
                    description="Cuando se publiquen cambios relevantes para tu rol aparecerán aquí."
                  />
                )}
              </AdminCard>
            ),
          },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/80 px-4 py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          <span>
            Tu capacitación y novedades se filtran estrictamente para{" "}
            <strong className="text-foreground">{roleLabels[effectiveRole]}</strong> (Anillo{" "}
            {onboarding.ring}).
          </span>
        </span>
        <span className="flex items-center gap-1">
          <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
          <span>Progreso guardado en PostgreSQL</span>
        </span>
      </div>
    </div>
  );
}
