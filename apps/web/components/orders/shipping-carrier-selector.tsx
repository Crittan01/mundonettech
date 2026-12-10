"use client";

import { formatBogotaCutoffHour, formatCopCents } from "@mundonettech/core";
import { AlertCircle, Check, Clock, RefreshCw, Sparkles, Truck } from "lucide-react";

import { Button } from "../ui/button";
import type { SerializedShippingOffer } from "../../lib/shipping-offers";

export function ShippingCarrierSelector({
  offers,
  selectedQuoteId,
  onSelect,
  loading,
  error,
  estimated,
  stale,
  storeCodEnabled,
  onRefresh,
  disabled,
}: {
  readonly offers: readonly SerializedShippingOffer[];
  readonly selectedQuoteId: string;
  readonly onSelect: (quoteId: string) => void;
  readonly loading: boolean;
  readonly error: string | null;
  readonly estimated: boolean;
  readonly stale: boolean;
  readonly storeCodEnabled: boolean;
  readonly onRefresh: () => void;
  readonly disabled: boolean;
}) {
  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="shipping-quotes-loading"
        className="space-y-3 rounded-xl border border-border bg-secondary/30 p-4"
      >
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Truck className="size-4 animate-pulse text-primary" aria-hidden="true" />
          <span>Calculando tarifas de envío según origen, destino, peso y medidas…</span>
        </div>
        <div className="space-y-2.5" aria-hidden="true">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card p-4"
            >
              <div className="flex flex-1 items-center gap-3">
                <div className="size-9 shrink-0 animate-pulse rounded-full bg-secondary" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-36 animate-pulse rounded bg-secondary" />
                  <div className="h-3 w-52 animate-pulse rounded bg-secondary/70" />
                </div>
              </div>
              <div className="h-4 w-20 shrink-0 animate-pulse rounded bg-secondary" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        data-testid="shipping-quotes-error"
        className="space-y-3 rounded-xl border border-warning bg-warning/10 p-4 text-sm"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold text-foreground">No pudimos cotizar las transportadoras</p>
            <p className="text-muted-foreground">{error}</p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={disabled}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Reintentar cotización
        </Button>
      </div>
    );
  }

  if (offers.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3" data-testid="shipping-carrier-selector">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">Elige la transportadora</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRefresh}
          disabled={disabled}
          className="h-8 px-2.5 text-xs"
        >
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Actualizar tarifas
        </Button>
      </div>

      {estimated ? (
        <p
          role="status"
          className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground"
        >
          Tarifas estimadas temporalmente por alta demanda de las transportadoras. El valor mostrado
          queda respetado en este pedido.
        </p>
      ) : null}

      {stale ? (
        <p
          role="alert"
          className="rounded-lg border border-warning bg-warning/15 px-3 py-2 text-xs font-medium text-foreground"
        >
          El destino cambió. Actualiza las tarifas antes de continuar.
        </p>
      ) : null}

      <div role="radiogroup" aria-label="Opciones de transportadora" className="space-y-2.5">
        {offers.map((offer) => {
          const isSelected = offer.quoteId === selectedQuoteId;
          const isFree = BigInt(offer.shippingCents) === 0n;
          const priceDisplay = isFree ? (
            <span className="font-bold text-success">Gratis</span>
          ) : (
            formatCopCents(offer.shippingCents)
          );
          const transitCopy = offer.isOwnCarrier
            ? offer.deliveryDays === 0
              ? `Entrega hoy (pidiendo antes de las ${formatBogotaCutoffHour(offer.cutoffHour ?? 14)})`
              : `Entrega el siguiente día hábil (corte ${formatBogotaCutoffHour(offer.cutoffHour ?? 14)})`
            : offer.deliveryDays === 0
              ? "Estimado de la transportadora: mismo día tras despacho"
              : offer.deliveryDays === 1
                ? "Estimado de la transportadora: 1 día hábil tras el despacho"
                : `Estimado de la transportadora: ${offer.deliveryDays} días hábiles tras el despacho`;

          return (
            <div key={offer.quoteId}>
              <label
                data-testid={`shipping-offer-${offer.carrierCode}`}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary sm:items-center ${
                  isSelected
                    ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                    : "border-border bg-card hover:border-primary/40 hover:bg-secondary/30"
                }`}
              >
                <input
                  type="radio"
                  name="selectedShippingQuoteId"
                  value={offer.quoteId}
                  checked={isSelected}
                  onChange={() => onSelect(offer.quoteId)}
                  disabled={disabled}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {isSelected ? <Check className="size-4" /> : <Truck className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="truncate text-sm font-semibold text-foreground"
                      title={offer.carrierName}
                    >
                      {offer.carrierName}
                    </span>
                    {offer.isOwnCarrier ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary">
                        <Sparkles className="size-3" aria-hidden="true" />
                        Envío propio
                      </span>
                    ) : null}
                    {offer.codEligible && storeCodEnabled ? (
                      <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                        Admite contraentrega
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{transitCopy}</span>
                  </p>
                  {offer.note ? (
                    <p className="mt-1 text-xs text-muted-foreground">{offer.note}</p>
                  ) : null}
                  <div className="mt-1.5 text-right text-base font-bold text-foreground tabular-nums sm:hidden">
                    {priceDisplay}
                  </div>
                </div>
                <div className="hidden shrink-0 text-right text-base font-bold text-foreground tabular-nums sm:block">
                  {priceDisplay}
                </div>
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}
