import { createHmac, timingSafeEqual } from "node:crypto";

import { STANDARD_CARRIER_CODE } from "@mundonettech/core";

import { getSessionHmacSecret } from "./env";

const SHIPPING_OFFERS_TOKEN_VERSION = 2;
const SHIPPING_OFFERS_TTL_MS = 15 * 60_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SerializedShippingOffer {
  readonly quoteId: string;
  readonly carrierCode: string;
  readonly carrierName: string;
  readonly carrierId: string;
  readonly originLocationId?: string;
  readonly originMunicipalityCode?: string;
  readonly credentialId?: string;
  readonly credentialVersion?: number;
  readonly shippingCents: string;
  readonly totalCents: string;
  readonly deliveryDays: number;
  readonly deliveryPromiseAt: string;
  readonly codEligible: boolean;
  readonly isOwnCarrier: boolean;
  readonly estimated: boolean;
  readonly cutoffHour: number | null;
  readonly note: string | null;
  readonly reviewFingerprint: string;
  readonly codTerms?: {
    readonly quoteId: string;
    readonly shippingCents: string;
    readonly totalCents: string;
    readonly deliveryPromiseAt: string;
    readonly reviewFingerprint: string;
  };
}

export interface SealedShippingOffersPayload {
  readonly v: typeof SHIPPING_OFFERS_TOKEN_VERSION;
  readonly cartId: string;
  readonly municipalityCode: string;
  readonly localityCode: string;
  readonly exp: number;
  readonly offers: readonly SerializedShippingOffer[];
}

function signPayload(encodedPayload: string, secret: Uint8Array): string {
  return createHmac("sha256", secret)
    .update(`shipping-offers:v2:${encodedPayload}`, "utf8")
    .digest("base64url");
}

export function signShippingOffersToken(
  input: {
    readonly cartId: string;
    readonly municipalityCode: string;
    readonly localityCode: string;
    readonly offers: readonly SerializedShippingOffer[];
    readonly nowMs?: number;
  },
  secretOverride?: Uint8Array,
): string {
  const secret = secretOverride ?? getSessionHmacSecret();
  const payload: SealedShippingOffersPayload = {
    v: SHIPPING_OFFERS_TOKEN_VERSION,
    cartId: input.cartId,
    municipalityCode: input.municipalityCode,
    localityCode: input.localityCode,
    exp: (input.nowMs ?? Date.now()) + SHIPPING_OFFERS_TTL_MS,
    offers: input.offers,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

export function verifyShippingOffersToken(
  token: string,
  expected: {
    readonly cartId: string;
    readonly municipalityCode: string;
    readonly localityCode: string;
    readonly nowMs?: number;
  },
  secretOverride?: Uint8Array,
): SealedShippingOffersPayload | null {
  if (typeof token !== "string" || token.length < 20 || token.length > 32_000) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encoded, providedSig] = parts;
  const secret = secretOverride ?? getSessionHmacSecret();
  const expectedSig = signPayload(encoded, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Partial<SealedShippingOffersPayload>;
    if (record.v !== SHIPPING_OFFERS_TOKEN_VERSION) return null;
    if (typeof record.exp !== "number" || !Number.isFinite(record.exp)) return null;
    if (record.exp <= (expected.nowMs ?? Date.now())) return null;
    if (record.cartId !== expected.cartId) return null;
    if (record.municipalityCode !== expected.municipalityCode) return null;
    if ((record.localityCode ?? "") !== expected.localityCode) return null;
    if (!Array.isArray(record.offers) || record.offers.length === 0 || record.offers.length > 50) {
      return null;
    }
    for (const offer of record.offers) {
      if (
        !offer ||
        typeof offer !== "object" ||
        typeof offer.quoteId !== "string" ||
        offer.quoteId.length < 1 ||
        offer.quoteId.length > 120 ||
        typeof offer.carrierCode !== "string" ||
        offer.carrierCode.length < 2 ||
        offer.carrierCode.length > 60 ||
        typeof offer.carrierName !== "string" ||
        offer.carrierName.length < 2 ||
        offer.carrierName.length > 120 ||
        typeof offer.carrierId !== "string" ||
        offer.carrierId.length < 1 ||
        offer.carrierId.length > 30 ||
        typeof offer.shippingCents !== "string" ||
        !/^[0-9]{1,19}$/.test(offer.shippingCents) ||
        typeof offer.totalCents !== "string" ||
        !/^[0-9]{1,19}$/.test(offer.totalCents) ||
        typeof offer.deliveryPromiseAt !== "string" ||
        !Number.isFinite(Date.parse(offer.deliveryPromiseAt)) ||
        typeof offer.deliveryDays !== "number" ||
        !Number.isInteger(offer.deliveryDays) ||
        offer.deliveryDays < 0 ||
        offer.deliveryDays > 60 ||
        typeof offer.codEligible !== "boolean" ||
        typeof offer.isOwnCarrier !== "boolean" ||
        typeof offer.estimated !== "boolean" ||
        (offer.cutoffHour !== null &&
          (typeof offer.cutoffHour !== "number" ||
            !Number.isInteger(offer.cutoffHour) ||
            offer.cutoffHour < 0 ||
            offer.cutoffHour > 23)) ||
        (offer.note !== null && (typeof offer.note !== "string" || offer.note.length > 500)) ||
        (offer.codEligible && offer.estimated) ||
        (offer.carrierCode === STANDARD_CARRIER_CODE && offer.codEligible) ||
        BigInt(offer.totalCents) < BigInt(offer.shippingCents) ||
        (offer.originLocationId !== undefined &&
          (typeof offer.originLocationId !== "string" ||
            !UUID_PATTERN.test(offer.originLocationId))) ||
        (offer.originMunicipalityCode !== undefined &&
          (typeof offer.originMunicipalityCode !== "string" ||
            !/^[0-9]{5}$/.test(offer.originMunicipalityCode))) ||
        (offer.credentialId !== undefined &&
          (typeof offer.credentialId !== "string" || !UUID_PATTERN.test(offer.credentialId))) ||
        (offer.credentialVersion !== undefined &&
          (typeof offer.credentialVersion !== "number" ||
            !Number.isSafeInteger(offer.credentialVersion) ||
            offer.credentialVersion < 1)) ||
        (offer.quoteId.startsWith("aveonline:") &&
          (!offer.originLocationId ||
            !offer.originMunicipalityCode ||
            !offer.credentialId ||
            offer.credentialVersion === undefined)) ||
        typeof offer.reviewFingerprint !== "string" ||
        !/^[0-9a-f]{64}$/.test(offer.reviewFingerprint)
      ) {
        return null;
      }
      const codTerms = offer.codTerms;
      if (
        offer.codEligible &&
        !offer.isOwnCarrier &&
        offer.carrierCode !== STANDARD_CARRIER_CODE &&
        codTerms === undefined
      ) {
        return null;
      }
      if (codTerms !== undefined) {
        if (
          !offer.codEligible ||
          !codTerms ||
          typeof codTerms !== "object" ||
          typeof codTerms.quoteId !== "string" ||
          codTerms.quoteId.length < 1 ||
          codTerms.quoteId.length > 120 ||
          typeof codTerms.shippingCents !== "string" ||
          !/^[0-9]{1,19}$/.test(codTerms.shippingCents) ||
          typeof codTerms.totalCents !== "string" ||
          !/^[0-9]{1,19}$/.test(codTerms.totalCents) ||
          BigInt(codTerms.totalCents) < BigInt(codTerms.shippingCents) ||
          (codTerms.quoteId.startsWith("aveonline:") &&
            codTerms.quoteId !== `aveonline:${offer.carrierId}:cod:${codTerms.totalCents}`) ||
          typeof codTerms.deliveryPromiseAt !== "string" ||
          !Number.isFinite(Date.parse(codTerms.deliveryPromiseAt)) ||
          typeof codTerms.reviewFingerprint !== "string" ||
          !/^[0-9a-f]{64}$/.test(codTerms.reviewFingerprint)
        ) {
          return null;
        }
      }
    }
    return record as SealedShippingOffersPayload;
  } catch {
    return null;
  }
}
