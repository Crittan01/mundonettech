import { crmTaskPriorityLabels, crmTaskStatusLabels } from "@mundonettech/core";
import Link from "next/link";

import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

import { crmDateFormatter, crmHref, crmNumberFormatter, taskPriorityTone } from "./crm-presenters";

interface CrmTaskQueueItem {
  readonly id: string;
  readonly contactId: string;
  readonly title: string;
  readonly status: keyof typeof crmTaskStatusLabels;
  readonly priority: keyof typeof crmTaskPriorityLabels;
  readonly isOverdue: boolean;
  readonly dueAt: Date;
  readonly contact: { readonly givenName: string; readonly familyName: string };
  readonly assignedTo: { readonly displayName: string } | null;
}

export function CrmTasksQueuePanel({
  query,
  hasTaskFilters,
  effectiveCursor,
  tasksResult,
}: {
  readonly query: {
    readonly q?: string | undefined;
    readonly status?: "ACTIVE" | "MERGED" | "ANONYMIZED" | undefined;
    readonly tasks?: "all" | "mine" | undefined;
  };
  readonly hasTaskFilters: boolean;
  readonly effectiveCursor?: string | undefined;
  readonly tasksResult: {
    readonly items: readonly CrmTaskQueueItem[];
    readonly total: number;
    readonly page: number;
    readonly totalPages: number;
  };
}) {
  return (
    <AdminCard
      headingId="crm-task-queue"
      title={`Cola operativa de tareas (${crmNumberFormatter.format(tasksResult.total)})`}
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
          {query.status ? <input type="hidden" name="status" value={query.status} /> : null}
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
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs"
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
                        className="shrink-0 whitespace-nowrap"
                      />
                      <AdminStatusBadge
                        tone={taskPriorityTone(task.priority)}
                        label={`Prioridad ${crmTaskPriorityLabels[task.priority]}`}
                        className="shrink-0 whitespace-nowrap"
                      />
                      {task.isOverdue ? (
                        <AdminStatusBadge
                          tone="destructive"
                          label="Vencida"
                          dot
                          className="shrink-0 whitespace-nowrap"
                        />
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Contacto: {task.contact.givenName} {task.contact.familyName} · Vence{" "}
                    {crmDateFormatter.format(task.dueAt)} ·{" "}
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
                {crmNumberFormatter.format(tasksResult.total)}{" "}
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
  );
}
