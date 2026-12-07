"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";

export interface TrendSeries {
  readonly key: string;
  readonly label: string;
  readonly tone: "cyan" | "success" | "primary" | "warning" | "destructive";
  readonly values: readonly number[];
  readonly formattedValues: readonly string[];
}

const strokeVarByTone: Record<TrendSeries["tone"], string> = {
  cyan: "var(--primary)",
  success: "var(--success)",
  primary: "var(--primary)",
  warning: "var(--warning)",
  destructive: "var(--destructive)",
};

const dotClassByTone: Record<TrendSeries["tone"], string> = {
  cyan: "bg-primary",
  success: "bg-success",
  primary: "bg-primary",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

const compactDecimalFormatter = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const compactIntFormatter = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 0,
});

function formatCompactAxis(value: number, currencyCop: boolean): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const prefix = currencyCop ? "$ " : "";
  if (abs >= 1_000_000_000) {
    return `${prefix}${compactDecimalFormatter.format(safe / 1_000_000_000)} mil M`;
  }
  if (abs >= 1_000_000) {
    return `${prefix}${compactDecimalFormatter.format(safe / 1_000_000)} M`;
  }
  if (abs >= 1_000) {
    return `${prefix}${compactDecimalFormatter.format(safe / 1_000)} mil`;
  }
  return `${prefix}${compactIntFormatter.format(Math.round(safe))}`;
}

function buildSmoothCurve(coords: readonly { readonly x: number; readonly y: number }[]): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)}`;
  let d = `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1]!;
    const curr = coords[i]!;
    const midX = (prev.x + curr.x) / 2;
    d += ` C${midX.toFixed(1)},${prev.y.toFixed(1)} ${midX.toFixed(1)},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
  }
  return d;
}

export function AreaTrendChart({
  title,
  subtitle,
  labels,
  series,
  currencyCop = false,
  emptyLabel = "Todavía no hay suficientes datos para graficar la serie temporal.",
  className = "",
}: Readonly<{
  title: string;
  subtitle: string;
  labels: readonly string[];
  series: readonly TrendSeries[];
  currencyCop?: boolean;
  emptyLabel?: string;
  className?: string;
}>) {
  const baseId = useId();
  const [hiddenKeys, setHiddenKeys] = useState<readonly string[]>([]);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const seriesKeys = useMemo(() => new Set(series.map((item) => item.key)), [series]);
  const activeHiddenKeys = useMemo(
    () => hiddenKeys.filter((key) => seriesKeys.has(key)),
    [hiddenKeys, seriesKeys],
  );
  const visibleSeries = useMemo(
    () => series.filter((item) => !activeHiddenKeys.includes(item.key)),
    [activeHiddenKeys, series],
  );

  const hasPoints =
    labels.length > 0 &&
    series.some((item) => item.values.some((v) => Number.isFinite(v) && v !== 0));
  const width = 760;
  const height = 252;
  const padLeft = currencyCop ? 74 : 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const activeSeries = visibleSeries.length > 0 ? visibleSeries : series;
  const rawMax = Math.max(
    1,
    ...activeSeries.flatMap((item) => item.values.map((v) => (Number.isFinite(v) ? v : 0))),
  );
  const yMax = rawMax * 1.1;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: yMax * ratio,
    y: padTop + plotH * (1 - ratio),
  }));

  const count = labels.length;
  const xFor = (index: number) =>
    count <= 1 ? padLeft + plotW / 2 : padLeft + (index / (count - 1)) * plotW;
  const yFor = (value: number) => padTop + plotH - (Math.max(0, value) / yMax) * plotH;

  const labelStep = count <= 7 ? 1 : Math.ceil(count / 6);
  const inspectedIndex = hoverIndex !== null && hoverIndex < count ? hoverIndex : count - 1;

  function toggleSeries(key: string) {
    setHiddenKeys((prev) => {
      const current = prev.filter((item) => seriesKeys.has(item));
      if (current.includes(key)) return current.filter((item) => item !== key);
      if (current.length >= series.length - 1) return current;
      return [...current, key];
    });
  }

  function handleRegionKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!hasPoints || count <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setHoverIndex((current) => {
        const base = current ?? count - 1;
        return Math.max(0, base - 1);
      });
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setHoverIndex((current) => {
        const base = current ?? count - 1;
        return Math.min(count - 1, base + 1);
      });
    } else if (event.key === "Home") {
      event.preventDefault();
      setHoverIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setHoverIndex(count - 1);
    }
  }

  return (
    <section
      aria-label={title}
      className={`mnt-admin-surface flex min-w-0 flex-col rounded-[22px] border border-border/75 bg-card p-5 sm:p-6 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-4">
        <div>
          <h2 className="text-base font-bold tracking-tight text-foreground sm:text-lg">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {series.map((item) => {
            const hidden = activeHiddenKeys.includes(item.key);
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={!hidden}
                onClick={() => toggleSeries(item.key)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold outline-hidden transition-[border-color,background-color,color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] ${
                  hidden
                    ? "border-dashed border-border bg-card text-muted-foreground line-through hover:border-primary/50"
                    : "border-border/90 bg-secondary/75 text-foreground hover:border-primary/60 hover:bg-accent/60"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-full ${dotClassByTone[item.tone]}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {!hasPoints ? (
        <div className="mt-6 flex min-h-48 items-center justify-center rounded-2xl border border-dashed border-border bg-secondary/35 p-6 text-center text-sm text-muted-foreground">
          {emptyLabel}
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {/* Precision Live Readout Header */}
          <div
            aria-live="polite"
            aria-atomic="true"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/75 bg-secondary/50 px-4 py-2.5 text-xs"
          >
            <span className="font-mono font-semibold text-foreground">
              {labels[inspectedIndex]}
            </span>
            <div className="flex flex-wrap items-center gap-4">
              {activeSeries.map((item) => (
                <span key={item.key} className="inline-flex items-center gap-1.5 tabular-nums">
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${dotClassByTone[item.tone]}`}
                  />
                  <span className="text-muted-foreground">{item.label}:</span>
                  <strong className="font-mono font-semibold text-foreground">
                    {item.formattedValues[inspectedIndex]}
                  </strong>
                </span>
              ))}
            </div>
          </div>

          <div
            role="region"
            aria-label={`Gráfica de ${title}. Usa las flechas izquierda y derecha para recorrer las fechas.`}
            tabIndex={0}
            onKeyDown={handleRegionKeyDown}
            className="w-full overflow-x-auto rounded-2xl outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${title}. ${subtitle}`}
              className="h-60 w-full min-w-[540px] overflow-visible select-none"
              onMouseLeave={() => setHoverIndex(null)}
            >
              <defs>
                {activeSeries.map((item) => {
                  const color = strokeVarByTone[item.tone];
                  return (
                    <linearGradient
                      key={item.key}
                      id={`${baseId}-${item.key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={color} stopOpacity="0.2" />
                      <stop offset="100%" stopColor={color} stopOpacity="0" />
                    </linearGradient>
                  );
                })}
              </defs>

              {/* Hairline Horizontal Grid */}
              {yTicks.map((tick) => (
                <g key={tick.ratio}>
                  <line
                    x1={padLeft}
                    y1={tick.y}
                    x2={width - padRight}
                    y2={tick.y}
                    stroke="var(--border)"
                    strokeWidth="1"
                    strokeDasharray={tick.ratio === 0 ? undefined : "3 4"}
                  />
                  <text
                    x={padLeft - 10}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    fill="var(--muted-foreground)"
                    fontSize="10.5"
                    className="font-mono tabular-nums"
                  >
                    {formatCompactAxis(tick.value, currencyCop)}
                  </text>
                </g>
              ))}

              {/* Smooth Area Fills + GPU Stroke-Draw Curves */}
              {activeSeries.map((item) => {
                const color = strokeVarByTone[item.tone];
                const coords = item.values.map((val, idx) => ({
                  x: xFor(idx),
                  y: yFor(Number.isFinite(val) ? val : 0),
                }));
                if (coords.length === 0) return null;
                const lineD = buildSmoothCurve(coords);
                const first = coords[0]!;
                const last = coords[coords.length - 1]!;
                const baselineY = padTop + plotH;
                const areaD = `${lineD} L${last.x.toFixed(1)},${baselineY} L${first.x.toFixed(1)},${baselineY} Z`;
                const pathLen = Math.ceil(
                  coords.reduce((sum, pt, idx) => {
                    if (idx === 0) return 0;
                    const prev = coords[idx - 1]!;
                    return sum + Math.hypot(pt.x - prev.x, pt.y - prev.y);
                  }, 0) * 1.2,
                );
                const strokeStyle = {
                  "--mnt-stroke-len": String(Math.max(120, pathLen)),
                } as CSSProperties;

                return (
                  <g key={item.key}>
                    <path d={areaD} fill={`url(#${baseId}-${item.key})`} />
                    <path
                      d={lineD}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mnt-stroke-draw"
                      style={strokeStyle}
                    />
                  </g>
                );
              })}

              {/* Vertical Crosshair + Precision Dots */}
              {inspectedIndex >= 0 ? (
                <g>
                  <line
                    x1={xFor(inspectedIndex)}
                    y1={padTop}
                    x2={xFor(inspectedIndex)}
                    y2={padTop + plotH}
                    stroke="var(--muted-foreground)"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  {activeSeries.map((item) => {
                    const color = strokeVarByTone[item.tone];
                    const rawVal = item.values[inspectedIndex] ?? 0;
                    const value = Number.isFinite(rawVal) ? rawVal : 0;
                    return (
                      <g key={`dot-${item.key}`}>
                        <circle
                          cx={xFor(inspectedIndex)}
                          cy={yFor(value)}
                          r="7"
                          fill={color}
                          fillOpacity="0.16"
                        />
                        <circle
                          cx={xFor(inspectedIndex)}
                          cy={yFor(value)}
                          r="3.75"
                          fill="var(--card)"
                          stroke={color}
                          strokeWidth="2"
                        />
                      </g>
                    );
                  })}
                </g>
              ) : null}

              {/* X-Axis Labels */}
              {labels.map((label, idx) =>
                idx % labelStep === 0 || idx === count - 1 ? (
                  <text
                    key={`${label}-${idx}`}
                    x={xFor(idx)}
                    y={height - 8}
                    textAnchor={idx === 0 ? "start" : idx === count - 1 ? "end" : "middle"}
                    fill="var(--muted-foreground)"
                    fontSize="10.5"
                    className="font-mono"
                  >
                    {label}
                  </text>
                ) : null,
              )}

              {/* Invisible Pointer Columns */}
              {labels.map((_, idx) => {
                const colW = count <= 1 ? plotW : plotW / count;
                const rawStart = count <= 1 ? padLeft : xFor(idx) - colW / 2;
                const clampedX = Math.max(padLeft, rawStart);
                const clampedEnd = Math.min(padLeft + plotW, rawStart + colW);
                return (
                  <rect
                    key={`hit-${idx}`}
                    x={clampedX}
                    y={padTop}
                    width={Math.max(0, clampedEnd - clampedX)}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIndex(idx)}
                    onClick={() => setHoverIndex(idx)}
                  />
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}
