import { getAllCityZoneCatalogs, getCityZone } from "./colombia-address.js";

export const OWN_CARRIER_CODE = "own_carrier";
export const STANDARD_CARRIER_CODE = "standard";

const DEFAULT_OWN_CARRIER_PRICE_CENTS = "1200000";
const DEFAULT_OWN_CARRIER_CUTOFF_HOUR = 14;
const MAX_MONEY_CENTS = 9_223_372_036_854_775_807n;

export interface ShippingCarrierRule {
  readonly minWeightKg: number | null;
  readonly maxWeightKg: number | null;
  readonly note: string | null;
}

export interface OwnCarrierConfig {
  readonly enabled: boolean;
  readonly label: string;
  readonly priceCents: string;
  readonly freeShippingThresholdCents: string | null;
  readonly cutoffHour: number;
  readonly codEnabled: boolean;
  readonly zones: Readonly<Record<string, readonly string[]>>;
}

export interface ShippingOperationalConfig {
  readonly disabledCarriers: readonly string[];
  readonly carrierRules: Readonly<Record<string, ShippingCarrierRule>>;
  readonly ownCarrier: OwnCarrierConfig;
}

export interface OwnCarrierQuoteOffer {
  readonly carrierCode: typeof OWN_CARRIER_CODE;
  readonly carrierName: string;
  readonly carrierId: typeof OWN_CARRIER_CODE;
  readonly quoteId: typeof OWN_CARRIER_CODE;
  readonly shippingCents: bigint;
  readonly deliveryDays: number;
  readonly deliveryPromiseAt: Date;
  readonly codEligible: boolean;
  readonly isOwnCarrier: true;
  readonly estimated: false;
  readonly cutoffHour: number;
}

export interface FilterableCarrierQuote {
  readonly carrierCode: string;
  readonly carrierName: string;
  readonly carrierId: string;
  readonly quoteId: string;
  readonly shippingCents: bigint;
  readonly deliveryDays: number;
  readonly codEligible: boolean;
  readonly isOwnCarrier: boolean;
  readonly estimated: boolean;
}

const KNOWN_CARRIER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  envia: "Envía",
  "envia-colvanes": "Envía",
  servientrega: "Servientrega",
  coordinadora: "Coordinadora",
  "coordinadora-mercantil": "Coordinadora Mercantil",
  tcc: "TCC",
  "tcc-sa": "TCC",
  interrapidisimo: "Inter Rapidísimo",
  "inter-rapidisimo": "Inter Rapidísimo",
  deprisa: "Deprisa",
  saferbo: "Saferbo",
  "mensajeros-urbanos": "Mensajeros Urbanos",
  "go-envios": "Go Envíos",
  transprensa: "Transprensa",
  "4-72": "4-72",
  redetrans: "Redetrans",
  velotax: "Velotax",
  fedex: "FedEx",
  dhl: "DHL",
};

const LOWERCASE_WORDS = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "en", "a"]);

export function normalizeCarrierKey(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function formatCarrierDisplayName(rawName: string): string {
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Transportadora";
  const key = normalizeCarrierKey(cleaned);
  if (Object.hasOwn(KNOWN_CARRIER_DISPLAY_NAMES, key)) {
    return KNOWN_CARRIER_DISPLAY_NAMES[key]!;
  }
  return cleaned
    .toLocaleLowerCase("es-CO")
    .split(" ")
    .map((word, index) => {
      if (!word) return "";
      if (index > 0 && LOWERCASE_WORDS.has(word)) return word;
      return `${word.charAt(0).toLocaleUpperCase("es-CO")}${word.slice(1)}`;
    })
    .join(" ");
}

export function formatBogotaCutoffHour(hour: number): string {
  const safeHour = Math.min(23, Math.max(0, Math.trunc(hour)));
  if (safeHour === 0) return "12:00 a. m.";
  if (safeHour === 12) return "12:00 m.";
  if (safeHour < 12) return `${safeHour}:00 a. m.`;
  return `${safeHour - 12}:00 p. m.`;
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseMoneyCentsString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") {
    return null;
  }
  const text = String(value).trim();
  if (!/^[0-9]{1,19}$/.test(text)) return null;
  const parsed = BigInt(text);
  if (parsed < 0n || parsed > MAX_MONEY_CENTS) return null;
  return parsed.toString();
}

function parseOptionalWeightKg(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 10_000) return null;
  return Math.round(num * 100) / 100;
}

const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function parseOwnCarrierZones(raw: unknown): Record<string, readonly string[]> {
  const entries: Array<readonly [string, readonly string[]]> = [];
  const record = asPlainRecord(raw);
  if (!record) return {};
  const validCities = new Set(getAllCityZoneCatalogs().map((catalog) => catalog.municipalityCode));
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_RECORD_KEYS.has(key) || !validCities.has(key)) continue;
    const rawList = record[key];
    if (!Array.isArray(rawList)) continue;
    const cleaned: string[] = [];
    const seen = new Set<string>();
    for (const entry of rawList) {
      if (typeof entry !== "string") continue;
      const zone = getCityZone(key, entry.trim().toLowerCase());
      if (zone && !seen.has(zone.code)) {
        seen.add(zone.code);
        cleaned.push(zone.code);
      }
    }
    if (cleaned.length > 0) {
      entries.push([key, cleaned]);
    }
  }
  return Object.fromEntries(entries);
}

export function countOwnCarrierZones(zones: Readonly<Record<string, readonly string[]>>): number {
  let total = 0;
  for (const key of Object.keys(zones)) {
    total += zones[key]?.length ?? 0;
  }
  return total;
}

export function parseShippingOperationalConfig(
  raw: unknown,
  defaultOwnLabel = "Envío propio",
): ShippingOperationalConfig {
  const root = asPlainRecord(raw);
  const disabledCarriers: string[] = [];
  const disabledSet = new Set<string>();
  if (root && Array.isArray(root.disabledCarriers)) {
    for (const entry of root.disabledCarriers) {
      if (typeof entry !== "string") continue;
      const normalized = normalizeCarrierKey(entry);
      if (normalized && !disabledSet.has(normalized) && disabledCarriers.length < 100) {
        disabledSet.add(normalized);
        disabledCarriers.push(normalized);
      }
    }
  }

  const carrierRuleEntries: Array<readonly [string, ShippingCarrierRule]> = [];
  const rawRules = root ? asPlainRecord(root.carrierRules) : null;
  if (rawRules) {
    let ruleCount = 0;
    const seenRuleKeys = new Set<string>();
    for (const rawKey of Object.keys(rawRules)) {
      if (ruleCount >= 100) break;
      if (FORBIDDEN_RECORD_KEYS.has(rawKey)) continue;
      const key = normalizeCarrierKey(rawKey);
      if (!key || FORBIDDEN_RECORD_KEYS.has(key) || seenRuleKeys.has(key)) continue;
      const rawRule = asPlainRecord(rawRules[rawKey]);
      if (!rawRule) continue;
      const minWeightKg = parseOptionalWeightKg(rawRule.minWeightKg);
      const maxWeightKg = parseOptionalWeightKg(rawRule.maxWeightKg);
      const validMax =
        minWeightKg !== null && maxWeightKg !== null && maxWeightKg < minWeightKg
          ? null
          : maxWeightKg;
      const rawNote =
        typeof rawRule.note === "string"
          ? rawRule.note
              .replace(/[\u0000-\u001f\u007f]/g, " ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 200)
          : "";
      const note = rawNote.length > 0 ? rawNote : null;
      if (minWeightKg !== null || validMax !== null || note !== null) {
        seenRuleKeys.add(key);
        carrierRuleEntries.push([key, { minWeightKg, maxWeightKg: validMax, note }]);
        ruleCount += 1;
      }
    }
  }
  const carrierRules: Record<string, ShippingCarrierRule> = Object.fromEntries(carrierRuleEntries);

  const rawOwn = root ? asPlainRecord(root.ownCarrier) : null;
  const zones = parseOwnCarrierZones(rawOwn?.zones);
  const hasAnyZones = countOwnCarrierZones(zones) > 0;
  const rawLabel =
    typeof rawOwn?.label === "string"
      ? rawOwn.label
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 80)
      : "";
  const label = rawLabel.length >= 2 ? rawLabel : defaultOwnLabel.trim().slice(0, 80);
  const priceCents = parseMoneyCentsString(rawOwn?.priceCents) ?? DEFAULT_OWN_CARRIER_PRICE_CENTS;
  const freeShippingThresholdCents =
    rawOwn?.freeShippingThresholdCents === null || rawOwn?.freeShippingThresholdCents === undefined
      ? null
      : parseMoneyCentsString(rawOwn.freeShippingThresholdCents);
  const rawCutoff = Number(rawOwn?.cutoffHour);
  const cutoffHour =
    Number.isInteger(rawCutoff) && rawCutoff >= 0 && rawCutoff <= 23
      ? rawCutoff
      : DEFAULT_OWN_CARRIER_CUTOFF_HOUR;
  const codEnabled = typeof rawOwn?.codEnabled === "boolean" ? rawOwn.codEnabled : true;
  // Fail-closed: own carrier cannot be active if zero localities are configured.
  const enabled = rawOwn?.enabled === true && hasAnyZones;

  return {
    disabledCarriers,
    carrierRules,
    ownCarrier: {
      enabled,
      label,
      priceCents,
      freeShippingThresholdCents,
      cutoffHour,
      codEnabled,
      zones,
    },
  };
}

function localHourInTimeZone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hourStr = parts.find((part) => part.type === "hour")?.value ?? "12";
  const parsed = Number.parseInt(hourStr, 10);
  return parsed === 24 ? 0 : Number.isFinite(parsed) ? parsed : 12;
}

export function buildOwnCarrierQuote(input: {
  readonly config: OwnCarrierConfig;
  readonly defaultLabel: string;
  readonly municipalityCode: string;
  readonly localityCode: string | null;
  readonly merchandiseTotalCents: bigint;
  readonly now: Date;
  readonly timeZone?: string;
}): OwnCarrierQuoteOffer | null {
  if (!input.config.enabled) return null;
  const cityCode = input.municipalityCode.trim();
  if (!Object.hasOwn(input.config.zones, cityCode)) return null;
  const allowedZones = input.config.zones[cityCode] ?? [];
  if (allowedZones.length === 0) return null;
  const normalizedLocality = input.localityCode?.trim().toLowerCase() ?? "";
  if (!normalizedLocality || !allowedZones.includes(normalizedLocality)) return null;

  const basePriceCents = BigInt(input.config.priceCents);
  const freeThreshold =
    input.config.freeShippingThresholdCents !== null
      ? BigInt(input.config.freeShippingThresholdCents)
      : null;
  const shippingCents =
    freeThreshold !== null && input.merchandiseTotalCents >= freeThreshold ? 0n : basePriceCents;

  const timeZone = input.timeZone ?? "America/Bogota";
  const currentHour = localHourInTimeZone(input.now, timeZone);
  const deliveryDays = currentHour < input.config.cutoffHour ? 0 : 1;
  const deliveryPromiseAt = new Date(
    input.now.getTime() + (deliveryDays === 0 ? 6 * 3_600_000 : 28 * 3_600_000),
  );

  return {
    carrierCode: OWN_CARRIER_CODE,
    carrierName: input.config.label || input.defaultLabel,
    carrierId: OWN_CARRIER_CODE,
    quoteId: OWN_CARRIER_CODE,
    shippingCents,
    deliveryDays,
    deliveryPromiseAt,
    codEligible: input.config.codEnabled,
    isOwnCarrier: true,
    estimated: false,
    cutoffHour: input.config.cutoffHour,
  };
}

export function filterCarrierQuotesByConfig<T extends FilterableCarrierQuote>(
  quotes: readonly T[],
  config: ShippingOperationalConfig,
  totalWeightKg: number,
): readonly (T & { readonly note: string | null })[] {
  const disabled = new Set(config.disabledCarriers);
  const accepted: (T & { readonly note: string | null })[] = [];
  for (const quote of quotes) {
    const keys = [
      normalizeCarrierKey(quote.carrierCode),
      normalizeCarrierKey(quote.carrierName),
      normalizeCarrierKey(quote.carrierId),
    ].filter(Boolean);
    if (keys.some((key) => disabled.has(key))) continue;

    let matchedRule: ShippingCarrierRule | null = null;
    for (const key of keys) {
      if (Object.hasOwn(config.carrierRules, key)) {
        matchedRule = config.carrierRules[key]!;
        break;
      }
    }
    if (matchedRule) {
      if (matchedRule.minWeightKg !== null && totalWeightKg < matchedRule.minWeightKg) continue;
      if (matchedRule.maxWeightKg !== null && totalWeightKg > matchedRule.maxWeightKg) continue;
    }
    accepted.push({
      ...quote,
      note: matchedRule?.note ?? null,
    });
  }
  return accepted;
}
