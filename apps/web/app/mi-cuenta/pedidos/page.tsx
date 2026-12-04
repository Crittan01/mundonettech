import { formatCopCents } from "@mundonettech/core";
import { AccountError, type FulfillmentStatus, type OrderStatus } from "@mundonettech/db";
import { ArrowRight, Package } from "lucide-react";
import Link from "next/link";

import { ReorderOrderForm } from "@/components/account/reorder-order-form";
import { OrderTimeline } from "@/components/orders/order-timeline";
import { accountService } from "@/lib/account";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata = {
  title: "Mis pedidos",
  robots: { index: false, follow: false, nocache: true },
};
const pageSize = 10;
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  COMPLETED: "Completado",
};
const fulfillmentStatusLabels: Record<FulfillmentStatus, string> = {
  UNFULFILLED: "Sin despachar",
  PARTIALLY_FULFILLED: "Despacho parcial",
  FULFILLED: "Despachado",
  CANCELLED: "Cancelado",
};

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function ordersHref(pagina: number): string {
  return pagina > 1 ? `/mi-cuenta/pedidos?pagina=${pagina}` : "/mi-cuenta/pedidos";
}

export default async function AccountOrdersPage({ searchParams }: PageProps<"/mi-cuenta/pedidos">) {
  const [{ profile }, raw] = await Promise.all([requireCustomerPage(), searchParams]);
  const rawCursor = Array.isArray(raw.cursor) ? raw.cursor[0] : raw.cursor;
  const rawPagina = Array.isArray(raw.pagina) ? raw.pagina[0] : raw.pagina;
  let cursorError: string | null = null;
  if (rawCursor) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawCursor)
    ) {
      cursorError = "El cursor de paginación no es válido.";
    } else {
      try {
        await accountService().listOrders(profile.id, { cursor: rawCursor, limit: pageSize });
      } catch (error) {
        if (error instanceof AccountError) {
          cursorError = "El cursor de paginación no es válido.";
        } else {
          throw error;
        }
      }
    }
  }
  const requestedPage = parsePositivePage(rawPagina);
  const result = await accountService().listOrdersPage(profile.id, {
    page: requestedPage,
    pageSize,
  });

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Pedidos y posventa</h1>
          <p className="text-muted-foreground">
            Consulta entregas, guías de envío, devoluciones, garantías, reseñas y PQR de cada
            pedido.
          </p>
        </div>
        {result.total > 0 ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground tabular-nums shadow-xs">
            <Package className="size-3.5 text-primary" aria-hidden="true" />
            <span>
              {numberFormatter.format(result.total)} {result.total === 1 ? "pedido" : "pedidos"}
            </span>
          </span>
        ) : null}
      </header>
      {cursorError ? (
        <p role="alert" className="rounded-xl border border-destructive p-4 text-destructive">
          {cursorError}
        </p>
      ) : null}
      {result.total === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-muted-foreground shadow-xs">
          <p>
            Aún no tienes pedidos registrados.{" "}
            <Link href="/productos" className="font-semibold text-primary underline">
              Explorar catálogo
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <ol className="space-y-5">
            {result.items.map((order) => {
              const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);
              return (
                <li
                  key={order.id}
                  className="mnt-store-surface space-y-4 rounded-[24px] border border-border/80 p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Link
                          href={`/mi-cuenta/pedidos/${order.id}`}
                          className="font-mono text-base font-bold text-foreground underline-offset-4 outline-hidden hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {order.orderNumber}
                        </Link>
                        <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                          {orderStatusLabels[order.orderStatus]}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground tabular-nums">
                        {dateFormatter.format(order.createdAt)} · {totalUnits}{" "}
                        {totalUnits === 1 ? "unidad" : "unidades"} ·{" "}
                        {fulfillmentStatusLabels[order.fulfillmentStatus]}
                      </p>
                    </div>
                    <p className="text-lg font-bold text-foreground tabular-nums">
                      {formatCopCents(order.totalCents)}
                    </p>
                  </div>

                  {order.items.length > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {order.items
                        .slice(0, 3)
                        .map((item) => `${item.quantity}× ${item.titleSnapshot}`)
                        .join(" · ")}
                      {order.items.length > 3 ? ` · +${order.items.length - 3} más` : ""}
                    </p>
                  ) : null}

                  <OrderTimeline compact order={order} />

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
                    <ReorderOrderForm orderId={order.id} />
                    <Link
                      href={`/mi-cuenta/pedidos/${order.id}`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>Ver entregas y posventa</span>
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
          <nav
            aria-label="Paginación de pedidos"
            className="flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <span className="text-muted-foreground tabular-nums">
              Página {result.page} de {result.totalPages} · {numberFormatter.format(result.total)}{" "}
              {result.total === 1 ? "pedido" : "pedidos"}
            </span>
            <div className="flex flex-wrap gap-3">
              {result.page > 1 ? (
                <Link
                  href={ordersHref(result.page - 1)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-2 font-semibold transition-colors hover:border-primary/60 hover:bg-studio-canvas"
                >
                  Página anterior
                </Link>
              ) : null}
              {result.page < result.totalPages ? (
                <Link
                  href={ordersHref(result.page + 1)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-2 font-semibold transition-colors hover:border-primary/60 hover:bg-studio-canvas"
                >
                  Siguiente página
                </Link>
              ) : null}
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
