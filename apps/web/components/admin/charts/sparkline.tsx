import { useId, type CSSProperties } from "react";

type SparklineTone = "cyan" | "success" | "primary";

const strokeVarByTone: Record<SparklineTone, string> = {
  cyan: "var(--brand-cyan)",
  success: "var(--success)",
  primary: "var(--primary)",
};

function buildSmoothPath(points: readonly { readonly x: number; readonly y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  let path = `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const midX = (prev.x + curr.x) / 2;
    path += ` C${midX.toFixed(1)},${prev.y.toFixed(1)} ${midX.toFixed(1)},${curr.y.toFixed(1)} ${curr.x.toFixed(1)},${curr.y.toFixed(1)}`;
  }
  return path;
}

export function Sparkline({
  values,
  tone = "cyan",
  label,
  size = "sm",
  onDark = false,
}: Readonly<{
  values: readonly number[];
  tone?: SparklineTone;
  label: string;
  size?: "sm" | "lg";
  onDark?: boolean;
}>) {
  const gradientId = useId();
  const width = size === "lg" ? 320 : 96;
  const height = size === "lg" ? 48 : 30;
  const padY = size === "lg" ? 6 : 4;
  const padX = size === "lg" ? 4 : 2;

  const sanitized = values.map((value) => (Number.isFinite(value) ? value : 0));
  const series = sanitized.length > 1 ? sanitized : [0, sanitized[0] ?? 0];
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = series.map((value, index) => {
    const x = padX + (index / (series.length - 1)) * innerW;
    const y = padY + innerH - ((value - min) / span) * innerH;
    return { x, y };
  });

  const linePath = buildSmoothPath(points);
  const last = points[points.length - 1]!;
  const first = points[0]!;
  const areaPath = `${linePath} L${last.x.toFixed(1)},${height} L${first.x.toFixed(1)},${height} Z`;
  const stroke = tone === "cyan" && !onDark ? "var(--primary)" : strokeVarByTone[tone];
  const approxLength = Math.ceil(
    points.reduce((sum, pt, idx) => {
      if (idx === 0) return 0;
      const prev = points[idx - 1]!;
      return sum + Math.hypot(pt.x - prev.x, pt.y - prev.y);
    }, 0) * 1.15,
  );
  const strokeStyle = {
    "--mnt-stroke-len": String(Math.max(40, approxLength)),
  } as CSSProperties;

  return (
    <svg
      width={size === "lg" ? undefined : width}
      height={size === "lg" ? undefined : height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className={size === "lg" ? "h-12 w-full overflow-visible" : "shrink-0 overflow-visible"}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity={onDark ? "0.4" : "0.2"} />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth={size === "lg" ? "2.25" : "1.7"}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mnt-stroke-draw"
        style={strokeStyle}
      />
      <circle
        cx={last.x}
        cy={last.y}
        r={size === "lg" ? "3.5" : "2.5"}
        fill={onDark ? "var(--studio-frame)" : "var(--card)"}
        stroke={stroke}
        strokeWidth={size === "lg" ? "2" : "1.6"}
      />
    </svg>
  );
}
