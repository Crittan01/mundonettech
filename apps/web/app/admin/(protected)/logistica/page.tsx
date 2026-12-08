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
  DeliveryZoneForm,
  type DeliveryZoneView,
} from "@/components/admin/logistics-delivery-zone-form";
import {
  ArchiveDeliveryZoneForm,
  DeliverShipmentForm,
  DispatchShipmentForm,
  LabelOperationForm,
  OriginLocationForm,
  PackShipmentForm,
  StartPickingForm,
} from "@/components/admin/logistics-operations-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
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
import { getIntegrationEnvironment } from "@/lib/integrations";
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

const logisticsProviderLabels = {
  ...shippingProviderLabels,
  FLEX: "Entrega propia en Bogotá",
} as const;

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
const allowedTabs = ["zonas", "despachos", "aveonline"] as const;
type LogisticsTab = (typeof allowedTabs)[number];

function logisticsHref(q: string, estado: string, proveedor: string, page: number): string {
  const params = new URLSearchParams({ tab: "despachos" });
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (proveedor) params.set("proveedor", proveedor);
  if (page > 1) params.set("page", String(page));
  return `/admin/logistica?${params.toString()}`;
}

function formatCutoff(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function formatPromise(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} ${days === 1 ? "día" : "días"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hora" : "horas"}`);
  if (remainder || parts.length === 0) {
    parts.push(`${remainder} ${remainder === 1 ? "minuto" : "minutos"}`);
  }
  return parts.join(" ");
}

function DeliveryZoneArchiveAction({
  canManageDeliveryZones,
  zone,
}: {
  readonly canManageDeliveryZones: boolean;
  readonly zone: DeliveryZoneView;
}) {
  return <>{canManageDeliveryZones ? <ArchiveDeliveryZoneForm zone={zone} /> : null}</>;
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
  const rawTab = single(raw.tab) ?? "";
  const rawPage = single(raw.page)?.trim() ?? "";
  const hasDispatchFilter = Boolean(
    (single(raw.q)?.trim() ?? "") || rawEstado || rawProveedor || rawPage,
  );
  const defaultTab: LogisticsTab = (allowedTabs as readonly string[]).includes(rawTab)
    ? (rawTab as LogisticsTab)
    : hasDispatchFilter
      ? "despachos"
      : "zonas";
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
  const integrationEnvironment = getIntegrationEnvironment();
  const [
    total,
    zoneRecords,
    daneDirectory,
    aveonlineReady,
    aveonlineReconciling,
    stockLocations,
    activeAveonlineCredentials,
  ] = await Promise.all([
    db.shipment.count({ where: shipmentWhere }),
    db.localDeliveryZone.findMany({
      where: { deletedAt: null },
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
    db.daneDepartment.findMany({
      select: {
        code: true,
        name: true,
        municipalities: {
          select: { code: true, name: true, locationType: true },
          orderBy: { name: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
    db.shipmentPackage.count({
      where: { status: "SEALED", shipment: { fulfillment: { provider: "AVEONLINE" } } },
    }),
    db.shipmentPackage.count({
      where: {
        status: "RECONCILING",
        shipment: { fulfillment: { provider: "AVEONLINE" } },
      },
    }),
    db.stockLocation.findMany({
      where: { deletedAt: null, type: { in: ["LOCAL_MAIN", "CLICK_COLLECT"] } },
      select: {
        id: true,
        code: true,
        name: true,
        departmentCode: true,
        municipalityCode: true,
        addressLine1: true,
        phoneE164: true,
      },
      orderBy: [{ code: "asc" }, { id: "asc" }],
      take: 50,
    }),
    db.integrationCredential.count({
      where: {
        provider: "aveonline",
        environment: integrationEnvironment,
        revokedAt: null,
      },
    }),
  ]);
  const aveonlineCredentialActive = activeAveonlineCredentials > 0;
  const canReadIntegrations = hasAdminPermission(session.profile.role, "integrations:read");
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
  const daneOptions = daneDirectory.flatMap((department) =>
    department.municipalities.map((municipality) => ({
      code: municipality.code,
      name: municipality.name,
      departmentCode: department.code,
      departmentName: department.name,
      locationType: municipality.locationType,
    })),
  );
  const canWrite = hasAdminPermission(session.profile.role, "fulfillment:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canManageDeliveryZones = canManageDeliveryZonesForRole(session.profile.role);
  const hasFilters = Boolean(q || estado || proveedor);
  const activeZonesCount = zones.filter((zone) => zone.active).length;

  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        eyebrow="Alistamiento y despacho"
        title="Operación logística"
        description="Organiza la entrega propia en Bogotá, el alistamiento multi-bulto y las guías de Aveonline con conciliación ante resultados inciertos, auditoría y MFA reciente."
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      <section aria-label="Resumen operativo" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Envíos en esta vista"
          value={numberFormatter.format(total)}
          tone={total > 0 ? "info" : "neutral"}
        />
        <AdminKpiCard
          label="Zonas de entrega propia activas"
          value={numberFormatter.format(activeZonesCount)}
          tone={activeZonesCount > 0 ? "success" : "neutral"}
        />
        <AdminKpiCard
          label="Zonas de entrega propia registradas"
          value={numberFormatter.format(zones.length)}
          tone="neutral"
        />
      </section>

      <AdminTabs
        key={defaultTab}
        ariaLabel="Dominios de operación logística"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "zonas",
            label: "Zonas de entrega propia en Bogotá",
            content: (
              <AdminCard
                id="zonas-entrega-propia"
                headingId="delivery-zones"
                title="Cobertura y tarifas de entrega propia"
                description="Define municipios, polígono, tarifa en pesos, hora de corte y promesa de entrega."
                badge={
                  <AdminStatusBadge
                    label={numberFormatter.format(zones.length)}
                    tone="neutral"
                    className="tabular-nums"
                  />
                }
              >
                <div className="space-y-4">
                  {!canManageDeliveryZones ? (
                    <p className="rounded-xl border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
                      Tu rol puede consultar la cobertura histórica. Crear, editar o archivar zonas
                      requiere un rol de gestión logística autorizado.
                    </p>
                  ) : null}
                  {canManageDeliveryZones ? (
                    <details className="rounded-xl border border-border bg-secondary/20 p-4 sm:p-5">
                      <summary className="cursor-pointer font-semibold text-foreground">
                        Crear una zona de entrega propia
                      </summary>
                      <div className="mt-5 min-w-0">
                        <DeliveryZoneForm daneOptions={daneOptions} />
                      </div>
                    </details>
                  ) : null}
                  {zones.length === 0 ? (
                    <AdminEmptyState
                      title="Sin zonas configuradas"
                      description="No hay zonas de entrega propia configuradas."
                    />
                  ) : (
                    <ul className="space-y-3">
                      {zones.map((zone) => (
                        <li
                          key={zone.id}
                          className="min-w-0 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-semibold break-words text-foreground">
                                  {zone.code} · {zone.name}
                                </h3>
                                <AdminStatusBadge
                                  status={zone.active ? "ACTIVE" : "ARCHIVED"}
                                  label={zone.active ? "Activa" : "Inactiva"}
                                  dot
                                />
                              </div>
                              <p className="text-sm break-words text-muted-foreground tabular-nums">
                                Actualizada {dateFormatter.format(new Date(zone.updatedAt))} ·{" "}
                                {formatCopCents(zone.baseFeeCents)} · corte{" "}
                                {formatCutoff(zone.cutoffMinutes)} · promesa{" "}
                                {formatPromise(zone.deliveryPromiseMinutes)}
                              </p>
                            </div>
                            <DeliveryZoneArchiveAction
                              canManageDeliveryZones={canManageDeliveryZones}
                              zone={zone}
                            />
                          </div>
                          {canManageDeliveryZones ? (
                            <details className="mt-4">
                              <summary className="cursor-pointer text-sm font-medium text-primary">
                                Editar cobertura y tarifa
                              </summary>
                              <div className="mt-4 min-w-0">
                                <DeliveryZoneForm zone={zone} daneOptions={daneOptions} />
                              </div>
                            </details>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "despachos",
            label: "Despachos y guías",
            content: (
              <div className="min-w-0 space-y-6">
                <AdminFilterBar
                  action="/admin/logistica"
                  formKey={`${q}|${estado}|${proveedor}`}
                  clearHref={hasFilters ? "/admin/logistica?tab=despachos" : undefined}
                  clearLabel="Limpiar"
                >
                  <input type="hidden" name="tab" value="despachos" />
                  <label htmlFor="logistics-q" className="sr-only">
                    Buscar por pedido o guía
                  </label>
                  <Input
                    id="logistics-q"
                    name="q"
                    defaultValue={q}
                    maxLength={100}
                    placeholder="Número de pedido o guía"
                    className="w-full min-w-0 basis-full sm:w-auto sm:min-w-56 sm:flex-1 sm:basis-auto"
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
                        {logisticsProviderLabels[prov]}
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
                            ? logisticsProviderLabels[shipment.fulfillment.provider]
                            : null;
                          const shipmentStageStatus =
                            shipment.fulfillment?.status ?? shipment.status;
                          const shipmentStageLabel = shipment.fulfillment
                            ? (orderFulfillmentStatusLabels[shipment.fulfillment.status] ??
                              shipment.fulfillment.status)
                            : (shipmentStatusLabels[shipment.status] ?? shipment.status);
                          return (
                            <li
                              key={shipment.id}
                              className="min-w-0 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-4">
                                <div className="min-w-0 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="font-semibold break-words text-foreground">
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
                                  <p className="text-sm break-all text-muted-foreground">
                                    {shipment.order.emailSnapshot
                                      ? maskEmail(shipment.order.emailSnapshot)
                                      : "Sin correo"}
                                  </p>
                                </div>
                                <p className="font-mono font-semibold tabular-nums">
                                  {formatCopCents(shipment.shippingCents)}
                                </p>
                              </div>
                              <p className="mt-2 text-sm break-words text-muted-foreground">
                                {shipment.items
                                  .map(
                                    (item) => `${item.quantity} × ${item.orderItem.titleSnapshot}`,
                                  )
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
                              (!shipment.fulfillment ||
                                shipment.fulfillment.status === "PENDING") ? (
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
                                        <span className="break-words tabular-nums">
                                          Bulto {record.packageNumber} ·{" "}
                                          {numberFormatter.format(record.weightGrams)} g ·{" "}
                                          {formatCopCents(record.declaredValueCents)}
                                        </span>
                                        <AdminStatusBadge
                                          status={record.status}
                                          label={
                                            packageOperationalLabels[record.status] ?? record.status
                                          }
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
                        className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="text-sm text-muted-foreground tabular-nums">
                          Página {page} de {totalPages} · {total} {total === 1 ? "envío" : "envíos"}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {page > 1 ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href={logisticsHref(q, estado, proveedor, page - 1)}>
                                Anterior
                              </Link>
                            </Button>
                          ) : null}
                          {page < totalPages ? (
                            <Button asChild variant="outline" size="sm">
                              <Link href={logisticsHref(q, estado, proveedor, page + 1)}>
                                Siguiente
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </nav>
                    ) : null}
                  </div>
                </AdminCard>
              </div>
            ),
          },
          {
            id: "aveonline",
            label: "Aveonline",
            content: (
              <div className="min-w-0 space-y-6">
                <AdminCard
                  headingId="aveonline-operations"
                  title="Guías y conciliación con Aveonline"
                  description="Consulta el trabajo pendiente y abre la cola filtrada para solicitar o conciliar guías por bulto."
                  badge={
                    <AdminStatusBadge
                      status={aveonlineCredentialActive ? "ACTIVE" : "PENDING"}
                      label={
                        aveonlineCredentialActive
                          ? `Credencial activa (${integrationEnvironment})`
                          : `Sin credencial (${integrationEnvironment})`
                      }
                      tone={aveonlineCredentialActive ? "success" : "warning"}
                      dot
                    />
                  }
                >
                  <div className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <AdminKpiCard
                        label="Bultos listos para solicitar guía"
                        value={numberFormatter.format(aveonlineReady)}
                        tone={aveonlineReady > 0 ? "info" : "neutral"}
                      />
                      <AdminKpiCard
                        label="Bultos que requieren conciliación"
                        value={numberFormatter.format(aveonlineReconciling)}
                        tone={aveonlineReconciling > 0 ? "warning" : "neutral"}
                      />
                    </div>
                    <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                      <li>
                        Completa el municipio DANE, dirección y teléfono de la bodega de despacho
                        antes de solicitar tu primera guía.
                      </li>
                      <li>
                        Sella los bultos con su contenido y valor declarado antes de pedir una guía.
                      </li>
                      <li>
                        Solicita cada guía desde Despachos y guías; la referencia queda auditada.
                      </li>
                      <li>
                        Si el proveedor no confirma el resultado, concilia ese bulto antes de
                        reintentar para evitar guías o cobros duplicados.
                      </li>
                    </ol>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button asChild>
                        <Link href="/admin/logistica?tab=despachos&proveedor=AVEONLINE">
                          Abrir envíos de Aveonline
                        </Link>
                      </Button>
                      {canReadIntegrations ? (
                        <Button asChild variant="outline">
                          <Link href="/admin/integraciones">
                            {aveonlineCredentialActive
                              ? "Probar o rotar credencial en Integraciones"
                              : "Conectar Aveonline en Integraciones"}
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </AdminCard>
                <AdminCard
                  headingId="aveonline-origin-locations"
                  title="Bodegas de origen para despacho"
                  description="Aveonline exige municipio DANE, dirección física y teléfono colombiano en la bodega de origen para emitir cada guía."
                >
                  <div className="space-y-4">
                    {stockLocations.map((location) => {
                      const ready = Boolean(
                        location.departmentCode &&
                        location.municipalityCode &&
                        location.addressLine1 &&
                        location.phoneE164,
                      );
                      return (
                        <div
                          key={location.id}
                          className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-semibold text-foreground">
                              {location.code} · {location.name}
                            </h3>
                            <AdminStatusBadge
                              label={ready ? "Lista para Aveonline" : "Faltan datos de origen"}
                              tone={ready ? "success" : "warning"}
                              dot
                            />
                          </div>
                          {canWrite ? (
                            <OriginLocationForm
                              key={`${location.id}:${location.municipalityCode ?? ""}:${location.addressLine1 ?? ""}:${location.phoneE164 ?? ""}`}
                              location={location}
                              daneOptions={daneOptions}
                            />
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              {ready
                                ? `${location.addressLine1} · DANE ${location.municipalityCode}`
                                : "Completa estos datos con un rol autorizado de despacho."}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </AdminCard>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
