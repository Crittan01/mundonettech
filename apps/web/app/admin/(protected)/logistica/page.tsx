import { storeConfig } from "@mundonettech/config/store";
import {
  canManageDeliveryZones as canManageDeliveryZonesForRole,
  countOwnCarrierZones,
  hasAdminPermission,
  OWN_CARRIER_CODE,
  parseShippingOperationalConfig,
} from "@mundonettech/core";
import type { Prisma, ShippingProviderCode } from "@mundonettech/db";
import type { AveonlineCarrierSummary } from "@mundonettech/integrations";
import { MapPin, Navigation, Truck } from "lucide-react";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { AveonlineCarriersPanel } from "@/components/admin/logistics/aveonline-carriers-panel";
import { AveonlinePanel } from "@/components/admin/logistics/aveonline-panel";
import { DeliveryZonesPanel } from "@/components/admin/logistics/delivery-zones-panel";
import {
  allowedFulfillmentStates,
  allowedProviders,
  type ActiveFulfillmentState,
} from "@/components/admin/logistics/logistics-presenters";
import { OwnCarrierPanel } from "@/components/admin/logistics/own-carrier-panel";
import { ShipmentsQueuePanel } from "@/components/admin/logistics/shipments-queue-panel";
import type { DeliveryZoneView } from "@/components/admin/logistics-delivery-zone-form";
import { AdminKpiCard, AdminPageHeader, AdminTabs } from "@/components/admin/ui";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { getIntegrationEnvironment, shippingService } from "@/lib/integrations";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Operación logística" };

const numberFormatter = new Intl.NumberFormat("es-CO");
const allowedTabs = ["zonas", "despachos", "aveonline"] as const;
type LogisticsTab = (typeof allowedTabs)[number];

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
        ? {
            fulfillment: null,
            OR: [
              { localDeliveryZoneId: { not: null } },
              { order: { shippingCarrierCode: OWN_CARRIER_CODE } },
            ],
          }
        : proveedor === "AVEONLINE"
          ? {
              fulfillment: null,
              kind: "DELIVERY",
              localDeliveryZoneId: null,
              order: {
                OR: [
                  { shippingCarrierCode: null },
                  { shippingCarrierCode: { not: OWN_CARRIER_CODE } },
                ],
              },
            }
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
    storeSettings,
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
    db.storeSettings.findUnique({
      where: { key: "default" },
      select: { shippingConfig: true },
    }),
  ]);
  const aveonlineCredentialActive = activeAveonlineCredentials > 0;
  let aveonlineCarriers: readonly AveonlineCarrierSummary[] = [];
  let aveonlineCarriersError: string | null = null;
  if (aveonlineCredentialActive) {
    try {
      const directory = await shippingService().listAveonlineCarriers();
      aveonlineCarriers = directory.carriers;
    } catch {
      aveonlineCarriersError =
        "No pudimos consultar el directorio de transportadoras en este momento. Verifica la credencial en Integraciones o recarga la página.";
    }
  }
  const shippingOperationalConfig = parseShippingOperationalConfig(
    storeSettings?.shippingConfig,
    `Envío propio ${storeConfig.name}`,
  );
  const ownCarrierZoneCount = countOwnCarrierZones(shippingOperationalConfig.ownCarrier.zones);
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
              select: {
                id: true,
                orderNumber: true,
                emailSnapshot: true,
                paymentStatus: true,
                codRiskStatus: true,
              },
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
  const activeZonesCount = zones.filter((zone) => zone.active).length;

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader
        eyebrow="Alistamiento y despacho"
        title="Operación logística"
        description="Organiza la entrega propia en Bogotá, el alistamiento multi-bulto y las guías de Aveonline con conciliación ante resultados inciertos, auditoría y MFA reciente."
      />

      {canWrite ? <CmsStepUp session={session} /> : null}

      <section aria-label="Resumen operativo" className="grid gap-3.5 sm:grid-cols-3">
        <AdminKpiCard
          variant="hero"
          label="Envíos en esta vista"
          value={numberFormatter.format(total)}
          tone={total > 0 ? "info" : "neutral"}
          icon={<Truck className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Localidades envío propio"
          value={
            shippingOperationalConfig.ownCarrier.enabled
              ? numberFormatter.format(ownCarrierZoneCount)
              : `${numberFormatter.format(ownCarrierZoneCount)} (pausado)`
          }
          tone={
            shippingOperationalConfig.ownCarrier.enabled && ownCarrierZoneCount > 0
              ? "success"
              : "neutral"
          }
          icon={<MapPin className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Zonas GPS registradas"
          value={`${numberFormatter.format(activeZonesCount)} / ${numberFormatter.format(zones.length)}`}
          tone={activeZonesCount > 0 ? "success" : "neutral"}
          icon={<Navigation className="size-4" strokeWidth={1.9} aria-hidden="true" />}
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
              <div className="min-w-0 space-y-6">
                <OwnCarrierPanel
                  config={shippingOperationalConfig.ownCarrier}
                  canManage={canManageDeliveryZones}
                />
                <DeliveryZonesPanel
                  zones={zones}
                  daneOptions={daneOptions}
                  canManageDeliveryZones={canManageDeliveryZones}
                />
              </div>
            ),
          },
          {
            id: "despachos",
            label: "Despachos y guías",
            content: (
              <ShipmentsQueuePanel
                shipments={shipments}
                serialUnits={serialUnits}
                total={total}
                page={page}
                totalPages={totalPages}
                q={q}
                estado={estado}
                proveedor={proveedor}
                canWrite={canWrite}
                canReadOrders={canReadOrders}
              />
            ),
          },
          {
            id: "aveonline",
            label: "Aveonline",
            content: (
              <div className="min-w-0 space-y-6">
                <AveonlineCarriersPanel
                  aveonlineCredentialActive={aveonlineCredentialActive}
                  carriers={aveonlineCarriers}
                  loadError={aveonlineCarriersError}
                  disabledCarriers={shippingOperationalConfig.disabledCarriers}
                  carrierRules={shippingOperationalConfig.carrierRules}
                  canManage={canManageDeliveryZones}
                  canReadIntegrations={canReadIntegrations}
                />
                <AveonlinePanel
                  integrationEnvironment={integrationEnvironment}
                  aveonlineCredentialActive={aveonlineCredentialActive}
                  aveonlineReady={aveonlineReady}
                  aveonlineReconciling={aveonlineReconciling}
                  stockLocations={stockLocations}
                  daneOptions={daneOptions}
                  canWrite={canWrite}
                  canReadIntegrations={canReadIntegrations}
                />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
