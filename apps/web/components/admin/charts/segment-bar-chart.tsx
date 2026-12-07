"use client";

import { useState } from "react";

export interface SegmentDistributionRow {
  readonly key: string;
  readonly label: string;
  readonly customers: number;
  readonly ltvCents: string;
  readonly formattedLtv: string;
}

const numberFormatter = new Intl.NumberFormat("es-CO");
const percentFormatter = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function parseSignedBigInt(value: string): bigint {
  return /^-?(?:0|[1-9][0-9]*)$/.test(value) ? BigInt(value) : 0n;
}

function ratioToPercentRounded(numerator: bigint, denominator: bigint): number {
  if (numerator <= 0n || denominator <= 0n) return 0;
  return Number((numerator * 100n + denominator / 2n) / denominator);
}

function ratioToTenthsPercent(numerator: bigint, denominator: bigint): number {
  if (numerator <= 0n || denominator <= 0n) return 0;
  return Number((numerator * 1000n + denominator / 2n) / denominator) / 10;
}

export function SegmentBarChart({
  rows,
}: Readonly<{
  rows: readonly SegmentDistributionRow[];
}>) {
  const [metric, setMetric] = useState<"customers" | "ltv">("ltv");

  const normalizedRows = rows.map((row) => {
    const parsedLtv = parseSignedBigInt(row.ltvCents);
    return {
      ...row,
      positiveLtv: parsedLtv > 0n ? parsedLtv : 0n,
      safeCustomers:
        Number.isFinite(row.customers) && row.customers > 0 ? Math.trunc(row.customers) : 0,
    };
  });

  const totalCustomers = normalizedRows.reduce((acc, row) => acc + BigInt(row.safeCustomers), 0n);
  const maxCustomers = normalizedRows.reduce(
    (max, row) => (BigInt(row.safeCustomers) > max ? BigInt(row.safeCustomers) : max),
    0n,
  );
  const totalLtv = normalizedRows.reduce((acc, row) => acc + row.positiveLtv, 0n);
  const maxLtv = normalizedRows.reduce(
    (max, row) => (row.positiveLtv > max ? row.positiveLtv : max),
    0n,
  );

  return (
    <section
      aria-label="Distribución visual por segmento RFM"
      className="mnt-admin-surface rounded-[22px] border border-border/75 bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold tracking-tight text-foreground">
            Comparativa por segmento RFM
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Alterna entre volumen de clientes y valor de vida neto (LTV) en COP.
          </p>
        </div>
        <div
          role="group"
          aria-label="Métrica de distribución RFM"
          className="inline-flex rounded-full border border-border/80 bg-secondary p-1"
        >
          <button
            type="button"
            aria-pressed={metric === "ltv"}
            onClick={() => setMetric("ltv")}
            className={`min-h-9 rounded-full px-3.5 text-xs font-semibold outline-hidden transition-[background-color,color,box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] ${
              metric === "ltv"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            LTV neto (COP)
          </button>
          <button
            type="button"
            aria-pressed={metric === "customers"}
            onClick={() => setMetric("customers")}
            className={`min-h-9 rounded-full px-3.5 text-xs font-semibold outline-hidden transition-[background-color,color,box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] ${
              metric === "customers"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Clientes
          </button>
        </div>
      </div>

      {normalizedRows.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
          Todavía no hay datos de distribución RFM disponibles.
        </p>
      ) : (
        <div key={metric} className="mt-5 space-y-3.5">
          {normalizedRows.map((row, index) => {
            const customerBigInt = BigInt(row.safeCustomers);
            const rawWidthPct =
              metric === "customers"
                ? ratioToPercentRounded(customerBigInt, maxCustomers)
                : ratioToPercentRounded(row.positiveLtv, maxLtv);
            const hasPositiveValue =
              metric === "customers" ? customerBigInt > 0n : row.positiveLtv > 0n;
            const widthPct = hasPositiveValue ? Math.max(3, Math.min(100, rawWidthPct)) : 0;
            const shareValue =
              metric === "customers"
                ? ratioToTenthsPercent(customerBigInt, totalCustomers)
                : ratioToTenthsPercent(row.positiveLtv, totalLtv);
            const shareLabel =
              metric === "customers"
                ? `${percentFormatter.format(shareValue)} % base`
                : `${percentFormatter.format(shareValue)} % del LTV`;
            const customerCountLabel =
              row.safeCustomers === 1
                ? "1 cliente"
                : `${numberFormatter.format(row.safeCustomers)} clientes`;

            return (
              <div key={row.key} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">{row.label}</span>
                  <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                    <span className="font-semibold text-foreground">
                      {metric === "customers" ? customerCountLabel : row.formattedLtv}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{shareLabel}</span>
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className={`mnt-bar-grow h-full rounded-full ${
                      metric === "ltv" ? "bg-success" : "bg-primary"
                    }`}
                    style={{
                      width: `${widthPct}%`,
                      animationDelay: `${index * 55}ms`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
