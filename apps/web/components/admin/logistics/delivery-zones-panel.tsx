"use client";

import { formatCopCents } from "@mundonettech/core";
import { MapPin, Pencil, Plus } from "lucide-react";
import { useState } from "react";

import {
  DeliveryZoneForm,
  type DeliveryZoneView,
} from "@/components/admin/logistics-delivery-zone-form";
import { ArchiveDeliveryZoneForm } from "@/components/admin/logistics-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import type { DaneOption } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import { formatCutoff, formatPromise } from "./logistics-presenters";

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

type ZoneDrawerState =
  { readonly mode: "create" } | { readonly mode: "edit"; readonly zone: DeliveryZoneView } | null;

export function DeliveryZonesPanel({
  zones,
  daneOptions,
  canManageDeliveryZones,
}: {
  readonly zones: readonly DeliveryZoneView[];
  readonly daneOptions: readonly DaneOption[];
  readonly canManageDeliveryZones: boolean;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<ZoneDrawerState>(null);

  return (
    <>
      <AdminCard
        id="zonas-entrega-propia"
        headingId="delivery-zones"
        title="Cobertura y tarifas de entrega propia"
        description="Define municipios, polígono, tarifa en pesos, hora de corte y promesa de entrega."
        badge={
          <AdminStatusBadge
            label={numberFormatter.format(zones.length)}
            tone="neutral"
            className="tabular-nums"
          />
        }
        actions={
          canManageDeliveryZones ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer({ mode: "create" })}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
              Crear una zona de entrega propia
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-4">
          {!canManageDeliveryZones ? (
            <p className="rounded-xl border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
              Tu rol puede consultar la cobertura histórica. Crear, editar o archivar zonas requiere
              un rol de gestión logística autorizado.
            </p>
          ) : null}

          {zones.length === 0 ? (
            <AdminEmptyState
              title="Sin zonas configuradas"
              description="No hay zonas de entrega propia configuradas."
              action={
                canManageDeliveryZones ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!hydrated}
                    onClick={() => setDrawer({ mode: "create" })}
                  >
                    <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                    Crear primera zona
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="space-y-3">
              {zones.map((zone) => (
                <li
                  key={zone.id}
                  className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${
                          zone.active
                            ? "border-success/35 bg-success/10 text-success"
                            : "border-border/80 bg-secondary/75 text-muted-foreground"
                        }`}
                      >
                        <MapPin className="size-4" strokeWidth={1.9} />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold break-words text-foreground">
                            {zone.code} · {zone.name}
                          </h3>
                          <AdminStatusBadge
                            status={zone.active ? "ACTIVE" : "ARCHIVED"}
                            label={zone.active ? "Activa" : "Inactiva"}
                            dot
                            className="shrink-0 whitespace-nowrap"
                          />
                        </div>
                        <p className="text-sm break-words text-muted-foreground tabular-nums">
                          Actualizada {dateFormatter.format(new Date(zone.updatedAt))} ·{" "}
                          {formatCopCents(zone.baseFeeCents)} · corte{" "}
                          {formatCutoff(zone.cutoffMinutes)} · promesa{" "}
                          {formatPromise(zone.deliveryPromiseMinutes)}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canManageDeliveryZones ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated}
                          onClick={() => setDrawer({ mode: "edit", zone })}
                        >
                          <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                          Editar cobertura y tarifa
                        </Button>
                      ) : null}
                      {canManageDeliveryZones ? <ArchiveDeliveryZoneForm zone={zone} /> : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </AdminCard>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow="Entrega propia · Bogotá"
        title={
          drawer?.mode === "edit"
            ? `Editar zona ${drawer.zone.code}`
            : "Crear una zona de entrega propia"
        }
        subtitle={
          drawer?.mode === "edit"
            ? `${drawer.zone.name} · actualiza cobertura DANE, polígono, tarifa en pesos y promesa de entrega.`
            : "Configura municipios DANE, tarifa en pesos COP, hora de corte y promesa operativa."
        }
        testId="logistics-zone-drawer"
      >
        {drawer?.mode === "create" ? (
          <DeliveryZoneForm key="zone-create" daneOptions={daneOptions} />
        ) : drawer?.mode === "edit" ? (
          <DeliveryZoneForm
            key={`zone-edit-${drawer.zone.id}:${drawer.zone.updatedAt}`}
            zone={drawer.zone}
            daneOptions={daneOptions}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
