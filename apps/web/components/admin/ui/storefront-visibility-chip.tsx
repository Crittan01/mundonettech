import { AlertTriangle, Clock, EyeOff, Globe } from "lucide-react";
import Link from "next/link";

export type StorefrontVisibilityState =
  "LIVE" | "DRAFT" | "ARCHIVED" | "OUT_OF_STOCK" | "SCHEDULED" | "INACTIVE";

export function resolveProductStorefrontVisibility(input: {
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly activeVariantCount: number;
  readonly availableStock?: number | undefined;
}): StorefrontVisibilityState {
  if (input.status === "ARCHIVED") return "ARCHIVED";
  if (input.status === "DRAFT") return "DRAFT";
  if (input.activeVariantCount <= 0) return "INACTIVE";
  if (typeof input.availableStock === "number" && input.availableStock <= 0) {
    return "OUT_OF_STOCK";
  }
  return "LIVE";
}

const stateMeta: Readonly<
  Record<
    StorefrontVisibilityState,
    {
      readonly label: string;
      readonly classes: string;
    }
  >
> = {
  LIVE: {
    label: "Visible en tienda",
    classes: "border-success/40 bg-card text-success",
  },
  DRAFT: {
    label: "Borrador (oculto)",
    classes: "border-warning/40 bg-card text-warning",
  },
  SCHEDULED: {
    label: "Programado",
    classes: "border-info/40 bg-card text-info",
  },
  OUT_OF_STOCK: {
    label: "Publicado sin stock",
    classes: "border-warning/40 bg-card text-warning",
  },
  INACTIVE: {
    label: "Sin variantes activas",
    classes: "border-destructive/40 bg-card text-destructive",
  },
  ARCHIVED: {
    label: "Archivado (oculto)",
    classes: "border-border bg-secondary text-muted-foreground",
  },
};

function StateIcon({ state }: { readonly state: StorefrontVisibilityState }) {
  const iconClass = "size-3.5 shrink-0";
  switch (state) {
    case "LIVE":
      return <Globe className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "SCHEDULED":
      return <Clock className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "OUT_OF_STOCK":
    case "INACTIVE":
      return <AlertTriangle className={iconClass} strokeWidth={2} aria-hidden="true" />;
    default:
      return <EyeOff className={iconClass} strokeWidth={2} aria-hidden="true" />;
  }
}

export function StorefrontVisibilityChip({
  state,
  label,
  publicHref,
  publicLabel = "Ver en tienda",
}: {
  readonly state: StorefrontVisibilityState;
  readonly label?: string | undefined;
  readonly publicHref?: string | undefined;
  readonly publicLabel?: string | undefined;
}) {
  const meta = stateMeta[state];
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      <span
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold shadow-2xs sm:whitespace-nowrap ${meta.classes}`}
      >
        <StateIcon state={state} />
        <span>{label ?? meta.label}</span>
      </span>
      {publicHref && (state === "LIVE" || state === "OUT_OF_STOCK") ? (
        <Link
          href={publicHref}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {publicLabel}
          <span className="sr-only"> (se abre en una nueva pestaña)</span>
        </Link>
      ) : null}
    </span>
  );
}
