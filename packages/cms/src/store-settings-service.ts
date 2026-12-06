import { randomUUID } from "node:crypto";

import { maskEmail, maskName, sanitizeAuditValue } from "@mundonettech/core";
import {
  assertAdminActorInTransaction,
  inInventoryTransaction,
  Prisma,
  PrismaClient,
  type StoreSettings,
} from "@mundonettech/db";

import type { CmsAudit } from "./cms-service.js";
import { CmsValidationError } from "./cms-service.js";
import { parseStorefrontConfig, type StorefrontConfigData } from "./storefront-config.js";

export interface StoreSettingsInput {
  readonly taxRegime: "NO_RESPONSABLE_IVA" | "RESPONSABLE_IVA";
  readonly annualRevenueAlertUvt: number;
  readonly currency: string;
  readonly timeZone: string;
  readonly orderNumberPrefix: string;
  readonly orderNumberPadding: number;
  readonly uvtValueCents: string;
  readonly uvtYear: number;
  readonly standardShippingCents: string;
  readonly deliveryPromiseDays: number;
  readonly reservationMinutes: number;
  readonly clickAndCollectEnabled: boolean;
  readonly localDeliveryEnabled: boolean;
  readonly codEnabled?: boolean;
  readonly whatsappE164?: string | null;
  readonly privacyPolicyVersion?: string;
  readonly storefrontConfig?: StorefrontConfigData;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ianaTimeZonePattern = /^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;
const whatsappE164Pattern = /^\+[1-9][0-9]{7,14}$/;

function cents(value: string, field: string, positive: boolean): bigint {
  if (typeof value !== "string" || !/^[0-9]{1,20}$/.test(value.trim())) {
    throw new CmsValidationError(`${field} must contain integer cents.`);
  }
  const parsed = BigInt(value.trim());
  if (parsed < (positive ? 1n : 0n) || parsed > 9_223_372_036_854_775_807n) {
    throw new CmsValidationError(`${field} must fit a non-negative INT8.`);
  }
  return parsed;
}

function validateSettings(input: StoreSettingsInput) {
  if (!["NO_RESPONSABLE_IVA", "RESPONSABLE_IVA"].includes(input.taxRegime)) {
    throw new CmsValidationError("Invalid tax regime.");
  }
  if (
    !Number.isSafeInteger(input.annualRevenueAlertUvt) ||
    input.annualRevenueAlertUvt < 1 ||
    input.annualRevenueAlertUvt > 2_147_483_647
  ) {
    throw new CmsValidationError("Annual revenue alert must be a positive 32-bit integer.");
  }
  const currency = input.currency.trim().toUpperCase();
  if (currency !== "COP") {
    throw new CmsValidationError("Store currency must be COP for integer-cent accounting.");
  }
  const timeZone = input.timeZone.trim();
  if (!timeZone || timeZone.length > 64 || !ianaTimeZonePattern.test(timeZone)) {
    throw new CmsValidationError("Invalid IANA time zone.");
  }
  try {
    new Intl.DateTimeFormat("es-CO", { timeZone }).format(0);
  } catch {
    throw new CmsValidationError("Invalid IANA time zone.");
  }
  const orderNumberPrefix = input.orderNumberPrefix.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9-]{0,11}$/.test(orderNumberPrefix)) {
    throw new CmsValidationError("Invalid order number prefix.");
  }
  if (
    !Number.isInteger(input.orderNumberPadding) ||
    input.orderNumberPadding < 1 ||
    input.orderNumberPadding > 12
  ) {
    throw new CmsValidationError("Order number padding must be between 1 and 12.");
  }
  if (!Number.isInteger(input.uvtYear) || input.uvtYear < 2000 || input.uvtYear > 9999) {
    throw new CmsValidationError("The UVT year must be a four-digit year.");
  }
  if (
    !Number.isInteger(input.deliveryPromiseDays) ||
    input.deliveryPromiseDays < 1 ||
    input.deliveryPromiseDays > 365
  ) {
    throw new CmsValidationError("Delivery promise must be between 1 and 365 calendar days.");
  }
  if (
    !Number.isInteger(input.reservationMinutes) ||
    input.reservationMinutes < 5 ||
    input.reservationMinutes > 10_080
  ) {
    throw new CmsValidationError("Stock reservation must be between 5 and 10080 minutes.");
  }
  if (
    typeof input.clickAndCollectEnabled !== "boolean" ||
    typeof input.localDeliveryEnabled !== "boolean" ||
    (input.codEnabled !== undefined && typeof input.codEnabled !== "boolean")
  ) {
    throw new CmsValidationError("Operational feature flags must be boolean.");
  }
  let whatsappE164: string | null | undefined;
  if (input.whatsappE164 !== undefined) {
    if (input.whatsappE164 === null) {
      whatsappE164 = null;
    } else if (typeof input.whatsappE164 !== "string") {
      throw new CmsValidationError("WhatsApp number must be a string or null.");
    } else if (input.whatsappE164.trim() === "") {
      whatsappE164 = null;
    } else {
      const cleaned = input.whatsappE164.trim().replace(/[\s()-]/g, "");
      if (!whatsappE164Pattern.test(cleaned)) {
        throw new CmsValidationError("WhatsApp number must use international E.164 format.");
      }
      whatsappE164 = cleaned;
    }
  }
  let privacyPolicyVersion: string | undefined;
  if (input.privacyPolicyVersion !== undefined) {
    if (typeof input.privacyPolicyVersion !== "string") {
      throw new CmsValidationError("Invalid privacy policy version.");
    }
    const trimmed = input.privacyPolicyVersion.trim();
    if (!trimmed || trimmed.length > 20 || !/^\d+\.\d+\.\d+$/.test(trimmed)) {
      throw new CmsValidationError(
        "Invalid privacy policy version. Use semantic versioning (e.g. 1.2.0).",
      );
    }
    privacyPolicyVersion = trimmed;
  }
  let storefrontConfig: Prisma.InputJsonValue | undefined;
  if (input.storefrontConfig !== undefined) {
    try {
      storefrontConfig = parseStorefrontConfig(input.storefrontConfig) as Prisma.InputJsonValue;
    } catch {
      throw new CmsValidationError("Invalid storefront configuration.");
    }
  }
  return {
    taxRegime: input.taxRegime,
    annualRevenueAlertUvt: input.annualRevenueAlertUvt,
    currency,
    timeZone,
    orderNumberPrefix,
    orderNumberPadding: input.orderNumberPadding,
    uvtValueCents: cents(input.uvtValueCents, "uvtValueCents", true),
    uvtYear: input.uvtYear,
    standardShippingCents: cents(input.standardShippingCents, "standardShippingCents", false),
    deliveryPromiseDays: input.deliveryPromiseDays,
    reservationMinutes: input.reservationMinutes,
    clickAndCollectEnabled: input.clickAndCollectEnabled,
    localDeliveryEnabled: input.localDeliveryEnabled,
    ...(input.codEnabled !== undefined ? { codEnabled: input.codEnabled } : {}),
    ...(whatsappE164 !== undefined ? { whatsappE164 } : {}),
    ...(privacyPolicyVersion !== undefined ? { privacyPolicyVersion } : {}),
    ...(storefrontConfig !== undefined ? { storefrontConfig } : {}),
  };
}

type StoreSettingsRecord = Prisma.StoreSettingsGetPayload<{
  include: { updatedBy: { select: { id: true; displayName: true; email: true } } };
}>;

function summarizeStorefrontConfigForAudit(raw: Prisma.JsonValue): Prisma.JsonValue {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const copy: Prisma.JsonObject = { ...raw };
  const identity = copy.legalIdentity;
  if (typeof identity === "object" && identity !== null && !Array.isArray(identity)) {
    const idRecord = identity as Record<string, unknown>;
    copy.legalIdentity = {
      entityType: typeof idRecord.entityType === "string" ? idRecord.entityType : null,
      holderNameConfigured:
        typeof idRecord.holderName === "string" && idRecord.holderName.trim().length > 0,
      taxIdConfigured: typeof idRecord.taxId === "string" && idRecord.taxId.trim().length > 0,
      notificationAddressConfigured:
        typeof idRecord.notificationAddress === "string" &&
        idRecord.notificationAddress.trim().length > 0,
      city: typeof idRecord.city === "string" ? idRecord.city : null,
    };
  }
  return copy;
}

function settingsAuditState(settings: StoreSettings): Prisma.JsonObject {
  return {
    id: settings.id,
    taxRegime: settings.taxRegime,
    annualRevenueAlertUvt: settings.annualRevenueAlertUvt,
    currency: settings.currency,
    timeZone: settings.timeZone,
    orderNumberPrefix: settings.orderNumberPrefix,
    orderNumberPadding: settings.orderNumberPadding,
    uvtValueCents: settings.uvtValueCents.toString(),
    uvtYear: settings.uvtYear,
    deliveryCents: settings.standardShippingCents.toString(),
    deliveryPromiseDays: settings.deliveryPromiseDays,
    reservationMinutes: settings.reservationMinutes,
    clickAndCollectEnabled: settings.clickAndCollectEnabled,
    localDeliveryEnabled: settings.localDeliveryEnabled,
    codEnabled: settings.codEnabled,
    whatsappConfigured: settings.whatsappE164 !== null,
    privacyPolicyVersion: settings.privacyPolicyVersion,
    storefrontConfig: summarizeStorefrontConfigForAudit(settings.storefrontConfig),
  };
}

export class StoreSettingsService {
  constructor(private readonly db: PrismaClient) {}

  async get(): Promise<StoreSettingsRecord | null> {
    const settings = await this.db.storeSettings.findUnique({
      where: { key: "default" },
      include: { updatedBy: { select: { id: true, displayName: true, email: true } } },
    });
    if (!settings) return null;
    return {
      ...settings,
      updatedBy: settings.updatedBy
        ? {
            ...settings.updatedBy,
            displayName: maskName(settings.updatedBy.displayName),
            email: maskEmail(settings.updatedBy.email),
          }
        : null,
    };
  }

  async save(input: StoreSettingsInput, audit: CmsAudit): Promise<StoreSettings> {
    if (!uuidPattern.test(audit.actorAdminUserId)) {
      throw new CmsValidationError("actorAdminUserId must be a canonical UUID.");
    }
    if (audit.requestId !== undefined && !uuidPattern.test(audit.requestId)) {
      throw new CmsValidationError("requestId must be a canonical UUID.");
    }
    const settings = validateSettings(input);
    return inInventoryTransaction(this.db, async (tx) => {
      await assertAdminActorInTransaction(tx, audit.actorAdminUserId, "settings:write");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('store-settings-default'))`;
      const timeZone = await tx.$queryRaw<Array<{ supported: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = ${settings.timeZone}
        ) AS "supported"
      `;
      if (!timeZone[0]?.supported) {
        throw new CmsValidationError("The IANA time zone is not supported by PostgreSQL 17.");
      }
      const existing = await tx.storeSettings.findUnique({ where: { key: "default" } });
      const saved = await tx.storeSettings.upsert({
        where: { key: "default" },
        create: { key: "default", ...settings, updatedByAdminUserId: audit.actorAdminUserId },
        update: { ...settings, updatedByAdminUserId: audit.actorAdminUserId },
      });
      await tx.adminActionLog.create({
        data: {
          actorAdminUserId: audit.actorAdminUserId,
          action: "STORE_SETTINGS_UPDATED",
          targetType: "StoreSettings",
          targetId: saved.id,
          requestId: audit.requestId ?? randomUUID(),
          ipHash: audit.ipHash ? Uint8Array.from(audit.ipHash) : null,
          userAgentHash: audit.userAgentHash ? Uint8Array.from(audit.userAgentHash) : null,
          metadata: sanitizeAuditValue({
            before: existing ? settingsAuditState(existing) : null,
            after: settingsAuditState(saved),
          }) as Prisma.JsonObject,
        },
      });
      return saved;
    });
  }
}
