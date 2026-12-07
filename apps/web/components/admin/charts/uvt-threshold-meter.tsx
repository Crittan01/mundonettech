import { useId, type CSSProperties } from "react";

const percentFormatter = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const ARC_RADIUS = 86;
const CENTER_X = 110;
const CENTER_Y = 108;
const ARC_LENGTH = Math.PI * ARC_RADIUS;

function polarPoint(ratio: number, radiusOffset = 0): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, ratio));
  const angle = Math.PI * (1 - clamped);
  const r = ARC_RADIUS + radiusOffset;
  return {
    x: CENTER_X + r * Math.cos(angle),
    y: CENTER_Y - r * Math.sin(angle),
  };
}

export function UvtThresholdMeter({
  progressBps,
  status,
  thresholdUvt,
  accumulatedUvt,
  remainingFormatted,
  compact = false,
}: Readonly<{
  progressBps: number;
  status: string;
  thresholdUvt: number;
  accumulatedUvt?: number | undefined;
  remainingFormatted?: string | undefined;
  compact?: boolean | undefined;
}>) {
  const gradId = useId();
  const safeProgressBps = Number.isFinite(progressBps) ? Math.max(0, progressBps) : 0;
  const clampedBps = Math.min(10_000, safeProgressBps);
  const clampedPercent = clampedBps / 100;
  const percent = safeProgressBps / 100;
  const ratio = Math.min(1, safeProgressBps / 10_000);
  const dashOffset = Math.max(0, ARC_LENGTH * (1 - ratio));

  const estimatedUvt =
    accumulatedUvt !== undefined ? accumulatedUvt : Math.round((thresholdUvt * percent) / 100);

  const gradStops =
    status === "THRESHOLD_REACHED"
      ? { start: "var(--warning)", mid: "var(--destructive)", end: "var(--destructive)" }
      : status === "APPROACHING_LIMIT"
        ? { start: "var(--primary)", mid: "var(--warning)", end: "var(--warning)" }
        : { start: "var(--primary)", mid: "var(--primary)", end: "var(--success)" };

  const tick80Inner = polarPoint(0.8, -11);
  const tick80Outer = polarPoint(0.8, 11);
  const tick100Inner = polarPoint(1.0, -11);
  const tick100Outer = polarPoint(1.0, 11);

  const gaugeStyle = {
    "--mnt-gauge-len": ARC_LENGTH.toFixed(1),
    "--mnt-gauge-offset": dashOffset.toFixed(1),
  } as CSSProperties;

  return (
    <div className={compact ? "space-y-3" : "mt-4 space-y-4"}>
      <div
        role="progressbar"
        aria-label="Avance hacia el umbral anual"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedPercent * 10) / 10}
        className="relative mx-auto flex w-full max-w-[260px] flex-col items-center"
      >
        <svg viewBox="0 0 220 124" className="w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={gradStops.start} />
              <stop offset="65%" stopColor={gradStops.mid} />
              <stop offset="100%" stopColor={gradStops.end} />
            </linearGradient>
          </defs>

          {/* Background Semicircle Track */}
          <path
            d={`M ${CENTER_X - ARC_RADIUS} ${CENTER_Y} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${CENTER_X + ARC_RADIUS} ${CENTER_Y}`}
            fill="none"
            stroke="var(--secondary)"
            strokeWidth="15"
            strokeLinecap="round"
          />
          <path
            d={`M ${CENTER_X - ARC_RADIUS} ${CENTER_Y} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${CENTER_X + ARC_RADIUS} ${CENTER_Y}`}
            fill="none"
            stroke="var(--border)"
            strokeWidth="15"
            strokeOpacity="0.45"
            strokeLinecap="round"
          />

          {/* Active Radial Progress Arc */}
          {ratio > 0 ? (
            <path
              d={`M ${CENTER_X - ARC_RADIUS} ${CENTER_Y} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${CENTER_X + ARC_RADIUS} ${CENTER_Y}`}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="15"
              strokeLinecap="round"
              className="mnt-gauge-draw"
              style={gaugeStyle}
            />
          ) : null}

          {/* 80% Alert & 100% Cap Precision Ticks */}
          <line
            x1={tick80Inner.x.toFixed(1)}
            y1={tick80Inner.y.toFixed(1)}
            x2={tick80Outer.x.toFixed(1)}
            y2={tick80Outer.y.toFixed(1)}
            stroke="var(--warning)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1={tick100Inner.x.toFixed(1)}
            y1={tick100Inner.y.toFixed(1)}
            x2={tick100Outer.x.toFixed(1)}
            y2={tick100Outer.y.toFixed(1)}
            stroke="var(--destructive)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>

        <div className="-mt-12 text-center">
          <p className="font-mono text-2xl leading-none font-extrabold tracking-tight text-foreground tabular-nums sm:text-[1.7rem]">
            {percentFormatter.format(percent)} %
          </p>
          <p className="mt-1.5 font-mono text-xs font-medium text-muted-foreground tabular-nums">
            {numberFormatter.format(estimatedUvt)} / {numberFormatter.format(thresholdUvt)} UVT
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/65 pt-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
          80 % alerta
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-destructive" />
          100 % tope
        </span>
        {remainingFormatted ? (
          <span className="font-mono font-semibold text-foreground tabular-nums">
            Margen: {remainingFormatted}
          </span>
        ) : (
          <span className="font-mono tabular-nums">
            Tope {numberFormatter.format(thresholdUvt)} UVT
          </span>
        )}
      </div>
    </div>
  );
}
