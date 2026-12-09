"use client";

import { crmTaskPriorityLabels, crmTaskStatusLabels } from "@mundonettech/core";
import { ClipboardEdit, Plus } from "lucide-react";
import { useState } from "react";

import { CrmTaskForm } from "@/components/admin/crm-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import { taskPriorityTone } from "./crm-presenters";

export interface SerializedContactTask {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly description: string | null;
  readonly status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  readonly priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  readonly dueAtFormatted: string;
  readonly dueAtInput: string;
  readonly assignedToAdminUserId: string | null;
  readonly assignedToDisplayName: string;
}

type TaskDrawerState =
  | { readonly mode: "create" }
  | { readonly mode: "edit"; readonly task: SerializedContactTask }
  | null;

export function CrmContactTasksPanel({
  contactId,
  tasks,
  assignees,
  active,
  canWrite,
}: {
  readonly contactId: string;
  readonly tasks: readonly SerializedContactTask[];
  readonly assignees: Array<{ id: string; displayName: string }>;
  readonly active: boolean;
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<TaskDrawerState>(null);

  return (
    <>
      <AdminCard
        id="tareas"
        headingId="contact-tasks"
        title="Tareas"
        actions={
          canWrite && active ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer({ mode: "create" })}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
              Crear tarea
            </Button>
          ) : undefined
        }
      >
        {tasks.length === 0 ? (
          <AdminEmptyState
            title="Sin tareas asignadas"
            description="No hay tareas registradas para este contacto."
          />
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const editable =
                canWrite && active && !["COMPLETED", "CANCELLED"].includes(task.status);
              return (
                <article
                  key={task.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="font-semibold">{task.title}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AdminStatusBadge
                        status={task.status}
                        label={crmTaskStatusLabels[task.status]}
                        className="shrink-0 whitespace-nowrap"
                      />
                      <AdminStatusBadge
                        tone={taskPriorityTone(task.priority)}
                        label={crmTaskPriorityLabels[task.priority]}
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Vence {task.dueAtFormatted} · {task.assignedToDisplayName} · versión{" "}
                    {task.version}
                  </p>
                  {task.description ? (
                    <p className="mt-2 text-sm wrap-break-word whitespace-pre-wrap">
                      {task.description}
                    </p>
                  ) : null}
                  {editable ? (
                    <div className="mt-3 border-t border-border pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!hydrated}
                        onClick={() => setDrawer({ mode: "edit", task })}
                      >
                        <ClipboardEdit className="mr-1.5 size-3.5" aria-hidden="true" />
                        Gestionar tarea
                        <span className="sr-only"> {task.title}</span>
                      </Button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </AdminCard>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="md"
        eyebrow="Seguimiento CRM"
        title={drawer?.mode === "edit" ? `Gestionar tarea · ${drawer.task.title}` : "Crear tarea"}
        subtitle={
          drawer?.mode === "edit"
            ? `Versión ${drawer.task.version} · vencimiento en hora Colombia (America/Bogota).`
            : "Programa un seguimiento asignable con prioridad y vencimiento exacto."
        }
        testId="crm-task-drawer"
      >
        {drawer?.mode === "create" ? (
          <CrmTaskForm key="new-task" contactId={contactId} assignees={assignees} />
        ) : drawer?.mode === "edit" ? (
          <CrmTaskForm
            key={`edit-task-${drawer.task.id}-${drawer.task.version}`}
            contactId={contactId}
            assignees={assignees}
            task={{
              id: drawer.task.id,
              version: drawer.task.version,
              title: drawer.task.title,
              description: drawer.task.description,
              status: drawer.task.status,
              priority: drawer.task.priority,
              dueAt: drawer.task.dueAtInput,
              assignedToAdminUserId: drawer.task.assignedToAdminUserId,
            }}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
