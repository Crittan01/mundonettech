const numberFormatter = new Intl.NumberFormat("es-CO");
const shareFormatter = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export interface FunnelStepMetric {
  readonly label: string;
  readonly count: number;
  readonly formattedCount?: string;
  readonly conversionLabel?: string;
}

export function ConversionFunnelChart({
  steps,
}: Readonly<{
  steps: readonly FunnelStepMetric[];
}>) {
  const safeCounts = steps.map((step) =>
    Number.isFinite(step.count) ? Math.max(0, step.count) : 0,
  );
  const max = Math.max(1, ...safeCounts);

  return (
    <ol className="space-y-3">
      {steps.map((step, index) => {
        const count = safeCounts[index] ?? 0;
        const widthPct = Math.max(count > 0 ? 4 : 0, Math.round((count / max) * 100));
        const sharePct = shareFormatter.format(max > 0 ? (count / max) * 100 : 0);
        const isLast = index === steps.length - 1;

        return (
          <li
            key={step.label}
            className="space-y-2 rounded-xl border border-border/75 bg-secondary/35 p-3.5 transition-colors duration-150 hover-fine:border-primary/35 hover-fine:bg-secondary/55"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 items-center justify-center rounded-full border border-border/80 bg-card font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="font-semibold text-foreground">{step.label}</span>
                {step.conversionLabel ? (
                  <span className="rounded-full border border-primary/20 bg-accent px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent-foreground tabular-nums">
                    {step.conversionLabel}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="font-mono text-sm font-bold text-foreground">
                  {step.formattedCount ?? numberFormatter.format(count)}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">{sharePct} %</span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-card ring-1 ring-border/70">
              <div
                className={`mnt-bar-grow h-full rounded-full ${
                  isLast ? "bg-success" : "bg-primary"
                }`}
                style={{
                  width: `${widthPct}%`,
                  animationDelay: `${index * 65}ms`,
                }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
