"use client";

import { formatCopCents } from "@mundonettech/core";
import { CheckCircle2, MapPin, Store, Truck } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";

import { DaneCombobox } from "@/components/forms/dane-combobox";
import { estimateShippingForMunicipality, getGlobalFreeShippingHint } from "@/lib/pdp-cro-helpers";
import type { PublicDaneMunicipalityOption, PublicShippingEstimateConfig } from "@/lib/storefront";

let cachedMunicipalities: readonly PublicDaneMunicipalityOption[] | null = null;
let inflightMunicipalities: Promise<readonly PublicDaneMunicipalityOption[] | null> | null = null;

function loadCityDirectory(): Promise<readonly PublicDaneMunicipalityOption[] | null> {
  if (cachedMunicipalities) return Promise.resolve(cachedMunicipalities);
  if (inflightMunicipalities) return inflightMunicipalities;
  inflightMunicipalities = fetch("/api/catalog/dane-municipalities", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const payload = (await response.json().catch(() => null)) as {
        municipalities?: unknown;
      } | null;
      if (!Array.isArray(payload?.municipalities)) return null;
      const parsed = payload.municipalities.filter(
        (entry): entry is PublicDaneMunicipalityOption =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as Record<string, unknown>).code === "string" &&
          typeof (entry as Record<string, unknown>).name === "string" &&
          typeof (entry as Record<string, unknown>).departmentCode === "string" &&
          typeof (entry as Record<string, unknown>).departmentName === "string",
      );
      if (parsed.length === 0) return null;
      cachedMunicipalities = parsed;
      return parsed;
    })
    .catch(() => null)
    .finally(() => {
      inflightMunicipalities = null;
    });
  return inflightMunicipalities;
}

export function ProductShippingEstimator({
  config,
  itemPriceCents,
  initialMunicipalities,
  initialLoadFailed = false,
  embedded = false,
}: {
  readonly config: PublicShippingEstimateConfig;
  readonly itemPriceCents: string;
  readonly initialMunicipalities?: readonly PublicDaneMunicipalityOption[];
  readonly initialLoadFailed?: boolean;
  readonly embedded?: boolean;
}) {
  const inputId = useId();
  const [municipalityCode, setMunicipalityCode] = useState("");
  const [municipalities, setMunicipalities] = useState<readonly PublicDaneMunicipalityOption[]>(
    () => initialMunicipalities ?? cachedMunicipalities ?? [],
  );
  const [loadStatus, setLoadStatus] = useState<"idle" | "loading" | "ready" | "error">(() => {
    if (initialLoadFailed) return "error";
    const initial = initialMunicipalities ?? cachedMunicipalities ?? [];
    return initial.length > 0 ? "ready" : "idle";
  });

  const reloadMunicipalities = useCallback(() => {
    setLoadStatus("loading");
    void loadCityDirectory().then((loaded) => {
      if (loaded && loaded.length > 0) {
        setMunicipalities(loaded);
        setLoadStatus("ready");
      } else {
        setLoadStatus("error");
      }
    });
  }, []);

  const ensureMunicipalitiesLoaded = useCallback(() => {
    if (municipalities.length > 0 || loadStatus !== "idle") return;
    reloadMunicipalities();
  }, [loadStatus, municipalities.length, reloadMunicipalities]);

  const freeShippingHint = useMemo(
    () => getGlobalFreeShippingHint(config, itemPriceCents),
    [config, itemPriceCents],
  );

  const estimate = useMemo(
    () => estimateShippingForMunicipality(config, municipalityCode, itemPriceCents),
    [config, municipalityCode, itemPriceCents],
  );

  const loadingDirectory = loadStatus === "loading";
  const directoryError =
    loadStatus === "error" ? "No pudimos cargar las ciudades. Intenta nuevamente." : null;

  return (
    <div
      data-testid="pdp-shipping-estimator"
      onFocusCapture={ensureMunicipalitiesLoaded}
      onPointerEnter={ensureMunicipalitiesLoaded}
      className={
        embedded
          ? "space-y-3"
          : "mnt-store-surface space-y-3.5 rounded-[22px] border border-border/80 p-4 sm:p-5"
      }
    >
      {freeShippingHint ? (
        <span
          data-testid="pdp-free-shipping-badge"
          className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-card px-2.5 py-1 text-[11px] font-semibold text-success"
        >
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {freeShippingHint.qualifiesWithSingleUnit
              ? "Aplica a envío local gratis"
              : `Envío local gratis desde ${formatCopCents(freeShippingHint.minimumThresholdCents)}`}
          </span>
        </span>
      ) : null}

      <DaneCombobox
        id={inputId}
        name="pdpEstimateMunicipality"
        label="¿A qué ciudad te lo enviamos?"
        listboxLabel="Ciudades y municipios de Colombia"
        options={municipalities}
        valueMode="code"
        optional
        defaultValue={municipalityCode}
        onValueChange={(next) => setMunicipalityCode(next)}
        placeholder={
          loadingDirectory
            ? "Cargando ciudades…"
            : "Escribe tu ciudad o municipio (ej. Bogotá, Medellín, Cali)…"
        }
        emptyMessage={
          loadingDirectory
            ? "Cargando listado de ciudades…"
            : "No encontramos ciudades con esa búsqueda."
        }
        catalogUnavailableMessage={directoryError}
        noMatchesHint="Revisa la escritura e intenta con el nombre de tu ciudad o municipio."
      />
      {loadStatus === "error" ? (
        <button
          type="button"
          onClick={reloadMunicipalities}
          className="inline-flex min-h-11 items-center rounded-full border border-input bg-background px-4 text-xs font-semibold text-foreground transition-colors sm:min-h-9 hover-fine:bg-accent"
        >
          Reintentar carga de ciudades
        </button>
      ) : null}

      <div aria-live="polite" aria-atomic="true">
        {estimate ? (
          <div
            data-testid="pdp-shipping-estimate-result"
            className="space-y-2 rounded-xl border border-border/70 bg-studio-canvas p-3.5 text-xs leading-5"
          >
            {estimate.kind === "local" ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span>Entrega propia local</span>
                  </span>
                  <span className="font-mono text-sm font-bold whitespace-nowrap text-foreground tabular-nums">
                    {estimate.allZonesQualifyFreeShipping
                      ? "Envío gratis"
                      : estimate.qualifiesFreeShipping
                        ? "Gratis en zonas elegibles"
                        : estimate.feeCents === estimate.maxFeeCents
                          ? formatCopCents(estimate.feeCents)
                          : `Desde ${formatCopCents(estimate.feeCents)}`}
                  </span>
                </div>
                <p className="text-muted-foreground">{estimate.promiseLabel}.</p>
                {estimate.freeShippingThresholdCents ? (
                  <p className="font-medium text-success">
                    {estimate.allZonesQualifyFreeShipping
                      ? `Este producto supera el mínimo de ${formatCopCents(estimate.freeShippingThresholdCents)} para envío local gratis.`
                      : estimate.qualifiesFreeShipping
                        ? `Califica para envío gratis en zonas elegibles (desde ${formatCopCents(estimate.freeShippingThresholdCents)}; otras zonas hasta ${formatCopCents(estimate.maxFeeCents)}).`
                        : `Envío local gratis desde ${formatCopCents(estimate.freeShippingThresholdCents)}${
                            estimate.remainingForFreeShippingCents
                              ? ` (te faltan ${formatCopCents(estimate.remainingForFreeShippingCents)} con 1 unidad)`
                              : ""
                          }.`}
                  </p>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  La cobertura exacta por dirección se confirma al ingresar tu ubicación al
                  finalizar tu compra.
                </p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <Truck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span>Envío nacional estándar</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                    {estimate.isFreeStandard
                      ? "Sin costo adicional"
                      : formatCopCents(estimate.feeCents)}
                  </span>
                </div>
                <p className="text-muted-foreground">{estimate.promiseLabel}</p>
              </>
            )}

            {estimate.clickAndCollectEnabled ? (
              <p className="inline-flex items-center gap-1.5 border-t border-border/70 pt-2 text-muted-foreground">
                <Store className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>También disponible para recogida en punto sin costo de envío.</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
