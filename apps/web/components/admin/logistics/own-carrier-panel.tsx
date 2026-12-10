"use client";

import {
  countOwnCarrierZones,
  formatBogotaCutoffHour,
  formatCopCents,
  getAllCityZoneCatalogs,
  type OwnCarrierConfig,
} from "@mundonettech/core";
import { AlertTriangle, CheckSquare, MapPin, Save, Square, Truck } from "lucide-react";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";

import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { AdminCard, AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { saveOwnCarrierConfigAction, toggleOwnCarrierAction } from "@/lib/actions/admin-logistics";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

const cutoffHourOptions = Array.from({ length: 24 }, (_, hour) => ({
  value: hour,
  label: formatBogotaCutoffHour(hour),
}));

function serializeZones(zones: Readonly<Record<string, readonly string[]>>): string {
  const sortedEntries = Object.entries(zones)
    .filter(([, list]) => list.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([city, list]) => [city, [...list].sort()] as const);
  return JSON.stringify(Object.fromEntries(sortedEntries));
}

export function OwnCarrierPanel({
  config,
  canManage,
}: {
  readonly config: OwnCarrierConfig;
  readonly canManage: boolean;
}) {
  const hydrated = useHydrated();
  const catalogs = useMemo(() => getAllCityZoneCatalogs(), []);
  const [toggleState, toggleAction, togglePending] = useActionState(
    toggleOwnCarrierAction,
    initialActionState,
  );
  const [saveState, saveAction, savePending] = useActionState(
    saveOwnCarrierConfigAction,
    initialActionState,
  );
  const lastToggleRef = useRef(toggleState);
  const lastSaveRef = useRef(saveState);

  const [enabled, setEnabled] = useState(config.enabled);
  const [prevConfigEnabled, setPrevConfigEnabled] = useState(config.enabled);
  if (prevConfigEnabled !== config.enabled) {
    setPrevConfigEnabled(config.enabled);
    setEnabled(config.enabled);
  }
  const [label, setLabel] = useState(config.label);
  const [cutoffHour, setCutoffHour] = useState(String(config.cutoffHour));
  const [codEnabled, setCodEnabled] = useState(config.codEnabled);
  const [zones, setZones] = useState<Record<string, string[]>>(() => {
    const initial: Record<string, string[]> = {};
    for (const [city, list] of Object.entries(config.zones)) {
      initial[city] = [...list];
    }
    return initial;
  });

  useEffect(() => {
    if (toggleState !== lastToggleRef.current) {
      lastToggleRef.current = toggleState;
      if (toggleState.mfaStale) {
        requestAdminMfaReauth();
      }
    }
  }, [toggleState]);

  useEffect(() => {
    if (saveState !== lastSaveRef.current) {
      lastSaveRef.current = saveState;
      if (saveState.mfaStale) {
        requestAdminMfaReauth();
      }
    }
  }, [saveState]);

  const savedZonesCount = countOwnCarrierZones(config.zones);
  const draftZonesCount = countOwnCarrierZones(zones);
  const zonesDirty = serializeZones(zones) !== serializeZones(config.zones);
  const fieldsDirty =
    enabled !== config.enabled ||
    label !== config.label ||
    cutoffHour !== String(config.cutoffHour) ||
    codEnabled !== config.codEnabled ||
    zonesDirty;

  function toggleZone(municipalityCode: string, zoneCode: string) {
    setZones((current) => {
      const existing = current[municipalityCode] ?? [];
      const nextList = existing.includes(zoneCode)
        ? existing.filter((code) => code !== zoneCode)
        : [...existing, zoneCode];
      return {
        ...current,
        [municipalityCode]: nextList,
      };
    });
  }

  function selectAllForCity(municipalityCode: string, allCodes: readonly string[]) {
    setZones((current) => ({
      ...current,
      [municipalityCode]: [...allCodes],
    }));
  }

  function clearCity(municipalityCode: string) {
    setZones((current) => ({
      ...current,
      [municipalityCode]: [],
    }));
  }

  function handleQuickToggle(nextEnabled: boolean) {
    const formData = new FormData();
    formData.set("enabled", nextEnabled ? "true" : "false");
    startTransition(() => {
      toggleAction(formData);
    });
  }

  const pending = togglePending || savePending;
  const serializedZones = useMemo(() => serializeZones(zones), [zones]);

  return (
    <AdminCard
      id="envio-propio-localidades"
      headingId="own-carrier-heading"
      title="Envío propio por localidades"
      description="Configura tu mensajería propia con tarifa fija, umbral de envío gratis, hora de corte, contraentrega y cobertura exacta por localidad en el checkout."
      badge={
        <AdminStatusBadge
          status={config.enabled ? "ACTIVE" : "ARCHIVED"}
          label={config.enabled ? "Activo en checkout" : "Inactivo"}
          tone={config.enabled ? "success" : "neutral"}
          dot
        />
      }
      actions={
        canManage ? (
          <Button
            type="button"
            variant={config.enabled ? "outline" : "default"}
            size="sm"
            disabled={!hydrated || pending || (!config.enabled && savedZonesCount === 0)}
            onClick={() => handleQuickToggle(!config.enabled)}
            data-testid="own-carrier-quick-toggle"
          >
            <Truck className="mr-1.5 size-3.5" aria-hidden="true" />
            {togglePending
              ? "Actualizando…"
              : config.enabled
                ? "Desactivar envío propio"
                : "Activar envío propio"}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <FormMessage state={toggleState} />
        <FormMessage state={saveState} />

        {!config.enabled && savedZonesCount === 0 ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs text-foreground sm:text-sm"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <p>
              Para ofrecer envío propio en el checkout, marca al menos una localidad abajo, ajusta
              tu tarifa y haz clic en{" "}
              <strong className="font-semibold">Guardar configuración</strong>.
            </p>
          </div>
        ) : null}

        <div className="grid gap-3 rounded-xl border border-border/80 bg-secondary/25 p-3.5 text-xs sm:grid-cols-3 sm:text-sm">
          <div>
            <p className="text-muted-foreground">Tarifa vigente</p>
            <p className="mt-0.5 font-semibold text-foreground tabular-nums">
              {formatCopCents(config.priceCents)}
              {config.freeShippingThresholdCents
                ? ` · gratis desde ${formatCopCents(config.freeShippingThresholdCents)}`
                : ""}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Corte mismo día (Bogotá)</p>
            <p className="mt-0.5 font-semibold text-foreground">
              {formatBogotaCutoffHour(config.cutoffHour)}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Contraentrega propio</p>
            <p className="mt-0.5 font-semibold text-foreground">
              {config.codEnabled ? "Permitido" : "Deshabilitado"}
            </p>
          </div>
        </div>

        <form
          action={saveAction}
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || pending) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => {
              saveAction(formData);
            });
          }}
          className="space-y-5"
          data-testid="own-carrier-form"
        >
          <input type="hidden" name="zonesJson" value={serializedZones} />
          <input type="hidden" name="enabled" value={enabled ? "true" : "false"} />
          <input type="hidden" name="codEnabled" value={codEnabled ? "true" : "false"} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="own-carrier-label">Nombre visible en checkout</Label>
              <Input
                id="own-carrier-label"
                name="label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                minLength={2}
                maxLength={80}
                required
                disabled={!canManage || pending}
              />
              <FieldHelpHint
                id="own-carrier-label-hint"
                description="Cómo verá el cliente esta opción en la lista de transportadoras."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="own-carrier-cutoff">Hora límite para entrega hoy</Label>
              <Select
                id="own-carrier-cutoff"
                name="cutoffHour"
                value={cutoffHour}
                onChange={(event) => setCutoffHour(event.target.value)}
                disabled={!canManage || pending}
              >
                {cutoffHourOptions.map((option) => (
                  <option key={option.value} value={String(option.value)}>
                    {option.label} (hora Colombia)
                  </option>
                ))}
              </Select>
              <FieldHelpHint
                id="own-carrier-cutoff-hint"
                description="Pedidos confirmados antes de esta hora prometen entrega hoy; después pasan al siguiente día hábil."
              />
            </div>

            <CopCurrencyInput
              id="own-carrier-price"
              name="priceCents"
              label="Tarifa fija de envío propio (COP)"
              defaultValue={config.priceCents}
              description="Valor cobrado al cliente cuando su localidad está cubierta y no supera el umbral de envío gratis."
              required
              disabled={!canManage || pending}
            />

            <CopCurrencyInput
              id="own-carrier-free-threshold"
              name="freeShippingThresholdCents"
              label="Envío gratis desde (COP, opcional)"
              defaultValue={config.freeShippingThresholdCents}
              description="Déjalo vacío para cobrar siempre la tarifa fija."
              optional
              disabled={!canManage || pending}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                disabled={!canManage || pending}
                className="mt-1 size-4 shrink-0 accent-primary"
                data-testid="own-carrier-enabled-checkbox"
              />
              <span>
                <span className="block font-semibold text-foreground">
                  Mostrar envío propio en checkout
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Aparece primero en la lista de transportadoras cuando la localidad coincide.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-sm">
              <input
                type="checkbox"
                checked={codEnabled}
                onChange={(event) => setCodEnabled(event.target.checked)}
                disabled={!canManage || pending}
                className="mt-1 size-4 shrink-0 accent-primary"
                data-testid="own-carrier-cod-checkbox"
              />
              <span>
                <span className="block font-semibold text-foreground">
                  Permitir pago contraentrega
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Si lo desmarcas, los clientes que elijan envío propio solo verán pagos en línea o
                  transferencia.
                </span>
              </span>
            </label>
          </div>

          <div className="space-y-4">
            {catalogs.map((catalog) => {
              const selectedForCity = zones[catalog.municipalityCode] ?? [];
              const allCodes = catalog.zones.map((zone) => zone.code);
              const percentage =
                allCodes.length > 0
                  ? Math.round((selectedForCity.length / allCodes.length) * 100)
                  : 0;
              return (
                <fieldset
                  key={catalog.municipalityCode}
                  className="space-y-3 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <legend className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <MapPin className="size-4 text-primary" aria-hidden="true" />
                      <span>
                        {catalog.cityName} ·{" "}
                        {catalog.zoneLabel.endsWith("d")
                          ? `${catalog.zoneLabel}es`
                          : `${catalog.zoneLabel}s`}{" "}
                        cubiertas ({selectedForCity.length} / {allCodes.length})
                      </span>
                    </legend>
                    {canManage ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!hydrated || pending}
                          onClick={() => selectAllForCity(catalog.municipalityCode, allCodes)}
                        >
                          <CheckSquare className="mr-1.5 size-3.5" aria-hidden="true" />
                          Seleccionar todas
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={!hydrated || pending || selectedForCity.length === 0}
                          onClick={() => clearCity(catalog.municipalityCode)}
                        >
                          <Square className="mr-1.5 size-3.5" aria-hidden="true" />
                          Limpiar
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  <div
                    aria-hidden="true"
                    className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {catalog.zones.map((zone) => {
                      const checked = selectedForCity.includes(zone.code);
                      return (
                        <label
                          key={zone.code}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors sm:text-sm ${
                            checked
                              ? "border-primary/60 bg-primary/8 font-medium text-foreground"
                              : "border-border/70 bg-background text-muted-foreground hover:border-border hover:text-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canManage || pending}
                            onChange={() => toggleZone(catalog.municipalityCode, zone.code)}
                            className="size-4 shrink-0 accent-primary"
                            data-testid={`own-zone-${catalog.municipalityCode}-${zone.code}`}
                          />
                          <span className="truncate">{zone.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </div>

          {fieldsDirty ? (
            <p
              role="status"
              className="rounded-lg border border-warning/45 bg-warning/10 px-3.5 py-2.5 text-xs font-medium text-foreground"
            >
              Tienes cambios sin guardar en el envío propio ({draftZonesCount}{" "}
              {draftZonesCount === 1 ? "localidad" : "localidades"} marcadas).
            </p>
          ) : null}

          {canManage ? (
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/70 pt-4">
              <Button
                type="submit"
                disabled={!hydrated || pending}
                aria-busy={savePending}
                data-testid="own-carrier-save-button"
              >
                <Save className="mr-1.5 size-4" aria-hidden="true" />
                {savePending ? "Guardando…" : "Guardar configuración de envío propio"}
              </Button>
            </div>
          ) : null}
        </form>
      </div>
    </AdminCard>
  );
}
