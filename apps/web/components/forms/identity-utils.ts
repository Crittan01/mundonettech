export const colombianDocumentTypes = ["CC", "NIT", "CE", "TI", "PP"] as const;

export type ColombianDocumentType = (typeof colombianDocumentTypes)[number];
export type SocialPlatform = "instagram" | "facebook" | "youtube" | "tiktok" | "linkedin";

const nitWeights = [71, 67, 59, 53, 47, 43, 41, 37, 29, 23, 19, 17, 13, 7, 3] as const;

const socialPlatformLabels: Readonly<Record<SocialPlatform, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
};

export function normalizeNit(value: string): string {
  const hyphenIndex = value.indexOf("-");
  if (hyphenIndex >= 0) {
    const base = value.slice(0, hyphenIndex).replace(/\D/g, "").slice(0, 10);
    const verificationDigit = value.slice(hyphenIndex + 1).replace(/\D/g, "");
    return `${base}-${verificationDigit.slice(0, 1)}`;
  }

  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 6) return digits;
  return `${digits.slice(0, -1)}-${digits.slice(-1)}`;
}

export function normalizeNitEditingValue(value: string): string {
  if (value.includes("-")) return normalizeNit(value);
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 10) return digits;
  return `${digits.slice(0, 10)}-${digits.slice(10)}`;
}

export function completeNitWithVerificationDigit(value: string): string {
  const normalized = normalizeNitEditingValue(value);
  if (!normalized.includes("-") && /^\d{6,10}$/.test(normalized)) {
    return `${normalized}-${calculateNitVerificationDigit(normalized)}`;
  }
  return normalizeNit(normalized);
}

export function calculateNitVerificationDigit(base: string): string | null {
  if (!/^\d{6,10}$/.test(base)) return null;
  const weights = nitWeights.slice(-base.length);
  let sum = 0;
  for (const [index, digit] of Array.from(base).entries()) {
    const weight = weights[index];
    if (weight === undefined) return null;
    sum += Number(digit) * weight;
  }
  const remainder = sum % 11;
  return String(remainder > 1 ? 11 - remainder : remainder);
}

export function validateNit(value: string, required = true): string | undefined {
  const normalized = normalizeNit(value);
  if (!normalized) return required ? "Ingresa el NIT." : undefined;
  const match = normalized.match(/^(\d{6,10})-(\d)$/);
  if (!match?.[1] || !match[2]) {
    const base = normalized.match(/^(\d{6,10})-?$/)?.[1];
    const expectedDigit = base ? calculateNitVerificationDigit(base) : null;
    return expectedDigit
      ? `El dígito de verificación esperado es ${expectedDigit}.`
      : "Ingresa un NIT de 6 a 10 dígitos y un dígito de verificación.";
  }
  const expectedDigit = calculateNitVerificationDigit(match[1]);
  if (expectedDigit === null) {
    return "Ingresa un NIT de 6 a 10 dígitos y un dígito de verificación.";
  }
  if (match[2] !== expectedDigit) {
    return `El dígito de verificación esperado es ${expectedDigit}.`;
  }
  return undefined;
}

export function normalizeDocumentNumber(type: ColombianDocumentType, value: string): string {
  if (type === "NIT") return normalizeNit(value);
  if (type === "CC" || type === "TI") return value.replace(/\D/g, "").slice(0, 10);
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 30);
}

export function validateDocumentNumber(
  type: ColombianDocumentType,
  value: string,
  required = true,
): string | undefined {
  const normalized = normalizeDocumentNumber(type, value);
  if (type === "NIT") return validateNit(normalized, required);
  if (!normalized) return required ? "Ingresa el número de documento." : undefined;
  if (type === "CC" || type === "TI") {
    return /^\d{6,10}$/.test(normalized)
      ? undefined
      : "Ingresa entre 6 y 10 dígitos, sin espacios ni símbolos.";
  }
  if (!/^[A-Z0-9]{3,30}$/.test(normalized)) {
    return "Usa de 3 a 30 letras o números, sin espacios ni símbolos.";
  }
  return undefined;
}

export function formatColombianPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("57")) digits = digits.slice(2);
  digits = digits.slice(0, 10);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function serializeColombianPhone(value: string): string {
  if (validateColombianPhone(value, true) !== undefined) return "";
  const digits = formatColombianPhoneInput(value).replace(/\D/g, "");
  return `+57${digits}`;
}

export function validateColombianPhone(value: string, required = true): string | undefined {
  const digits = formatColombianPhoneInput(value).replace(/\D/g, "");
  if (!digits) return required ? "Ingresa el teléfono." : undefined;
  if (digits.length !== 10) return "Ingresa los 10 dígitos del teléfono, sin el indicativo +57.";
  if (!/^(?:3\d{9}|60\d{8})$/.test(digits)) {
    return "Ingresa un móvil que inicie en 3 o un fijo colombiano que inicie en 60.";
  }
  return undefined;
}

export function normalizeEmail(value: string): string {
  return value.replace(/\s/g, "").toLowerCase();
}

const emailLocalPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const emailDomainLabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function validateEmail(value: string, required = true): string | undefined {
  const normalized = normalizeEmail(value);
  if (!normalized) return required ? "Ingresa el correo electrónico." : undefined;
  const invalidMessage = "Ingresa un correo completo, como usuario@dominio.com.";
  if (normalized.length > 320) return invalidMessage;
  const parts = normalized.split("@");
  if (parts.length !== 2) return invalidMessage;
  const local = parts[0];
  const domain = parts[1];
  if (!local || !domain || local.length > 64 || domain.length > 253) return invalidMessage;
  if (!emailLocalPattern.test(local) || local.includes("..")) return invalidMessage;
  const labels = domain.split(".");
  const topLevelDomain = labels.at(-1);
  if (
    labels.length < 2 ||
    !topLevelDomain ||
    !/^[a-z]{2,63}$/.test(topLevelDomain) ||
    labels.some((label) => !emailDomainLabelPattern.test(label))
  ) {
    return invalidMessage;
  }
  return undefined;
}

const socialHosts: Readonly<Record<SocialPlatform, readonly string[]>> = {
  instagram: ["instagram.com", "www.instagram.com"],
  facebook: ["facebook.com", "www.facebook.com"],
  youtube: ["youtube.com", "www.youtube.com"],
  tiktok: ["tiktok.com", "www.tiktok.com"],
  linkedin: ["linkedin.com", "www.linkedin.com"],
};

const instagramHandlePattern = /^[A-Za-z0-9](?:[A-Za-z0-9._]{0,28}[A-Za-z0-9_])?$/;
const facebookHandlePattern = /^[A-Za-z0-9](?:[A-Za-z0-9.]{0,48}[A-Za-z0-9])?$/;
const videoHandlePattern = /^(?=.*[A-Za-z0-9])[A-Za-z0-9._-]{1,100}$/;
const tiktokHandlePattern = /^[A-Za-z0-9_](?:[A-Za-z0-9._]{0,30}[A-Za-z0-9_])?$/;
const linkedinHandlePattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,98}[A-Za-z0-9])?$/;
const facebookReservedPaths = new Set([
  "ads",
  "business",
  "dialog",
  "events",
  "gaming",
  "groups",
  "help",
  "login",
  "marketplace",
  "plugins",
  "policies",
  "privacy",
  "profile.php",
  "reel",
  "reels",
  "settings",
  "share",
  "sharer",
  "stories",
  "terms",
  "watch",
]);

function socialHandlePath(platform: SocialPlatform, handle: string): string | null {
  switch (platform) {
    case "instagram":
      return instagramHandlePattern.test(handle) && !handle.includes("..") ? `/${handle}` : null;
    case "facebook":
      return facebookHandlePattern.test(handle) &&
        !handle.includes("..") &&
        !facebookReservedPaths.has(handle.toLowerCase())
        ? `/${handle}`
        : null;
    case "youtube":
      return videoHandlePattern.test(handle) ? `/@${handle}` : null;
    case "tiktok":
      return tiktokHandlePattern.test(handle) && !handle.includes("..") ? `/@${handle}` : null;
    case "linkedin":
      return linkedinHandlePattern.test(handle) ? `/company/${handle}` : null;
  }
}

function socialPath(platform: SocialPlatform, pathname: string): string | null {
  const cleanPath = pathname.replace(/\/+$/, "");
  if (!cleanPath.startsWith("/") || cleanPath.includes("//")) return null;
  const segments = cleanPath.split("/").slice(1);
  if (segments.some((segment) => !segment)) return null;

  if (segments.length === 1 && (platform === "instagram" || platform === "facebook")) {
    const handle = segments[0];
    return handle ? socialHandlePath(platform, handle) : null;
  }

  if (platform === "facebook" && segments.length === 3) {
    const [kind, name, identifier] = segments;
    if (
      (kind === "people" || kind === "pages") &&
      name &&
      /^[A-Za-z0-9._-]+$/.test(name) &&
      identifier &&
      /^\d{5,30}$/.test(identifier)
    ) {
      return `/${kind}/${name}/${identifier}`;
    }
    return null;
  }

  if (platform === "youtube") {
    const [kind, identifier] = segments;
    if (segments.length === 1 && kind?.startsWith("@")) {
      const handle = kind.slice(1);
      return videoHandlePattern.test(handle) ? `/@${handle}` : null;
    }
    if (segments.length === 2 && (kind === "c" || kind === "user") && identifier) {
      return videoHandlePattern.test(identifier) ? `/${kind}/${identifier}` : null;
    }
    if (segments.length === 2 && kind === "channel" && identifier) {
      return /^UC[A-Za-z0-9_-]{22}$/.test(identifier) ? `/channel/${identifier}` : null;
    }
    return null;
  }

  if (platform === "tiktok") {
    const handle = segments[0];
    return segments.length === 1 && handle?.startsWith("@")
      ? socialHandlePath(platform, handle.slice(1))
      : null;
  }

  if (platform === "linkedin" && segments.length === 2) {
    const [kind, handle] = segments;
    if ((kind === "in" || kind === "company" || kind === "school") && handle) {
      return linkedinHandlePattern.test(handle) ? `/${kind}/${handle}` : null;
    }
  }

  return null;
}

export function normalizeSocialUrl(platform: SocialPlatform, value: string): string | null {
  const input = value.trim();
  if (!input) return "";
  if (/\s|\\/.test(input)) return null;
  if (input.startsWith("@")) {
    const path = socialHandlePath(platform, input.slice(1));
    return path ? `https://${platform}.com${path}` : null;
  }
  if (input.startsWith("//")) return null;
  const scheme = input.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  if (scheme && scheme !== "https") return null;
  if (scheme === "https" && !/^https:\/\//i.test(input)) return null;

  let url: URL;
  try {
    url = new URL(scheme ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !socialHosts[platform].includes(url.hostname.toLowerCase())
  ) {
    return null;
  }
  const path = socialPath(platform, url.pathname);
  return path ? `https://${platform}.com${path}` : null;
}

export function validateSocialUrl(
  platform: SocialPlatform,
  value: string,
  required = true,
): string | undefined {
  if (!value.trim())
    return required ? `Ingresa la cuenta de ${socialPlatformLabels[platform]}.` : undefined;
  return normalizeSocialUrl(platform, value) === null
    ? `Ingresa @usuario o una URL https válida de ${socialPlatformLabels[platform]}.`
    : undefined;
}

const titleCaseAcronyms: Readonly<Record<string, string>> = {
  "s.a.s": "S.A.S.",
  "s.a.s.": "S.A.S.",
  "s.a": "S.A.",
  "s.a.": "S.A.",
  ltda: "LTDA.",
  "ltda.": "LTDA.",
  "d.c": "D.C.",
  "d.c.": "D.C.",
  ti: "TI",
  "usb-c": "USB-C",
  usb: "USB",
  led: "LED",
  ups: "UPS",
  hdmi: "HDMI",
  nvme: "NVMe",
  ssd: "SSD",
  ram: "RAM",
  api: "API",
  url: "URL",
  pdf: "PDF",
  qr: "QR",
};

const titleCaseConnectors = new Set(["de", "del", "la", "y"]);

function capitalizeSegment(value: string): string {
  return value.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase("es-CO"));
}

function normalizeTitleToken(token: string, index: number): string {
  const leading = token.match(/^[^\p{L}\p{N}]*/u)?.[0] ?? "";
  const remainder = token.slice(leading.length);
  const trailing = remainder.match(/["'”’)\]},;:!?]+$/u)?.[0] ?? "";
  const core = remainder.slice(0, remainder.length - trailing.length);
  if (!core) return token;
  const lower = core.toLocaleLowerCase("es-CO");
  if (index > 0 && titleCaseConnectors.has(lower)) {
    return `${leading}${lower}${trailing}`;
  }
  const acronym = titleCaseAcronyms[lower];
  if (acronym) return `${leading}${acronym}${trailing}`;
  if (lower.endsWith(".") && !lower.slice(0, -1).includes(".")) {
    const withoutPeriodAcronym = titleCaseAcronyms[lower.slice(0, -1)];
    if (withoutPeriodAcronym) {
      const normalizedAcronym = withoutPeriodAcronym.endsWith(".")
        ? withoutPeriodAcronym
        : `${withoutPeriodAcronym}.`;
      return `${leading}${normalizedAcronym}${trailing}`;
    }
  }
  const firstLetterIndex = core.search(/\p{L}/u);
  const afterFirstLetter = firstLetterIndex >= 0 ? core.slice(firstLetterIndex + 1) : "";
  if (/\p{Ll}/u.test(core) && /\p{Lu}/u.test(afterFirstLetter)) {
    return `${leading}${core}${trailing}`;
  }
  if (!/\p{Ll}/u.test(core) && /\p{Lu}/u.test(core) && /\p{N}/u.test(core)) {
    return `${leading}${core}${trailing}`;
  }
  const normalized = lower
    .split(/([-_'’])/u)
    .map((segment) => capitalizeSegment(segment))
    .join("");
  return `${leading}${normalized}${trailing}`;
}

export function normalizeTitleCase(value: string): string {
  const trimmed = value.normalize("NFC").trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/u).map(normalizeTitleToken).join(" ");
}
