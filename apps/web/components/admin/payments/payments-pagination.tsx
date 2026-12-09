import Link from "next/link";

import { Button } from "@/components/ui/button";

import { paymentsHref, type PaymentsQueryContext, type PaymentTab } from "./payments-presenters";

export function PaymentsPagination({
  query,
  tab,
}: {
  readonly query: PaymentsQueryContext;
  readonly tab: PaymentTab;
}) {
  if (query.maxQueueTotal <= 0) return null;
  return (
    <nav
      aria-label="Paginación de pagos"
      className="flex flex-wrap items-center justify-between gap-3 pt-1"
    >
      <span className="text-sm text-muted-foreground tabular-nums">
        Página {query.page} de {query.totalPages}
      </span>
      <div className="flex gap-2">
        {query.page > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link
              href={paymentsHref({
                tab,
                q: query.q,
                estado: query.estado,
                page: query.page - 1,
                bloqueosEstado: query.bloqueosEstado,
                bloqueosPagina: query.bloqueosPagina,
              })}
            >
              Anterior
            </Link>
          </Button>
        ) : null}
        {query.page < query.totalPages ? (
          <Button asChild variant="outline" size="sm">
            <Link
              href={paymentsHref({
                tab,
                q: query.q,
                estado: query.estado,
                page: query.page + 1,
                bloqueosEstado: query.bloqueosEstado,
                bloqueosPagina: query.bloqueosPagina,
              })}
            >
              Siguiente
            </Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}
