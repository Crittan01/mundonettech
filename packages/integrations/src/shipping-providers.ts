import { createHash } from "node:crypto";

import { IntegrationEnvironment } from "@mundonettech/db";

import { fetchWithLimit, IntegrationTransportError, parseHttpJson } from "./integration-http.js";
import {
  AVEONLINE_MIN_DECLARED_PESOS,
  aveonlineCarrierNames,
  aveonlineKnownAliasesForCarrierId,
  aveonlineKnownCarrierIdForName,
  buildAveonlineCotizarProductos,
  buildQuoteFallbackCacheKey,
  computePackedPackage,
  declaredValueCentsToAveonlinePesos,
  formatAveonlineQuoteCity,
  isQuoteBreakerOpen,
  normalizeAveonlineCarrierName,
  parseAveonlineCarriersResponse,
  parseAveonlineQuoteResponse,
  readCachedCarriers,
  readLastGoodQuotes,
  recordQuoteBreakerFailure,
  recordQuoteBreakerSuccess,
  saveCachedCarriers,
  saveLastGoodQuotes,
} from "./aveonline-quoting.js";
import {
  assertIntegrationKey,
  credentialObject,
  integrationText,
  publicHttpsUrl,
  recordValue,
} from "./integration-utils.js";
import {
  ShippingProviderError,
  type AveonlineAgent,
  type AveonlineAgentsListResult,
  type AveonlineCarrierSummary,
  type AveonlineConnectionProbeResult,
  type AveonlineCredentials,
  type AveonlineDaneCandidate,
  type AveonlineQuoteRequest,
  type AveonlineQuoteResult,
  type AveonlineTrackingEvent,
  type AveonlineTrackingResult,
  type AveonlineTrackingState,
  type ShippingLabelExpectation,
  type ShippingLabelRequest,
  type ShippingLabelResult,
  type ShippingParty,
  type ShippingProvider,
} from "./shipping-types.js";

const AVEONLINE_DEMO_COMPANY_ID = "15289";

export interface AveonlineHttpBudget {
  readonly limit: number;
  used: number;
}

export function createAveonlineHttpBudget(limit: number): AveonlineHttpBudget {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Aveonline HTTP budget limit must be an integer between 1 and 100.");
  }
  return { limit, used: 0 };
}

export function aveonlineCredentialBindingFingerprint(credentials: AveonlineCredentials): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        username: credentials.username,
        companyId: credentials.companyId,
        companyCode: credentials.companyCode,
        companyDocument: credentials.companyDocument,
        agentId: credentials.agentId,
        carrierId: credentials.carrierId,
        authUrl: credentials.authUrl,
        labelsUrl: credentials.labelsUrl,
        lookupUrl: credentials.lookupUrl,
      }),
      "utf8",
    )
    .digest("hex");
}

function centsToPesosString(amountCents: bigint, minimumPesos = 0n): string {
  return declaredValueCentsToAveonlinePesos(amountCents, minimumPesos).toString();
}

function codCentsToExactPesos(amountCents: bigint): bigint {
  if (typeof amountCents !== "bigint" || amountCents < 0n) {
    throw new ShippingProviderError(
      "Aveonline cash-on-delivery amount cannot be negative.",
      "REJECTED",
    );
  }
  if (amountCents % 100n !== 0n) {
    throw new ShippingProviderError(
      "Aveonline cash-on-delivery label requires an exact whole-peso amount.",
      "REJECTED",
    );
  }
  return amountCents / 100n;
}

function isPresentGuideField(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function hasAsciiControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

function readConsistentGuideScalar(
  guide: Record<string, unknown>,
  keys: readonly string[],
  label: string,
  allowNumber = true,
): string | null {
  let resolved: string | null = null;
  for (const key of keys) {
    const raw = guide[key];
    if (!isPresentGuideField(raw)) continue;
    let normalized: string;
    if (typeof raw === "string") {
      if (hasAsciiControlChars(raw)) {
        throw new ShippingProviderError(
          `Aveonline returned an invalid ${label}.`,
          "INVALID_RESPONSE",
        );
      }
      normalized = raw.trim();
    } else if (allowNumber && typeof raw === "number" && Number.isSafeInteger(raw)) {
      normalized = String(raw);
    } else {
      throw new ShippingProviderError(
        `Aveonline returned an invalid ${label}.`,
        "INVALID_RESPONSE",
      );
    }
    if (resolved !== null && resolved !== normalized) {
      throw new ShippingProviderError(
        `Aveonline returned contradictory ${label} fields.`,
        "INVALID_RESPONSE",
      );
    }
    resolved = normalized;
  }
  return resolved;
}

function readConsistentGuidePesos(
  guide: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): { readonly present: boolean; readonly value: bigint | null } {
  let present = false;
  let resolved: bigint | null = null;
  for (const key of keys) {
    const raw = guide[key];
    if (!isPresentGuideField(raw)) continue;
    present = true;
    const parsed = parseAveonlineGuidePesos(raw);
    if (parsed === null) {
      throw new ShippingProviderError(
        `Aveonline returned an invalid ${label} amount.`,
        "INVALID_RESPONSE",
      );
    }
    if (resolved !== null && resolved !== parsed) {
      throw new ShippingProviderError(
        `Aveonline returned contradictory ${label} amounts.`,
        "INVALID_RESPONSE",
      );
    }
    resolved = parsed;
  }
  return { present, value: resolved };
}

function isGuideTruthyCodFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "1" || normalized === "true" || normalized === "si" || normalized === "sí"
    );
  }
  return false;
}

function parseAveonlineGuidePesos(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^[0-9]{1,15}$/.test(trimmed)) return BigInt(trimmed);
    const zeroDecimals = /^([0-9]{1,15})\.0{1,4}$/.exec(trimmed);
    if (zeroDecimals?.[1]) return BigInt(zeroDecimals[1]);
    return null;
  }
  return null;
}

function resolveAveonlineQuoteTerms(request: AveonlineQuoteRequest): {
  readonly cashOnDeliveryCents: bigint;
  readonly merchandiseTotalCents: bigint;
  readonly carrierId: string | null;
} {
  const carrierId = request.carrierId?.trim() ?? null;
  if (carrierId !== null && !/^[A-Za-z0-9_-]{1,30}$/.test(carrierId)) {
    throw new ShippingProviderError("Aveonline quote carrierId is invalid.", "REJECTED");
  }
  if (!request.cashOnDelivery) {
    return { cashOnDeliveryCents: 0n, merchandiseTotalCents: 0n, carrierId };
  }
  const cashOnDeliveryCents = request.cashOnDeliveryCents;
  const merchandiseTotalCents = request.merchandiseTotalCents;
  if (
    typeof cashOnDeliveryCents !== "bigint" ||
    cashOnDeliveryCents <= 0n ||
    cashOnDeliveryCents % 100n !== 0n
  ) {
    throw new ShippingProviderError(
      "COD quoting requires an explicit positive whole-peso cashOnDeliveryCents amount.",
      "REJECTED",
    );
  }
  if (
    typeof merchandiseTotalCents !== "bigint" ||
    merchandiseTotalCents < 0n ||
    merchandiseTotalCents % 100n !== 0n
  ) {
    throw new ShippingProviderError(
      "COD quoting requires an explicit non-negative whole-peso merchandiseTotalCents amount.",
      "REJECTED",
    );
  }
  return { cashOnDeliveryCents, merchandiseTotalCents, carrierId };
}

function formatAveonlineLocation(party: ShippingParty): string {
  const code = party.municipalityCode.trim();
  if (/^[0-9]{5}$/.test(code)) {
    return `${code}000`;
  }
  const clean = (value: string) =>
    value
      .normalize("NFD")
      .replaceAll(/[\u0300-\u036f]/g, "")
      .replaceAll(/\s*,?\s*D\.?\s*C\.?\s*/gi, " ")
      .replaceAll(/\s+/g, " ")
      .trim()
      .toUpperCase();
  let city = clean(party.municipalityName);
  let department = clean(party.departmentName);
  if (city === "BOGOTA" || department === "BOGOTA") {
    city = "BOGOTA";
    department = "CUNDINAMARCA";
  }
  return `${city}(${department})`;
}

function formatAveonlinePhone(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("57")) return digits.slice(2);
  return digits.slice(0, 15);
}

export function normalizeColombianPhoneE164(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+57${digits}`;
  if (digits.length === 12 && digits.startsWith("57")) return `+${digits}`;
  return null;
}

function normalizeDaneToken(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0000-\u001f\u007f\u0300-\u036f]/g, "")
    .replaceAll(/\bD\.?\s*C\.?\b/gi, " ")
    .replaceAll(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase();
}

const aveonlineDepartmentAliases: Readonly<Record<string, string>> = {
  VALLE: "VALLE DEL CAUCA",
  NORTE_SANTANDER: "NORTE DE SANTANDER",
  SAN_ANDRES: "ARCHIPIELAGO DE SAN ANDRES PROVIDENCIA Y SANTA CATALINA",
  BOGOTA: "BOGOTA",
};

const aveonlineCityAliases: Readonly<Record<string, string>> = {
  CALI: "SANTIAGO DE CALI",
  CARTAGENA: "CARTAGENA DE INDIAS",
  CUCUTA: "SAN JOSE DE CUCUTA",
  MARIQUITA: "SAN SEBASTIAN DE MARIQUITA",
  BOGOTA: "BOGOTA",
};

function canonicalDepartmentToken(value: string): string {
  const normalized = normalizeDaneToken(value);
  const underscore = normalized.replaceAll(" ", "_");
  return aveonlineDepartmentAliases[underscore] ?? normalized;
}

function canonicalCityToken(value: string): string {
  const normalized = normalizeDaneToken(value);
  return aveonlineCityAliases[normalized] ?? normalized;
}

export function resolveDaneFromAveonlineCity(
  rawCity: string,
  municipalities: readonly AveonlineDaneCandidate[],
): AveonlineDaneCandidate | null {
  const trimmed = rawCity.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!trimmed) return null;

  const numericCode = trimmed.replace(/\D/g, "");
  if (/^[0-9]{8}$/.test(trimmed) || (/^[0-9]{8}$/.test(numericCode) && numericCode === trimmed)) {
    const code5 = numericCode.slice(0, 5);
    return municipalities.find((item) => item.code === code5) ?? null;
  }
  if (/^[0-9]{5}$/.test(trimmed)) {
    return municipalities.find((item) => item.code === trimmed) ?? null;
  }

  const parenMatch = /^([^()]+?)\s*\(([^()]+)\)\s*$/.exec(trimmed);
  const rawMunicipality = parenMatch ? parenMatch[1]! : trimmed;
  const rawDepartment = parenMatch ? parenMatch[2]! : null;
  const targetCity = canonicalCityToken(rawMunicipality);
  if (!targetCity) return null;

  // Aveonline represents Bogotá D.C. as "BOGOTA(CUNDINAMARCA)" while DANE stores 11001 under dept 11.
  if (
    targetCity === "BOGOTA" &&
    (!rawDepartment || ["BOGOTA", "CUNDINAMARCA"].includes(canonicalDepartmentToken(rawDepartment)))
  ) {
    const bogota = municipalities.find((item) => item.code === "11001");
    if (bogota) return bogota;
  }

  const cityMatches = municipalities.filter(
    (item) =>
      canonicalCityToken(item.name) === targetCity || normalizeDaneToken(item.name) === targetCity,
  );
  if (cityMatches.length === 0) return null;
  if (rawDepartment) {
    const targetDept = canonicalDepartmentToken(rawDepartment);
    const deptMatches = cityMatches.filter((item) => {
      const normalizedDept = normalizeDaneToken(item.departmentName);
      return (
        normalizedDept === targetDept ||
        canonicalDepartmentToken(item.departmentName) === targetDept
      );
    });
    return deptMatches.length === 1 ? (deptMatches[0] ?? null) : null;
  }
  return cityMatches.length === 1 ? (cityMatches[0] ?? null) : null;
}

function cleanAveonlineText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const cleaned = String(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

function parseAveonlineAgent(entry: unknown): AveonlineAgent | null {
  const record = recordValue(entry);
  if (!record) return null;
  const rawId = cleanAveonlineText(record.id, 30);
  if (!rawId || !/^[A-Za-z0-9_-]{1,30}$/.test(rawId)) return null;
  const principalFlag = (cleanAveonlineText(record.principal, 16) ?? "").toUpperCase();
  const phoneRaw = cleanAveonlineText(record.telefono ?? record.celular, 32);
  const name =
    cleanAveonlineText(record.nombre, 120) ??
    cleanAveonlineText(record.nombrecontacto, 120) ??
    `Agente #${rawId}`;
  return {
    id: rawId,
    name,
    contactName: cleanAveonlineText(record.nombrecontacto, 120),
    addressLine1: cleanAveonlineText(record.direccion, 200),
    phoneRaw,
    phoneE164: phoneRaw ? normalizeColombianPhoneE164(phoneRaw) : null,
    cityRaw: cleanAveonlineText(record.idciudad ?? record.ciudad, 120),
    email: cleanAveonlineText(record.email, 320),
    documentNumber: cleanAveonlineText(record.identificacion, 30),
    isPrincipal: ["SI", "S", "1", "TRUE"].includes(principalFlag),
  };
}

function selectPreferredAveonlineAgent(
  agents: readonly AveonlineAgent[],
  configuredAgentId: string,
): AveonlineAgent | null {
  return (
    agents.find((agent) => agent.id === configuredAgentId) ??
    agents.find((agent) => agent.isPrincipal) ??
    agents[0] ??
    null
  );
}

function formatAveonlineDocument(documentNumber: string): string {
  const digits = documentNumber.replace(/\D/g, "").slice(0, 15);
  return digits.length > 0 && Number(digits) > 10_000 ? digits : "100001";
}

function canonicalReference(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function resolveGuideCarrier(
  guide: Record<string, unknown>,
  returnedCarrierId: string | null,
): { readonly carrier: string; readonly explicitCarrierName: string | null } {
  let explicitCarrierName: string | null = null;
  if (isPresentGuideField(guide.transportadora)) {
    const raw = guide.transportadora;
    if (
      typeof raw !== "string" ||
      hasAsciiControlChars(raw) ||
      raw.trim().length < 2 ||
      raw.trim().length > 120
    ) {
      throw new ShippingProviderError(
        "Aveonline returned an invalid carrier name.",
        "INVALID_RESPONSE",
      );
    }
    explicitCarrierName = raw.trim();
  }
  if (returnedCarrierId !== null && explicitCarrierName !== null) {
    const normalizedExplicit = normalizeAveonlineCarrierName(explicitCarrierName);
    if (!normalizedExplicit) {
      throw new ShippingProviderError(
        "Aveonline returned an invalid carrier name.",
        "INVALID_RESPONSE",
      );
    }
    const knownAliases = aveonlineKnownAliasesForCarrierId(returnedCarrierId);
    if (knownAliases.length > 0 && !knownAliases.includes(normalizedExplicit)) {
      throw new ShippingProviderError(
        "Aveonline guide carrier name contradicts its carrier identifier.",
        "INVALID_RESPONSE",
      );
    }
    const mappedCarrierId = aveonlineKnownCarrierIdForName(normalizedExplicit);
    if (mappedCarrierId !== null && mappedCarrierId !== returnedCarrierId) {
      throw new ShippingProviderError(
        "Aveonline guide carrier name belongs to a different carrier identifier.",
        "INVALID_RESPONSE",
      );
    }
  }
  if (explicitCarrierName !== null) {
    return { carrier: explicitCarrierName, explicitCarrierName };
  }
  if (returnedCarrierId !== null) {
    if (Object.hasOwn(aveonlineCarrierNames, returnedCarrierId)) {
      return { carrier: aveonlineCarrierNames[returnedCarrierId]!, explicitCarrierName: null };
    }
    if (/^[A-Za-z0-9_-]{1,30}$/.test(returnedCarrierId)) {
      return { carrier: `Aveonline #${returnedCarrierId}`, explicitCarrierName: null };
    }
  }
  throw new ShippingProviderError("Aveonline omitted the carrier.", "INVALID_RESPONSE");
}

function isSlashDateDayFirst(first: number, second: number, hasSeconds: boolean): boolean {
  if (first > 12) return true;
  if (second > 12) return false;
  return !hasSeconds;
}

function parseAveonlineBogotaDate(raw: string | undefined): Date {
  if (!raw) return new Date();
  const trimmed = raw.trim();
  const isoLocal = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (isoLocal) {
    const sec = isoLocal[3] ?? "00";
    return new Date(`${isoLocal[1]}T${isoLocal[2]}:${sec}-05:00`);
  }
  const slashLocal = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{2}:\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (slashLocal) {
    const first = Number(slashLocal[1]);
    const second = Number(slashLocal[2]);
    const dayFirst = isSlashDateDayFirst(first, second, slashLocal[5] !== undefined);
    const day = String(dayFirst ? first : second).padStart(2, "0");
    const month = String(dayFirst ? second : first).padStart(2, "0");
    const sec = slashLocal[5] ?? "00";
    const parsed = new Date(`${slashLocal[3]}-${month}-${day}T${slashLocal[4]}:${sec}-05:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
}

const aveonlineStatusRules: ReadonlyArray<{
  readonly status: AveonlineTrackingState;
  readonly keywords: readonly string[];
}> = [
  { status: "DELIVERED", keywords: ["ENTREGAD"] },
  { status: "RETURNED", keywords: ["DEVUELT", "DEVOLUC", "RETORN"] },
  { status: "EXCEPTION", keywords: ["NOVEDAD", "EXCEPCI", "ANULAD", "CANCEL"] },
  {
    status: "IN_TRANSIT",
    keywords: [
      "REPARTO",
      "TRANSITO",
      "TRÁNSITO",
      "CAMINO",
      "BODEGA",
      "CENTRO LOG",
      "RUTA",
      "SALIO",
      "SALIÓ",
    ],
  },
  {
    status: "DISPATCHED",
    keywords: ["DESPACHO", "DESPACHAD", "ADMITID", "PRODUCIDA", "RECOGID"],
  },
];

function mapAveonlineTrackingStatus(raw: string): AveonlineTrackingState {
  const upper = raw.toUpperCase();
  for (const rule of aveonlineStatusRules) {
    if (rule.keywords.some((keyword) => upper.includes(keyword))) return rule.status;
  }
  return "PENDING";
}

const credentialKeys = [
  "username",
  "password",
  "companyId",
  "companyCode",
  "companyDocument",
  "originLegalName",
  "originEmail",
  "agentId",
  "carrierId",
  "authUrl",
  "labelsUrl",
  "lookupUrl",
] as const;

function credentialText(
  record: Record<string, unknown>,
  key: string,
  maximum: number,
  minimum = 1,
): string {
  const value = record[key];
  if (typeof value !== "string")
    throw new ShippingProviderError(
      `Aveonline credential ${key} is invalid.`,
      "INVALID_CREDENTIAL",
    );
  try {
    return integrationText(value, key, maximum, minimum);
  } catch {
    throw new ShippingProviderError(
      `Aveonline credential ${key} is invalid.`,
      "INVALID_CREDENTIAL",
    );
  }
}

function aveonlineUrlOptions(allowLoopback: boolean) {
  return {
    allowLoopback,
    ...(!allowLoopback ? { allowedHostnames: ["app.aveonline.co"] } : {}),
  };
}

function credentialUrl(
  record: Record<string, unknown>,
  key: string,
  allowLoopback: boolean,
): string {
  try {
    return publicHttpsUrl(credentialText(record, key, 2048), key, {
      ...aveonlineUrlOptions(allowLoopback),
      allowQuery: false,
    });
  } catch {
    throw new ShippingProviderError(
      `Aveonline credential ${key} is invalid.`,
      "INVALID_CREDENTIAL",
    );
  }
}

export function parseAveonlineCredentials(
  plaintext: Uint8Array,
  environment: IntegrationEnvironment = IntegrationEnvironment.LOCAL,
): AveonlineCredentials {
  const allowLoopback = environment === IntegrationEnvironment.LOCAL;
  try {
    const record = credentialObject(plaintext, credentialKeys);
    const rawLookupUrl = credentialText(record, "lookupUrl", 2048);
    if (!rawLookupUrl.includes("{requestKey}")) {
      throw new ShippingProviderError(
        "Aveonline lookup URL requires the requestKey placeholder.",
        "INVALID_CREDENTIAL",
      );
    }
    const placeholder = "MNT_AVEONLINE_REQUEST_KEY_TOKEN";
    const normalizedLookup = publicHttpsUrl(
      rawLookupUrl.replaceAll("{requestKey}", placeholder),
      "lookupUrl",
      aveonlineUrlOptions(allowLoopback),
    );
    const lookupUrl = normalizedLookup.replaceAll(placeholder, "{requestKey}");
    if (!lookupUrl.includes("{requestKey}")) {
      throw new ShippingProviderError(
        "Aveonline lookup URL requires the requestKey placeholder.",
        "INVALID_CREDENTIAL",
      );
    }
    return {
      username: credentialText(record, "username", 120),
      password: credentialText(record, "password", 255, 8),
      companyId: credentialText(record, "companyId", 30),
      companyCode: credentialText(record, "companyCode", 60),
      companyDocument: credentialText(record, "companyDocument", 30, 3),
      originLegalName: credentialText(record, "originLegalName", 200, 2),
      originEmail: credentialText(record, "originEmail", 320, 3),
      agentId: credentialText(record, "agentId", 30),
      carrierId: credentialText(record, "carrierId", 30),
      authUrl: credentialUrl(record, "authUrl", allowLoopback),
      labelsUrl: credentialUrl(record, "labelsUrl", allowLoopback),
      lookupUrl,
    };
  } catch (error) {
    if (error instanceof ShippingProviderError) throw error;
    throw new ShippingProviderError(
      "Aveonline credentials are not valid for the closed provider contract.",
      "INVALID_CREDENTIAL",
    );
  }
}

function numericIdentifier(value: string, field: string): string {
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(value))
    throw new ShippingProviderError(
      `${field} has an invalid provider format.`,
      "INVALID_CREDENTIAL",
    );
  return value;
}

function guideRecord(root: Record<string, unknown>): Record<string, unknown> | null {
  const result = recordValue(root.resultado);
  const direct = recordValue(result?.guia);
  if (direct) return direct;
  const data = recordValue(root.data);
  return recordValue(data?.guia) ?? recordValue(root.guia);
}

function isGuideNotFoundMessage(message: string): boolean {
  if (
    /token|empresa|usuario|clave|credencial|endpoint|ruta|url|permiso|autoriz|ciudad|destino|origen/i.test(
      message,
    )
  ) {
    return false;
  }
  return /(?:gu[ií]a|referencia|env[ií]o|dsreferencia)[^.]{0,60}(?:no\s+(?:se\s+)?encontr|not\s+found|no\s+existe)|^(?:no\s+se\s+encontr[oó]|not\s+found|gu[ií]a\s+no\s+existe)/i.test(
    message.trim(),
  );
}

function parseGuide(
  root: Record<string, unknown>,
  requestKey: string,
  options: {
    readonly isLookup?: boolean;
    readonly allowLoopback?: boolean;
    readonly expectedCarrierId?: string;
    readonly expectedCarrierName?: string;
    readonly expectedCashOnDeliveryPesos?: bigint;
    readonly expectedDeclaredValuePesos?: bigint;
  } = {},
): ShippingLabelResult | null {
  const isLookup = options.isLookup === true;
  const allowLoopback = options.allowLoopback === true;
  const status = root.status;
  if (status === "error") {
    const message =
      typeof root.message === "string" ? root.message : "Provider rejected the request.";
    if (isLookup) {
      if (isGuideNotFoundMessage(message)) return null;
      throw new ShippingProviderError(
        "Aveonline lookup returned an ambiguous error; reconciliation remains required.",
        "NETWORK_UNCERTAIN",
      );
    }
    throw new ShippingProviderError("Aveonline rejected the shipping request.", "REJECTED");
  }
  if (status !== "ok")
    throw new ShippingProviderError(
      "Aveonline returned an unsupported status.",
      "INVALID_RESPONSE",
    );
  const guide = guideRecord(root);
  if (!guide)
    throw new ShippingProviderError("Aveonline omitted the generated guide.", "INVALID_RESPONSE");
  const rawReference = typeof guide.dsreferencia === "string" ? guide.dsreferencia : undefined;
  const matchesReference =
    rawReference !== undefined &&
    (rawReference === requestKey ||
      canonicalReference(rawReference) === canonicalReference(requestKey));
  if ((isLookup && !matchesReference) || (guide.dsreferencia !== undefined && !matchesReference)) {
    throw new ShippingProviderError(
      "Aveonline returned a guide for another request.",
      "INVALID_RESPONSE",
    );
  }
  if (guide.codigo !== undefined && String(guide.codigo) !== "0") {
    throw new ShippingProviderError("Aveonline rejected the shipping guide.", "REJECTED");
  }
  const reference = readConsistentGuideScalar(guide, ["numguia", "guia", "numero"], "guide number");
  if (reference === null || !/^[A-Za-z0-9_-]{3,120}$/.test(reference) || /^0+$/.test(reference)) {
    throw new ShippingProviderError(
      "Aveonline returned an invalid guide number.",
      "INVALID_RESPONSE",
    );
  }
  const returnedCarrierId = readConsistentGuideScalar(
    guide,
    ["idtransportador", "codeTransportador", "codTransportadora"],
    "carrier identifier",
  );
  if (returnedCarrierId !== null && !/^[A-Za-z0-9_-]{1,30}$/.test(returnedCarrierId)) {
    throw new ShippingProviderError(
      "Aveonline returned an invalid carrier identifier.",
      "INVALID_RESPONSE",
    );
  }
  const { carrier, explicitCarrierName } = resolveGuideCarrier(guide, returnedCarrierId);
  if (options.expectedCarrierId) {
    const expectedNames = new Set<string>(
      aveonlineKnownAliasesForCarrierId(options.expectedCarrierId),
    );
    if (options.expectedCarrierName) {
      const normalizedExpectedName = normalizeAveonlineCarrierName(options.expectedCarrierName);
      if (normalizedExpectedName) {
        expectedNames.add(normalizedExpectedName);
        const mappedExpectedId = aveonlineKnownCarrierIdForName(normalizedExpectedName);
        if (mappedExpectedId !== null && mappedExpectedId !== options.expectedCarrierId) {
          throw new ShippingProviderError(
            "Requested carrier name contradicts the requested carrier identifier.",
            "REJECTED",
          );
        }
      }
    }
    if (returnedCarrierId !== null) {
      if (returnedCarrierId !== options.expectedCarrierId) {
        throw new ShippingProviderError(
          "Aveonline returned a guide for a different carrier.",
          "INVALID_RESPONSE",
        );
      }
      if (explicitCarrierName !== null) {
        const normalizedExplicit = normalizeAveonlineCarrierName(explicitCarrierName);
        if (expectedNames.size > 0 && !expectedNames.has(normalizedExplicit)) {
          throw new ShippingProviderError(
            "Aveonline guide carrier name contradicts the requested carrier.",
            "INVALID_RESPONSE",
          );
        }
      }
    } else {
      if (expectedNames.size === 0) {
        throw new ShippingProviderError(
          "Aveonline guide omitted carrier identifier and could not be verified against a known carrier.",
          "INVALID_RESPONSE",
        );
      }
      const returnedName = normalizeAveonlineCarrierName(carrier);
      if (!returnedName || !expectedNames.has(returnedName)) {
        throw new ShippingProviderError(
          "Aveonline returned a guide for a different carrier.",
          "INVALID_RESPONSE",
        );
      }
    }
  } else if (options.expectedCarrierName) {
    const expectedName = normalizeAveonlineCarrierName(options.expectedCarrierName);
    const returnedName = normalizeAveonlineCarrierName(carrier);
    if (!expectedName || !returnedName) {
      throw new ShippingProviderError(
        "Aveonline returned an unverifiable carrier name.",
        "INVALID_RESPONSE",
      );
    }
    const expectedKnownId = aveonlineKnownCarrierIdForName(expectedName);
    const returnedKnownId = aveonlineKnownCarrierIdForName(returnedName);
    const sameKnownCarrier = expectedKnownId !== null && expectedKnownId === returnedKnownId;
    if (returnedName !== expectedName && !sameKnownCarrier) {
      throw new ShippingProviderError(
        "Aveonline returned a guide for a different carrier.",
        "INVALID_RESPONSE",
      );
    }
    if (returnedCarrierId !== null) {
      const aliasesForReturnedId = aveonlineKnownAliasesForCarrierId(returnedCarrierId);
      if (aliasesForReturnedId.length > 0 && !aliasesForReturnedId.includes(expectedName)) {
        throw new ShippingProviderError(
          "Aveonline returned a guide for a different carrier.",
          "INVALID_RESPONSE",
        );
      }
    }
  }
  if (options.expectedCashOnDeliveryPesos !== undefined) {
    const codField = readConsistentGuidePesos(
      guide,
      ["valorrecaudo", "valorRecaudo", "recaudo"],
      "COD collection",
    );
    if (options.expectedCashOnDeliveryPesos > 0n) {
      if (!codField.present || codField.value === null) {
        throw new ShippingProviderError(
          "Aveonline guide response omitted the requested COD collection amount.",
          "INVALID_RESPONSE",
        );
      }
      if (codField.value !== options.expectedCashOnDeliveryPesos) {
        throw new ShippingProviderError(
          "Aveonline guide response did not match the requested COD collection amount.",
          "INVALID_RESPONSE",
        );
      }
    } else {
      if (isGuideTruthyCodFlag(guide.contraentrega)) {
        throw new ShippingProviderError(
          "Aveonline returned a COD flag on a prepaid guide.",
          "INVALID_RESPONSE",
        );
      }
      if (codField.present && codField.value !== 0n) {
        throw new ShippingProviderError(
          "Aveonline returned an unexpected COD collection amount on a prepaid guide.",
          "INVALID_RESPONSE",
        );
      }
    }
  }
  if (options.expectedDeclaredValuePesos !== undefined) {
    const declaredField = readConsistentGuidePesos(
      guide,
      ["valorDeclarado", "valorDeclaradoTotal", "dsvalor_pedido", "valoracion"],
      "declared value",
    );
    if (declaredField.present && declaredField.value !== options.expectedDeclaredValuePesos) {
      throw new ShippingProviderError(
        "Aveonline guide response declared value did not match the requested value.",
        "INVALID_RESPONSE",
      );
    }
  }
  const rawUrl = readConsistentGuideScalar(
    guide,
    ["rutasticker", "rutaguia", "rotulo", "url"],
    "label URL",
    false,
  );
  let labelUrl: string | null = null;
  if (rawUrl !== null) {
    try {
      labelUrl = publicHttpsUrl(
        rawUrl.replaceAll("&amp;", "&"),
        "labelUrl",
        aveonlineUrlOptions(allowLoopback),
      );
    } catch {
      throw new ShippingProviderError(
        "Aveonline returned an unsafe label URL.",
        "INVALID_RESPONSE",
      );
    }
  }
  return {
    providerReference: reference,
    trackingCode: reference,
    carrier,
    labelUrl,
  };
}

interface AuthenticatedAveonlineSession {
  readonly value: string;
  readonly expiresAt: number;
  readonly companyId: string | null;
  readonly companyName: string | null;
}

export class AveonlineShippingProvider implements ShippingProvider {
  private token: AuthenticatedAveonlineSession | null = null;
  private readonly allowLoopback: boolean;
  private readonly allowRealBilling: boolean;
  private readonly httpBudget: AveonlineHttpBudget | null;

  constructor(
    private readonly credentials: AveonlineCredentials,
    private readonly options: {
      readonly fetchImpl?: typeof fetch;
      readonly timeoutMs?: number;
      readonly allowLoopback?: boolean;
      readonly allowRealBilling?: boolean;
      readonly now?: () => number;
      readonly httpBudget?: AveonlineHttpBudget;
    } = {},
  ) {
    numericIdentifier(credentials.companyId, "companyId");
    numericIdentifier(credentials.agentId, "agentId");
    numericIdentifier(credentials.carrierId, "carrierId");
    this.allowLoopback = options.allowLoopback === true;
    this.allowRealBilling = options.allowRealBilling === true;
    this.httpBudget = options.httpBudget ?? null;
  }

  private nowMs(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  private consumeHttpBudget(): void {
    if (!this.httpBudget) return;
    if (this.httpBudget.used >= this.httpBudget.limit) {
      throw new ShippingProviderError(
        "Aveonline outbound HTTP request budget exhausted.",
        "NETWORK_UNCERTAIN",
      );
    }
    this.httpBudget.used += 1;
  }

  private async request(
    url: string,
    payload: Record<string, unknown>,
    timeoutMsOverride?: number,
  ): Promise<Record<string, unknown>> {
    this.consumeHttpBudget();
    try {
      const response = await fetchWithLimit({
        url,
        init: {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        },
        fetchImpl: this.options.fetchImpl ?? fetch,
        allowLoopback: this.allowLoopback,
        timeoutMs: timeoutMsOverride ?? this.options.timeoutMs ?? 15_000,
      });
      if (response.status === 429 || response.status >= 500) {
        throw new ShippingProviderError(
          "Aveonline result is uncertain and requires reconciliation.",
          "NETWORK_UNCERTAIN",
        );
      }
      if (response.status < 200 || response.status >= 300) {
        throw new ShippingProviderError("Aveonline rejected the HTTP request.", "HTTP_ERROR");
      }
      return parseHttpJson(response.body);
    } catch (error) {
      if (error instanceof ShippingProviderError) throw error;
      if (error instanceof IntegrationTransportError) {
        throw new ShippingProviderError(
          "Aveonline result is uncertain and requires reconciliation.",
          "NETWORK_UNCERTAIN",
        );
      }
      throw error;
    }
  }

  private apiOrigin(): string {
    return new URL(this.credentials.authUrl).origin;
  }

  private async authenticateSession(): Promise<AuthenticatedAveonlineSession> {
    const now = this.nowMs();
    if (this.token && this.token.expiresAt > now + 30_000) return this.token;
    const response = await this.request(this.credentials.authUrl, {
      tipo: "auth",
      usuario: this.credentials.username,
      clave: this.credentials.password,
    });
    if (response.status === "error")
      throw new ShippingProviderError("Aveonline rejected its credentials.", "HTTP_ERROR");
    let companyId: string | null = null;
    let companyName: string | null = null;
    if (Array.isArray(response.cuentas)) {
      const firstAccount = recordValue(response.cuentas[0]);
      const users = Array.isArray(firstAccount?.usuarios) ? firstAccount.usuarios : [];
      const firstUser = recordValue(users[0]);
      // Official Aveonline API returns status="ok" with cuentas=[] when password is invalid.
      if (!firstUser) {
        throw new ShippingProviderError("Aveonline rejected its credentials.", "HTTP_ERROR");
      }
      if (typeof firstUser.id === "number" || typeof firstUser.id === "string") {
        companyId = String(firstUser.id).trim() || null;
      }
      const rawName =
        typeof firstUser.razon === "string"
          ? firstUser.razon
          : typeof firstUser.nombre === "string"
            ? firstUser.nombre
            : null;
      companyName =
        rawName
          ?.replace(/[\u0000-\u001f\u007f]/g, " ")
          .trim()
          .slice(0, 120) || null;
    }
    const token = response.token;
    if (
      response.status !== "ok" ||
      typeof token !== "string" ||
      token.length < 40 ||
      token.length > 8192
    ) {
      throw new ShippingProviderError(
        "Aveonline did not return a valid access token.",
        "INVALID_RESPONSE",
      );
    }
    let expiresAt = now + 3_300_000;
    const segments = token.split(".");
    if (segments.length === 3) {
      try {
        const payload: unknown = JSON.parse(
          Buffer.from(segments[1]!, "base64url").toString("utf8"),
        );
        const record = recordValue(payload);
        if (!record || typeof record.exp !== "number" || !Number.isSafeInteger(record.exp))
          throw new Error("exp required");
        expiresAt = record.exp * 1000;
      } catch {
        throw new ShippingProviderError(
          "Aveonline returned an invalid JWT expiration.",
          "INVALID_RESPONSE",
        );
      }
    }
    if (expiresAt <= now + 30_000) {
      throw new ShippingProviderError(
        "Aveonline token expiration is outside the accepted window.",
        "INVALID_RESPONSE",
      );
    }
    this.token = {
      value: token,
      expiresAt: Math.min(expiresAt, now + 7_200_000),
      companyId,
      companyName,
    };
    return this.token;
  }

  private async authenticate(): Promise<string> {
    return (await this.authenticateSession()).value;
  }

  async createLabel(input: ShippingLabelRequest): Promise<ShippingLabelResult> {
    assertIntegrationKey(input.requestKey, "requestKey");
    const token = await this.authenticate();
    const content = input.contents
      .map((item) => `${item.quantity}×${item.sku}`)
      .join(", ")
      .slice(0, 450);
    const declaredPesosBigInt = declaredValueCentsToAveonlinePesos(
      input.declaredValueCents,
      AVEONLINE_MIN_DECLARED_PESOS,
    );
    const declaredPesos = declaredPesosBigInt.toString();
    const codExactPesos = codCentsToExactPesos(input.cashOnDeliveryCents);
    const codPesos = codExactPesos.toString();
    const originPhone = formatAveonlinePhone(input.origin.phoneE164);
    const destinationPhone = formatAveonlinePhone(input.destination.phoneE164);
    const requestedCarrier =
      typeof input.carrierId === "string" && /^[A-Za-z0-9_-]{1,30}$/.test(input.carrierId.trim())
        ? input.carrierId.trim()
        : null;
    const effectiveCarrierId = requestedCarrier ?? this.credentials.carrierId;
    const isEnvia = effectiveCarrierId === "29";
    const response = await this.request(
      this.credentials.labelsUrl,
      {
        tipo: "generarGuia2",
        token,
        idempresa: this.credentials.companyId,
        codigo: this.credentials.companyCode,
        dsclavex: "Webservices",
        plugin: "apiave",
        origen: formatAveonlineLocation(input.origin),
        dsdirre: input.origin.addressLine1,
        dsbarrioo: input.origin.neighborhood ?? "",
        destino: formatAveonlineLocation(input.destination),
        IdTipoEntrega: "1",
        dsdir: input.destination.addressLine1,
        dsbarrio: input.destination.neighborhood ?? "",
        dsnitre: this.credentials.companyDocument,
        dsnombre: input.origin.name,
        dstelre: originPhone,
        dscelularre: originPhone,
        dscorreopre: input.origin.email,
        dsnit: formatAveonlineDocument(input.destination.documentNumber),
        dsnombrecompleto: input.destination.name,
        dscorreop: input.destination.email,
        dstel: destinationPhone,
        dscelular: destinationPhone,
        idtransportador: effectiveCarrierId,
        unidades: 1,
        productos: [
          {
            alto: (input.heightMillimeters / 10).toFixed(1),
            largo: (input.lengthMillimeters / 10).toFixed(1),
            ancho: (input.widthMillimeters / 10).toFixed(1),
            peso: (input.weightGrams / 1000).toFixed(3),
            unidades: 1,
            nombre: content.slice(0, 180) || "Pedido",
            ref: input.packageId,
            valorDeclarado: declaredPesos,
          },
        ],
        dscontenido: content || "Pedido",
        dscom: input.orderNumber,
        // Official Aveonline COD matrix: order total already includes shipping, so keep
        // contraentrega=0 and idasumecosto=0 to collect exact valorrecaudo without double-charging freight.
        idasumecosto: 0,
        contraentrega: 0,
        valorrecaudo: codPesos,
        valorMinimo: 0,
        idagente: this.credentials.agentId,
        dsreferencia: input.requestKey,
        dsordendecompra: input.orderNumber,
        // Double billing guard: "1" simulates without carrier billing/dispatch; "0" issues real billable guides.
        bloquegenerarguia: this.allowRealBilling ? "0" : "1",
        relacion_envios: isEnvia ? "0" : "1",
        enviarcorreos: "0",
        numeroFactura: input.orderNumber,
        dsvalor_pedido: declaredPesos,
      },
      this.options.timeoutMs ?? 20_000,
    );
    const guide = parseGuide(response, input.requestKey, {
      isLookup: false,
      allowLoopback: this.allowLoopback,
      expectedCarrierId: effectiveCarrierId,
      ...(input.carrierName ? { expectedCarrierName: input.carrierName } : {}),
      expectedCashOnDeliveryPesos: codExactPesos,
      expectedDeclaredValuePesos: declaredPesosBigInt,
    });
    if (!guide)
      throw new ShippingProviderError(
        "Aveonline did not return the created guide.",
        "INVALID_RESPONSE",
      );
    return guide;
  }

  async listAgents(): Promise<AveonlineAgentsListResult> {
    const session = await this.authenticateSession();
    const resolvedCompanyId = session.companyId ?? this.credentials.companyId;
    const numericCompanyId = /^\d+$/.test(resolvedCompanyId)
      ? Number(resolvedCompanyId)
      : resolvedCompanyId;
    const agentsResponse = await this.request(`${this.apiOrigin()}/api/comunes/v1.0/agentes.php`, {
      tipo: "listarAgentesPorEmpresaAuth",
      token: session.value,
      idempresa: numericCompanyId,
    });
    if (agentsResponse.status === "error") {
      throw new ShippingProviderError("Aveonline rejected the agent directory query.", "REJECTED");
    }
    if (agentsResponse.status !== "ok" || !Array.isArray(agentsResponse.agentes)) {
      throw new ShippingProviderError(
        "Aveonline returned an invalid agent directory payload.",
        "INVALID_RESPONSE",
      );
    }
    const agents = agentsResponse.agentes
      .map(parseAveonlineAgent)
      .filter((agent): agent is AveonlineAgent => agent !== null);
    return {
      companyId: resolvedCompanyId,
      configuredAgentId: this.credentials.agentId,
      agents,
      resolvedAgent: selectPreferredAveonlineAgent(agents, this.credentials.agentId),
    };
  }

  async listEnabledCarriers(): Promise<readonly AveonlineCarrierSummary[]> {
    const nowMs = this.nowMs();
    const cached = readCachedCarriers(this.credentials.companyId, nowMs);
    if (cached) return cached;
    const session = await this.authenticateSession();
    const resolvedCompanyId = session.companyId ?? this.credentials.companyId;
    const cachedResolved = readCachedCarriers(resolvedCompanyId, nowMs);
    if (cachedResolved) return cachedResolved;
    const numericCompanyId = /^\d+$/.test(resolvedCompanyId)
      ? Number(resolvedCompanyId)
      : resolvedCompanyId;
    const response = await this.request(`${this.apiOrigin()}/api/box/v1.0/transportadora.php`, {
      tipo: "listarTransportadorasPorEmpresaAuth",
      token: session.value,
      id: numericCompanyId,
    });
    const carriers = parseAveonlineCarriersResponse(response);
    saveCachedCarriers(resolvedCompanyId, carriers, nowMs);
    if (resolvedCompanyId !== this.credentials.companyId) {
      saveCachedCarriers(this.credentials.companyId, carriers, nowMs);
    }
    return carriers;
  }

  async quoteRates(
    request: AveonlineQuoteRequest,
    options?: { readonly maxAttempts?: number },
  ): Promise<AveonlineQuoteResult> {
    const packed = computePackedPackage(request.items);
    const terms = resolveAveonlineQuoteTerms(request);
    const originCity = formatAveonlineQuoteCity(request.origin);
    const destinationCity = formatAveonlineQuoteCity(request.destination);
    const companyKey = this.credentials.companyId;
    const cacheKey = buildQuoteFallbackCacheKey({
      companyId: companyKey,
      originCity,
      destinationCity,
      packed,
      cashOnDelivery: request.cashOnDelivery,
      cashOnDeliveryCents: terms.cashOnDeliveryCents,
      merchandiseTotalCents: terms.merchandiseTotalCents,
      carrierId: terms.carrierId,
    });
    const nowMs = this.nowMs();
    if (isQuoteBreakerOpen(companyKey, nowMs)) {
      const fallback = readLastGoodQuotes(cacheKey, nowMs);
      if (fallback) return { quotes: fallback, packed, estimated: true };
      throw new ShippingProviderError(
        "Aveonline quote circuit breaker is temporarily open.",
        "NETWORK_UNCERTAIN",
      );
    }

    const productos = buildAveonlineCotizarProductos(packed, request.items);
    const requestedAttempts = options?.maxAttempts ?? 2;
    const maxAttempts = Math.min(2, Math.max(1, Math.trunc(requestedAttempts)));
    let lastError: unknown = null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (this.httpBudget && this.httpBudget.used >= this.httpBudget.limit) {
        lastError = new ShippingProviderError(
          "Aveonline outbound HTTP request budget exhausted.",
          "NETWORK_UNCERTAIN",
        );
        break;
      }
      try {
        const session = await this.authenticateSession();
        const resolvedCompanyId = session.companyId ?? this.credentials.companyId;
        const response = await this.request(
          this.credentials.labelsUrl,
          {
            tipo: "cotizarDoble",
            access: "",
            token: session.value,
            idempresa: /^\d+$/.test(resolvedCompanyId)
              ? Number(resolvedCompanyId)
              : resolvedCompanyId,
            origen: originCity,
            destino: destinationCity,
            productos,
            ...(terms.carrierId === null ? {} : { idtransportador: terms.carrierId }),
            contraentrega: 0,
            contraentregaPayment: 0,
            valorrecaudo: request.cashOnDelivery
              ? centsToPesosString(terms.cashOnDeliveryCents)
              : 0,
            valorMinimo: 0,
            idasumecosto: 0,
            plugin: "apiave",
          },
          this.options.timeoutMs ?? 15_000,
        );
        const quotes = parseAveonlineQuoteResponse(response, {
          cashOnDelivery: request.cashOnDelivery,
          cashOnDeliveryCents: terms.cashOnDeliveryCents,
          merchandiseTotalCents: terms.merchandiseTotalCents,
          declaredValuePesos: packed.declaredValuePesos,
          carrierId: terms.carrierId,
        });
        recordQuoteBreakerSuccess(companyKey);
        saveLastGoodQuotes(cacheKey, quotes, this.nowMs());
        return { quotes, packed, estimated: false };
      } catch (error) {
        lastError = error;
        const isTransient =
          error instanceof ShippingProviderError && error.code === "NETWORK_UNCERTAIN";
        if (!isTransient) throw error;
        recordQuoteBreakerFailure(companyKey, this.nowMs());
      }
    }

    const fallback = readLastGoodQuotes(cacheKey, this.nowMs());
    if (fallback) {
      return { quotes: fallback, packed, estimated: true };
    }
    throw lastError instanceof Error
      ? lastError
      : new ShippingProviderError("Aveonline shipping quote failed.", "NETWORK_UNCERTAIN");
  }

  async verifyConnection(): Promise<AveonlineConnectionProbeResult> {
    const startedAt = Date.now();
    this.token = null;
    const session = await this.authenticateSession();
    const resolvedCompanyId = session.companyId ?? this.credentials.companyId;
    const numericCompanyId = /^\d+$/.test(resolvedCompanyId)
      ? Number(resolvedCompanyId)
      : resolvedCompanyId;
    const origin = this.apiOrigin();
    const [agentsResponse, carriersResponse] = await Promise.all([
      this.request(`${origin}/api/comunes/v1.0/agentes.php`, {
        tipo: "listarAgentesPorEmpresaAuth",
        token: session.value,
        idempresa: numericCompanyId,
      }),
      this.request(`${origin}/api/box/v1.0/transportadora.php`, {
        tipo: "listarTransportadorasPorEmpresaAuth",
        token: session.value,
        id: numericCompanyId,
      }),
    ]);
    const rawAgents =
      agentsResponse.status === "ok" && Array.isArray(agentsResponse.agentes)
        ? agentsResponse.agentes
        : [];
    const agents = rawAgents
      .map(parseAveonlineAgent)
      .filter((agent): agent is AveonlineAgent => agent !== null);
    const agentMatched = agents.some((agent) => agent.id === this.credentials.agentId);
    const resolvedAgent = selectPreferredAveonlineAgent(agents, this.credentials.agentId);
    const carriers =
      carriersResponse.status === "ok" && Array.isArray(carriersResponse.transportadoras)
        ? carriersResponse.transportadoras
        : [];
    let carrierName: string | null = null;
    let carrierMatched = false;
    for (const entry of carriers) {
      const record = recordValue(entry);
      if (record && String(record.id ?? "") === this.credentials.carrierId) {
        carrierMatched = true;
        carrierName =
          typeof record.text === "string"
            ? record.text
                .replace(/[\u0000-\u001f\u007f]/g, " ")
                .trim()
                .slice(0, 120) || null
            : null;
        break;
      }
    }
    return {
      ok: true,
      companyId: resolvedCompanyId,
      companyName: session.companyName,
      isDemoAccount: resolvedCompanyId === AVEONLINE_DEMO_COMPANY_ID,
      companyIdMatches: resolvedCompanyId === this.credentials.companyId,
      agentMatched,
      agentCount: agents.length,
      resolvedAgentId: resolvedAgent?.id ?? null,
      resolvedAgentName: resolvedAgent?.name ?? null,
      resolvedAgentCity: resolvedAgent?.cityRaw ?? null,
      carrierMatched,
      carrierName,
      carrierCount: carriers.length,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  }

  async getTracking(trackingCode: string): Promise<AveonlineTrackingResult> {
    if (!/^[A-Za-z0-9_-]{3,120}$/.test(trackingCode)) {
      throw new ShippingProviderError("Tracking code has an invalid format.", "REJECTED");
    }
    const session = await this.authenticateSession();
    const companyId = session.companyId ?? this.credentials.companyId;
    const response = await this.request(`${this.apiOrigin()}/api/nal/v1.0/guia.php`, {
      tipo: "obtenerEstadoAuth",
      token: session.value,
      id: /^\d+$/.test(companyId) ? Number(companyId) : companyId,
      guia: trackingCode,
    });
    const guides = response.status === "ok" && Array.isArray(response.guias) ? response.guias : [];
    const guide = recordValue(guides[0]);
    if (!guide) {
      throw new ShippingProviderError("Aveonline tracking guide was not found.", "REJECTED");
    }
    const carrierStatusRaw = typeof guide.estado === "string" ? guide.estado.trim() : "";
    const rawHistory = Array.isArray(guide.historicos) ? guide.historicos : [];
    const history: AveonlineTrackingEvent[] = rawHistory
      .map((entry) => recordValue(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
      .map((entry) => ({
        status: typeof entry.estado === "string" ? entry.estado.trim() : "",
        description: typeof entry.descripcion === "string" ? entry.descripcion.trim() : "",
        clarification: typeof entry.aclaracion === "string" ? entry.aclaracion.trim() : "",
        occurredAt: parseAveonlineBogotaDate(
          typeof entry.fechamostrar === "string"
            ? entry.fechamostrar
            : typeof entry.fecha === "string"
              ? entry.fecha
              : undefined,
        ),
      }));
    const upper = carrierStatusRaw.toUpperCase();
    return {
      trackingCode,
      status: mapAveonlineTrackingStatus(carrierStatusRaw),
      carrierStatusRaw,
      isVoided: upper.includes("ANULAD") || upper.includes("CANCEL"),
      history,
    };
  }

  async findLabel(
    requestKey: string,
    expectation?: ShippingLabelExpectation,
  ): Promise<ShippingLabelResult | null> {
    assertIntegrationKey(requestKey, "requestKey");
    const expectedCashOnDeliveryPesos =
      expectation?.cashOnDeliveryCents !== undefined
        ? codCentsToExactPesos(expectation.cashOnDeliveryCents)
        : undefined;
    const expectedDeclaredValuePesos =
      expectation?.declaredValueCents !== undefined
        ? declaredValueCentsToAveonlinePesos(
            expectation.declaredValueCents,
            AVEONLINE_MIN_DECLARED_PESOS,
          )
        : undefined;
    const expectedCarrierId = expectation
      ? (expectation.carrierId ?? this.credentials.carrierId)
      : undefined;
    const token = await this.authenticate();
    const encodedKey = encodeURIComponent(requestKey);
    const baseUrl = this.credentials.lookupUrl
      .replaceAll("{requestKey}", encodedKey)
      .replaceAll("%7BrequestKey%7D", encodedKey)
      .replaceAll("%7brequestKey%7d", encodedKey);
    this.consumeHttpBudget();
    try {
      const response = await fetchWithLimit({
        url: baseUrl,
        init: {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ tipo: "consultarGuia", token, dsreferencia: requestKey }),
        },
        fetchImpl: this.options.fetchImpl ?? fetch,
        allowLoopback: this.allowLoopback,
        timeoutMs: this.options.timeoutMs ?? 15_000,
      });
      if (response.status === 404) {
        const trimmed = response.body.trimStart().toLowerCase();
        if (trimmed.startsWith("<!doctype") || trimmed.startsWith("<html")) {
          throw new ShippingProviderError(
            "Aveonline reconciliation returned an HTML 404 page; verify lookupUrl.",
            "NETWORK_UNCERTAIN",
          );
        }
        return null;
      }
      if (response.status === 429 || response.status >= 500)
        throw new ShippingProviderError(
          "Aveonline reconciliation is temporarily unavailable.",
          "NETWORK_UNCERTAIN",
        );
      if (response.status < 200 || response.status >= 300)
        throw new ShippingProviderError(
          "Aveonline rejected the reconciliation request.",
          "HTTP_ERROR",
        );
      return parseGuide(parseHttpJson(response.body), requestKey, {
        isLookup: true,
        allowLoopback: this.allowLoopback,
        ...(expectedCarrierId ? { expectedCarrierId } : {}),
        ...(expectation?.carrierName ? { expectedCarrierName: expectation.carrierName } : {}),
        ...(expectedCashOnDeliveryPesos !== undefined ? { expectedCashOnDeliveryPesos } : {}),
        ...(expectedDeclaredValuePesos !== undefined ? { expectedDeclaredValuePesos } : {}),
      });
    } catch (error) {
      if (error instanceof ShippingProviderError) throw error;
      if (error instanceof IntegrationTransportError)
        throw new ShippingProviderError(
          "Aveonline reconciliation did not produce a result.",
          "NETWORK_UNCERTAIN",
        );
      throw error;
    }
  }
}

export function flexTrackingCode(requestKey: string): string {
  const suffix = createHash("sha256").update(requestKey).digest("hex").slice(0, 20).toUpperCase();
  return `FLEX-${suffix}`;
}

export class FlexShippingProvider implements ShippingProvider {
  async createLabel(input: ShippingLabelRequest): Promise<ShippingLabelResult> {
    assertIntegrationKey(input.requestKey, "requestKey");
    return {
      providerReference: input.requestKey,
      trackingCode: flexTrackingCode(input.requestKey),
      carrier: "FLEX",
      labelUrl: null,
    };
  }

  async findLabel(requestKey: string): Promise<ShippingLabelResult | null> {
    assertIntegrationKey(requestKey, "requestKey");
    return {
      providerReference: requestKey,
      trackingCode: flexTrackingCode(requestKey),
      carrier: "FLEX",
      labelUrl: null,
    };
  }
}
