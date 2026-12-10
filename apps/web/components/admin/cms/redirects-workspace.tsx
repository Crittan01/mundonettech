"use client";

import { Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { CreateRedirectForm, EditRedirectForm } from "@/components/admin/redirect-forms";
import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedRedirectEdge {
  readonly id: string;
  readonly fromPath: string;
  readonly toPath: string;
}

export interface SerializedRedirectRow {
  readonly id: string;
  readonly fromPath: string;
  readonly toPath: string;
  readonly statusCode: number;
  readonly active: boolean;
  readonly updatedAtLabel: string;
  readonly updatedAtMs: number;
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "fromPath", header: "Origen", sortable: true, mono: true, hideOnMobile: true },
  { key: "toPath", header: "Destino", sortable: true, mono: true },
  { key: "statusCode", header: "HTTP", sortable: true },
  { key: "active", header: "Estado", sortable: true, hideOnMobile: true },
  { key: "updatedAt", header: "Actualizada", sortable: true },
  { key: "actions", header: "Acciones", align: "right", hideOnMobile: true },
];

export function RedirectCreateTrigger({
  edges,
}: {
  readonly edges: readonly SerializedRedirectEdge[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        data-testid="redirect-create-open"
        onClick={() => setOpen(true)}
      >
        <Plus className="size-4" aria-hidden="true" />
        <span>Nueva redirección</span>
      </Button>
      <AdminSlideOver
        open={open}
        onClose={() => setOpen(false)}
        width="lg"
        eyebrow="Rutas y SEO"
        title="Crear redirección"
        subtitle="Rutas locales seguras con validación en vivo de ciclos y cadenas."
        testId="redirect-create-drawer"
        closeLabel="Cerrar creación de redirección"
      >
        <CreateRedirectForm edges={edges} />
      </AdminSlideOver>
    </>
  );
}

export function RedirectsWorkspace({
  redirects,
  edges,
  canWrite,
}: {
  readonly redirects: readonly SerializedRedirectRow[];
  readonly edges: readonly SerializedRedirectEdge[];
  readonly canWrite: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRedirect = useMemo(
    () => (selectedId ? (redirects.find((item) => item.id === selectedId) ?? null) : null),
    [redirects, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      redirects.map((redirect) => {
        const stateBadge = (
          <AdminStatusBadge
            status={redirect.active ? "ACTIVE" : "INACTIVE"}
            label={redirect.active ? "Activa" : "Inactiva"}
            dot
          />
        );
        return {
          id: redirect.id,
          testId: `redirect-row-${redirect.id}`,
          cells: {
            fromPath: <span className="font-mono text-xs break-all">{redirect.fromPath}</span>,
            toPath: <span className="font-mono text-xs break-all">{redirect.toPath}</span>,
            statusCode: <AdminStatusBadge tone="info" label={`HTTP ${redirect.statusCode}`} />,
            active: stateBadge,
            updatedAt: (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {redirect.updatedAtLabel}
              </span>
            ),
            actions: canWrite ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`redirect-edit-${redirect.id}`}
                onClick={() => setSelectedId(redirect.id)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">Solo lectura</span>
            ),
          },
          sortValues: {
            fromPath: redirect.fromPath,
            toPath: redirect.toPath,
            statusCode: redirect.statusCode,
            active: redirect.active ? "0" : "1",
            updatedAt: redirect.updatedAtMs,
          },
          mobileTitle: <span className="font-mono text-xs break-all">{redirect.fromPath}</span>,
          mobileSubtitle: `→ ${redirect.toPath}`,
          mobileBadge: (
            <div className="flex flex-wrap items-center gap-1.5">
              <AdminStatusBadge tone="info" label={`HTTP ${redirect.statusCode}`} />
              {stateBadge}
            </div>
          ),
          mobileFooter: canWrite ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{redirect.updatedAtLabel}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`redirect-edit-mobile-${redirect.id}`}
                onClick={() => setSelectedId(redirect.id)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            </div>
          ) : undefined,
        };
      }),
    [canWrite, redirects],
  );

  return (
    <>
      <AdminDataTable
        caption="Redirecciones persistentes activas e inactivas con código HTTP"
        ariaLabel="Tabla de redirecciones persistentes"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[820px]"
      />

      <AdminSlideOver
        open={selectedRedirect !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Editar redirección"
        title={
          selectedRedirect ? (
            <span className="font-mono text-sm break-all">{selectedRedirect.fromPath}</span>
          ) : (
            ""
          )
        }
        subtitle={
          selectedRedirect
            ? `Destino actual: ${selectedRedirect.toPath} · HTTP ${selectedRedirect.statusCode}`
            : undefined
        }
        badge={
          selectedRedirect ? (
            <AdminStatusBadge
              status={selectedRedirect.active ? "ACTIVE" : "INACTIVE"}
              label={selectedRedirect.active ? "Activa" : "Inactiva"}
              dot
            />
          ) : undefined
        }
        testId="redirect-edit-drawer"
        closeLabel="Cerrar edición de redirección"
      >
        {selectedRedirect ? (
          <EditRedirectForm
            key={selectedRedirect.id}
            redirect={{
              id: selectedRedirect.id,
              fromPath: selectedRedirect.fromPath,
              toPath: selectedRedirect.toPath,
              statusCode: selectedRedirect.statusCode,
              active: selectedRedirect.active,
            }}
            edges={edges}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
