"use client";

import { formatCopCents } from "@mundonettech/core";
import { CheckCircle2, MapPin, Store, Truck } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";

import { DaneCombobox } from "@/components/forms/dane-combobox";
import { estimateShippingForMunicipality, getGlobalFreeShippingHint } from "@/lib/pdp-cro-helpers";
import type { PublicDaneMunicipalityOption, PublicShippingEstimateConfig } from "@/lib/storefront";

let cachedMunicipalities: readonly PublicDaneMunicipalityOption[] | null = null;
let inflightMunicipalities: Promise<readonly PublicDaneMunicipalityOption[]> | null = null;

function loadDaneMunicipalities(): Promise<readonly PublicDaneMunicipalityOption[]> {
  if (cachedMunicipalities) return Promise.resolve(cachedMunicipalities);
  if (inflightMunicipalities) return inflightMunicipalities;
  inflightMunicipalities = fetch("/api/catalog/dane-municipalities", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  })
    .then(async (response) => {
      if (!response.ok) return [];
      const payload = (await response.json().catch(() => null)) as {
        municipalities?: unknown;
      } | null;
      if (!Array.isArray(payload?.municipalities)) return [];
      const parsed = payload.municipalities.filter(
        (entry): entry is PublicDaneMunicipalityOption =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as Record<string, unknown>).code === "string" &&
          typeof (entry as Record<string, unknown>).name === "string" &&
          typeof (entry as Record<string, unknown>).departmentCode === "string" &&
          typeof (entry as Record<string, unknown>).departmentName === "string",
      );
      if (parsed.length > 0) cachedMunicipalities = parsed;
      return parsed;
    })
    .catch(() => [])
    .finally(() => {
      inflightMunicipalities = null;
    });
  return inflightMunicipalities;
}

export function ProductShippingEstimator({
  config,
  itemPriceCents,
  initialMunicipalities,
}: {
  readonly config: PublicShippingEstimateConfig;
  readonly itemPriceCents: string;
  readonly initialMunicipalities?: readonly PublicDaneMunicipalityOption[];
}) {
  const inputId = useId();
  const [municipalityCode, setMunicipalityCode] = useState("");
  const [municipalities, setMunicipalities] = useState<readonly PublicDaneMunicipalityOption[]>(
    () => initialMunicipalities ?? cachedMunicipalities ?? [],
  );
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const ensureMunicipalitiesLoaded = useCallback(() => {
    if (municipalities.length > 0 || loadingDirectory) return;
    setLoadingDirectory(true);
    void loadDaneMunicipalities().then((loaded) => {
      if (loaded.length > 0) setMunicipalities(loaded);
      setLoadingDirectory(false);
    });
  }, [loadingDirectory, municipalities.length]);

  const freeShippingHint = useMemo(
    () => getGlobalFreeShippingHint(config, itemPriceCents),
    [config, itemPriceCents],
  );

  const estimate = useMemo(
    () => estimateShippingForMunicipality(config, municipalityCode, itemPriceCents),
    [config, municipalityCode, itemPriceCents],
  );

  return (
    <section
      data-testid="pdp-shipping-estimator"
      aria-labelledby={`${inputId}-heading`}
      onFocusCapture={ensureMunicipalitiesLoaded}
      onPointerEnter={ensureMunicipalitiesLoaded}
      className="mnt-store-surface space-y-3.5 rounded-[22px] border border-border/80 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-8 items-center justify-center rounded-xl bg-studio-frame text-brand-cyan">
            <Truck className="size-4 shrink-0" aria-hidden="true" />
          </span>
          <div>
            <h2 id={`${inputId}-heading`} className="text-sm font-bold text-foreground">
              Calcula envío y entrega
            </h2>
            <p className="text-xs text-muted-foreground">{config.daneCoverageText}</p>
          </div>
        </div>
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
      </div>

      <DaneCombobox
        id={inputId}
        name="pdpEstimateMunicipality"
        label="Municipio de destino (DANE)"
        options={municipalities}
        valueMode="code"
        optional
        defaultValue={municipalityCode}
        onValueChange={(next) => setMunicipalityCode(next)}
        placeholder={
          loadingDirectory
            ? "Cargando municipios DANE…"
            : "Busca tu ciudad o municipio (ej. Bogotá, Medellín, Cali)…"
        }
        emptyMessage={
          loadingDirectory
            ? "Cargando directorio oficial DANE…"
            : "No encontramos municipios con esa búsqueda."
        }
        description="Consulta el valor estimado y la promesa de entrega antes de ir al carrito."
      />

      <div aria-live="polite" aria-atomic="true">
        {estimate ? (
          <div
            data-testid="pdp-shipping-estimate-result"
            className="space-y-2 rounded-2xl border border-border/70 bg-studio-canvas p-3.5 text-xs leading-5"
          >
            {estimate.kind === "local" ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span>Entrega propia local</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-foreground tabular-nums">
                    {estimate.qualifiesFreeShipping
                      ? "Envío gratis"
                      : estimate.feeCents === estimate.maxFeeCents
                        ? formatCopCents(estimate.feeCents)
                        : `Desde ${formatCopCents(estimate.feeCents)}`}
                  </span>
                </div>
                <p className="text-muted-foreground">{estimate.promiseLabel}.</p>
                {estimate.freeShippingThresholdCents ? (
                  <p className="font-medium text-success">
                    {estimate.qualifiesFreeShipping
                      ? `Este producto supera el mínimo de ${formatCopCents(estimate.freeShippingThresholdCents)} para envío local gratis.`
                      : `Envío local gratis desde ${formatCopCents(estimate.freeShippingThresholdCents)}${
                          estimate.remainingForFreeShippingCents
                            ? ` (te faltan ${formatCopCents(estimate.remainingForFreeShippingCents)} con 1 unidad)`
                            : ""
                        }.`}
                  </p>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  La cobertura exacta por dirección se confirma al ingresar tu ubicación en el
                  checkout.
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
    </section>
  );
}
