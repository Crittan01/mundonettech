export const COOKIE_CONSENT_NAME = "mnt_cookie_consent";
const COOKIE_CONSENT_CHANGED_EVENT = "mnt:cookie-consent-changed";
export const COOKIE_CONSENT_OPEN_EVENT = "mnt:open-cookie-preferences";

export interface CookieConsentRecord {
  readonly policyVersion: string;
  readonly necessary: true;
  readonly functional: boolean;
  readonly analytics: boolean;
  readonly marketing: boolean;
  readonly updatedAt: string;
  readonly anonymousId: string;
}

export interface CookieConsentPreferences {
  readonly functional: boolean;
  readonly analytics: boolean;
  readonly marketing: boolean;
}

interface StoredCookiePayload {
  v: string;
  n: true;
  f: boolean;
  a: boolean;
  m: boolean;
  t: string;
  id: string;
}

const anonymousIdPattern = /^[a-f0-9]{32}$/;
const policyVersionPattern = /^[A-Za-z0-9._-]+$/;

function generateAnonymousId(): string {
  if (typeof globalThis.crypto !== "undefined") {
    if (typeof globalThis.crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    if (typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID().replaceAll("-", "").toLowerCase();
    }
  }
  const timeHex = Date.now().toString(16).padStart(12, "0").slice(-12);
  const randHex = Array.from({ length: 20 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join("");
  return `${timeHex}${randHex}`;
}

export function serializeCookieConsent(record: CookieConsentRecord): string {
  const payload: StoredCookiePayload = {
    v: record.policyVersion,
    n: true,
    f: record.functional,
    a: record.analytics,
    m: record.marketing,
    t: record.updatedAt,
    id: record.anonymousId,
  };
  return encodeURIComponent(JSON.stringify(payload));
}

export function parseCookieConsent(
  rawValue: string | null | undefined,
): CookieConsentRecord | null {
  if (!rawValue) return null;
  try {
    const decoded = decodeURIComponent(rawValue);
    const parsed = JSON.parse(decoded) as Partial<StoredCookiePayload>;
    const trimmedVersion = typeof parsed.v === "string" ? parsed.v.trim() : "";
    const parsedTime = typeof parsed.t === "string" ? Date.parse(parsed.t) : Number.NaN;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      trimmedVersion.length === 0 ||
      trimmedVersion.length > 50 ||
      !policyVersionPattern.test(trimmedVersion) ||
      parsed.n !== true ||
      typeof parsed.f !== "boolean" ||
      typeof parsed.a !== "boolean" ||
      typeof parsed.m !== "boolean" ||
      typeof parsed.t !== "string" ||
      Number.isNaN(parsedTime) ||
      typeof parsed.id !== "string" ||
      !anonymousIdPattern.test(parsed.id)
    ) {
      return null;
    }
    return {
      policyVersion: trimmedVersion,
      necessary: true,
      functional: parsed.f,
      analytics: parsed.a,
      marketing: parsed.m,
      updatedAt: parsed.t,
      anonymousId: parsed.id,
    };
  } catch {
    return null;
  }
}

export function readRawCookieValue(cookieHeader: string, name: string): string | null {
  if (!cookieHeader) return null;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length);
    }
  }
  return null;
}

export function readCookieConsentFromString(
  cookieHeader: string,
  expectedPolicyVersion?: string,
): CookieConsentRecord | null {
  const record = parseCookieConsent(readRawCookieValue(cookieHeader, COOKIE_CONSENT_NAME));
  if (!record) return null;
  if (expectedPolicyVersion && record.policyVersion !== expectedPolicyVersion) return null;
  return record;
}

export function readStoredCookieConsent(
  expectedPolicyVersion?: string,
): CookieConsentRecord | null {
  if (typeof document === "undefined") return null;
  return readCookieConsentFromString(document.cookie, expectedPolicyVersion);
}

export function readAnyCookieConsent(): CookieConsentRecord | null {
  if (typeof document === "undefined") return null;
  return readCookieConsentFromString(document.cookie);
}

export function hasAnalyticsConsent(expectedPolicyVersion: string): boolean {
  const record = readStoredCookieConsent(expectedPolicyVersion);
  return record !== null && record.analytics === true;
}

export function hasMarketingConsent(expectedPolicyVersion: string): boolean {
  const record = readStoredCookieConsent(expectedPolicyVersion);
  return record !== null && record.marketing === true;
}

export function writeCookieConsent(
  preferences: CookieConsentPreferences,
  policyVersion: string,
): CookieConsentRecord {
  const existing = readAnyCookieConsent();
  const record: CookieConsentRecord = {
    policyVersion: policyVersion.trim(),
    necessary: true,
    functional: preferences.functional,
    analytics: preferences.analytics,
    marketing: preferences.marketing,
    updatedAt: new Date().toISOString(),
    anonymousId: existing?.anonymousId ?? generateAnonymousId(),
  };

  if (typeof document !== "undefined") {
    const isSecure = typeof window !== "undefined" && window.location.protocol === "https:";
    const serialized = serializeCookieConsent(record);
    const maxAgeSeconds = 365 * 24 * 60 * 60;
    document.cookie = `${COOKIE_CONSENT_NAME}=${serialized}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${isSecure ? "; Secure" : ""}`;
  }

  if (typeof window !== "undefined") {
    (window as Window & { __mntConsent?: CookieConsentRecord }).__mntConsent = record;
    window.dispatchEvent(
      new CustomEvent<CookieConsentRecord>(COOKIE_CONSENT_CHANGED_EVENT, { detail: record }),
    );
  }

  return record;
}

export function subscribeCookieConsent(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(COOKIE_CONSENT_CHANGED_EVENT, listener);
  return () => window.removeEventListener(COOKIE_CONSENT_CHANGED_EVENT, listener);
}

export function openCookiePreferencesModal(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(COOKIE_CONSENT_OPEN_EVENT));
}
