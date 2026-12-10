import { createHmac, timingSafeEqual } from "node:crypto";

import { getSessionHmacSecret } from "./env";

const SHIPPING_OFFERS_TOKEN_VERSION = 1;
const SHIPPING_OFFERS_TTL_MS = 15 * 60_000;

export interface SerializedShippingOffer {
  readonly quoteId: string;
  readonly carrierCode: string;
  readonly carrierName: string;
  readonly carrierId: string;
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
    .update(`shipping-offers:v1:${encodedPayload}`, "utf8")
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
        typeof offer.carrierCode !== "string" ||
        typeof offer.carrierName !== "string" ||
        typeof offer.carrierId !== "string" ||
        typeof offer.shippingCents !== "string" ||
        !/^[0-9]{1,19}$/.test(offer.shippingCents) ||
        typeof offer.deliveryDays !== "number" ||
        !Number.isInteger(offer.deliveryDays) ||
        offer.deliveryDays < 0 ||
        offer.deliveryDays > 60 ||
        typeof offer.codEligible !== "boolean" ||
        typeof offer.reviewFingerprint !== "string" ||
        !/^[0-9a-f]{64}$/.test(offer.reviewFingerprint)
      ) {
        return null;
      }
    }
    return record as SealedShippingOffersPayload;
  } catch {
    return null;
  }
}
