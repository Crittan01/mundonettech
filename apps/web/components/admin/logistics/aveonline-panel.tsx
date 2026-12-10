"use client";

import { Building2, Pencil, Phone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  OriginLocationForm,
  SyncOriginFromAveonlineForm,
} from "@/components/admin/logistics-operations-forms";
import { AdminCard, AdminKpiCard, AdminSlideOver, AdminStatusBadge } from "@/components/admin/ui";
import type { DaneOption } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import type { OriginLocationSummary } from "./logistics-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function AveonlinePanel({
  integrationEnvironment,
  aveonlineCredentialActive,
  aveonlineReady,
  aveonlineReconciling,
  stockLocations,
  daneOptions,
  canWrite,
  canReadIntegrations,
}: {
  readonly integrationEnvironment: string;
  readonly aveonlineCredentialActive: boolean;
  readonly aveonlineReady: number;
  readonly aveonlineReconciling: number;
  readonly stockLocations: readonly OriginLocationSummary[];
  readonly daneOptions: readonly DaneOption[];
  readonly canWrite: boolean;
  readonly canReadIntegrations: boolean;
}) {
  const hydrated = useHydrated();
  const [editingLocation, setEditingLocation] = useState<OriginLocationSummary | null>(null);

  return (
    <div className="min-w-0 space-y-6">
      <AdminCard
        headingId="aveonline-operations"
        title="Guías y conciliación con Aveonline"
        description="Consulta el trabajo pendiente y abre la cola filtrada para solicitar o conciliar guías por bulto."
        badge={
          <AdminStatusBadge
            status={aveonlineCredentialActive ? "ACTIVE" : "PENDING"}
            label={
              aveonlineCredentialActive
                ? `Credencial activa (${integrationEnvironment})`
                : `Sin credencial (${integrationEnvironment})`
            }
            tone={aveonlineCredentialActive ? "success" : "warning"}
            dot
          />
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <AdminKpiCard
              label="Bultos listos para solicitar guía"
              value={numberFormatter.format(aveonlineReady)}
              tone={aveonlineReady > 0 ? "info" : "neutral"}
            />
            <AdminKpiCard
              label="Bultos que requieren conciliación"
              value={numberFormatter.format(aveonlineReconciling)}
              tone={aveonlineReconciling > 0 ? "warning" : "neutral"}
            />
          </div>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Sincroniza tu bodega con el agente configurado en Aveonline (o edita manualmente el
              municipio DANE, dirección y teléfono) antes de solicitar tu primera guía.
            </li>
            <li>Sella los bultos con su contenido y valor declarado antes de pedir una guía.</li>
            <li>Solicita cada guía desde Despachos y guías; la referencia queda auditada.</li>
            <li>
              Si el proveedor no confirma el resultado, concilia ese bulto antes de reintentar para
              evitar guías o cobros duplicados.
            </li>
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild>
              <Link href="/admin/logistica?tab=despachos&proveedor=AVEONLINE">
                Abrir envíos de Aveonline
              </Link>
            </Button>
            {canReadIntegrations ? (
              <Button asChild variant="outline">
                <Link href="/admin/integraciones">
                  {aveonlineCredentialActive
                    ? "Probar o rotar credencial en Integraciones"
                    : "Conectar Aveonline en Integraciones"}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </AdminCard>

      <AdminCard
        headingId="aveonline-origin-locations"
        title="Bodegas de origen para despacho"
        description="Trae automáticamente municipio DANE, dirección y teléfono desde tu agente configurado en Aveonline, o ajústalos manualmente por bodega."
      >
        <ul className="grid gap-3.5 sm:grid-cols-2">
          {stockLocations.map((location) => {
            const ready = Boolean(
              location.departmentCode &&
              location.municipalityCode &&
              location.addressLine1 &&
              location.phoneE164,
            );
            const daneMatch = location.municipalityCode
              ? daneOptions.find((option) => option.code === location.municipalityCode)
              : undefined;
            return (
              <li
                key={location.id}
                data-testid={`logistics-origin-${location.code}`}
                className={`flex min-w-0 flex-col justify-between gap-4 rounded-xl border bg-card p-4 shadow-2xs ${
                  ready ? "border-success/40" : "border-warning/45"
                }`}
              >
                <div className="min-w-0 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${
                          ready
                            ? "border-success/35 bg-success/10 text-success"
                            : "border-warning/40 bg-warning/10 text-warning"
                        }`}
                      >
                        <Building2 className="size-4" strokeWidth={1.9} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-foreground">
                          {location.code} · {location.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {daneMatch
                            ? `${daneMatch.name}, ${daneMatch.departmentName} (${location.municipalityCode})`
                            : location.municipalityCode
                              ? `DANE ${location.municipalityCode}`
                              : "Municipio DANE pendiente"}
                        </p>
                      </div>
                    </div>
                    <AdminStatusBadge
                      label={ready ? "Lista para Aveonline" : "Faltan datos de origen"}
                      tone={ready ? "success" : "warning"}
                      dot
                      className="shrink-0 whitespace-nowrap"
                    />
                  </div>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="break-words">
                      <strong className="font-medium text-foreground">Dirección:</strong>{" "}
                      {location.addressLine1 ?? "Sin registrar"}
                    </p>
                    <p className="inline-flex items-center gap-1.5 font-mono">
                      <Phone className="size-3 shrink-0" aria-hidden="true" />
                      <span>{location.phoneE164 ?? "Teléfono pendiente"}</span>
                    </p>
                  </div>
                </div>
                {canWrite ? (
                  <div className="space-y-2.5 border-t border-border/70 pt-3">
                    {aveonlineCredentialActive ? (
                      <SyncOriginFromAveonlineForm
                        locationId={location.id}
                        locationCode={location.code}
                        ready={ready}
                      />
                    ) : null}
                    <div>
                      <Button
                        type="button"
                        variant={ready || aveonlineCredentialActive ? "outline" : "default"}
                        size="sm"
                        disabled={!hydrated}
                        onClick={() => setEditingLocation(location)}
                      >
                        <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                        {ready
                          ? "Editar origen"
                          : aveonlineCredentialActive
                            ? "Editar manualmente"
                            : "Completar datos de origen"}
                        <span className="sr-only"> de {location.code}</span>
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </AdminCard>

      <AdminSlideOver
        open={editingLocation !== null}
        onClose={() => setEditingLocation(null)}
        width="lg"
        eyebrow="Punto de origen · Aveonline"
        title={
          editingLocation
            ? `Bodega ${editingLocation.code} · ${editingLocation.name}`
            : "Bodega de origen"
        }
        subtitle="Completa el municipio DANE, dirección física y teléfono colombiano del remitente para emitir guías nacionales."
        testId="logistics-origin-drawer"
      >
        {editingLocation ? (
          <OriginLocationForm
            key={`${editingLocation.id}:${editingLocation.municipalityCode ?? ""}:${editingLocation.addressLine1 ?? ""}:${editingLocation.phoneE164 ?? ""}`}
            location={editingLocation}
            daneOptions={daneOptions}
          />
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
