import Link from "next/link";

import { Button } from "@/components/ui/button";

const numberFormatter = new Intl.NumberFormat("es-CO");

interface PagePaginationProps {
  readonly mode?: "page";
  readonly ariaLabel: string;
  readonly page: number;
  readonly totalPages: number;
  readonly total?: number | undefined;
  readonly itemLabelSingular?: string | undefined;
  readonly itemLabelPlural?: string | undefined;
  readonly previousHref?: string | null | undefined;
  readonly nextHref?: string | null | undefined;
  readonly className?: string | undefined;
}

interface CursorPaginationProps {
  readonly mode: "cursor";
  readonly ariaLabel: string;
  readonly firstHref?: string | null | undefined;
  readonly nextHref?: string | null | undefined;
  readonly firstLabel?: string | undefined;
  readonly nextLabel?: string | undefined;
  readonly summary?: string | undefined;
  readonly className?: string | undefined;
}

export type AdminPaginationProps = PagePaginationProps | CursorPaginationProps;

export function AdminPagination(props: AdminPaginationProps) {
  if (props.mode === "cursor") {
    if (!props.firstHref && !props.nextHref) return null;
    return (
      <nav
        aria-label={props.ariaLabel}
        className={`flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-4 ${props.className ?? ""}`.trim()}
      >
        {props.summary ? (
          <span className="text-sm text-muted-foreground tabular-nums">{props.summary}</span>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          {props.firstHref ? (
            <Button asChild variant="outline" size="sm">
              <Link href={props.firstHref} prefetch={false}>
                {props.firstLabel ?? "Primera página"}
              </Link>
            </Button>
          ) : null}
          {props.nextHref ? (
            <Button asChild variant="outline" size="sm">
              <Link href={props.nextHref} prefetch={false}>
                {props.nextLabel ?? "Siguiente página"}
              </Link>
            </Button>
          ) : null}
        </div>
      </nav>
    );
  }

  const {
    ariaLabel,
    page,
    totalPages,
    total,
    itemLabelSingular = "registro",
    itemLabelPlural = "registros",
    previousHref,
    nextHref,
    className = "",
  } = props;

  return (
    <nav
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-4 ${className}`.trim()}
    >
      <span className="text-sm text-muted-foreground tabular-nums">
        Página {numberFormatter.format(page)} de {numberFormatter.format(totalPages)}
        {typeof total === "number"
          ? ` · ${numberFormatter.format(total)} ${total === 1 ? itemLabelSingular : itemLabelPlural}`
          : ""}
      </span>
      <div className="flex flex-wrap gap-2">
        {previousHref ? (
          <Button asChild variant="outline" size="sm">
            <Link href={previousHref} prefetch={false}>
              Anterior
            </Link>
          </Button>
        ) : null}
        {nextHref ? (
          <Button asChild variant="outline" size="sm">
            <Link href={nextHref} prefetch={false}>
              Siguiente
            </Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}
