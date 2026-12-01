import { formatCopCents } from "@mundonettech/core";
import { AdminOrderService, bogotaDayStart, type AdminOrderPage } from "@mundonettech/db";
import Link from "next/link";
import { z } from "zod";

import {
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  fulfillmentStatusLabels,
  orderStatusLabels,
  paymentStatusLabels,
} from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Pedidos" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const qSchema = z
  .string()
  .trim()
  .min(3)
  .max(64)
  .regex(/^[A-Za-z0-9-]+$/);
const orderStatusSchema = z.enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED"]);
const paymentStatusSchema = z.enum([
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "FAILED",
]);
const fulfillmentStatusSchema = z.enum([
  "UNFULFILLED",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "CANCELLED",
]);
const dateParamSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cursorSchema = z.string().uuid();

function parseBogotaDateParam(value: string): Date | null {
  if (!dateParamSchema.safeParse(value).success) return null;
  try {
    return bogotaDayStart(value);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return null;
    throw error;
  }
}

function labelFor<T extends string>(map: Record<T, string>, value: string): string {
  return (map as Record<string, string | undefined>)[value] ?? value;
}

const orderColumns: readonly AdminDataTableColumn[] = [
  { key: "orderNumber", header: "Pedido", sortable: true },
  { key: "customer", header: "Cliente", sortable: true, hideOnMobile: true },
  { key: "createdAt", header: "Creado", sortable: true },
  { key: "orderStatus", header: "Comercial", sortable: true },
  { key: "paymentStatus", header: "Pago", sortable: true },
  { key: "fulfillmentStatus", header: "Logística", sortable: true },
  { key: "total", header: "Total", align: "right", sortable: true, mono: true },
];

export default async function OrdersPage({ searchParams }: PageProps<"/admin/pedidos">) {
  const session = await requireAdminPage("orders:read");
  const raw = await searchParams;
  const rawQ = single(raw.q)?.trim() || undefined;
  const rawOrderStatus = single(raw.orderStatus) || undefined;
  const rawPaymentStatus = single(raw.paymentStatus) || undefined;
  const rawFulfillmentStatus = single(raw.fulfillmentStatus) || undefined;
  const rawFrom = single(raw.from)?.trim() || undefined;
  const rawTo = single(raw.to)?.trim() || undefined;
  const rawCursor = single(raw.cursor)?.trim() || undefined;

  const filterErrors: string[] = [];
  let hasBlockingFilterError = false;

  const parsedQ = rawQ !== undefined ? qSchema.safeParse(rawQ) : null;
  if (parsedQ && !parsedQ.success) {
    filterErrors.push("el número de pedido requiere de 3 a 64 letras, dígitos o guiones");
    hasBlockingFilterError = true;
  }

  const parsedOrderStatus =
    rawOrderStatus !== undefined ? orderStatusSchema.safeParse(rawOrderStatus) : null;
  if (parsedOrderStatus && !parsedOrderStatus.success) {
    filterErrors.push("el estado comercial seleccionado no es válido");
    hasBlockingFilterError = true;
  }

  const parsedPaymentStatus =
    rawPaymentStatus !== undefined ? paymentStatusSchema.safeParse(rawPaymentStatus) : null;
  if (parsedPaymentStatus && !parsedPaymentStatus.success) {
    filterErrors.push("el estado de pago seleccionado no es válido");
    hasBlockingFilterError = true;
  }

  const parsedFulfillmentStatus =
    rawFulfillmentStatus !== undefined
      ? fulfillmentStatusSchema.safeParse(rawFulfillmentStatus)
      : null;
  if (parsedFulfillmentStatus && !parsedFulfillmentStatus.success) {
    filterErrors.push("el estado logístico seleccionado no es válido");
    hasBlockingFilterError = true;
  }

  const fromDate = rawFrom !== undefined ? parseBogotaDateParam(rawFrom) : undefined;
  if (rawFrom !== undefined && fromDate === null) {
    filterErrors.push("la fecha inicial no es una fecha de calendario válida (AAAA-MM-DD)");
    hasBlockingFilterError = true;
  }

  const toDate = rawTo !== undefined ? parseBogotaDateParam(rawTo) : undefined;
  if (rawTo !== undefined && toDate === null) {
    filterErrors.push("la fecha final no es una fecha de calendario válida (AAAA-MM-DD)");
    hasBlockingFilterError = true;
  }

  if (fromDate && toDate && fromDate > toDate) {
    filterErrors.push("la fecha inicial no puede ser posterior a la fecha final");
    hasBlockingFilterError = true;
  }

  const parsedCursor = rawCursor !== undefined ? cursorSchema.safeParse(rawCursor) : null;
  if (parsedCursor && !parsedCursor.success) {
    filterErrors.push("el cursor de paginación no es válido; te mostramos la primera página");
  }

  const query = {
    q: parsedQ?.success ? parsedQ.data : undefined,
    orderStatus: parsedOrderStatus?.success ? parsedOrderStatus.data : undefined,
    paymentStatus: parsedPaymentStatus?.success ? parsedPaymentStatus.data : undefined,
    fulfillmentStatus: parsedFulfillmentStatus?.success ? parsedFulfillmentStatus.data : undefined,
    from: fromDate ? rawFrom : undefined,
    to: toDate ? rawTo : undefined,
    cursor: parsedCursor?.success ? parsedCursor.data : undefined,
  };

  let activeCursor = hasBlockingFilterError ? undefined : query.cursor;
  let page: AdminOrderPage = { items: [], nextCursor: null };
  const service = new AdminOrderService(getDatabase(), session.profile.id);

  if (!hasBlockingFilterError) {
    const baseFilters = {
      query: query.q,
      orderStatus: query.orderStatus,
      paymentStatus: query.paymentStatus,
      fulfillmentStatus: query.fulfillmentStatus,
      from: fromDate ?? undefined,
      to: toDate ? new Date(toDate.getTime() + 86_400_000) : undefined,
    };

    try {
      page = await service.list({ ...baseFilters, cursor: activeCursor });
    } catch (error) {
      if (activeCursor && error instanceof RangeError && /cursor/i.test(error.message)) {
        filterErrors.push(
          "el marcador de paginación ya no está vigente; te mostramos la primera página",
        );
        activeCursor = undefined;
        try {
          page = await service.list(baseFilters);
        } catch (innerError) {
          if (innerError instanceof TypeError || innerError instanceof RangeError) {
            filterErrors.push(
              "el número requiere de 3 a 64 letras, dígitos o guiones y un rango de fechas válido",
            );
          } else {
            throw innerError;
          }
        }
      } else if (error instanceof TypeError || error instanceof RangeError) {
        filterErrors.push(
          "el número requiere de 3 a 64 letras, dígitos o guiones y un rango de fechas válido",
        );
        activeCursor = undefined;
      } else {
        throw error;
      }
    }
  }

  const qInvalid = Boolean(parsedQ && !parsedQ.success);
  const fromInvalid = Boolean(
    (rawFrom !== undefined && !fromDate) || (fromDate && toDate && fromDate > toDate),
  );
  const toInvalid = Boolean(
    (rawTo !== undefined && !toDate) || (fromDate && toDate && fromDate > toDate),
  );
  const filterError =
    filterErrors.length > 0 ? `Revisa los filtros: ${filterErrors.join("; ")}.` : null;

  const baseParams = new URLSearchParams();
  if (query.q) baseParams.set("q", query.q);
  if (query.orderStatus) baseParams.set("orderStatus", query.orderStatus);
  if (query.paymentStatus) baseParams.set("paymentStatus", query.paymentStatus);
  if (query.fulfillmentStatus) baseParams.set("fulfillmentStatus", query.fulfillmentStatus);
  if (query.from) baseParams.set("from", query.from);
  if (query.to) baseParams.set("to", query.to);

  const firstPageHref =
    baseParams.size > 0 ? `/admin/pedidos?${baseParams.toString()}` : "/admin/pedidos";
  const nextParams = new URLSearchParams(baseParams);
  if (page.nextCursor) nextParams.set("cursor", page.nextCursor);
  const hasAnyFilter = Boolean(
    rawQ ||
    rawOrderStatus ||
    rawPaymentStatus ||
    rawFulfillmentStatus ||
    rawFrom ||
    rawTo ||
    rawCursor ||
    activeCursor ||
    filterError,
  );
  const formKey = [
    rawQ ?? "",
    rawOrderStatus ?? "",
    rawPaymentStatus ?? "",
    rawFulfillmentStatus ?? "",
    rawFrom ?? "",
    rawTo ?? "",
  ].join("|");

  const orderRows: AdminDataTableRow[] = page.items.map((order) => {
    const orderStatusLabel = labelFor(orderStatusLabels, order.orderStatus);
    const paymentStatusLabel = labelFor(paymentStatusLabels, order.paymentStatus);
    const fulfillmentStatusLabel = labelFor(fulfillmentStatusLabels, order.fulfillmentStatus);
    const createdTimestamp = new Date(order.createdAt).getTime();
    const formattedCreatedAt = dateFormatter.format(new Date(order.createdAt));

    return {
      id: order.id,
      cells: {
        orderNumber: (
          <div>
            <Link
              href={`/admin/pedidos/${order.id}`}
              className="font-semibold text-primary underline-offset-4 hover:underline"
            >
              {order.orderNumber}
            </Link>
            <span className="block text-xs font-normal text-muted-foreground">
              {numberFormatter.format(order.itemCount)} {order.itemCount === 1 ? "línea" : "líneas"}
            </span>
          </div>
        ),
        customer: (
          <div>
            <span>{order.recipientName}</span>
            <span className="block text-xs text-muted-foreground">{order.email}</span>
          </div>
        ),
        createdAt: formattedCreatedAt,
        orderStatus: <AdminStatusBadge status={order.orderStatus} label={orderStatusLabel} dot />,
        paymentStatus: (
          <AdminStatusBadge status={order.paymentStatus} label={paymentStatusLabel} dot />
        ),
        fulfillmentStatus: (
          <AdminStatusBadge status={order.fulfillmentStatus} label={fulfillmentStatusLabel} dot />
        ),
        total: <span className="font-semibold">{formatCopCents(order.totalCents)}</span>,
      },
      sortValues: {
        orderNumber: order.orderNumber,
        customer: order.recipientName,
        createdAt: createdTimestamp,
        orderStatus: orderStatusLabel,
        paymentStatus: paymentStatusLabel,
        fulfillmentStatus: fulfillmentStatusLabel,
        total: BigInt(order.totalCents),
      },
      mobileTitle: (
        <Link
          href={`/admin/pedidos/${order.id}`}
          className="text-primary underline-offset-4 hover:underline"
        >
          {order.orderNumber}
        </Link>
      ),
      mobileSubtitle: `${order.recipientName} · ${order.email} · ${numberFormatter.format(order.itemCount)} ${order.itemCount === 1 ? "línea" : "líneas"}`,
      mobileBadge: <AdminStatusBadge status={order.orderStatus} label={orderStatusLabel} dot />,
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Operación comercial"
        title="Pedidos"
        description="Consulta operativa y financiera con PII enmascarada en el servidor, paginación por cursor y acceso a la vista 360° de cada orden."
      />

      <AdminFilterBar
        action="/admin/pedidos"
        formKey={formKey}
        clearHref={hasAnyFilter ? "/admin/pedidos" : undefined}
        clearLabel="Limpiar"
        summary={
          page.items.length > 0
            ? `Mostrando ${numberFormatter.format(page.items.length)} ${page.items.length === 1 ? "pedido" : "pedidos"} en esta página.`
            : undefined
        }
      >
        <div className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="order-query">Número de pedido</Label>
            <Input
              id="order-query"
              name="q"
              defaultValue={rawQ ?? ""}
              minLength={3}
              maxLength={64}
              placeholder="Ej. MNT-2026-0001"
              aria-invalid={qInvalid ? true : undefined}
              aria-describedby={qInvalid && filterError ? "order-filter-error" : undefined}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="order-status">Estado comercial</Label>
            <Select id="order-status" name="orderStatus" defaultValue={query.orderStatus ?? ""}>
              <option value="">Todos</option>
              <option value="PENDING">{orderStatusLabels.PENDING}</option>
              <option value="CONFIRMED">{orderStatusLabels.CONFIRMED}</option>
              <option value="COMPLETED">{orderStatusLabels.COMPLETED}</option>
              <option value="CANCELLED">{orderStatusLabels.CANCELLED}</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-status">Estado de pago</Label>
            <Select
              id="payment-status"
              name="paymentStatus"
              defaultValue={query.paymentStatus ?? ""}
            >
              <option value="">Todos</option>
              <option value="UNPAID">{paymentStatusLabels.UNPAID}</option>
              <option value="PARTIALLY_PAID">{paymentStatusLabels.PARTIALLY_PAID}</option>
              <option value="PAID">{paymentStatusLabels.PAID}</option>
              <option value="PARTIALLY_REFUNDED">{paymentStatusLabels.PARTIALLY_REFUNDED}</option>
              <option value="REFUNDED">{paymentStatusLabels.REFUNDED}</option>
              <option value="FAILED">{paymentStatusLabels.FAILED}</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fulfillment-status">Estado logístico</Label>
            <Select
              id="fulfillment-status"
              name="fulfillmentStatus"
              defaultValue={query.fulfillmentStatus ?? ""}
            >
              <option value="">Todos</option>
              <option value="UNFULFILLED">{fulfillmentStatusLabels.UNFULFILLED}</option>
              <option value="PARTIALLY_FULFILLED">
                {fulfillmentStatusLabels.PARTIALLY_FULFILLED}
              </option>
              <option value="FULFILLED">{fulfillmentStatusLabels.FULFILLED}</option>
              <option value="CANCELLED">{fulfillmentStatusLabels.CANCELLED}</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="order-from">Creado desde</Label>
            <Input
              id="order-from"
              name="from"
              type="date"
              defaultValue={query.from ?? ""}
              aria-invalid={fromInvalid ? true : undefined}
              aria-describedby={fromInvalid && filterError ? "order-filter-error" : undefined}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="order-to">Creado hasta (inclusive)</Label>
            <Input
              id="order-to"
              name="to"
              type="date"
              defaultValue={query.to ?? ""}
              aria-invalid={toInvalid ? true : undefined}
              aria-describedby={toInvalid && filterError ? "order-filter-error" : undefined}
            />
          </div>
        </div>
        <Button type="submit">Aplicar filtros</Button>
      </AdminFilterBar>

      {filterError ? (
        <p
          id="order-filter-error"
          role="alert"
          className="rounded-2xl border border-destructive bg-card p-4 text-sm text-destructive"
        >
          {filterError}
        </p>
      ) : null}

      {page.items.length === 0 ? (
        <AdminEmptyState
          title="Sin resultados"
          description="No hay pedidos que coincidan con estos filtros."
          action={
            hasAnyFilter ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/pedidos">Limpiar filtros</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <AdminDataTable
          ariaLabel="Tabla de pedidos encontrados"
          caption="Pedidos encontrados, ordenados del más reciente al más antiguo"
          columns={orderColumns}
          rows={orderRows}
          minWidthClass="min-w-[900px]"
        />
      )}

      {activeCursor || page.nextCursor ? (
        <nav aria-label="Paginación de pedidos" className="flex flex-wrap items-center gap-3">
          {activeCursor ? (
            <Button asChild variant="outline" size="sm">
              <Link href={firstPageHref}>Primera página</Link>
            </Button>
          ) : null}
          {page.nextCursor ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/pedidos?${nextParams.toString()}`}>Página siguiente</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
