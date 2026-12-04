"use client";

import { formatCopCents } from "@mundonettech/core";
import { CheckCircle2, MapPin, Store, Truck } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { DaneCombobox } from "@/components/forms";
import { estimateShippingForMunicipality, getGlobalFreeShippingHint } from "@/lib/pdp-cro-helpers";
import type { PublicShippingEstimateConfig } from "@/lib/storefront";

export function ProductShippingEstimator({
  config,
  itemPriceCents,
}: {
  readonly config: PublicShippingEstimateConfig;
  readonly itemPriceCents: string;
}) {
  const inputId = useId();
  const [municipalityCode, setMunicipalityCode] = useState("");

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
        options={config.municipalities}
        valueMode="code"
        optional
        defaultValue={municipalityCode}
        onValueChange={(next) => setMunicipalityCode(next)}
        placeholder="Busca tu ciudad o municipio (ej. Bogotá, Medellín, Cali)…"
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
