import { isIP } from "node:net";

import { isLoopbackHostname } from "./test-environment.mjs";

const productionMarkerPattern = /(?:^|[._-])(?:prd|prod|production|live)(?:$|[._-])/i;
const nonProductionMarkerPattern =
  /(?:^|[._-])(?:stg|staging|preview|dev|development|local|localhost)(?:$|[._-])/i;
const commonApprovals = [
  "RELEASE_LEGAL_REVIEW_APPROVED",
  "RELEASE_BUSINESS_IDENTITY_VERIFIED",
  "RELEASE_MAILBOXES_VERIFIED",
  "RELEASE_PAYMENT_PROVIDER_VERIFIED",
  "RELEASE_SHIPPING_PROVIDER_VERIFIED",
  "RELEASE_EMAIL_PROVIDER_VERIFIED",
  "RELEASE_DIAN_PROVIDER_VERIFIED",
  "RELEASE_MERCHANT_CENTER_VERIFIED",
  "RELEASE_MERCADO_LIBRE_VERIFIED",
  "RELEASE_META_VERIFIED",
  "RELEASE_BACKUP_RESTORE_VERIFIED",
  "RELEASE_ALERT_CHANNEL_VERIFIED",
  "RELEASE_SCHEDULERS_VERIFIED",
  "RELEASE_ROLLBACK_APPROVED",
];
const productionApprovals = [
  "RELEASE_DNS_TLS_VERIFIED",
  "RELEASE_STG_E2E_APPROVED",
  "RELEASE_STG_LIGHTHOUSE_APPROVED",
  "RELEASE_STG_K6_APPROVED",
  "RELEASE_STG_SECURITY_APPROVED",
  "RELEASE_GO_LIVE_APPROVED",
];

const canonical32ByteBase64Pattern = /^[A-Za-z0-9+/]{43}=$/;
const placeholderValuePattern = /^REPLACE_WITH_/i;
const bucketNamePattern = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const allowedSslModes = new Set(["require", "verify-ca", "verify-full"]);
const truthyLibpqCompatValues = new Set(["true", "1", "yes", "on"]);
const insecureSslParamValues = new Set(["false", "0", "no-verify", "no", "off"]);
const maxPgInt32 = 2_147_483_647;

function normalizeHostname(hostname) {
  return String(hostname).trim().toLowerCase().replace(/\.+$/, "");
}

function isProductionDomainHost(hostname) {
  const normalized = normalizeHostname(hostname);
  if (normalized === "mundonettech.co" || normalized === "www.mundonettech.co") return true;
  return normalized.endsWith(".mundonettech.co") && !nonProductionMarkerPattern.test(normalized);
}

export function isValidReleaseGpgPassphrase(value) {
  if (typeof value !== "string") return false;
  const byteLength = Buffer.byteLength(value, "utf8");
  const trimmed = value.trim();
  return (
    byteLength >= 32 &&
    byteLength <= 1024 &&
    trimmed.length > 0 &&
    new Set(trimmed).size >= 8 &&
    !hasControlChars(value) &&
    !placeholderValuePattern.test(trimmed)
  );
}

function validTimeoutMinutes(rawValue, minimum = 15, maximum = 1440) {
  if (!/^[1-9][0-9]{0,3}$/.test(rawValue)) return false;
  const parsed = Number(rawValue);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum;
}

function hasControlChars(value) {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  });
}

function isNonPlaceholderString(value, minLength = 1) {
  const trimmed = value?.trim() ?? "";
  return (
    trimmed.length >= minLength &&
    !placeholderValuePattern.test(trimmed) &&
    !hasControlChars(trimmed)
  );
}

function validBase64Key(value) {
  if (typeof value !== "string" || !canonical32ByteBase64Pattern.test(value)) return false;
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== value) return false;
  return new Set(decoded).size >= 8;
}

function ipv4Octets(address) {
  if (isIP(address) !== 4) return null;
  const parts = address.split(".").map((part) => Number(part));
  return parts.length === 4 &&
    parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? parts
    : null;
}

function ipv6Bytes(address) {
  const withoutZone = address.split("%", 1)[0] ?? "";
  if (isIP(withoutZone) !== 6) return null;
  const lower = withoutZone.toLowerCase();
  const [leftRaw, rightRaw, extra] = lower.split("::");
  if (extra !== undefined) return null;
  const parseSide = (raw) => {
    if (!raw) return [];
    const groups = [];
    for (const part of raw.split(":")) {
      if (part.includes(".")) {
        const ipv4 = ipv4Octets(part);
        if (!ipv4) return null;
        groups.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(Number.parseInt(part, 16));
      }
    }
    return groups;
  };
  const left = parseSide(leftRaw ?? "");
  const right = rightRaw !== undefined ? parseSide(rightRaw) : [];
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (rightRaw === undefined ? missing !== 0 : missing < 1) return null;
  const groups = [...left, ...Array.from({ length: missing }, () => 0), ...right];
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 8; index += 1) {
    const group = groups[index];
    bytes[index * 2] = (group >> 8) & 0xff;
    bytes[index * 2 + 1] = group & 0xff;
  }
  return bytes;
}

function isNonPublicIpAddress(address) {
  const ipv4 = ipv4Octets(address);
  if (ipv4) {
    const [a, b, c] = ipv4;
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
  const first = bytes[0];
  const second = bytes[1];
  const third = bytes[2];
  const fourth = bytes[3];
  const zeroThrough = (end) => bytes.slice(0, end).every((value) => value === 0);
  if (zeroThrough(16) || (zeroThrough(15) && bytes[15] === 1)) return true;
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
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes.slice(4, 12).every((value) => value === 0)
  ) {
    return true;
  }
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes[4] === 0 &&
    bytes[5] === 1
  ) {
    return true;
  }
  if (bytes[0] === 0x01 && bytes.slice(1, 8).every((value) => value === 0)) return true;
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

function isPrivateOrLocalHostname(hostname) {
  const lower = hostname.toLowerCase();
  const unwrapped = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
  const bare = unwrapped.replace(/\.+$/, "");
  if (
    !bare ||
    isLoopbackHostname(bare) ||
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
  return !bare.includes(".");
}

function validHttpsUrl(value, { allowLoopback = false, requirePublicHost = false } = {}) {
  if (typeof value !== "string" || hasControlChars(value) || /REPLACE_WITH_/i.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    const hostOk = requirePublicHost
      ? !isPrivateOrLocalHostname(url.hostname)
      : allowLoopback || !isLoopbackHostname(url.hostname);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      hostOk
    );
  } catch {
    return false;
  }
}

function validHttpsOrigin(value, targetEnvironment) {
  if (!validHttpsUrl(value)) return false;
  const url = new URL(value);
  if (value.replace(/\/$/, "") !== url.origin) return false;
  if (
    targetEnvironment === "STG" &&
    (productionMarkerPattern.test(url.hostname) || isProductionDomainHost(url.hostname))
  ) {
    return false;
  }
  if (targetEnvironment === "PRD" && nonProductionMarkerPattern.test(url.hostname)) return false;
  return true;
}

function validPostgresqlUrl(value, targetEnvironment) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    hasControlChars(value) ||
    /REPLACE_WITH_/i.test(value)
  ) {
    return false;
  }
  try {
    const url = new URL(value);
    const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    const user = decodeURIComponent(url.username);
    const combinedMarkers = `${url.hostname}/${user}/${database}`;
    const sslModes = [];
    let hasInsecureCompatOrSsl = false;
    for (const [key, rawParamValue] of url.searchParams.entries()) {
      const normalizedKey = key.toLowerCase();
      const normalizedValue = rawParamValue.trim().toLowerCase();
      if (normalizedKey === "sslmode") {
        sslModes.push(normalizedValue);
      } else if (
        normalizedKey === "uselibpqcompat" &&
        truthyLibpqCompatValues.has(normalizedValue)
      ) {
        hasInsecureCompatOrSsl = true;
      } else if (normalizedKey === "ssl" && insecureSslParamValues.has(normalizedValue)) {
        hasInsecureCompatOrSsl = true;
      }
    }
    const validSslMode = sslModes.length === 1 && allowedSslModes.has(sslModes[0]);
    return (
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      Boolean(url.hostname) &&
      !isLoopbackHostname(url.hostname) &&
      Boolean(database) &&
      !database.includes("/") &&
      validSslMode &&
      !hasInsecureCompatOrSsl &&
      (targetEnvironment !== "STG" ||
        (!productionMarkerPattern.test(combinedMarkers) &&
          !isProductionDomainHost(url.hostname))) &&
      (targetEnvironment !== "PRD" || !nonProductionMarkerPattern.test(combinedMarkers))
    );
  } catch {
    return false;
  }
}

function databaseRole(value) {
  try {
    return decodeURIComponent(new URL(value).username);
  } catch {
    return null;
  }
}

function databasePassword(value) {
  try {
    return decodeURIComponent(new URL(value).password);
  } catch {
    return null;
  }
}

function validOutboundEmailSetting(rawValue) {
  const normalized = rawValue?.trim().toLowerCase();
  return !normalized || normalized === "0" || normalized === "false";
}

function validKeyVersion(version) {
  if (!/^[1-9][0-9]{0,9}$/.test(version ?? "")) return false;
  const parsed = Number(version);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maxPgInt32;
}

function parseValidKeyRingKeys(serialized, activeVersion) {
  try {
    const ring = JSON.parse(serialized);
    if (!ring || Array.isArray(ring) || typeof ring !== "object") return null;
    if (!validKeyVersion(activeVersion)) return null;
    const entries = Object.entries(ring);
    if (
      entries.length === 0 ||
      !Object.hasOwn(ring, activeVersion) ||
      !entries.every(([version, key]) => validKeyVersion(version) && validBase64Key(key))
    ) {
      return null;
    }
    return entries.map(([, key]) => key);
  } catch {
    return null;
  }
}

function cspDirective(csp, name) {
  return csp
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith(`${name} `));
}

function hasProductionHeaders(response) {
  const csp = response.headers.get("content-security-policy") ?? "";
  const hsts = response.headers.get("strict-transport-security") ?? "";
  const imgSrc = cspDirective(csp, "img-src") ?? "";
  const mediaSrc = cspDirective(csp, "media-src") ?? "";
  const referrerPolicy = response.headers.get("referrer-policy") ?? "";
  const permissionsPolicy = response.headers.get("permissions-policy") ?? "";
  return (
    response.headers.get("x-content-type-options") === "nosniff" &&
    response.headers.get("x-frame-options") === "DENY" &&
    hsts.includes("max-age=63072000") &&
    /includeSubDomains/i.test(hsts) &&
    csp.includes("default-src 'self'") &&
    csp.includes("frame-ancestors 'none'") &&
    csp.includes("object-src 'none'") &&
    csp.includes("base-uri 'self'") &&
    csp.includes("form-action 'self'") &&
    !csp.includes("'unsafe-eval'") &&
    imgSrc.length > 0 &&
    !/(?:^|\s)https:(?:\s|$)/.test(imgSrc) &&
    mediaSrc.length > 0 &&
    !/(?:^|\s)https:(?:\s|$)/.test(mediaSrc) &&
    (referrerPolicy === "strict-origin-when-cross-origin" || referrerPolicy === "no-referrer") &&
    permissionsPolicy.includes("camera=()") &&
    permissionsPolicy.includes("geolocation=()") &&
    response.headers.get("cross-origin-opener-policy") === "same-origin" &&
    response.headers.get("cross-origin-resource-policy") === "same-origin" &&
    !response.headers.has("x-powered-by") &&
    response.headers.get("access-control-allow-origin") !== "*"
  );
}

export function validateReleaseConfiguration(environment, options = {}) {
  const targetEnvironment = environment.RELEASE_ENVIRONMENT;
  const checks = [];
  const check = (name, passed) => checks.push({ name, passed: Boolean(passed) });
  check("release.environment", targetEnvironment === "STG" || targetEnvironment === "PRD");
  if (targetEnvironment !== "STG" && targetEnvironment !== "PRD") return checks;
  check(
    "release.integrationEnvironment",
    environment.INTEGRATION_ENVIRONMENT === targetEnvironment,
  );
  check("release.nodeEnvProduction", environment.NODE_ENV === "production");
  check("release.emailEnabled", validOutboundEmailSetting(environment.EMAIL_SEND_DISABLED));
  check(
    "release.clientIpAdapter",
    environment.VERCEL === "1" || environment.TRUSTED_PROXY === "cloudflare",
  );
  const vercelEnv = environment.VERCEL_ENV?.trim() ?? "";
  if (environment.VERCEL === "1" || vercelEnv) {
    check(
      "release.vercelEnvParity",
      targetEnvironment === "PRD" ? vercelEnv === "production" : vercelEnv === "preview",
    );
  }
  check(
    "release.bootstrapSecretsUnset",
    environment.BOOTSTRAP_ADMIN_PASSWORD === undefined &&
      environment.BOOTSTRAP_ADMIN_LINK_EXISTING === undefined,
  );
  const bankTransfer = environment.BANK_TRANSFER_INSTRUCTIONS?.trim();
  if (bankTransfer) {
    const hasDisallowedBankTransferControl = [...bankTransfer].some((char) => {
      const codePoint = char.codePointAt(0) ?? 0;
      return (
        (codePoint < 32 && codePoint !== 9 && codePoint !== 10 && codePoint !== 13) ||
        codePoint === 127
      );
    });
    check(
      "release.bankTransferInstructions",
      bankTransfer.length >= 20 &&
        bankTransfer.length <= 2000 &&
        !placeholderValuePattern.test(bankTransfer) &&
        !hasDisallowedBankTransferControl,
    );
  }
  check("release.targetHttps", validHttpsOrigin(environment.RELEASE_TARGET_URL, targetEnvironment));
  check(
    "release.publicSiteUrl",
    validHttpsOrigin(environment.NEXT_PUBLIC_SITE_URL, targetEnvironment),
  );
  check("release.serverSiteUrl", validHttpsOrigin(environment.SITE_URL, targetEnvironment));
  let targetOrigin = "";
  try {
    targetOrigin = new URL(environment.RELEASE_TARGET_URL).origin;
    check(
      "release.canonicalOrigin",
      environment.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") === targetOrigin,
    );
    check("release.serverOrigin", environment.SITE_URL?.replace(/\/$/, "") === targetOrigin);
    check(
      "release.turnstileHostname",
      environment.TURNSTILE_EXPECTED_HOSTNAME === new URL(targetOrigin).hostname,
    );
  } catch {
    check("release.canonicalOrigin", false);
    check("release.serverOrigin", false);
    check("release.turnstileHostname", false);
  }
  check("release.database", validPostgresqlUrl(environment.DATABASE_URL, targetEnvironment));
  check(
    "release.runtimeRole",
    validPostgresqlUrl(environment.DATABASE_URL, targetEnvironment) &&
      databaseRole(environment.DATABASE_URL) === "app_runtime",
  );
  check(
    "release.migrationDatabase",
    validPostgresqlUrl(environment.DIRECT_URL, targetEnvironment) &&
      databaseRole(environment.DIRECT_URL) !== null &&
      databaseRole(environment.DIRECT_URL) !== "app_runtime" &&
      Boolean(databasePassword(environment.DATABASE_URL)) &&
      Boolean(databasePassword(environment.DIRECT_URL)) &&
      databasePassword(environment.DATABASE_URL) !== databasePassword(environment.DIRECT_URL),
  );
  if (environment.DIRECT_URL?.trim()) {
    check("release.directDatabase", validPostgresqlUrl(environment.DIRECT_URL, targetEnvironment));
  }
  check(
    "release.supabaseUrl",
    validHttpsOrigin(environment.NEXT_PUBLIC_SUPABASE_URL, targetEnvironment),
  );
  check(
    "release.supabaseServerOverride",
    (environment.SUPABASE_URL === undefined ||
      (environment.SUPABASE_URL.trim().length > 0 &&
        environment.SUPABASE_URL.replace(/\/$/, "") ===
          environment.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, ""))) &&
      (environment.SUPABASE_PUBLISHABLE_KEY === undefined ||
        (environment.SUPABASE_PUBLISHABLE_KEY.trim().length > 0 &&
          environment.SUPABASE_PUBLISHABLE_KEY ===
            environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)) &&
      (environment.NEXT_PUBLIC_SUPABASE_ANON_KEY === undefined ||
        (environment.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim().length > 0 &&
          environment.NEXT_PUBLIC_SUPABASE_ANON_KEY ===
            environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)),
  );
  const supabasePublishableKey = environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  const supabaseServiceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  check(
    "release.supabasePublishableKey",
    isNonPlaceholderString(supabasePublishableKey, 20) &&
      !/test_only/i.test(supabasePublishableKey),
  );
  check(
    "release.supabaseServiceRoleKey",
    isNonPlaceholderString(supabaseServiceRoleKey, 20) &&
      !/test_only/i.test(supabaseServiceRoleKey),
  );
  check(
    "release.supabaseKeySeparation",
    Boolean(supabasePublishableKey) &&
      Boolean(supabaseServiceRoleKey) &&
      supabasePublishableKey !== supabaseServiceRoleKey,
  );
  const hmacSecretNames = [
    "SESSION_TIMEOUT_SECRET",
    "SECURITY_EVENT_PEPPER",
    "RECOVERY_CODE_PEPPER",
  ];
  for (const name of hmacSecretNames) {
    check(`release.${name}`, validBase64Key(environment[name]));
  }
  const cronSecretNames = [
    "CMS_CRON_SECRET",
    "ORDER_CRON_SECRET",
    "DOMAIN_WORKER_CRON_SECRET",
    "HEALTH_CRON_SECRET",
    "CHANNEL_CRON_SECRET",
  ];
  for (const name of cronSecretNames) {
    check(`release.${name}`, validBase64Key(environment[name]));
  }
  check(
    "release.cmsJobActor",
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      environment.CMS_JOB_ACTOR_ID ?? "",
    ),
  );
  check(
    "release.crmJobActor",
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      environment.CRM_JOB_ACTOR_ID ?? "",
    ),
  );
  check(
    "release.channelJobActor",
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      environment.CHANNEL_JOB_ACTOR_ID ?? "",
    ),
  );
  check("release.mercadoLibreTokenEndpoint", !environment.MERCADO_LIBRE_TOKEN_URL);
  check("release.mercadoLibreApiEndpoint", !environment.MERCADO_LIBRE_API_URL);
  check("release.metaCapiEndpoint", !environment.META_CAPI_API_URL);
  const turnstileSiteKey = environment.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
  const turnstileSecretKey = environment.TURNSTILE_SECRET_KEY?.trim() ?? "";
  check(
    "release.turnstileSiteKey",
    isNonPlaceholderString(turnstileSiteKey) && !/^[123]x0{10}/i.test(turnstileSiteKey),
  );
  check(
    "release.turnstileSecretKey",
    isNonPlaceholderString(turnstileSecretKey) && !/^[123]x0{10}/i.test(turnstileSecretKey),
  );
  check(
    "release.turnstileKeySeparation",
    Boolean(turnstileSiteKey) &&
      Boolean(turnstileSecretKey) &&
      turnstileSiteKey !== turnstileSecretKey,
  );
  check("release.turnstileVerificationEndpoint", !environment.TURNSTILE_VERIFY_ENDPOINT);
  check(
    "release.alertChannel",
    validHttpsUrl(environment.SECURITY_ALERT_WEBHOOK_URL, { requirePublicHost: true }) &&
      validBase64Key(environment.SECURITY_ALERT_WEBHOOK_SECRET),
  );
  const keyRingKeys = parseValidKeyRingKeys(
    environment[`INTEGRATION_CREDENTIAL_KEYS_${targetEnvironment}`],
    environment[`INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_${targetEnvironment}`],
  );
  check("release.credentialKeyRing", keyRingKeys !== null);
  const passphraseEnvironment = environment.BACKUP_GPG_PASSPHRASE;
  const passphraseFile = environment.BACKUP_GPG_PASSPHRASE_FILE?.trim();
  const effectivePassphrase = passphraseFile
    ? options.backupGpgPassphraseFileValue
    : passphraseEnvironment;
  const includePassphraseInDistinct = typeof effectivePassphrase === "string" || !passphraseFile;
  const allIndependentSecrets = [
    environment.SESSION_TIMEOUT_SECRET,
    environment.SECURITY_EVENT_PEPPER,
    environment.RECOVERY_CODE_PEPPER,
    environment.CMS_CRON_SECRET,
    environment.ORDER_CRON_SECRET,
    environment.DOMAIN_WORKER_CRON_SECRET,
    environment.HEALTH_CRON_SECRET,
    environment.CHANNEL_CRON_SECRET,
    environment.SECURITY_ALERT_WEBHOOK_SECRET,
    supabaseServiceRoleKey,
    turnstileSecretKey,
    environment.R2_SECRET_ACCESS_KEY?.trim(),
    environment.R2_BACKUP_SECRET_ACCESS_KEY?.trim(),
    ...(includePassphraseInDistinct ? [effectivePassphrase?.trim()] : []),
    ...(keyRingKeys ?? []),
  ].filter((value) => typeof value === "string" && value.length > 0);
  const expectedSecretCount =
    hmacSecretNames.length +
    cronSecretNames.length +
    5 +
    (includePassphraseInDistinct ? 1 : 0) +
    (keyRingKeys?.length ?? 0);
  check(
    "release.distinctSecrets",
    keyRingKeys !== null &&
      allIndependentSecrets.length === expectedSecretCount &&
      new Set(allIndependentSecrets).size === allIndependentSecrets.length,
  );
  check(
    "release.localCredentialIsolation",
    !environment.INTEGRATION_CREDENTIAL_KEYS_LOCAL &&
      !environment.INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_LOCAL,
  );
  const otherEnvironment = targetEnvironment === "STG" ? "PRD" : "STG";
  check(
    "release.otherCredentialIsolation",
    !environment[`INTEGRATION_CREDENTIAL_KEYS_${otherEnvironment}`] &&
      !environment[`INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_${otherEnvironment}`],
  );
  check("release.r2Endpoint", validHttpsOrigin(environment.R2_ENDPOINT, targetEnvironment));
  const r2Bucket = environment.R2_BUCKET?.trim() ?? "";
  check(
    "release.r2Bucket",
    bucketNamePattern.test(r2Bucket) &&
      !placeholderValuePattern.test(r2Bucket) &&
      (targetEnvironment !== "STG" || !productionMarkerPattern.test(r2Bucket)) &&
      (targetEnvironment !== "PRD" || !nonProductionMarkerPattern.test(r2Bucket)),
  );
  check("release.r2AccessKey", isNonPlaceholderString(environment.R2_ACCESS_KEY_ID));
  check("release.r2SecretKey", isNonPlaceholderString(environment.R2_SECRET_ACCESS_KEY));
  check(
    "release.r2BackupEndpoint",
    validHttpsOrigin(environment.R2_BACKUP_ENDPOINT, targetEnvironment),
  );
  const backupBucket = environment.R2_BACKUP_BUCKET?.trim() ?? "";
  check(
    "release.r2BackupBucket",
    bucketNamePattern.test(backupBucket) &&
      !placeholderValuePattern.test(backupBucket) &&
      backupBucket !== r2Bucket &&
      (targetEnvironment !== "STG" || !productionMarkerPattern.test(backupBucket)) &&
      (targetEnvironment !== "PRD" || !nonProductionMarkerPattern.test(backupBucket)),
  );
  check("release.r2BackupAccessKey", isNonPlaceholderString(environment.R2_BACKUP_ACCESS_KEY_ID));
  check(
    "release.r2BackupSecretKey",
    isNonPlaceholderString(environment.R2_BACKUP_SECRET_ACCESS_KEY),
  );
  check(
    "release.r2BackupCredentialSeparation",
    (environment.R2_BACKUP_ACCESS_KEY_ID?.trim() ?? "") !==
      (environment.R2_ACCESS_KEY_ID?.trim() ?? "") &&
      (environment.R2_BACKUP_SECRET_ACCESS_KEY?.trim() ?? "") !==
        (environment.R2_SECRET_ACCESS_KEY?.trim() ?? ""),
  );
  const rawRecoveryBuckets = (environment.R2_RECOVERY_BUCKETS ?? "")
    .split(",")
    .map((name) => name.trim());
  const recoveryBuckets = new Set(rawRecoveryBuckets.filter(Boolean));
  check(
    "release.r2RecoveryBuckets",
    rawRecoveryBuckets.every(Boolean) &&
      rawRecoveryBuckets.length === recoveryBuckets.size &&
      recoveryBuckets.size >= 2 &&
      recoveryBuckets.size <= 32 &&
      recoveryBuckets.has(r2Bucket) &&
      recoveryBuckets.has(backupBucket) &&
      [...recoveryBuckets].every(
        (name) =>
          /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) &&
          (targetEnvironment !== "STG" || !productionMarkerPattern.test(name)) &&
          (targetEnvironment !== "PRD" || !nonProductionMarkerPattern.test(name)),
      ),
  );
  check(
    "release.backupGpgPassphrase",
    Boolean(passphraseEnvironment) !== Boolean(passphraseFile) &&
      (passphraseFile
        ? isNonPlaceholderString(passphraseFile)
        : isValidReleaseGpgPassphrase(passphraseEnvironment)),
  );
  if (
    environment.RECOVERY_POSTGRES_RUNNER !== undefined &&
    environment.RECOVERY_POSTGRES_RUNNER !== ""
  ) {
    check(
      "release.recoveryPostgresRunner",
      environment.RECOVERY_POSTGRES_RUNNER.trim() === "local",
    );
  }
  if (
    environment.BACKUP_RUN_TIMEOUT_MINUTES !== undefined &&
    environment.BACKUP_RUN_TIMEOUT_MINUTES !== ""
  ) {
    check(
      "release.backupRunTimeoutMinutes",
      validTimeoutMinutes(environment.BACKUP_RUN_TIMEOUT_MINUTES.trim()),
    );
  }
  if (
    environment.DR_RUN_TIMEOUT_MINUTES !== undefined &&
    environment.DR_RUN_TIMEOUT_MINUTES !== ""
  ) {
    check(
      "release.drRunTimeoutMinutes",
      validTimeoutMinutes(environment.DR_RUN_TIMEOUT_MINUTES.trim()),
    );
  }
  check("release.drDatabase", validPostgresqlUrl(environment.DR_DATABASE_URL, targetEnvironment));
  let drIsolated = false;
  try {
    const drHost = normalizeHostname(new URL(environment.DR_DATABASE_URL).hostname);
    const dbHost = normalizeHostname(new URL(environment.DATABASE_URL).hostname);
    const directHost = environment.DIRECT_URL?.trim()
      ? normalizeHostname(new URL(environment.DIRECT_URL).hostname)
      : null;
    drIsolated = drHost !== dbHost && (directHost === null || drHost !== directHost);
  } catch {
    drIsolated = false;
  }
  check("release.drIsolation", drIsolated);
  check(
    "release.mediaOrigin",
    validHttpsOrigin(environment.NEXT_PUBLIC_MEDIA_BASE_URL, targetEnvironment),
  );
  check(
    "release.mediaServerOverride",
    environment.MEDIA_BASE_URL === undefined ||
      (environment.MEDIA_BASE_URL.trim().length > 0 &&
        environment.MEDIA_BASE_URL.replace(/\/$/, "") ===
          environment.NEXT_PUBLIC_MEDIA_BASE_URL?.replace(/\/$/, "")),
  );
  for (const name of [
    ...commonApprovals,
    ...(targetEnvironment === "PRD" ? productionApprovals : []),
  ]) {
    check(`attestation.${name}`, environment[name] === "YES");
  }
  return checks;
}

export async function verifyReleaseHttp(target, fetchImplementation = fetch) {
  const origin = new URL(target).origin;
  const checks = [];
  for (const [path, expectedStatus] of [
    ["/api/health/live", 200],
    ["/api/health/ready", 200],
    ["/", 200],
    ["/productos", 200],
    ["/legal", 200],
    ["/robots.txt", 200],
    ["/sitemap.xml", 200],
    ["/api/feeds/google-merchant", 200],
    ["/api/feeds/meta-catalog", 200],
  ]) {
    try {
      const response = await fetchImplementation(`${origin}${path}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      const noStoreOk =
        !path.startsWith("/api/health/") ||
        (response.headers.get("cache-control") ?? "").includes("no-store");
      const passed =
        response.status === expectedStatus && hasProductionHeaders(response) && noStoreOk;
      if (path.startsWith("/api/health/")) {
        const payload = await response.json();
        const payloadPassed =
          typeof payload === "object" &&
          payload !== null &&
          !Array.isArray(payload) &&
          (path.endsWith("/live") ? payload.status === "alive" : payload.status === "ready") &&
          Object.keys(payload).length === 1;
        checks.push({ name: `http.${path}`, passed });
        checks.push({ name: `http.${path}.payload`, passed: payloadPassed });
      } else {
        await response.arrayBuffer();
        checks.push({ name: `http.${path}`, passed });
      }
    } catch {
      checks.push({ name: `http.${path}`, passed: false });
      if (path.startsWith("/api/health/")) {
        checks.push({ name: `http.${path}.payload`, passed: false });
      }
    }
  }
  try {
    const adminRedirect = await fetchImplementation(`${origin}/admin`, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    await adminRedirect.arrayBuffer();
    const location = adminRedirect.headers.get("location") ?? "";
    let sameOriginLogin = false;
    try {
      const resolved = new URL(location, origin);
      sameOriginLogin = resolved.origin === origin && resolved.pathname === "/admin/login";
    } catch {
      sameOriginLogin = false;
    }
    checks.push({
      name: "http./admin.redirect",
      passed:
        [302, 307, 308].includes(adminRedirect.status) &&
        sameOriginLogin &&
        (adminRedirect.headers.get("cache-control") ?? "").includes("no-store") &&
        !adminRedirect.headers.has("set-cookie") &&
        hasProductionHeaders(adminRedirect),
    });
  } catch {
    checks.push({ name: "http./admin.redirect", passed: false });
  }
  for (const schedulerPath of [
    "/api/jobs/orders",
    "/api/jobs/cms-publish",
    "/api/jobs/domain-events",
    "/api/jobs/health",
    "/api/jobs/channels",
  ]) {
    try {
      const response = await fetchImplementation(`${origin}${schedulerPath}`, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      await response.arrayBuffer();
      checks.push({
        name: `http.${schedulerPath}.authn`,
        passed:
          response.status === 401 &&
          (response.headers.get("cache-control") ?? "").includes("no-store") &&
          hasProductionHeaders(response),
      });
    } catch {
      checks.push({ name: `http.${schedulerPath}.authn`, passed: false });
    }
  }
  return checks;
}
