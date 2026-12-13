const ipv4Octet = "(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])";
const ipv4LoopbackPattern = new RegExp(`^127\\.${ipv4Octet}\\.${ipv4Octet}\\.${ipv4Octet}$`);
const productionNamePattern = /(?:^|[._-])(?:prd|prod|production|live)(?:$|[._-])/i;
const nonLocalEnvironmentPattern = /^(?:stg|staging|prd|prod|production|live)$/i;

export function isLoopbackHostname(hostname) {
  const raw = String(hostname).trim().toLowerCase();
  const unbracketed = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  const stripped = unbracketed.replace(/\.+$/, "");
  if (!stripped) return false;
  if (
    stripped === "localhost" ||
    stripped.endsWith(".localhost") ||
    stripped === "0.0.0.0" ||
    stripped === "::1" ||
    stripped === "::" ||
    stripped === "0:0:0:0:0:0:0:1" ||
    stripped === "0:0:0:0:0:0:0:0" ||
    stripped === "::ffff:0.0.0.0" ||
    stripped === "::ffff:0:0"
  ) {
    return true;
  }
  if (ipv4LoopbackPattern.test(stripped)) return true;
  const mappedPrefixMatch = /^(?:::|(?:0:){5})ffff:(.+)$/.exec(stripped);
  if (mappedPrefixMatch) {
    const mapped = mappedPrefixMatch[1];
    if (mapped === "0.0.0.0" || mapped === "0:0") return true;
    if (ipv4LoopbackPattern.test(mapped)) return true;
    if (/^7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(mapped)) return true;
  }
  return false;
}

export function assertSafeTestProcess(env = process.env) {
  if (env.NODE_ENV !== "test") throw new Error("Tests require NODE_ENV=test.");
  if (env.EMAIL_SEND_DISABLED !== "1") throw new Error("Tests require EMAIL_SEND_DISABLED=1.");
  if (
    /^production$/i.test(env.VERCEL_ENV ?? "") ||
    nonLocalEnvironmentPattern.test((env.APP_ENV ?? "").trim()) ||
    nonLocalEnvironmentPattern.test((env.INTEGRATION_ENVIRONMENT ?? "").trim())
  ) {
    throw new Error("Tests cannot run with staging or production environment flags enabled.");
  }
  if (env.INTEGRATION_CREDENTIAL_KEYS_PRD?.trim() || env.INTEGRATION_CREDENTIAL_KEYS_STG?.trim()) {
    throw new Error("Staging and production credential key rings are forbidden in test processes.");
  }
}

export function assertSafeTestSupabaseUrl(supabaseUrl) {
  let url;
  try {
    url = new URL(supabaseUrl);
  } catch {
    throw new Error("Test SUPABASE_URL must be a valid URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Test SUPABASE_URL must use HTTP or HTTPS.");
  }
  if (!isLoopbackHostname(url.hostname)) {
    throw new Error("Tests may only target a loopback Supabase Auth endpoint.");
  }
  return { hostname: url.hostname, port: url.port || (url.protocol === "https:" ? "443" : "80") };
}

export function assertSafeTestDatabase(databaseUrl, options = {}) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("Test DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Test database must use PostgreSQL.");
  }
  const ciService = options.ci === true && url.hostname === "postgres";
  if (!isLoopbackHostname(url.hostname) && !ciService) {
    throw new Error("Tests may only connect to loopback or the isolated CI PostgreSQL service.");
  }
  const port = url.port || "5432";
  if (!new Set(["5432", "54422", "54427", "54428"]).has(port)) {
    throw new Error("Unexpected test database port.");
  }
  const rawPath = url.pathname.replace(/^\/+/, "");
  const database = decodeURIComponent(rawPath);
  if (!database || database.includes("/") || productionNamePattern.test(database)) {
    throw new Error("Production-like database names are forbidden in tests.");
  }
  return { hostname: url.hostname, port, database };
}

export function assertSafeTestEnvironment(
  env = process.env,
  databaseUrl = env.TEST_DATABASE_URL?.trim() || env.DATABASE_URL?.trim(),
) {
  assertSafeTestProcess(env);
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required.");
  const ci = env.CI === "true";
  const primary = assertSafeTestDatabase(databaseUrl, { ci });
  for (const candidate of [env.DATABASE_URL, env.DIRECT_URL, env.DR_DATABASE_URL]) {
    if (candidate?.trim()) assertSafeTestDatabase(candidate, { ci });
  }
  for (const candidate of [env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_URL]) {
    if (candidate?.trim()) {
      assertSafeTestSupabaseUrl(candidate);
    }
  }
  for (const [name, value] of [
    ["R2_ENDPOINT", env.R2_ENDPOINT],
    ["R2_BACKUP_ENDPOINT", env.R2_BACKUP_ENDPOINT],
    ["MERCADO_LIBRE_TOKEN_URL", env.MERCADO_LIBRE_TOKEN_URL],
    ["MERCADO_LIBRE_API_URL", env.MERCADO_LIBRE_API_URL],
    ["META_CAPI_API_URL", env.META_CAPI_API_URL],
    ["TURNSTILE_VERIFY_ENDPOINT", env.TURNSTILE_VERIFY_ENDPOINT],
  ]) {
    if (!value?.trim()) continue;
    let r2Url;
    try {
      r2Url = new URL(value);
    } catch {
      throw new Error(`Test ${name} must be a valid URL.`);
    }
    if (!["http:", "https:"].includes(r2Url.protocol) || !isLoopbackHostname(r2Url.hostname)) {
      throw new Error(`Tests may only target a loopback ${name} endpoint.`);
    }
  }
  const bucketNames = [
    env.R2_BUCKET,
    env.R2_BACKUP_BUCKET,
    ...(env.R2_RECOVERY_BUCKETS ?? "").split(","),
  ];
  for (const bucket of bucketNames) {
    if (bucket?.trim() && productionNamePattern.test(bucket.trim())) {
      throw new Error("Production-like R2 bucket names are forbidden in tests.");
    }
  }
  return primary;
}
