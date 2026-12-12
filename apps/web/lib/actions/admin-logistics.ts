"use server";

import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import {
  canManageDeliveryZones,
  countOwnCarrierZones,
  getCityZone,
  normalizeCarrierKey,
  parseCoordinateE6 as coordinateE6,
  parseShippingOperationalConfig,
  type ShippingCarrierRule,
  type ShippingOperationalConfig,
} from "@mundonettech/core";
import {
  AdminActorAuthorizationError,
  assertAdminActorInTransaction,
  consumeOperationRateLimit,
  IntegrationEnvironment,
  LocalDeliveryConflictError,
  LocalDeliveryService,
  LocalDeliveryValidationError,
  OperationRateLimitError,
  type Prisma,
} from "@mundonettech/db";
import {
  AveonlineShippingProvider,
  parseAveonlineCredentials,
  resolveDaneFromAveonlineCity,
  ShippingAuthorizationError,
  ShippingConflictError,
  ShippingNotFoundError,
  ShippingProviderError,
  ShippingValidationError,
  type AveonlineDaneCandidate,
} from "@mundonettech/integrations";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { getDatabase } from "@/lib/db";
import {
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  shippingService,
} from "@/lib/integrations";
import { AdminAuthorizationError, getAdminSession } from "@/lib/security/admin-auth";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const snapshotFields = new Set([
  "code",
  "active",
  "baseFeeCents",
  "freeShippingThresholdCents",
  "cutoffMinutes",
  "deliveryPromiseMinutes",
]);
function safeSnapshot(formData: FormData): Record<string, string> {
  return Object.fromEntries(
    Object.entries(formSnapshot(formData)).filter(
      ([key, value]) => snapshotFields.has(key) && value.length <= 256,
    ),
  );
}

function assertClosedForm(formData: FormData, allowedFields: readonly string[]): void {
  if (closedFormObject(formData, allowedFields) === null) {
    throw new TypeError("Form fields must be unique strings.");
  }
}

async function authorize(
  formData: FormData,
  allowedFields: readonly string[],
  requireDeliveryZoneManager = false,
) {
  const session = await getAdminSession({
    permission: "fulfillment:write",
    requireRecentMfa: true,
  });
  if (requireDeliveryZoneManager && !canManageDeliveryZones(session.profile.role)) {
    throw new AdminAuthorizationError("FORBIDDEN");
  }
  assertClosedForm(formData, allowedFields);
  const context = await getRequestSecurityContext();
  return {
    actorAdminUserId: session.profile.id,
    ipHash: context.ipHash,
    userAgentHash: context.userAgentHash,
    requestId: randomUUID(),
  };
}

function failure(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof AdminAuthorizationError && error.code === "MFA_STALE")
    return {
      ...actionError("Confirma tu autenticador antes de cambiar la operación logística.", values),
      mfaStale: true,
    };
  if (
    error instanceof AdminAuthorizationError ||
    error instanceof AdminActorAuthorizationError ||
    error instanceof ShippingAuthorizationError
  )
    return actionError("Tu sesión no está autorizada para esta operación logística.", values);
  if (error instanceof LocalDeliveryConflictError)
    return actionError(
      "La zona cambió en otra sesión o perdió cobertura. Recarga antes de continuar.",
      values,
    );
  if (error instanceof ShippingConflictError) {
    const messages = {
      PACKAGE_INCOMPLETE: "Los bultos deben cubrir exactamente cantidades y valores de cada línea.",
      PROVIDER_UNCERTAIN:
        "El resultado externo es incierto. Ejecuta conciliación antes de reintentar.",
      ZONE_UNAVAILABLE: "La zona de entrega propia no está disponible o perdió cobertura.",
      COD_RISK_REVIEW_REQUIRED:
        "El pago contraentrega requiere aprobación de riesgo antes de alistar o generar guías.",
      COD_RISK_REJECTED:
        "El pago contraentrega no tiene una evaluación de riesgo aprobada. Revisa el pedido antes de continuar.",
      IDEMPOTENCY_CONFLICT:
        "La operación ya existe o cambió en otra sesión. Recarga antes de continuar.",
      SERIAL_ASSIGNMENT_INCOMPLETE:
        "Selecciona seriales vendidos de este pedido, bodega y variante hasta cubrir exactamente cada cantidad.",
      SIBLING_CLAIM_ACTIVE:
        "Otro bulto de este envío tiene una solicitud o conciliación activa. Concilia o termina ese bulto antes de continuar.",
      INVALID_STATE: "El estado logístico cambió. Recarga y revisa la operación.",
    } as const;
    return actionError(
      messages[error.code as keyof typeof messages] ??
        "El estado logístico cambió. Recarga y revisa.",
      values,
    );
  }
  if (error instanceof ShippingProviderError)
    return actionError(
      "El proveedor no confirmó un resultado válido. Revisa conciliación antes de reintentar.",
      values,
    );
  if (error instanceof ShippingNotFoundError)
    return actionError("El envío o bulto ya no está disponible.", values);
  if (
    error instanceof ShippingValidationError ||
    error instanceof LocalDeliveryValidationError ||
    error instanceof z.ZodError ||
    error instanceof TypeError ||
    error instanceof RangeError ||
    error instanceof SyntaxError
  ) {
    return actionError(
      "Revisa identificadores, medidas enteras, cantidades, coordenadas, tarifas y campos obligatorios.",
      values,
    );
  }
  return actionError(
    "No pudimos completar la operación logística. Recarga e inténtalo de nuevo.",
    values,
  );
}

function cents(value: string): bigint {
  if (!/^[0-9]{1,19}$/.test(value)) throw new TypeError("Money must be integer cents.");
  const parsed = BigInt(value);
  if (parsed > 9_223_372_036_854_775_807n) throw new RangeError("Money exceeds BIGINT.");
  return parsed;
}

function integer(value: string, minimum: number, maximum: number): number {
  const normalized = z
    .string()
    .regex(/^(?:0|[1-9][0-9]{0,9})$/)
    .parse(value);
  return z.number().int().min(minimum).max(maximum).parse(Number(normalized));
}

const packageSchema = z
  .array(
    z
      .object({
        weightGrams: z.number().int().positive().max(10_000_000),
        lengthMillimeters: z.number().int().positive().max(100_000),
        widthMillimeters: z.number().int().positive().max(100_000),
        heightMillimeters: z.number().int().positive().max(100_000),
        items: z
          .array(
            z
              .object({
                shipmentItemId: z.string().uuid(),
                quantity: z.number().int().positive().max(1_000_000_000),
              })
              .strict(),
          )
          .min(1)
          .max(1000),
      })
      .strict(),
  )
  .min(1)
  .max(1000);

function revalidateLogistics(orderId?: string | null): void {
  revalidatePath("/admin", "layout");
  revalidatePath("/admin");
  revalidatePath("/admin/notificaciones");
  revalidatePath("/admin/logistica");
  revalidatePath("/admin/pedidos");
  revalidatePath("/admin/hoy");
  if (orderId) revalidatePath(`/admin/pedidos/${orderId}`);
}

interface OptionalLogisticsLookupDb {
  shipment?: {
    findUnique?: (args: {
      where: { id: string };
      select: { orderId: true };
    }) => Promise<{ orderId: string } | null>;
  };
  shipmentPackage?: {
    findUnique?: (args: {
      where: { id: string };
      select: { shipment: { select: { orderId: true } } };
    }) => Promise<{ shipment: { orderId: string } } | null>;
  };
}

async function resolveShipmentOrderId(shipmentId: string): Promise<string | null> {
  try {
    const db = getDatabase() as unknown as OptionalLogisticsLookupDb;
    const shipment = await db.shipment?.findUnique?.({
      where: { id: shipmentId },
      select: { orderId: true },
    });
    return shipment?.orderId ?? null;
  } catch {
    return null;
  }
}

async function resolvePackageOrderId(packageId: string): Promise<string | null> {
  try {
    const db = getDatabase() as unknown as OptionalLogisticsLookupDb;
    const pkg = await db.shipmentPackage?.findUnique?.({
      where: { id: packageId },
      select: { shipment: { select: { orderId: true } } },
    });
    return pkg?.shipment.orderId ?? null;
  } catch {
    return null;
  }
}

export async function startPickingAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["shipmentId"]);
    const shipmentId = z.string().uuid().parse(formString(formData, "shipmentId"));
    await shippingService().startPicking(shipmentId, audit);
    revalidateLogistics(await resolveShipmentOrderId(shipmentId));
    return actionSuccess("Alistamiento iniciado y auditado.");
  } catch (error) {
    return failure(error, values);
  }
}

export async function packShipmentAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["shipmentId", "packages"]);
    const shipmentId = z.string().uuid().parse(formString(formData, "shipmentId"));
    const packages = packageSchema.parse(
      JSON.parse(z.string().max(2_000_000).parse(formString(formData, "packages"))),
    );
    const result = await shippingService().pack(shipmentId, packages, audit);
    revalidateLogistics(await resolveShipmentOrderId(shipmentId));
    return actionSuccess(`${result.packageIds.length} bultos sellados con cobertura exacta.`);
  } catch (error) {
    return failure(error, values);
  }
}

export async function processLabelAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["packageId"]);
    const packageId = z.string().uuid().parse(formString(formData, "packageId"));
    const result = await shippingService().processLabel(
      packageId,
      `admin:${audit.actorAdminUserId}`,
      audit,
    );
    revalidateLogistics(await resolvePackageOrderId(packageId));
    const packageStatusText: Record<string, string> = {
      SEALED: "sellado (sin guía)",
      CLAIMED: "en proceso",
      RECONCILING: "en conciliación",
      LABELLED: "con guía generada",
      CANCELLED: "cancelado",
    };
    return actionSuccess(
      result.status === "LABELLED"
        ? `Guía ${result.trackingCode} persistida.`
        : `Estado ${packageStatusText[result.status] ?? "en revisión"}: revisa el siguiente paso antes de reintentar.`,
    );
  } catch (error) {
    return failure(error, values);
  }
}

export async function reconcileLabelAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["packageId"]);
    const packageId = z.string().uuid().parse(formString(formData, "packageId"));
    const result = await shippingService().reconcileLabel(
      packageId,
      `admin:${audit.actorAdminUserId}`,
      audit,
    );
    revalidateLogistics(await resolvePackageOrderId(packageId));
    const reconcileStatusText: Record<string, string> = {
      CLAIMED: "en proceso",
      RECONCILING: "en conciliación",
      CANCELLED: "cancelado",
    };
    return actionSuccess(
      result.status === "LABELLED"
        ? "Guía conciliada sin duplicar cobro."
        : result.status === "SEALED"
          ? "El proveedor confirmó que no existe la guía; el bulto puede solicitarse de nuevo."
          : `Estado ${reconcileStatusText[result.status] ?? "en revisión"}: el intento cambió durante la conciliación; recarga antes de continuar.`,
    );
  } catch (error) {
    return failure(error, values);
  }
}

export async function assignShipmentSerialsAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["shipmentId", "serialUnitIds"]);
    const shipmentId = z.string().uuid().parse(formString(formData, "shipmentId"));
    const serialUnitIds = z
      .array(z.string().uuid())
      .max(10_000)
      .parse(
        JSON.parse(
          z
            .string()
            .max(500_000)
            .parse(formString(formData, "serialUnitIds") || "[]"),
        ),
      );
    const count = await shippingService().assignSerialUnits(shipmentId, serialUnitIds, audit);
    revalidateLogistics(await resolveShipmentOrderId(shipmentId));
    return actionSuccess(`${count} seriales asignados al envío y auditados.`);
  } catch (error) {
    return failure(error, values);
  }
}

export async function dispatchShipmentAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, [
      "shipmentId",
      "driverName",
      "driverPhoneE164",
      "serialUnitIds",
    ]);
    const shipmentId = z.string().uuid().parse(formString(formData, "shipmentId"));
    const driverName = z.string().max(200).parse(formString(formData, "driverName")).trim();
    const driverPhoneE164 = z
      .string()
      .max(16)
      .parse(formString(formData, "driverPhoneE164"))
      .trim();
    const rawSerialUnitIds = z.string().max(500_000).parse(formString(formData, "serialUnitIds"));
    const serialUnitIds = rawSerialUnitIds
      ? z.array(z.string().uuid()).max(10_000).parse(JSON.parse(rawSerialUnitIds))
      : undefined;
    await shippingService().markShipped(
      shipmentId,
      audit,
      driverName || driverPhoneE164 ? { name: driverName, phoneE164: driverPhoneE164 } : undefined,
      serialUnitIds,
    );
    revalidateLogistics(await resolveShipmentOrderId(shipmentId));
    return actionSuccess(
      serialUnitIds?.length
        ? "Seriales asignados y despacho confirmado con eventos y notificación encolados."
        : "Despacho confirmado con eventos y notificación encolados.",
    );
  } catch (error) {
    return failure(error, values);
  }
}

export async function deliverShipmentAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["shipmentId"]);
    const shipmentId = z.string().uuid().parse(formString(formData, "shipmentId"));
    await shippingService().markDelivered(shipmentId, audit);
    revalidateLogistics(await resolveShipmentOrderId(shipmentId));
    return actionSuccess("Entrega confirmada y evento monotónico registrado.");
  } catch (error) {
    return failure(error, values);
  }
}

export async function saveDeliveryZoneAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(
      formData,
      [
        "zoneId",
        "expectedUpdatedAt",
        "code",
        "name",
        "active",
        "municipalityCodes",
        "polygon",
        "baseFeeCents",
        "freeShippingThresholdCents",
        "cutoffMinutes",
        "deliveryPromiseMinutes",
      ],
      true,
    );
    const id = formString(formData, "zoneId");
    const expected = formString(formData, "expectedUpdatedAt");
    const municipalityCodes = z
      .array(z.string().regex(/^[0-9]{5}$/))
      .min(1)
      .max(1122)
      .parse(
        formString(formData, "municipalityCodes")
          .split(",")
          .map((code) => code.trim())
          .filter(Boolean),
      );
    const polygon = z
      .array(z.string())
      .min(3)
      .max(500)
      .parse(
        formString(formData, "polygon")
          .split(";")
          .map((pair) => pair.trim())
          .filter(Boolean),
      )
      .map((pair) => {
        const coordinates = pair.split(",");
        if (coordinates.length !== 2) {
          throw new TypeError("Polygon vertex must have latitude and longitude.");
        }
        const [latitude = "", longitude = ""] = coordinates;
        return {
          latitudeE6: coordinateE6(latitude, "latitudeE6", -90_000_000, 90_000_000),
          longitudeE6: coordinateE6(longitude, "longitudeE6", -180_000_000, 180_000_000),
        };
      });
    const freeThreshold = formString(formData, "freeShippingThresholdCents");
    await new LocalDeliveryService(getDatabase()).save(
      {
        ...(id
          ? {
              id: z.string().uuid().parse(id),
              expectedUpdatedAt: new Date(z.string().datetime().parse(expected)),
            }
          : {}),
        code: z.string().min(2).max(40).parse(formString(formData, "code")),
        name: z.string().min(2).max(120).parse(formString(formData, "name")),
        active: z.enum(["", "on"]).parse(formString(formData, "active")) === "on",
        municipalityCodes,
        polygon,
        baseFeeCents: cents(formString(formData, "baseFeeCents")),
        freeShippingThresholdCents: freeThreshold ? cents(freeThreshold) : null,
        cutoffMinutes: integer(formString(formData, "cutoffMinutes"), 0, 1439),
        deliveryPromiseMinutes: integer(formString(formData, "deliveryPromiseMinutes"), 5, 10080),
      },
      audit,
    );
    revalidatePath("/admin/logistica");
    updateTag("storefront:shipping");
    return actionSuccess(
      id
        ? "Zona de entrega propia actualizada con control optimista."
        : "Zona de entrega propia creada y disponible para cotización.",
    );
  } catch (error) {
    return failure(error, values);
  }
}

export async function archiveDeliveryZoneAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = safeSnapshot(formData);
  try {
    const audit = await authorize(formData, ["zoneId", "expectedUpdatedAt"], true);
    await new LocalDeliveryService(getDatabase()).archive(
      z.string().uuid().parse(formString(formData, "zoneId")),
      new Date(z.string().datetime().parse(formString(formData, "expectedUpdatedAt"))),
      audit,
    );
    revalidatePath("/admin/logistica");
    updateTag("storefront:shipping");
    return actionSuccess("Zona archivada sin alterar envíos históricos.");
  } catch (error) {
    return failure(error, values);
  }
}

const originAddressSchema = z
  .string()
  .trim()
  .min(5, "Ingresa una dirección de despacho de al menos 5 caracteres.")
  .max(200, "La dirección no puede superar 200 caracteres.")
  .regex(/^[^\u0000-\u001f\u007f]+$/, "La dirección no puede contener caracteres de control.");

const originPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+57[0-9]{10}$/, "Ingresa un teléfono colombiano válido de 10 dígitos.");

export async function updateOriginLocationAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize(formData, [
      "locationId",
      "municipalityCode",
      "addressLine1",
      "phoneE164",
    ]);
    const locationId = z.string().uuid().parse(formString(formData, "locationId"));
    const municipalityCode = z
      .string()
      .trim()
      .regex(/^[0-9]{5}$/)
      .parse(formString(formData, "municipalityCode"));
    const addressLine1 = originAddressSchema.parse(formString(formData, "addressLine1"));
    const rawPhoneDigits = formString(formData, "phoneE164").replace(/\D/g, "");
    const normalizedPhone =
      rawPhoneDigits.length === 10
        ? `+57${rawPhoneDigits}`
        : rawPhoneDigits.length === 12 && rawPhoneDigits.startsWith("57")
          ? `+${rawPhoneDigits}`
          : formString(formData, "phoneE164").trim();
    const phoneE164 = originPhoneSchema.parse(normalizedPhone);
    const db = getDatabase();
    const municipality = await db.daneMunicipality.findUnique({
      where: { code: municipalityCode },
      select: { code: true, departmentCode: true },
    });
    if (!municipality) {
      return actionError("Selecciona un municipio DANE válido.");
    }
    const existing = await db.stockLocation.findFirst({
      where: {
        id: locationId,
        deletedAt: null,
        type: { in: ["LOCAL_MAIN", "CLICK_COLLECT"] },
      },
      select: { id: true, code: true },
    });
    if (!existing) {
      return actionError("La bodega seleccionada no está disponible.");
    }
    await db.$transaction(async (tx) => {
      await assertAdminActorInTransaction(tx, audit.actorAdminUserId, "fulfillment:write");
      await tx.stockLocation.update({
        where: { id: existing.id },
        data: {
          departmentCode: municipality.departmentCode,
          municipalityCode: municipality.code,
          addressLine1,
          phoneE164,
        },
      });
      await tx.adminActionLog.create({
        data: {
          actorAdminUserId: audit.actorAdminUserId,
          action: "STOCK_LOCATION_ORIGIN_UPDATED",
          targetType: "StockLocation",
          targetId: existing.id,
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          userAgentHash: audit.userAgentHash ?? null,
          metadata: {
            code: existing.code,
            departmentCode: municipality.departmentCode,
            municipalityCode: municipality.code,
          },
        },
      });
    });
    revalidatePath("/admin/logistica");
    return actionSuccess("Datos de despacho de la bodega actualizados para Aveonline.");
  } catch (error) {
    return failure(error, {});
  }
}

export async function syncOriginFromAveonlineAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let revealed: Uint8Array | undefined;
  try {
    const audit = await authorize(formData, ["locationId"]);
    const db = getDatabase();
    await consumeOperationRateLimit(db, {
      operation: "admin.logistics.aveonline.sync-origin",
      subject: { type: "IP" },
      ipHash: audit.ipHash,
      limit: 15,
      windowSeconds: 60,
    });
    const locationId = z.string().uuid().parse(formString(formData, "locationId"));
    const existing = await db.stockLocation.findFirst({
      where: {
        id: locationId,
        deletedAt: null,
        type: { in: ["LOCAL_MAIN", "CLICK_COLLECT"] },
      },
      select: { id: true, code: true },
    });
    if (!existing) {
      return actionError("La bodega seleccionada no está disponible.");
    }
    const environment = getIntegrationEnvironment();
    const vault = getIntegrationCredentialVault(db).forSystemProvider("aveonline");
    const listed = await vault.list({ limit: 100 });
    const activeCredentials = listed.items.filter(
      (item) => item.provider === "aveonline" && !item.revokedAt,
    );
    if (activeCredentials.length === 0) {
      return actionError(
        `No hay una credencial activa de Aveonline en ${environment}. Conéctala primero en Integraciones.`,
      );
    }
    if (activeCredentials.length > 1 || listed.items.length === 100) {
      return actionError(
        `Existen múltiples credenciales activas de Aveonline en ${environment}. Revoca las duplicadas antes de sincronizar.`,
      );
    }
    const activeCredential = activeCredentials[0]!;
    revealed = await vault.reveal(activeCredential.id);
    const credentials = parseAveonlineCredentials(revealed, environment);
    const agentDirectory = await new AveonlineShippingProvider(credentials, {
      allowLoopback: environment === IntegrationEnvironment.LOCAL,
      timeoutMs: 10_000,
    }).listAgents();
    const agent = agentDirectory.resolvedAgent;
    if (!agent) {
      return actionError(
        "La cuenta de Aveonline no reportó agentes activos. Crea un agente en Aveonline o completa el origen manualmente.",
      );
    }
    const missingFields: string[] = [];
    const parsedAddress = agent.addressLine1
      ? originAddressSchema.safeParse(agent.addressLine1)
      : null;
    if (!parsedAddress?.success) {
      missingFields.push("dirección física válida (mínimo 5 caracteres)");
    }
    const parsedPhone = agent.phoneE164 ? originPhoneSchema.safeParse(agent.phoneE164) : null;
    if (!parsedPhone?.success) {
      missingFields.push("teléfono colombiano de 10 dígitos");
    }
    const municipalities = await db.daneMunicipality.findMany({
      select: {
        code: true,
        name: true,
        departmentCode: true,
        department: { select: { name: true } },
      },
    });
    const daneCandidates: AveonlineDaneCandidate[] = municipalities.map((entry) => ({
      code: entry.code,
      name: entry.name,
      departmentCode: entry.departmentCode,
      departmentName: entry.department.name,
    }));
    const resolvedMunicipality = agent.cityRaw
      ? resolveDaneFromAveonlineCity(agent.cityRaw, daneCandidates)
      : null;
    if (!resolvedMunicipality) {
      missingFields.push("ciudad resoluble contra el catálogo DANE");
    }
    if (
      missingFields.length > 0 ||
      !parsedAddress?.success ||
      !parsedPhone?.success ||
      !resolvedMunicipality
    ) {
      return actionError(
        `El agente #${agent.id} (${agent.name}) en Aveonline no trae ${missingFields.join(", ")}. Ajústalo en Aveonline o usa «Editar manualmente».`,
      );
    }
    await db.$transaction(async (tx) => {
      await assertAdminActorInTransaction(tx, audit.actorAdminUserId, "fulfillment:write");
      await tx.stockLocation.update({
        where: { id: existing.id },
        data: {
          departmentCode: resolvedMunicipality.departmentCode,
          municipalityCode: resolvedMunicipality.code,
          addressLine1: parsedAddress.data,
          phoneE164: parsedPhone.data,
        },
      });
      await tx.adminActionLog.create({
        data: {
          actorAdminUserId: audit.actorAdminUserId,
          action: "STOCK_LOCATION_ORIGIN_SYNCED_AVEONLINE",
          targetType: "StockLocation",
          targetId: existing.id,
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          userAgentHash: audit.userAgentHash ?? null,
          metadata: {
            code: existing.code,
            agentId: agent.id,
            agentIsPrincipal: agent.isPrincipal,
            departmentCode: resolvedMunicipality.departmentCode,
            municipalityCode: resolvedMunicipality.code,
          },
        },
      });
    });
    revalidatePath("/admin/logistica");
    return actionSuccess(
      `Bodega ${existing.code} sincronizada con el agente #${agent.id} (${agent.name}) en ${resolvedMunicipality.name}, ${resolvedMunicipality.departmentName} (${resolvedMunicipality.code}).`,
    );
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return actionError(
        `Has realizado demasiadas sincronizaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
      );
    }
    if (error instanceof ShippingProviderError) {
      if (error.code === "HTTP_ERROR") {
        return actionError(
          "Aveonline rechazó las credenciales al consultar los agentes. Revisa la conexión en Integraciones.",
        );
      }
      return actionError(
        "No pudimos consultar los agentes en Aveonline en este momento. Inténtalo de nuevo en unos segundos.",
      );
    }
    return failure(error, {});
  } finally {
    revealed?.fill(0);
  }
}

async function mutateShippingConfig(
  audit: Awaited<ReturnType<typeof authorize>>,
  actionName: string,
  mutator: (current: ShippingOperationalConfig) =>
    | {
        readonly ok: true;
        readonly next: ShippingOperationalConfig;
        readonly metadata: Record<string, unknown>;
        readonly message: string;
      }
    | { readonly ok: false; readonly message: string },
): Promise<ActionState> {
  const db = getDatabase();
  const defaultOwnLabel = `Envío propio ${storeConfig.name}`;
  const outcome = await db.$transaction(async (tx) => {
    const actor = await assertAdminActorInTransaction(
      tx,
      audit.actorAdminUserId,
      "fulfillment:write",
    );
    if (!canManageDeliveryZones(actor.role)) throw new AdminActorAuthorizationError();
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('store-settings-default'))`;
    const existing = await tx.storeSettings.findUnique({
      where: { key: "default" },
      select: { id: true, shippingConfig: true },
    });
    const current = parseShippingOperationalConfig(existing?.shippingConfig, defaultOwnLabel);
    const result = mutator(current);
    if (!result.ok) return result;

    const jsonPayload: Prisma.InputJsonValue = {
      disabledCarriers: [...result.next.disabledCarriers],
      carrierRules: Object.fromEntries(
        Object.entries(result.next.carrierRules).map(([key, rule]) => [
          key,
          {
            minWeightKg: rule.minWeightKg,
            maxWeightKg: rule.maxWeightKg,
            note: rule.note,
          },
        ]),
      ),
      ownCarrier: {
        enabled: result.next.ownCarrier.enabled,
        label: result.next.ownCarrier.label,
        priceCents: result.next.ownCarrier.priceCents,
        freeShippingThresholdCents: result.next.ownCarrier.freeShippingThresholdCents,
        cutoffHour: result.next.ownCarrier.cutoffHour,
        codEnabled: result.next.ownCarrier.codEnabled,
        zones: Object.fromEntries(
          Object.entries(result.next.ownCarrier.zones).map(([city, list]) => [city, [...list]]),
        ),
      },
    };

    const saved = await tx.storeSettings.upsert({
      where: { key: "default" },
      create: {
        key: "default",
        taxRegime: storeConfig.tax.regime,
        annualRevenueAlertUvt: 3500,
        currency: storeConfig.currency,
        timeZone: storeConfig.timeZone,
        orderNumberPrefix: storeConfig.orderNumber.prefix,
        orderNumberPadding: 4,
        shippingConfig: jsonPayload,
        updatedByAdminUserId: audit.actorAdminUserId,
      },
      update: {
        shippingConfig: jsonPayload,
        updatedByAdminUserId: audit.actorAdminUserId,
      },
      select: { id: true },
    });

    await tx.adminActionLog.create({
      data: {
        actorAdminUserId: audit.actorAdminUserId,
        action: actionName,
        targetType: "StoreSettings",
        targetId: saved.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        userAgentHash: audit.userAgentHash ?? null,
        metadata: result.metadata as Prisma.InputJsonValue,
      },
    });
    return result;
  });

  if (!outcome.ok) {
    return actionError(outcome.message);
  }
  revalidatePath("/admin/logistica");
  revalidatePath("/checkout");
  updateTag("storefront:shipping");
  return actionSuccess(outcome.message);
}

export async function toggleOwnCarrierAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize(formData, ["enabled"], true);
    const enabled = z.enum(["true", "false"]).parse(formString(formData, "enabled")) === "true";
    return await mutateShippingConfig(audit, "SHIPPING_OWN_CARRIER_TOGGLED", (current) => {
      const zoneCount = countOwnCarrierZones(current.ownCarrier.zones);
      if (enabled && zoneCount === 0) {
        return {
          ok: false,
          message:
            "Selecciona y guarda al menos una localidad de cobertura antes de activar el envío propio.",
        };
      }
      return {
        ok: true,
        next: {
          ...current,
          ownCarrier: {
            ...current.ownCarrier,
            enabled,
          },
        },
        metadata: {
          before: { enabled: current.ownCarrier.enabled },
          after: { enabled, zoneCount },
        },
        message: enabled
          ? "Envío propio activado en el checkout para las localidades configuradas."
          : "Envío propio desactivado. Ya no se ofrecerá en el checkout.",
      };
    });
  } catch (error) {
    return failure(error, {});
  }
}

export async function saveOwnCarrierConfigAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize(
      formData,
      [
        "enabled",
        "label",
        "priceCents",
        "freeShippingThresholdCents",
        "cutoffHour",
        "codEnabled",
        "zonesJson",
      ],
      true,
    );
    const enabled = z.enum(["true", "false"]).parse(formString(formData, "enabled")) === "true";
    const label = z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[^\u0000-\u001f\u007f]+$/)
      .parse(formString(formData, "label"));
    const priceCents = cents(formString(formData, "priceCents")).toString();
    const rawFreeThreshold = formString(formData, "freeShippingThresholdCents").trim();
    const freeShippingThresholdCents = rawFreeThreshold ? cents(rawFreeThreshold).toString() : null;
    if (freeShippingThresholdCents !== null && BigInt(freeShippingThresholdCents) === 0n) {
      return actionError(
        "El umbral de envío gratis debe ser mayor a $0 o quedar vacío para desactivarlo.",
      );
    }
    const cutoffHour = integer(formString(formData, "cutoffHour"), 0, 23);
    const codEnabled =
      z.enum(["true", "false"]).parse(formString(formData, "codEnabled")) === "true";
    const parsedZones = z
      .record(z.string().regex(/^[0-9]{5}$/), z.array(z.string().min(2).max(60)).max(200))
      .parse(
        JSON.parse(
          z
            .string()
            .max(100_000)
            .parse(formString(formData, "zonesJson") || "{}"),
        ),
      );
    const validatedZoneEntries: Array<readonly [string, string[]]> = [];
    for (const [cityCode, rawZones] of Object.entries(parsedZones)) {
      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const zoneCode of rawZones) {
        const matched = getCityZone(cityCode, zoneCode);
        if (matched && !seen.has(matched.code)) {
          seen.add(matched.code);
          cleaned.push(matched.code);
        }
      }
      if (cleaned.length > 0) {
        validatedZoneEntries.push([cityCode, cleaned]);
      }
    }
    const validatedZones: Record<string, string[]> = Object.fromEntries(validatedZoneEntries);
    const totalZones = countOwnCarrierZones(validatedZones);
    if (enabled && totalZones === 0) {
      return actionError(
        "Selecciona al menos una localidad de cobertura para mantener activo el envío propio.",
      );
    }
    return await mutateShippingConfig(audit, "SHIPPING_OWN_CARRIER_UPDATED", (current) => ({
      ok: true,
      next: {
        ...current,
        ownCarrier: {
          enabled: enabled && totalZones > 0,
          label,
          priceCents,
          freeShippingThresholdCents,
          cutoffHour,
          codEnabled,
          zones: validatedZones,
        },
      },
      metadata: {
        enabled: enabled && totalZones > 0,
        priceCents,
        freeShippingThresholdCents,
        cutoffHour,
        codEnabled,
        zoneCount: totalZones,
      },
      message:
        totalZones > 0
          ? `Configuración de envío propio guardada (${totalZones} ${totalZones === 1 ? "localidad" : "localidades"} cubiertas).`
          : "Configuración de envío propio guardada (inactivo hasta elegir localidades).",
    }));
  } catch (error) {
    return failure(error, {});
  }
}

export async function toggleAveonlineCarrierAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize(formData, ["carrierKey", "enabled"], true);
    const carrierKey = normalizeCarrierKey(
      z.string().trim().min(1).max(80).parse(formString(formData, "carrierKey")),
    );
    if (!carrierKey) {
      return actionError("La transportadora seleccionada no es válida.");
    }
    const enabled = z.enum(["true", "false"]).parse(formString(formData, "enabled")) === "true";
    return await mutateShippingConfig(audit, "SHIPPING_CARRIER_TOGGLED", (current) => {
      const nextSet = new Set(current.disabledCarriers);
      if (enabled) nextSet.delete(carrierKey);
      else nextSet.add(carrierKey);
      return {
        ok: true,
        next: {
          ...current,
          disabledCarriers: [...nextSet],
        },
        metadata: { carrierKey, enabled },
        message: enabled
          ? "Transportadora habilitada nuevamente para cotizaciones en checkout."
          : "Transportadora pausada en checkout. Puedes reactivarla cuando quieras.",
      };
    });
  } catch (error) {
    return failure(error, {});
  }
}

function parseOptionalWeightInput(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return null;
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(trimmed)) {
    throw new TypeError("Weight must be a valid non-negative decimal number.");
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 10_000) {
    throw new RangeError("Weight out of range.");
  }
  return Math.round(value * 100) / 100;
}

export async function saveAveonlineCarrierRuleAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const audit = await authorize(
      formData,
      ["carrierKey", "minWeightKg", "maxWeightKg", "note"],
      true,
    );
    const carrierKey = normalizeCarrierKey(
      z.string().trim().min(1).max(80).parse(formString(formData, "carrierKey")),
    );
    if (!carrierKey) {
      return actionError("La transportadora seleccionada no es válida.");
    }
    const minWeightKg = parseOptionalWeightInput(formString(formData, "minWeightKg"));
    const maxWeightKg = parseOptionalWeightInput(formString(formData, "maxWeightKg"));
    if (minWeightKg !== null && maxWeightKg !== null && maxWeightKg < minWeightKg) {
      return actionError("El peso máximo (kg) debe ser mayor o igual al peso mínimo.");
    }
    const rawNote = formString(formData, "note")
      .replace(/[\r\n\t]+/g, " ")
      .trim();
    if (/[\u0000-\u001f\u007f]/.test(rawNote) || rawNote.length > 200) {
      return actionError("La nota operativa debe tener máximo 200 caracteres imprimibles.");
    }
    const note = rawNote || null;

    return await mutateShippingConfig(audit, "SHIPPING_CARRIER_RULE_UPDATED", (current) => {
      const nextRules: Record<string, ShippingCarrierRule> = { ...current.carrierRules };
      if (minWeightKg === null && maxWeightKg === null && note === null) {
        delete nextRules[carrierKey];
      } else {
        nextRules[carrierKey] = { minWeightKg, maxWeightKg, note };
      }
      return {
        ok: true,
        next: {
          ...current,
          carrierRules: nextRules,
        },
        metadata: { carrierKey, minWeightKg, maxWeightKg, hasNote: note !== null },
        message: "Reglas de peso y nota operativa guardadas para la transportadora.",
      };
    });
  } catch (error) {
    return failure(error, {});
  }
}
