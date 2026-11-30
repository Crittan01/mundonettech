"use client";

import {
  adminHelpAreaLabels,
  type AdminHelpArea,
  type AdminHelpGuide,
  type AdminRoleMatrixRow,
  type AdminRoleValue,
} from "@mundonettech/core";
import type { AdminReleaseNoteView } from "@mundonettech/db";
import { ArrowRight, BookOpen, CheckCheck, Search, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";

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
  { key: "areas", header: "Módulos habilitados" },
  { key: "permissions", header: "Permisos", sortable: true },
];

const areaBadgeLabels: Readonly<Array<readonly [keyof AdminRoleMatrixRow["areas"], string]>> = [
  ["operacion", "Operación"],
  ["catalogo", "Catálogo"],
  ["preciosYVenta", "Precios y venta"],
  ["pedidosYLogistica", "Pedidos y logística"],
  ["posventaYResenas", "Posventa y reseñas"],
  ["crmYCrecimiento", "CRM y crecimiento"],
  ["b2b", "B2B"],
  ["finanzas", "Finanzas"],
  ["contenidoYConfig", "Contenido y config."],
  ["canalesEIntegraciones", "Canales y bóveda"],
  ["usuariosYAuditoria", "Usuarios y auditoría"],
];

export function AdminHelpClient({
  currentRole,
  allowedHrefs,
  notes,
  unreadCount,
  guides,
  roleMatrix,
}: {
  readonly currentRole: AdminRoleValue;
  readonly allowedHrefs: readonly string[];
  readonly notes: readonly AdminReleaseNoteView[];
  readonly unreadCount: number;
  readonly guides: readonly AdminHelpGuide[];
  readonly roleMatrix: readonly AdminRoleMatrixRow[];
}) {
  const [guideQuery, setGuideQuery] = useState("");
  const [selectedArea, setSelectedArea] = useState<"" | AdminHelpArea>("");
  const allowedHrefSet = useMemo(() => new Set(allowedHrefs), [allowedHrefs]);

  const filteredGuides = useMemo(() => {
    const normalizedQuery = guideQuery.trim().toLowerCase();
    return guides.filter((guide) => {
      if (selectedArea && guide.area !== selectedArea) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        guide.title,
        guide.summary,
        adminHelpAreaLabels[guide.area],
        ...guide.steps,
        ...guide.keywords,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [guideQuery, guides, selectedArea]);

  const matrixRows: AdminDataTableRow[] = useMemo(
    () =>
      roleMatrix.map((row) => {
        const isCurrent = row.role === currentRole;
        const enabledLabels = areaBadgeLabels
          .filter(([key]) => row.areas[key])
          .map(([, label]) => label);
        const roleBadge = (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">{roleLabels[row.role]}</span>
            {isCurrent ? <AdminStatusBadge tone="primary" label="Tu rol" dot /> : null}
          </div>
        );
        return {
          id: row.role,
          mobileTitle: roleBadge,
          mobileSubtitle: `Anillo ${row.ring} · ${row.permissionCount} permisos`,
          mobileBadge: <AdminStatusBadge tone="neutral" label="MFA aal2" />,
          sortValues: {
            role: roleLabels[row.role],
            ring: row.ring,
            permissions: row.permissionCount,
          },
          cells: {
            role: roleBadge,
            ring: <span className="tabular-nums">Anillo {row.ring}</span>,
            areas: (
              <div className="flex flex-wrap gap-1.5">
                {enabledLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-md border border-border bg-secondary px-2 py-0.5 text-xs text-foreground"
                  >
                    {label}
                  </span>
                ))}
              </div>
            ),
            permissions: (
              <span className="font-mono text-xs tabular-nums">{row.permissionCount}</span>
            ),
          },
        };
      }),
    [currentRole, roleMatrix],
  );

  return (
    <AdminTabs
      ariaLabel="Secciones del centro de ayuda"
      defaultTabId="novedades"
      tabs={[
        {
          id: "novedades",
          label: "Novedades para tu rol",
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
              description={`Mostrando actualizaciones habilitadas para ${roleLabels[currentRole]}.`}
              actions={unreadCount > 0 ? <MarkAllReleaseNotesReadForm /> : undefined}
            >
              {notes.length > 0 ? (
                <ul className="space-y-4">
                  {notes.map((note) => {
                    const isRead = note.readAt !== null;
                    return (
                      <li
                        key={note.id}
                        data-testid={`release-note-${note.slug}`}
                        className="rounded-2xl border border-border bg-secondary/35 p-5"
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
                              <Button asChild variant="outline" size="sm">
                                <Link href={note.href}>
                                  <span>Abrir módulo</span>
                                  <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                                </Link>
                              </Button>
                            ) : null}
                            {!isRead ? (
                              <MarkReleaseNoteReadForm releaseNoteId={note.id} title={note.title} />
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
        {
          id: "guias",
          label: "Guías y playbooks",
          badge: (
            <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              {guides.length}
            </span>
          ),
          content: (
            <div className="space-y-4">
              <AdminCard padding="compact">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-56 flex-1 space-y-1.5">
                    <label
                      htmlFor="admin-help-guide-search"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Buscar en playbooks
                    </label>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="admin-help-guide-search"
                        value={guideQuery}
                        onChange={(event) => setGuideQuery(event.target.value)}
                        placeholder="Ej. retracto, WAC, privacyPolicyVersion, serial…"
                        className="pl-9"
                      />
                    </div>
                  </div>
                  <div className="w-full space-y-1.5 sm:w-64">
                    <label
                      htmlFor="admin-help-area-filter"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Área operativa
                    </label>
                    <Select
                      id="admin-help-area-filter"
                      value={selectedArea}
                      onChange={(event) =>
                        setSelectedArea(event.target.value as "" | AdminHelpArea)
                      }
                    >
                      <option value="">Todas las áreas</option>
                      {(Object.keys(adminHelpAreaLabels) as AdminHelpArea[]).map((area) => (
                        <option key={area} value={area}>
                          {adminHelpAreaLabels[area]}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </AdminCard>

              {filteredGuides.length > 0 ? (
                <div className="grid gap-4 lg:grid-cols-2">
                  {filteredGuides.map((guide) => {
                    const hasModuleAccess = allowedHrefSet.has(guide.routeHref);
                    return (
                      <AdminCard
                        key={guide.id}
                        title={guide.title}
                        description={guide.summary}
                        badge={
                          <AdminStatusBadge
                            tone={hasModuleAccess ? "success" : "neutral"}
                            label={hasModuleAccess ? "Habilitado" : "Solo lectura de guía"}
                          />
                        }
                        actions={
                          hasModuleAccess ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href={guide.routeHref}>Ir al módulo</Link>
                            </Button>
                          ) : undefined
                        }
                      >
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-0.5 font-medium text-foreground">
                              <BookOpen className="size-3.5 text-primary" aria-hidden="true" />
                              {adminHelpAreaLabels[guide.area]}
                            </span>
                            {guide.requiresStepUpMfa ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 font-medium text-foreground">
                                <ShieldCheck className="size-3.5 text-warning" aria-hidden="true" />
                                Step-up MFA al mutar
                              </span>
                            ) : null}
                          </div>
                          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-6 text-foreground">
                            {guide.steps.map((step) => (
                              <li key={step}>{step}</li>
                            ))}
                          </ol>
                          <div className="rounded-xl border border-border/80 bg-secondary/45 p-3 text-xs leading-5 text-muted-foreground">
                            <p className="font-semibold text-foreground">Controles de seguridad</p>
                            <ul className="mt-1 list-disc space-y-1 pl-4">
                              {guide.securityNotes.map((note) => (
                                <li key={note}>{note}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </AdminCard>
                    );
                  })}
                </div>
              ) : (
                <AdminEmptyState
                  title="Sin coincidencias"
                  description="Prueba otro término de búsqueda o limpia el filtro de área."
                />
              )}
            </div>
          ),
        },
        {
          id: "rbac",
          label: "Matriz RBAC (8 roles)",
          badge: (
            <span className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
              {roleMatrix.length}
            </span>
          ),
          content: (
            <AdminDataTable
              caption="Matriz de permisos por rol y anillo RBAC"
              ariaLabel="Matriz de roles administrativos"
              columns={matrixColumns}
              rows={matrixRows}
            />
          ),
        },
      ]}
    />
  );
}
