import { recordValue } from "./integration-utils.js";
import {
  ShippingProviderError,
  type AveonlineCarrierSummary,
  type AveonlineQuoteLocation,
  type PackedShippingPackage,
  type ShippingQuoteItem,
  type ShippingRateQuote,
} from "./shipping-types.js";

export const AVEONLINE_MIN_DECLARED_PESOS = 10_000n;
const MAX_LINEAR_STACK_CM = 60;
const FALLBACK_QUOTE_TTL_MS = 10 * 60_000;
const CARRIER_LIST_TTL_MS = 24 * 60 * 60_000;
const QUOTE_BREAKER_THRESHOLD = 4;
const QUOTE_BREAKER_COOLDOWN_MS = 45_000;
const MAX_CACHE_ENTRIES = 250;

export const aveonlineCarrierNames: Readonly<Record<string, string>> = {
  "29": "ENVIA",
  "33": "SERVIENTREGA",
  "1009": "COORDINADORA MERCANTIL",
  "1010": "TCC SA",
  "1016": "INTERRAPIDISIMO",
  "1018": "MENSAJEROS URBANOS",
  "1022": "SAFERBO",
  "1031": "GO ENVIOS",
  "1032": "TRANSPRENSA",
};

const aveonlineCarrierAliases: Readonly<Record<string, readonly string[]>> = {
  "29": ["ENVIA", "ENVIA COLVANES", "COLVANES"],
  "33": ["SERVIENTREGA", "SERVIENTREGA SA"],
  "1009": ["COORDINADORA", "COORDINADORA MERCANTIL", "COORDINADORA MERCANTIL SA"],
  "1010": ["TCC", "TCC SA", "TRANSPORTADORA COMERCIAL COLOMBIA"],
  "1016": ["INTERRAPIDISIMO", "INTER RAPIDISIMO", "INTERRAPIDISIMO SA"],
  "1018": ["MENSAJEROS URBANOS", "MENSAJEROSURBANOS"],
  "1022": ["SAFERBO", "SAFERBO SA"],
  "1031": ["GO ENVIOS", "GOENVIOS"],
  "1032": ["TRANSPRENSA", "TRANSPRENSA LTDA"],
};

export function normalizeAveonlineCarrierName(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/[^A-Za-z0-9]+/g, "")
    .toUpperCase();
}

export function aveonlineKnownAliasesForCarrierId(carrierId: string): readonly string[] {
  if (Object.hasOwn(aveonlineCarrierAliases, carrierId)) {
    return aveonlineCarrierAliases[carrierId]!.map(normalizeAveonlineCarrierName);
  }
  if (Object.hasOwn(aveonlineCarrierNames, carrierId)) {
    return [normalizeAveonlineCarrierName(aveonlineCarrierNames[carrierId]!)];
  }
  return [];
}

export function aveonlineKnownCarrierIdForName(normalizedName: string): string | null {
  if (!normalizedName) return null;
  for (const [id, aliases] of Object.entries(aveonlineCarrierAliases)) {
    if (aliases.some((alias) => normalizeAveonlineCarrierName(alias) === normalizedName)) {
      return id;
    }
  }
  return null;
}

export function declaredValueCentsToAveonlinePesos(
  amountCents: bigint,
  minimumPesos = AVEONLINE_MIN_DECLARED_PESOS,
): bigint {
  if (typeof amountCents !== "bigint" || amountCents < 0n) {
    throw new ShippingProviderError("Aveonline declared value cannot be negative.", "REJECTED");
  }
  if (amountCents === 0n) return minimumPesos;
  const roundedPesos = (amountCents + 50n) / 100n;
  return roundedPesos < minimumPesos ? minimumPesos : roundedPesos;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeCarrierSlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Packs a shopping cart into a single physical box compatible with Aveonline's
 * `cotizarDoble` contract (which ignores per-line `unidades` on quote and prints
 * `unidades` as separate physical labels).
 *
 * - Sorts each item's `[width, height, length]` ascending into `[thin, medium, major]`.
 * - Stacks along the thinnest dimension; if linear thickness exceeds 60 cm,
 *   redistributes the combined volume into a compact 3D cube.
 * - Enforces Aveonline's $10.000 COP integer pesos declared-value floor and 0.1 kg min weight.
 */
export function computePackedPackage(items: readonly ShippingQuoteItem[]): PackedShippingPackage {
  if (items.length === 0) {
    throw new ShippingProviderError(
      "At least one item is required to calculate package dimensions.",
      "REJECTED",
    );
  }
  let majorFaceCm = 1;
  let mediumFaceCm = 1;
  let stackedThicknessCm = 0;
  let totalVolumeCm3 = 0;
  let totalWeightGrams = 0;
  let totalUnits = 0;
  let totalDeclaredCents = 0n;

  for (const item of items) {
    const qty = Math.max(1, Math.trunc(item.quantity));
    const widthCm = Math.max(1, item.widthMillimeters / 10);
    const heightCm = Math.max(1, item.heightMillimeters / 10);
    const lengthCm = Math.max(1, item.lengthMillimeters / 10);
    const dims = [widthCm, heightCm, lengthCm].sort((a, b) => a - b);
    const thin = dims[0]!;
    const medium = dims[1]!;
    const major = dims[2]!;

    if (major > majorFaceCm) majorFaceCm = major;
    if (medium > mediumFaceCm) mediumFaceCm = medium;
    stackedThicknessCm += thin * qty;
    totalVolumeCm3 += thin * medium * major * qty;
    totalWeightGrams += Math.max(1, Math.trunc(item.weightGrams)) * qty;
    totalUnits += qty;
    if (item.lineDeclaredValueCents !== undefined) {
      if (item.lineDeclaredValueCents < 0n) {
        throw new ShippingProviderError(
          "Item lineDeclaredValueCents cannot be negative.",
          "REJECTED",
        );
      }
      totalDeclaredCents += item.lineDeclaredValueCents;
    } else {
      totalDeclaredCents +=
        (item.unitDeclaredValueCents > 0n ? item.unitDeclaredValueCents : 0n) * BigInt(qty);
    }
  }

  let heightCm: number;
  let widthCm: number;
  let lengthCm: number;

  if (stackedThicknessCm > MAX_LINEAR_STACK_CM && totalVolumeCm3 > 0) {
    const cubeSide = Math.ceil(Math.cbrt(totalVolumeCm3));
    heightCm = Math.max(roundOneDecimal(majorFaceCm), cubeSide);
    widthCm = Math.max(roundOneDecimal(mediumFaceCm), cubeSide);
    lengthCm = Math.max(1, roundOneDecimal(totalVolumeCm3 / (heightCm * widthCm)));
  } else {
    heightCm = Math.max(1, roundOneDecimal(majorFaceCm));
    widthCm = Math.max(1, roundOneDecimal(mediumFaceCm));
    lengthCm = Math.max(1, roundOneDecimal(stackedThicknessCm));
  }

  const weightKg = Math.max(0.1, roundOneDecimal(totalWeightGrams / 1000));
  const declaredPesosBigInt = declaredValueCentsToAveonlinePesos(
    totalDeclaredCents,
    AVEONLINE_MIN_DECLARED_PESOS,
  );
  const declaredValuePesos = Number(
    declaredPesosBigInt > BigInt(Number.MAX_SAFE_INTEGER)
      ? BigInt(Number.MAX_SAFE_INTEGER)
      : declaredPesosBigInt,
  );

  return {
    heightCm,
    widthCm,
    lengthCm,
    weightKg,
    declaredValuePesos,
    totalWeightGrams,
    totalUnits,
  };
}

export function formatAveonlineQuoteCity(location: AveonlineQuoteLocation): string {
  const clean = (value: string) =>
    value
      .normalize("NFD")
      .replaceAll(/[\u0300-\u036f]/g, "")
      .replaceAll(/\s*,?\s*D\.?\s*C\.?\s*/gi, " ")
      .replaceAll(/\s+/g, " ")
      .trim()
      .toUpperCase();
  let city = clean(location.municipalityName);
  let department = clean(location.departmentName);
  if (
    location.municipalityCode.trim() === "11001" ||
    city === "BOGOTA" ||
    department === "BOGOTA"
  ) {
    city = "BOGOTA";
    department = "CUNDINAMARCA";
  }
  return `${city}(${department})`;
}

export function buildAveonlineCotizarProductos(
  packed: PackedShippingPackage,
  items: readonly ShippingQuoteItem[],
): readonly Record<string, string | number>[] {
  const summaryName = items
    .map((item) => `${item.quantity}x ${item.title}`)
    .join(", ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 180);
  const firstRef = items[0]?.sku.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 60) || "CARRITO";
  return [
    {
      alto: packed.heightCm,
      largo: packed.lengthCm,
      ancho: packed.widthCm,
      peso: packed.weightKg,
      unidades: 1,
      nombre: summaryName || "Pedido",
      ref: firstRef,
      valorDeclarado: packed.declaredValuePesos,
    },
  ];
}

interface AveonlineQuoteResponseContext {
  readonly cashOnDelivery: boolean;
  readonly cashOnDeliveryCents: bigint;
  readonly merchandiseTotalCents: bigint;
  readonly declaredValuePesos: number;
  readonly carrierId: string | null;
}

function parseAveonlineIntegerPesos(value: unknown): bigint | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? BigInt(value) : null;
  }
  if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return null;
  try {
    return BigInt(value.trim());
  } catch {
    return null;
  }
}

function isPresentFieldValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function parseConsistentIntegerPesos(
  row: Record<string, unknown>,
  keys: readonly string[],
): { readonly present: boolean; readonly valid: boolean; readonly value: bigint | null } {
  let first: bigint | null = null;
  let present = false;
  for (const key of keys) {
    const raw = row[key];
    if (!isPresentFieldValue(raw)) continue;
    present = true;
    const parsed = parseAveonlineIntegerPesos(raw);
    if (parsed === null) return { present: true, valid: false, value: null };
    if (first !== null && first !== parsed) return { present: true, valid: false, value: null };
    first = parsed;
  }
  return { present, valid: true, value: first };
}

function isTruthyCodFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "1" || normalized === "true" || normalized === "si" || normalized === "sí"
    );
  }
  return false;
}

export function parseAveonlineQuoteResponse(
  data: Record<string, unknown>,
  context: AveonlineQuoteResponseContext,
): ShippingRateQuote[] {
  if (data.status !== "ok" || !Array.isArray(data.cotizaciones)) {
    throw new ShippingProviderError(
      "Aveonline did not return a valid shipping quote list.",
      data.status === "error" ? "REJECTED" : "INVALID_RESPONSE",
    );
  }
  const quotes: ShippingRateQuote[] = [];
  const seenIds = new Set<string>();
  const MAX_PARSED_QUOTES = 50;
  for (const entry of data.cotizaciones) {
    if (quotes.length >= MAX_PARSED_QUOTES) break;
    const row = recordValue(entry);
    if (!row) continue;
    if (String(row.numbererror ?? "").trim() !== "-0-") continue;
    const rawCarrierId =
      typeof row.codTransportadora === "string" || typeof row.codTransportadora === "number"
        ? String(row.codTransportadora).trim()
        : "";
    if (!rawCarrierId || !/^[A-Za-z0-9_-]{1,30}$/.test(rawCarrierId)) continue;
    if (isPresentFieldValue(row.idtransportador)) {
      const altId =
        typeof row.idtransportador === "string" || typeof row.idtransportador === "number"
          ? String(row.idtransportador).trim()
          : "";
      if (!altId || altId !== rawCarrierId) {
        throw new ShippingProviderError(
          "Aveonline quote returned contradictory carrier identifiers.",
          "INVALID_RESPONSE",
        );
      }
    }
    if (context.carrierId !== null && rawCarrierId !== context.carrierId) continue;
    const totalPesos = parseAveonlineIntegerPesos(row.total);
    if (totalPesos === null || totalPesos < 0n) continue;
    const rawName =
      typeof row.nombreTransportadora === "string"
        ? row.nombreTransportadora
            .replace(/[\u0000-\u001f\u007f]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 120)
        : "";
    if (rawName) {
      const normalizedReturned = normalizeAveonlineCarrierName(rawName);
      const knownAliases = aveonlineKnownAliasesForCarrierId(rawCarrierId);
      if (knownAliases.length > 0 && !knownAliases.includes(normalizedReturned)) {
        throw new ShippingProviderError(
          "Aveonline quote returned a carrier name that contradicts its carrier identifier.",
          "INVALID_RESPONSE",
        );
      }
      const mappedCarrierId = aveonlineKnownCarrierIdForName(normalizedReturned);
      if (mappedCarrierId !== null && mappedCarrierId !== rawCarrierId) {
        throw new ShippingProviderError(
          "Aveonline quote returned a carrier name belonging to another carrier identifier.",
          "INVALID_RESPONSE",
        );
      }
    }
    const carrierName = rawName || `Transportadora #${rawCarrierId}`;
    const carrierCode = normalizeCarrierSlug(carrierName) || `carrier-${rawCarrierId}`;
    const quoteId = context.cashOnDelivery
      ? `aveonline:${rawCarrierId}:cod:${context.cashOnDeliveryCents.toString()}`
      : `aveonline:${rawCarrierId}`;
    if (seenIds.has(quoteId)) {
      throw new ShippingProviderError(
        "Aveonline quote returned duplicate rows for the same carrier.",
        "INVALID_RESPONSE",
      );
    }
    seenIds.add(quoteId);
    const rawDays = Number(row.diasentrega);
    const deliveryDays = Number.isFinite(rawDays)
      ? Math.min(30, Math.max(0, Math.round(rawDays)))
      : 3;
    const shippingCents = totalPesos * 100n;
    const echoedCollection = parseConsistentIntegerPesos(row, [
      "valorrecaudo",
      "valorRecaudo",
      "recaudo",
    ]);
    let codEligible = false;
    if (context.cashOnDelivery) {
      const declaredValuePesos = parseAveonlineIntegerPesos(row.valoracion);
      const subtotalPesos = parseAveonlineIntegerPesos(row.valorTotal);
      const collectionFeesPesos = parseAveonlineIntegerPesos(row.valorOtrosRecaudos);
      codEligible =
        row.contraentrega === true &&
        declaredValuePesos === BigInt(context.declaredValuePesos) &&
        subtotalPesos !== null &&
        subtotalPesos >= 0n &&
        collectionFeesPesos !== null &&
        collectionFeesPesos >= 0n &&
        totalPesos === subtotalPesos + collectionFeesPesos &&
        echoedCollection.present &&
        echoedCollection.valid &&
        echoedCollection.value !== null &&
        echoedCollection.value * 100n === context.cashOnDeliveryCents &&
        context.cashOnDeliveryCents === context.merchandiseTotalCents + shippingCents;
    } else {
      if (isTruthyCodFlag(row.contraentrega)) {
        throw new ShippingProviderError(
          "Aveonline returned a COD tariff in response to a prepaid quote.",
          "INVALID_RESPONSE",
        );
      }
      if (echoedCollection.present && (!echoedCollection.valid || echoedCollection.value !== 0n)) {
        throw new ShippingProviderError(
          "Aveonline returned a non-zero COD collection amount on a prepaid quote.",
          "INVALID_RESPONSE",
        );
      }
      if (isPresentFieldValue(row.valoracion)) {
        const declaredValuePesos = parseAveonlineIntegerPesos(row.valoracion);
        if (declaredValuePesos !== BigInt(context.declaredValuePesos)) {
          throw new ShippingProviderError(
            "Aveonline prepaid quote declared valuation did not match the requested value.",
            "INVALID_RESPONSE",
          );
        }
      }
      if (isPresentFieldValue(row.valorTotal) && isPresentFieldValue(row.valorOtrosRecaudos)) {
        const subtotalPesos = parseAveonlineIntegerPesos(row.valorTotal);
        const otherFeesPesos = parseAveonlineIntegerPesos(row.valorOtrosRecaudos);
        if (
          subtotalPesos === null ||
          subtotalPesos < 0n ||
          otherFeesPesos === null ||
          otherFeesPesos < 0n ||
          totalPesos !== subtotalPesos + otherFeesPesos
        ) {
          throw new ShippingProviderError(
            "Aveonline prepaid quote totals are internally inconsistent.",
            "INVALID_RESPONSE",
          );
        }
      }
    }
    quotes.push({
      carrierCode,
      carrierName,
      carrierId: rawCarrierId,
      quoteId,
      shippingCents,
      deliveryDays,
      codEligible,
      isOwnCarrier: false,
      estimated: false,
    });
  }
  return quotes;
}

export function parseAveonlineCarriersResponse(
  data: Record<string, unknown>,
): AveonlineCarrierSummary[] {
  if (data.status !== "ok" || !Array.isArray(data.transportadoras)) {
    throw new ShippingProviderError(
      "Aveonline returned an invalid carriers list payload.",
      data.status === "error" ? "REJECTED" : "INVALID_RESPONSE",
    );
  }
  const carriers: AveonlineCarrierSummary[] = [];
  const seen = new Set<string>();
  for (const entry of data.transportadoras) {
    const row = recordValue(entry);
    if (!row) continue;
    const id =
      typeof row.id === "string" || typeof row.id === "number" ? String(row.id).trim() : "";
    if (!id || !/^[A-Za-z0-9_-]{1,30}$/.test(id) || seen.has(id)) continue;
    const rawName =
      typeof row.text === "string" ? row.text : typeof row.nombre === "string" ? row.nombre : "";
    const name = rawName
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    if (!name) continue;
    seen.add(id);
    carriers.push({
      id,
      code: normalizeCarrierSlug(name) || `carrier-${id}`,
      name,
    });
  }
  return carriers;
}

interface QuoteBreakerState {
  failures: number;
  openUntil: number;
}

interface CachedQuotesEntry {
  readonly quotes: readonly ShippingRateQuote[];
  readonly expiresAt: number;
}

interface CachedCarriersEntry {
  readonly carriers: readonly AveonlineCarrierSummary[];
  readonly expiresAt: number;
}

const quoteBreakers = new Map<string, QuoteBreakerState>();
const lastGoodQuotesCache = new Map<string, CachedQuotesEntry>();
const carrierDirectoryCache = new Map<string, CachedCarriersEntry>();

export function isQuoteBreakerOpen(companyId: string, nowMs: number): boolean {
  const state = quoteBreakers.get(companyId);
  if (!state) return false;
  if (state.openUntil > nowMs) return true;
  if (state.openUntil > 0 && state.openUntil <= nowMs) {
    quoteBreakers.delete(companyId);
  }
  return false;
}

export function recordQuoteBreakerSuccess(companyId: string): void {
  quoteBreakers.delete(companyId);
}

export function recordQuoteBreakerFailure(companyId: string, nowMs: number): void {
  const current = quoteBreakers.get(companyId) ?? { failures: 0, openUntil: 0 };
  current.failures += 1;
  if (current.failures >= QUOTE_BREAKER_THRESHOLD) {
    current.openUntil = nowMs + QUOTE_BREAKER_COOLDOWN_MS;
  }
  quoteBreakers.set(companyId, current);
}

export function buildQuoteFallbackCacheKey(input: {
  readonly companyId: string;
  readonly originCity: string;
  readonly destinationCity: string;
  readonly packed: PackedShippingPackage;
  readonly cashOnDelivery: boolean;
  readonly cashOnDeliveryCents: bigint;
  readonly merchandiseTotalCents: bigint;
  readonly carrierId: string | null;
}): string {
  return [
    input.companyId,
    input.originCity,
    input.destinationCity,
    input.packed.weightKg.toFixed(1),
    `${input.packed.lengthCm}x${input.packed.widthCm}x${input.packed.heightCm}`,
    input.packed.declaredValuePesos.toString(),
    input.cashOnDelivery ? "cod1" : "cod0",
    input.cashOnDeliveryCents.toString(),
    input.merchandiseTotalCents.toString(),
    input.carrierId ?? "*",
  ].join("|");
}

export function saveLastGoodQuotes(
  cacheKey: string,
  quotes: readonly ShippingRateQuote[],
  nowMs: number,
): void {
  if (quotes.length === 0) return;
  if (lastGoodQuotesCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lastGoodQuotesCache.keys().next().value;
    if (oldestKey !== undefined) lastGoodQuotesCache.delete(oldestKey);
  }
  lastGoodQuotesCache.set(cacheKey, {
    quotes,
    expiresAt: nowMs + FALLBACK_QUOTE_TTL_MS,
  });
}

export function readLastGoodQuotes(
  cacheKey: string,
  nowMs: number,
): readonly ShippingRateQuote[] | null {
  const entry = lastGoodQuotesCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    lastGoodQuotesCache.delete(cacheKey);
    return null;
  }
  return entry.quotes.map((quote) => ({ ...quote, codEligible: false, estimated: true }));
}

export function readCachedCarriers(
  companyId: string,
  nowMs: number,
): readonly AveonlineCarrierSummary[] | null {
  const entry = carrierDirectoryCache.get(companyId);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    carrierDirectoryCache.delete(companyId);
    return null;
  }
  return entry.carriers;
}

export function saveCachedCarriers(
  companyId: string,
  carriers: readonly AveonlineCarrierSummary[],
  nowMs: number,
): void {
  if (carriers.length === 0) return;
  carrierDirectoryCache.set(companyId, {
    carriers,
    expiresAt: nowMs + CARRIER_LIST_TTL_MS,
  });
}
