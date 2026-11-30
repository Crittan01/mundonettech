import {
  canManageDeliveryZones as canManageDeliveryZonesForRole,
  formatCopCents,
  hasAdminPermission,
  maskEmail,
  maskName,
  maskPhone,
} from "@mundonettech/core";
import type { Prisma, ShippingProviderCode } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ArchiveDeliveryZoneForm,
  DeliverShipmentForm,
  DeliveryZoneForm,
  DispatchShipmentForm,
  LabelOperationForm,
  PackShipmentForm,
  StartPickingForm,
  type DeliveryZoneView,
} from "@/components/admin/logistics-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  orderFulfillmentStatusLabels,
  paymentStatusLabels,
  shipmentPackageStatusLabels,
  shipmentStatusLabels,
  shippingProviderLabels,
} from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Operación logística" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const shipmentKindLabels: Record<string, string> = {
  DELIVERY: "Envío a domicilio",
  CLICK_COLLECT: "Recogida en sede",
};

const packageOperationalLabels: Record<string, string> = {
  SEALED: shipmentPackageStatusLabels.SEALED,
  CLAIMED: shipmentPackageStatusLabels.CLAIMED,
  LABELLED: "Con guía",
  RECONCILING: "Por conciliar",
  RECONCILE_REQUIRED: "Por conciliar",
  SHIPPED: shipmentStatusLabels.SHIPPED,
  DELIVERED: shipmentStatusLabels.DELIVERED,
  CANCELLED: shipmentPackageStatusLabels.CANCELLED,
};

const allowedFulfillmentStates = [
  "PENDING",
  "PICKING",
  "PACKED",
  "RECONCILING",
  "LABELLED",
  "SHIPPED",
  "DELIVERED",
] as const;
type ActiveFulfillmentState = (typeof allowedFulfillmentStates)[number];

const allowedProviders = ["AVEONLINE", "FLEX", "PICKUP"] as const;

function logisticsHref(q: string, estado: string, proveedor: string, page: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (proveedor) params.set("proveedor", proveedor);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/admin/logistica?${qs}` : "/admin/logistica";
}

export default async function LogisticsPage({ searchParams }: PageProps<"/admin/logistica">) {
  const session = await requireAdminPage("fulfillment:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);
  const rawEstado = single(raw.estado) ?? "";
  const estado: ActiveFulfillmentState | "" = (
    allowedFulfillmentStates as readonly string[]
  ).includes(rawEstado)
    ? (rawEstado as ActiveFulfillmentState)
    : "";
  const rawProveedor = single(raw.proveedor) ?? "";
  const proveedor: ShippingProviderCode | "" = (allowedProviders as readonly string[]).includes(
    rawProveedor,
  )
    ? (rawProveedor as ShippingProviderCode)
    : "";
  const rawPage = single(raw.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(10_000, Number.isSafeInteger(parsedPage) ? parsedPage : 1),
  );
  const pageSize = 20;

  const unfulfilledProviderFilter: Prisma.ShipmentWhereInput =
    proveedor === "PICKUP"
      ? { fulfillment: null, kind: "CLICK_COLLECT" }
      : proveedor === "FLEX"
        ? { fulfillment: null, localDeliveryZoneId: { not: null } }
        : proveedor === "AVEONLINE"
          ? { fulfillment: null, kind: "DELIVERY", localDeliveryZoneId: null }
          : { fulfillment: null };

  const shipmentWhere: Prisma.ShipmentWhereInput = {
    ...(estado === "DELIVERED"
      ? { status: "DELIVERED" }
      : { status: { notIn: ["DELIVERED", "CANCELLED"] } }),
    ...(estado === "PENDING"
      ? {
          OR: [
            unfulfilledProviderFilter,
            {
              fulfillment: {
                status: "PENDING",
                ...(proveedor ? { provider: proveedor } : {}),
              },
            },
          ],
        }
      : estado
        ? {
            fulfillment: {
              status: estado,
              ...(proveedor ? { provider: proveedor } : {}),
            },
          }
        : proveedor
          ? {
              OR: [unfulfilledProviderFilter, { fulfillment: { provider: proveedor } }],
            }
          : {}),
    ...(q
      ? {
          AND: [
            {
              OR: [
                { order: { orderNumber: { contains: q, mode: "insensitive" } } },
                { trackingCode: { contains: q, mode: "insensitive" } },
                { packages: { some: { trackingCode: { contains: q, mode: "insensitive" } } } },
              ],
            },
          ],
        }
      : {}),
    order: {
      orderStatus: { in: ["CONFIRMED", "COMPLETED"] },
      OR: [
        { paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED"] } },
        {
          paymentStatus: { in: ["UNPAID", "PARTIALLY_PAID"] },
          paymentAttempts: {
            some: { provider: "COD", status: { in: ["PENDING", "REQUIRES_ACTION"] } },
          },
        },
      ],
    },
  };

  const db = getDatabase();
  const [total, zoneRecords] = await Promise.all([
    db.shipment.count({ where: shipmentWhere }),
    db.localDeliveryZone.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        active: true,
        municipalityCodes: true,
        polygon: true,
        baseFeeCents: true,
        freeShippingThresholdCents: true,
        cutoffMinutes: true,
        deliveryPromiseMinutes: true,
        updatedAt: true,
      },
      orderBy: [{ code: "asc" }, { createdAt: "asc" }],
      take: 1000,
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const shipments =
    total > 0
      ? await db.shipment.findMany({
          where: shipmentWhere,
          select: {
            id: true,
            kind: true,
            status: true,
            originLocationId: true,
            shippingCents: true,
            localDriverName: true,
            localDriverPhoneE164: true,
            order: {
              select: { id: true, orderNumber: true, emailSnapshot: true, paymentStatus: true },
            },
            fulfillment: { select: { status: true, provider: true } },
            items: {
              select: {
                id: true,
                quantity: true,
                orderItem: {
                  select: {
                    titleSnapshot: true,
                    variantId: true,
                    variant: { select: { product: { select: { trackSerial: true } } } },
                  },
                },
              },
            },
            packages: {
              select: {
                id: true,
                packageNumber: true,
                weightGrams: true,
                declaredValueCents: true,
                status: true,
                trackingCode: true,
                lastError: true,
                labelUrl: true,
              },
              orderBy: { packageNumber: "asc" },
            },
            localDeliveryZone: { select: { code: true } },
          },
          orderBy: [{ promisedAt: "asc" }, { createdAt: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : [];
  const serialUnits = shipments.length
    ? await db.serializedUnit.findMany({
        where: {
          status: "SOLD",
          orderId: { in: shipments.map((shipment) => shipment.order.id) },
          OR: [
            { shipmentId: null },
            { shipmentId: { in: shipments.map((shipment) => shipment.id) } },
          ],
        },
        select: {
          id: true,
          serial: true,
          imei: true,
          variantId: true,
          locationId: true,
          orderId: true,
          shipmentId: true,
        },
        orderBy: [{ variantId: "asc" }, { serial: "asc" }],
        take: 10_000,
      })
    : [];
  const zones: DeliveryZoneView[] = zoneRecords.map((zone) => ({
    id: zone.id,
    code: zone.code,
    name: zone.name,
    active: zone.active,
    municipalityCodes: zone.municipalityCodes as string[],
    polygon: zone.polygon as { latitudeE6: number; longitudeE6: number }[],
    baseFeeCents: zone.baseFeeCents.toString(),
    freeShippingThresholdCents: zone.freeShippingThresholdCents?.toString() ?? null,
    cutoffMinutes: zone.cutoffMinutes,
    deliveryPromiseMinutes: zone.deliveryPromiseMinutes,
    updatedAt: zone.updatedAt.toISOString(),
  }));
  const canWrite = hasAdminPermission(session.profile.role, "fulfillment:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canManageDeliveryZones = canManageDeliveryZonesForRole(session.profile.role);
  const hasFilters = Boolean(q || estado || proveedor);
  const activeZonesCount = zones.filter((zone) => zone.active).length;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Alistamiento y despacho"
        title="Operación logística"
        description="Alistamiento, multi-bulto, guías asíncronas y Flex con reclamos idempotentes, conciliación ante resultados inciertos y auditoría con MFA reciente."
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      <section aria-label="Resumen operativo" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Envíos en cola"
          value={numberFormatter.format(total)}
          tone={total > 0 ? "info" : "neutral"}
        />
        <AdminKpiCard
          label="Zonas Flex activas"
          value={numberFormatter.format(activeZonesCount)}
          tone={activeZonesCount > 0 ? "success" : "neutral"}
        />
        <AdminKpiCard
          label="Zonas Flex registradas"
          value={numberFormatter.format(zones.length)}
          tone="neutral"
        />
      </section>

      <AdminFilterBar
        action="/admin/logistica"
        formKey={`${q}|${estado}|${proveedor}`}
        clearHref={hasFilters ? "/admin/logistica" : undefined}
        clearLabel="Limpiar"
      >
        <label htmlFor="logistics-q" className="sr-only">
          Buscar por pedido o guía
        </label>
        <Input
          id="logistics-q"
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder="Número de pedido o guía"
          className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-56"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por etapa logística"
          fullWidth={false}
        >
          <option value="">Activos (no entregados)</option>
          {allowedFulfillmentStates.map((st) => (
            <option key={st} value={st}>
              {orderFulfillmentStatusLabels[st]}
            </option>
          ))}
        </Select>
        <Select
          name="proveedor"
          defaultValue={proveedor}
          aria-label="Filtrar por proveedor"
          fullWidth={false}
        >
          <option value="">Todos los proveedores</option>
          {allowedProviders.map((prov) => (
            <option key={prov} value={prov}>
              {shippingProviderLabels[prov]}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      <AdminCard
        id="cola-logistica"
        headingId="fulfillment-queue"
        title="Cola de alistamiento y despacho"
        badge={<AdminStatusBadge label={numberFormatter.format(total)} tone="neutral" />}
      >
        <div className="space-y-4">
          {shipments.length === 0 ? (
            <AdminEmptyState
              title="Sin envíos en esta vista"
              description={
                hasFilters
                  ? "No hay envíos que coincidan con estos filtros."
                  : "No hay envíos pendientes de operación."
              }
            />
          ) : (
            <ul className="space-y-4">
              {shipments.map((shipment) => {
                const providerLabel = shipment.fulfillment?.provider
                  ? shippingProviderLabels[shipment.fulfillment.provider]
                  : null;
                const shipmentStageStatus = shipment.fulfillment?.status ?? shipment.status;
                const shipmentStageLabel = shipment.fulfillment
                  ? (orderFulfillmentStatusLabels[shipment.fulfillment.status] ??
                    shipment.fulfillment.status)
                  : (shipmentStatusLabels[shipment.status] ?? shipment.status);
                return (
                  <li
                    key={shipment.id}
                    className="rounded-xl border border-border bg-secondary/20 p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-foreground">
                            {canReadOrders ? (
                              <Link
                                href={`/admin/pedidos/${shipment.order.id}`}
                                className="text-primary underline-offset-4 hover:underline"
                              >
                                {shipment.order.orderNumber}
                              </Link>
                            ) : (
                              shipment.order.orderNumber
                            )}{" "}
                            ·{" "}
                            {shipment.localDeliveryZone?.code ??
                              providerLabel ??
                              shipmentKindLabels[shipment.kind] ??
                              shipment.kind}
                          </h3>
                          <AdminStatusBadge
                            status={shipmentStageStatus}
                            label={shipmentStageLabel}
                            dot
                          />
                          <AdminStatusBadge
                            status={shipment.order.paymentStatus}
                            label={
                              paymentStatusLabels[shipment.order.paymentStatus] ??
                              shipment.order.paymentStatus
                            }
                          />
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {shipment.order.emailSnapshot
                            ? maskEmail(shipment.order.emailSnapshot)
                            : "Sin correo"}
                        </p>
                      </div>
                      <p className="font-mono font-semibold tabular-nums">
                        {formatCopCents(shipment.shippingCents)}
                      </p>
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {shipment.items
                        .map((item) => `${item.quantity} × ${item.orderItem.titleSnapshot}`)
                        .join(" · ")}
                    </p>
                    {shipment.localDriverName ? (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Conductor: {maskName(shipment.localDriverName)}
                        {shipment.localDriverPhoneE164
                          ? ` · ${maskPhone(shipment.localDriverPhoneE164)}`
                          : ""}
                      </p>
                    ) : null}
                    {canWrite &&
                    (!shipment.fulfillment || shipment.fulfillment.status === "PENDING") ? (
                      <StartPickingForm shipmentId={shipment.id} />
                    ) : null}
                    {canWrite && shipment.fulfillment?.status === "PICKING" ? (
                      <PackShipmentForm
                        shipmentId={shipment.id}
                        items={shipment.items.map((item) => ({
                          id: item.id,
                          title: item.orderItem.titleSnapshot,
                          quantity: item.quantity,
                        }))}
                      />
                    ) : null}
                    {shipment.packages.length ? (
                      <ul className="mt-4 space-y-3 border-t border-border pt-4">
                        {shipment.packages.map((record) => (
                          <li
                            key={record.id}
                            className="min-w-0 rounded-xl border border-border bg-card p-3.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Bulto {record.packageNumber} · {record.weightGrams} g ·{" "}
                                {formatCopCents(record.declaredValueCents)}
                              </span>
                              <AdminStatusBadge
                                status={record.status}
                                label={packageOperationalLabels[record.status] ?? record.status}
                                dot
                              />
                            </div>
                            <p className="mt-1 font-mono text-xs wrap-break-word text-muted-foreground">
                              {record.trackingCode ?? "Sin guía"}
                              {record.lastError ? (
                                <span className="break-all text-destructive">
                                  {" "}
                                  · {record.lastError}
                                </span>
                              ) : null}
                            </p>
                            {record.labelUrl ? (
                              <a
                                href={record.labelUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-block text-sm font-medium text-primary underline underline-offset-4"
                              >
                                Abrir rótulo
                              </a>
                            ) : null}
                            {canWrite &&
                            record.status === "SEALED" &&
                            shipment.fulfillment?.provider === "AVEONLINE" ? (
                              <LabelOperationForm packageId={record.id} />
                            ) : null}
                            {canWrite && record.status === "RECONCILING" ? (
                              <LabelOperationForm packageId={record.id} reconcile />
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {canWrite && shipment.fulfillment?.status === "LABELLED" ? (
                      <DispatchShipmentForm
                        shipmentId={shipment.id}
                        flex={shipment.fulfillment.provider === "FLEX"}
                        items={shipment.items.map((item) => ({
                          variantId: item.orderItem.variantId,
                          title: item.orderItem.titleSnapshot,
                          quantity: item.quantity,
                          trackSerial: item.orderItem.variant.product.trackSerial,
                        }))}
                        serialUnits={serialUnits.filter(
                          (unit) =>
                            unit.orderId === shipment.order.id &&
                            unit.locationId === shipment.originLocationId &&
                            (unit.shipmentId === null || unit.shipmentId === shipment.id),
                        )}
                      />
                    ) : null}
                    {canWrite && shipment.fulfillment?.status === "SHIPPED" ? (
                      <DeliverShipmentForm shipmentId={shipment.id} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {total > 0 ? (
            <nav
              aria-label="Paginación logística"
              className="flex items-center justify-between pt-2"
            >
              <span className="text-sm text-muted-foreground">
                Página {page} de {totalPages} · {total} {total === 1 ? "envío" : "envíos"}
              </span>
              <div className="flex gap-2">
                {page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={logisticsHref(q, estado, proveedor, page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                {page < totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={logisticsHref(q, estado, proveedor, page + 1)}>Siguiente</Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>

      <AdminCard
        id="zonas-flex"
        headingId="delivery-zones"
        title="Zonas Flex"
        badge={<AdminStatusBadge label={numberFormatter.format(zones.length)} tone="neutral" />}
      >
        <div className="space-y-4">
          {!canManageDeliveryZones ? (
            <p className="rounded-xl border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
              Tu rol puede consultar la cobertura histórica. Crear, editar o archivar zonas requiere
              un rol de gestión logística autorizado.
            </p>
          ) : null}
          {canManageDeliveryZones ? (
            <details className="rounded-xl border border-border bg-secondary/20 p-5">
              <summary className="cursor-pointer font-semibold text-foreground">
                Crear una zona de entrega local
              </summary>
              <div className="mt-5">
                <DeliveryZoneForm />
              </div>
            </details>
          ) : null}
          {zones.length === 0 ? (
            <AdminEmptyState
              title="Sin zonas configuradas"
              description="No hay zonas Flex configuradas."
            />
          ) : (
            <ul className="space-y-3">
              {zones.map((zone) => (
                <li key={zone.id} className="rounded-xl border border-border bg-secondary/20 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-foreground">
                          {zone.code} · {zone.name}
                        </h3>
                        <AdminStatusBadge
                          status={zone.active ? "ACTIVE" : "ARCHIVED"}
                          label={zone.active ? "Activa" : "Inactiva"}
                          dot
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Actualizada {dateFormatter.format(new Date(zone.updatedAt))} ·{" "}
                        {formatCopCents(zone.baseFeeCents)} · corte {zone.cutoffMinutes} min
                      </p>
                    </div>
                    {canManageDeliveryZones ? <ArchiveDeliveryZoneForm zone={zone} /> : null}
                  </div>
                  {canManageDeliveryZones ? (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm font-medium text-primary">
                        Editar cobertura y tarifa
                      </summary>
                      <div className="mt-4">
                        <DeliveryZoneForm zone={zone} />
                      </div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </AdminCard>
    </div>
  );
}
