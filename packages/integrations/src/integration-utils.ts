import { createHash } from "node:crypto";
import { isIP } from "node:net";

const maxSignedBigInt = 9_223_372_036_854_775_807n;
export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const operationKeyPattern = /^[A-Za-z0-9._:-]{3,128}$/;

export function assertIntegrationUuid(value: string, field: string): string {
  if (typeof value !== "string" || !uuidPattern.test(value))
    throw new TypeError(`${field} must be a canonical UUID.`);
  return value;
}

export function assertIntegrationKey(value: string, field = "idempotencyKey"): string {
  if (typeof value !== "string" || !operationKeyPattern.test(value)) {
    throw new TypeError(`${field} must contain 3 to 128 safe ASCII characters.`);
  }
  return value;
}

export function integrationText(
  value: string,
  field: string,
  maximum: number,
  minimum = 1,
): string {
  if (
    typeof value !== "string" ||
    value.trim() !== value ||
    value.length < minimum ||
    value.length > maximum ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new TypeError(
      `${field} must be trimmed, printable and contain ${minimum} to ${maximum} characters.`,
    );
  }
  return value;
}

export function integrationMoney(value: bigint, field: string, allowZero = true): bigint {
  if (typeof value !== "bigint" || value < (allowZero ? 0n : 1n) || value > maxSignedBigInt) {
    throw new TypeError(
      `${field} must fit a ${allowZero ? "non-negative" : "positive"} signed BIGINT.`,
    );
  }
  return value;
}

export function hash32(value: Uint8Array, field: string): Uint8Array<ArrayBuffer> {
  if (!(value instanceof Uint8Array) || value.length !== 32)
    throw new TypeError(`${field} must contain exactly 32 bytes.`);
  return Uint8Array.from(value);
}

interface IntegrationCanonicalizationOptions {
  readonly strict?: boolean;
}

function serializeCanonical(value: unknown, strict: boolean): string {
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (!strict && value instanceof Uint8Array) {
    return JSON.stringify(Buffer.from(value).toString("base64"));
  }
  if (!strict && value instanceof Date) return JSON.stringify(value.toISOString());
  if (strict && typeof value === "number" && !Number.isFinite(value)) {
    throw new TypeError("Non-finite numbers are not canonical JSON.");
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((entry) =>
        !strict && (entry === undefined || typeof entry === "function" || typeof entry === "symbol")
          ? "null"
          : serializeCanonical(entry, strict),
      )
      .join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    if (strict) {
      const prototype: unknown = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError("Strict integration payloads must contain only plain objects.");
      }
    }
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${serializeCanonical(entry, strict)}`);
    return `{${entries.join(",")}}`;
  }
  if (strict && (value === undefined || typeof value === "function" || typeof value === "symbol")) {
    throw new TypeError("Unsupported value in integration payload.");
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new TypeError("Integration payload must be JSON serializable.");
  }
  return serialized;
}

export function canonicalIntegrationJson(
  value: unknown,
  options: IntegrationCanonicalizationOptions = {},
): string {
  return serializeCanonical(value, options.strict === true);
}

export function integrationDigest(
  value: unknown,
  options: IntegrationCanonicalizationOptions = {},
): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    createHash("sha256").update(canonicalIntegrationJson(value, options), "utf8").digest(),
  );
}

export function centsToDecimal(value: bigint): string {
  integrationMoney(value, "amountCents");
  const whole = value / 100n;
  const cents = (value % 100n).toString().padStart(2, "0");
  return `${whole}.${cents}`;
}

function ipv4Octets(address: string): number[] | null {
  if (isIP(address) !== 4) return null;
  return address.split(".").map(Number);
}

function ipv6Bytes(address: string): Uint8Array | null {
  if (isIP(address) !== 6 || address.includes("%")) return null;
  let normalized = address.toLowerCase();
  const ipv4Suffix = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (ipv4Suffix?.[1]) {
    const octets = ipv4Octets(ipv4Suffix[1]);
    if (!octets) return null;
    normalized = `${normalized.slice(0, -ipv4Suffix[1].length)}${((octets[0]! << 8) | octets[1]!).toString(16)}:${((octets[2]! << 8) | octets[3]!).toString(16)}`;
  }
  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves[1] ? halves[1].split(":") : [];
  if (
    head.some((part) => !/^[0-9a-f]{1,4}$/.test(part)) ||
    tail.some((part) => !/^[0-9a-f]{1,4}$/.test(part))
  ) {
    return null;
  }
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const parts = [...head, ...Array.from({ length: missing }, () => "0"), ...tail];
  if (parts.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let index = 0; index < parts.length; index += 1) {
    const value = Number.parseInt(parts[index]!, 16);
    bytes[index * 2] = value >>> 8;
    bytes[index * 2 + 1] = value & 0xff;
  }
  return bytes;
}

function matchesPrefix(bytes: Uint8Array, offset: number, ...expected: number[]): boolean {
  return expected.every((value, index) => bytes[offset + index] === value);
}

export function isLoopbackIpAddress(address: string): boolean {
  const ipv4 = ipv4Octets(address);
  if (ipv4) return ipv4[0] === 127;
  const ipv6 = ipv6Bytes(address);
  return ipv6 !== null && ipv6.slice(0, 15).every((value) => value === 0) && ipv6[15] === 1;
}

export function isNonPublicIpAddress(address: string): boolean {
  const ipv4 = ipv4Octets(address);
  if (ipv4) {
    const [a = 0, b = 0, c = 0] = ipv4;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  const bytes = ipv6Bytes(address);
  if (!bytes) return true;
  const first = bytes[0]!;
  const second = bytes[1]!;
  const third = bytes[2]!;
  const fourth = bytes[3]!;
  const zeroThrough = (end: number): boolean => bytes.slice(0, end).every((value) => value === 0);
  if (zeroThrough(16) || isLoopbackIpAddress(address)) return true;
  if (zeroThrough(12)) return true;
  if (zeroThrough(10) && bytes[10] === 0xff && bytes[11] === 0xff) return true;
  if (
    zeroThrough(8) &&
    bytes[8] === 0xff &&
    bytes[9] === 0xff &&
    bytes[10] === 0 &&
    bytes[11] === 0
  ) {
    return true;
  }
  if (matchesPrefix(bytes, 0, 0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0)) {
    return true;
  }
  if (matchesPrefix(bytes, 0, 0x00, 0x64, 0xff, 0x9b, 0, 1)) return true;
  if (matchesPrefix(bytes, 0, 0x01, 0x00, 0, 0, 0, 0, 0, 0)) return true;
  if ((first & 0xfe) === 0xfc || (first === 0xfe && (second & 0x80) === 0x80) || first === 0xff) {
    return true;
  }
  if (first === 0x20 && second === 0x01) {
    if ((third & 0xfe) === 0 || (third === 0x0d && fourth === 0xb8)) return true;
  }
  if (first === 0x20 && second === 0x02) return true;
  if (first === 0x3f && second === 0xff && (third & 0xf0) === 0) return true;
  if (first === 0x5f && second === 0x00) return true;
  return false;
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const unwrapped = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
  const bare = unwrapped.replace(/\.+$/, "");
  if (
    !bare ||
    bare === "localhost" ||
    bare.endsWith(".localhost") ||
    bare.endsWith(".local") ||
    bare.endsWith(".internal") ||
    bare.endsWith(".lan") ||
    bare.endsWith(".home.arpa") ||
    bare === "::1" ||
    bare === "::" ||
    bare === "0.0.0.0"
  ) {
    return true;
  }
  if (isIP(bare) !== 0) return isNonPublicIpAddress(bare);
  if (!bare.includes(".")) return true;
  return false;
}

export function publicHttpsUrl(
  value: string,
  field: string,
  options:
    | number
    | {
        readonly maximumPathLength?: number;
        readonly allowLoopback?: boolean;
        readonly allowedHostnames?: readonly string[];
        readonly allowQuery?: boolean;
      } = 2048,
): string {
  const maximumPathLength =
    typeof options === "number" ? options : (options.maximumPathLength ?? 2048);
  const allowLoopback = typeof options === "number" ? false : (options.allowLoopback ?? false);
  const allowedHostnames =
    typeof options === "number"
      ? null
      : (options.allowedHostnames?.map((hostname) => hostname.toLowerCase().replace(/\.+$/, "")) ??
        null);
  const allowQuery = typeof options === "number" ? true : (options.allowQuery ?? true);
  if (typeof value !== "string" || value.length > maximumPathLength)
    throw new TypeError(`${field} must be a valid URL.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`${field} must be an absolute URL.`);
  }
  const loopback = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname.toLowerCase());
  const protocolOk =
    url.protocol === "https:" || (allowLoopback && url.protocol === "http:" && loopback);
  const normalizedHostname = url.hostname.toLowerCase().replace(/\.+$/, "");
  const hostBlocked = isPrivateOrLocalHostname(url.hostname) && !(allowLoopback && loopback);
  const hostNotAllowed =
    allowedHostnames !== null && !allowedHostnames.includes(normalizedHostname);
  const portBlocked = allowedHostnames !== null && url.port !== "";
  const queryBlocked = !allowQuery && url.search !== "";
  if (
    !protocolOk ||
    hostBlocked ||
    hostNotAllowed ||
    portBlocked ||
    queryBlocked ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new TypeError(
      `${field} requires a public HTTPS URL${allowLoopback ? " (or loopback in LOCAL)" : ""} with no credentials or fragment.`,
    );
  }
  return url.toString();
}

export function credentialObject(
  plaintext: Uint8Array,
  expectedKeys: readonly string[],
): Record<string, unknown> {
  const bytes = Buffer.from(plaintext);
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      throw new TypeError("Credential must be a JSON object.");
    const record = parsed as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    if (JSON.stringify(keys) !== JSON.stringify([...expectedKeys].sort()))
      throw new TypeError("Credential fields do not match the provider contract.");
    return record;
  } finally {
    bytes.fill(0);
  }
}

export function recordValue(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export async function databaseTimestamp(tx: {
  $queryRaw<T>(query: TemplateStringsArray): Promise<T>;
}): Promise<Date> {
  const rows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT CURRENT_TIMESTAMP AS now`;
  const now = rows[0]?.now;
  if (!now) throw new Error("PostgreSQL did not return its current timestamp.");
  return now;
}
