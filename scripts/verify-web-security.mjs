import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { pathToFileURL } from "node:url";

import { createTimeoutToken } from "../packages/core/dist/index.js";
import { createDatabaseClient } from "../packages/db/dist/index.js";
import {
  createSupabaseFixtureSession,
  encodeSupabaseFixtureCookie,
} from "./lib/supabase-auth-fixture.mjs";

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function cspDirective(csp, name) {
  return csp
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith(`${name} `));
}

function usesDynamicNonceCsp(pathname) {
  return (
    [
      "/admin",
      "/mi-cuenta",
      "/carrito",
      "/checkout",
      "/pagar",
      "/pedido",
      "/recibo",
      "/propuesta",
      "/rastrear",
      "/ingresar",
      "/registro",
      "/recuperar",
      "/verificar-correo",
    ].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ||
    pathname === "/empresas"
  );
}

function verifySecurityHeaders(
  response,
  label,
  {
    allowIsolatedNonePolicy = false,
    expectedReferrerPolicy = "strict-origin-when-cross-origin",
    expectedGeolocation = "()",
    expectedNonce = false,
  } = {},
) {
  const csp = response.headers.get("content-security-policy") ?? "";
  const isIsolatedNone = allowIsolatedNonePolicy && csp.includes("default-src 'none'");
  for (const required of [
    isIsolatedNone ? "default-src 'none'" : "default-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    isIsolatedNone ? "base-uri 'none'" : "base-uri 'self'",
    "form-action 'self'",
    isIsolatedNone ? "manifest-src 'none'" : "manifest-src 'self'",
  ]) {
    requireCondition(csp.includes(required), `${label}: CSP is missing ${required}.`);
  }
  for (const forbidden of ["'unsafe-eval'", "'strict-dynamic'", "data: text/html", "wompi.co"]) {
    requireCondition(!csp.includes(forbidden), `${label}: CSP allows ${forbidden}.`);
  }
  if (!isIsolatedNone) {
    const script = cspDirective(csp, "script-src") ?? "";
    requireCondition(
      script.includes("'self'") && script.includes("https://challenges.cloudflare.com"),
      `${label}: script-src does not match the application policy.`,
    );
    if (expectedNonce && response.status !== 404) {
      requireCondition(
        /(?:^|\s)'nonce-[A-Za-z0-9+/=]+'/.test(script),
        `${label}: dynamic response is missing its request nonce. Received: ${script}`,
      );
      requireCondition(
        !script.includes("'unsafe-inline'"),
        `${label}: an unnonced inline-script payload would be allowed.`,
      );
    }
    for (const directiveName of ["img-src", "media-src"]) {
      const directive = cspDirective(csp, directiveName) ?? "";
      requireCondition(directive.length > 0, `${label}: missing ${directiveName}.`);
      requireCondition(
        !/(?:^|\s)https:(?:\s|$)/.test(directive),
        `${label}: ${directiveName} allows every HTTPS origin.`,
      );
    }
  }
  requireCondition(
    response.headers.get("x-content-type-options") === "nosniff",
    `${label}: missing nosniff.`,
  );
  requireCondition(
    response.headers.get("x-frame-options") === "DENY",
    `${label}: missing frame denial.`,
  );
  requireCondition(
    response.headers.get("referrer-policy") === expectedReferrerPolicy,
    `${label}: invalid referrer policy.`,
  );
  const permissionsPolicy = response.headers.get("permissions-policy") ?? "";
  requireCondition(
    permissionsPolicy.includes("camera=()") &&
      permissionsPolicy.includes(`geolocation=${expectedGeolocation}`),
    `${label}: invalid permissions policy (expected geolocation=${expectedGeolocation}).`,
  );
  requireCondition(
    response.headers.get("cross-origin-opener-policy") === "same-origin",
    `${label}: invalid opener isolation.`,
  );
  requireCondition(
    response.headers.get("cross-origin-resource-policy") === "same-origin",
    `${label}: invalid resource isolation.`,
  );
  requireCondition(
    response.headers.get("origin-agent-cluster") === "?1",
    `${label}: missing origin agent cluster.`,
  );
  requireCondition(
    response.headers.get("x-dns-prefetch-control") === "off",
    `${label}: DNS prefetch is not disabled.`,
  );
  requireCondition(
    response.headers.get("x-permitted-cross-domain-policies") === "none",
    `${label}: cross-domain content is not disabled.`,
  );
  requireCondition(
    (response.headers.get("strict-transport-security") ?? "").includes("max-age=63072000"),
    `${label}: production HSTS is missing.`,
  );
  requireCondition(!response.headers.has("x-powered-by"), `${label}: framework disclosure header.`);
  requireCondition(
    response.headers.get("access-control-allow-origin") !== "*",
    `${label}: wildcard CORS is forbidden.`,
  );
}

async function request(base, path, options = {}, headerOptions = {}) {
  const response = await fetch(`${base}${path}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    ...options,
  });
  const pathname = new URL(path, base).pathname;
  verifySecurityHeaders(response, `${options.method ?? "GET"} ${path}`, {
    expectedNonce: usesDynamicNonceCsp(pathname),
    ...headerOptions,
  });
  return response;
}

function verifyDocumentScripts(response, html, label) {
  const csp = response.headers.get("content-security-policy") ?? "";
  const script = cspDirective(csp, "script-src") ?? "";
  const nonce = /(?:^|\s)'nonce-([A-Za-z0-9+/=]+)'/.exec(script)?.[1];
  if (!nonce) return;
  const scripts = html.matchAll(/<script\b([^>]*)>/gi);
  for (const match of scripts) {
    const attributes = match[1] ?? "";
    if (/type=["']application\/ld\+json["']/i.test(attributes)) continue;
    const tagNonce = /(?:^|\s)nonce=["']([^"']+)["']/i.exec(attributes)?.[1];
    requireCondition(
      tagNonce === nonce,
      `${label}: executable script has a missing or stale nonce and would be blocked.`,
    );
  }
}

function rawRequest(base, path, options = {}) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      new URL(path, base),
      {
        method: options.method ?? "GET",
        headers: { Connection: "close", ...options.headers },
      },
      (incoming) => {
        const chunks = [];
        incoming.on("data", (chunk) => chunks.push(chunk));
        incoming.on("end", () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (value !== undefined)
              headers.set(name, Array.isArray(value) ? value.join(", ") : value);
          }
          const response = new Response(Buffer.concat(chunks), {
            status: incoming.statusCode ?? 500,
            headers,
          });
          verifySecurityHeaders(response, `${options.method ?? "GET"} ${path}`);
          resolve(response);
        });
      },
    );
    request.setTimeout(15_000, () => request.destroy(new Error(`Raw request timed out: ${path}`)));
    request.on("error", reject);
    request.end(options.body ?? "");
  });
}

function verifyNoStoreNoIndexNosniff(response, label) {
  requireCondition(
    (response.headers.get("cache-control") ?? "").includes("no-store"),
    `${label}: response must be no-store.`,
  );
  requireCondition(
    (response.headers.get("x-robots-tag") ?? "").includes("noindex"),
    `${label}: response must be noindex.`,
  );
  requireCondition(
    response.headers.get("x-content-type-options") === "nosniff",
    `${label}: response must carry nosniff.`,
  );
}

async function verifyActionCsrfRejection(response, label, forbiddenValues) {
  requireCondition(
    response.status === 403,
    `${label}: expected proxy 403, got ${response.status}.`,
  );
  requireCondition(
    !response.headers.has("location"),
    `${label}: CSRF rejection must not redirect.`,
  );
  requireCondition(
    !response.headers.has("set-cookie"),
    `${label}: CSRF rejection must not set cookies.`,
  );
  requireCondition(
    !response.headers.has("access-control-allow-origin"),
    `${label}: CSRF rejection must not grant CORS access.`,
  );
  requireCondition(
    !response.headers.has("x-nextjs-action-not-found"),
    `${label}: proxy rejection must precede Next action resolution.`,
  );
  verifyNoStoreNoIndexNosniff(response, label);
  const body = await response.text();
  requireCondition(body === "", `${label}: proxy CSRF rejection must have an empty body.`);
  for (const value of forbiddenValues) {
    requireCondition(!body.includes(value), `${label}: response reflected untrusted input.`);
  }
}

async function verifySyntheticSameOriginAction(response, label, forbiddenValues) {
  requireCondition(
    [400, 409].includes(response.status),
    `${label}: expected Next invalid-action 400/409, got ${response.status}.`,
  );
  requireCondition(
    response.headers.get("x-nextjs-action-not-found") === "1",
    `${label}: same-origin request must reach Next action resolution.`,
  );
  requireCondition(
    !response.headers.has("location"),
    `${label}: invalid action must not redirect.`,
  );
  requireCondition(
    !response.headers.has("set-cookie"),
    `${label}: invalid action must not set cookies.`,
  );
  requireCondition(
    (response.headers.get("cache-control") ?? "").includes("no-store"),
    `${label}: invalid action must be no-store.`,
  );
  const body = await response.text();
  requireCondition(
    ["Invalid Server Action request.", "Server Action unavailable."].includes(body),
    `${label}: unexpected same-origin action response.`,
  );
  for (const value of forbiddenValues) {
    requireCondition(!body.includes(value), `${label}: Next reflected untrusted input.`);
  }
}

async function requestMethodNotAllowed(base, path, method, allow = "GET", headerOptions = {}) {
  const response = await request(base, path, { method }, headerOptions);
  const label = `${method} ${path}`;
  requireCondition(response.status === 405, `${label}: expected 405, got ${response.status}.`);
  requireCondition(response.headers.get("allow") === allow, `${label}: Allow must be ${allow}.`);
  requireCondition(!response.headers.has("location"), `${label}: must not redirect.`);
  requireCondition(!response.headers.has("set-cookie"), `${label}: must not mutate cookies.`);
  requireCondition(
    !response.headers.has("access-control-allow-origin"),
    `${label}: must not grant CORS access.`,
  );
  verifyNoStoreNoIndexNosniff(response, label);
}

function verifyAnonymousAdminResponse(response, origin, path) {
  const label = `GET ${path}`;
  if (response.status === 401) {
    requireCondition(!response.headers.has("location"), `${label}: 401 must not redirect.`);
    verifyNoStoreNoIndexNosniff(response, label);
    return;
  }
  const rawLocation = response.headers.get("location");
  requireCondition(
    [302, 307, 308].includes(response.status) && rawLocation,
    `${label}: expected handler 401 or a safe proxy login redirect.`,
  );
  const location = new URL(rawLocation, origin);
  requireCondition(
    location.origin === origin && location.pathname === "/admin/login",
    `${label}: login redirect must remain on the canonical origin.`,
  );
  requireCondition(
    location.searchParams.get("reason") === "security" &&
      location.searchParams.get("next") === new URL(path, origin).pathname,
    `${label}: login redirect must preserve only the local admin destination.`,
  );
}

async function verifyOAuthReplay(response, label, forbiddenValues = []) {
  requireCondition(response.status === 200, `${label}: replay must return a generic 200 outcome.`);
  verifyNoStoreNoIndexNosniff(response, label);
  const cookie = response.headers.get("set-cookie") ?? "";
  const secureName = cookie.includes("__Secure-mnt_channel_oauth=");
  const cookieName = secureName ? "__Secure-mnt_channel_oauth" : "mnt_channel_oauth";
  for (const required of [
    `${cookieName}=;`,
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Path=/api/channels/mercado-libre/oauth/callback",
    "HttpOnly",
  ]) {
    requireCondition(
      cookie.includes(required),
      `${label}: OAuth deletion cookie misses ${required}.`,
    );
  }
  requireCondition(/samesite=lax/i.test(cookie), `${label}: OAuth cookie must be SameSite=Lax.`);
  requireCondition(!/;\s*Domain=/i.test(cookie), `${label}: OAuth cookie must remain host-only.`);
  if (secureName) {
    requireCondition(
      /;\s*Secure(?:;|$)/i.test(cookie),
      `${label}: __Secure cookie must be Secure.`,
    );
  }
  const html = await response.text();
  requireCondition(html.includes("oauth=replay"), `${label}: expected the generic replay outcome.`);
  for (const value of forbiddenValues) {
    requireCondition(!html.includes(value), `${label}: OAuth response reflected sensitive input.`);
  }
}

async function withAdminMediaSession(callback, environment = process.env, options = {}) {
  const databaseUrl =
    environment.TEST_DATABASE_URL ??
    environment.DATABASE_URL ??
    "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
  const secret = environment.SESSION_TIMEOUT_SECRET;
  if (!secret) throw new Error("SESSION_TIMEOUT_SECRET is required for admin upload verification.");
  const role = options.role ?? "STORE_MANAGER";
  const aal = options.aal ?? "aal2";
  const db = createDatabaseClient({ databaseUrl, maxConnections: 2 });
  const profile = {
    authUserId: randomUUID(),
    email: `a2-media-${randomUUID()}@example.test`,
  };
  try {
    await db.adminUser.create({
      data: {
        authUserId: profile.authUserId,
        email: profile.email,
        displayName: "A2 Media Writer",
        role,
        status: "ACTIVE",
      },
    });
    const session = createSupabaseFixtureSession({
      subject: profile.authUserId,
      email: profile.email,
      factorId: randomUUID(),
      aal,
      hasVerifiedFactor: aal === "aal2",
      mfaAgeSeconds: 30,
    });
    const activity = createTimeoutToken({
      kind: "admin",
      subject: profile.authUserId,
      secret: Buffer.from(secret, "base64"),
      idleSeconds: 1800,
      absoluteSeconds: 43_200,
    });
    const cookie = [
      `sb-127-auth-token=${encodeSupabaseFixtureCookie(session)}`,
      `admin_activity=${activity}`,
      `__Host-admin_activity=${activity}`,
    ].join("; ");
    return await callback(cookie);
  } finally {
    await db.adminUser.deleteMany({ where: { authUserId: profile.authUserId } });
    await db.$disconnect();
  }
}

export async function verifyWebSecurity(
  base = process.env.WEB_VERIFY_URL ?? "http://127.0.0.1:4110",
  environment = process.env,
) {
  const origin = new URL(base).origin;
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await request(origin, "/api/health/ready");
      if (response.ok) {
        ready = true;
        break;
      }
    } catch (error) {
      if (attempt === 39) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  requireCondition(ready, "Standalone readiness endpoint did not become available.");

  for (const routePath of [
    "/",
    "/productos",
    "/comparar",
    "/legal",
    "/legal/privacidad",
    "/ayuda",
    "/ayuda/comprar-y-pagar",
    "/empresas",
    "/ingresar",
    "/ingresar?reason=timeout",
    "/registro",
    "/recuperar",
    "/admin/login",
    "/admin/login?reason=invitation",
    "/admin/invitacion",
    "/api/health/live",
    "/api/health/ready",
    "/api/feeds/google-merchant",
    "/api/feeds/meta-catalog",
  ]) {
    const response = await request(
      origin,
      routePath,
      {},
      routePath === "/recuperar" ||
        routePath === "/verificar-correo" ||
        routePath === "/admin/invitacion"
        ? { expectedReferrerPolicy: "no-referrer" }
        : {},
    );
    requireCondition(response.ok, `${routePath}: unexpected ${response.status}.`);
    if (routePath.startsWith("/api/health/")) {
      verifyNoStoreNoIndexNosniff(response, routePath);
      const payload = await response.json();
      const expectedStatus = routePath.endsWith("/live") ? "alive" : "ready";
      requireCondition(
        typeof payload === "object" &&
          payload !== null &&
          Object.keys(payload).length === 1 &&
          payload.status === expectedStatus,
        `${routePath}: health payload exposes details or has an invalid status.`,
      );
    } else if (
      routePath === "/api/feeds/google-merchant" ||
      routePath === "/api/feeds/meta-catalog"
    ) {
      verifyNoStoreNoIndexNosniff(response, routePath);
      const body = await response.text();
      if (routePath === "/api/feeds/google-merchant") {
        requireCondition(
          (response.headers.get("content-type") ?? "").includes("application/xml") &&
            body.includes("<rss"),
          `${routePath}: expected the real Merchant XML document.`,
        );
      } else {
        requireCondition(
          (response.headers.get("content-type") ?? "").includes("text/csv") &&
            response.headers.get("content-disposition") === 'inline; filename="meta-catalog.csv"',
          `${routePath}: invalid Meta CSV download headers.`,
        );
        for (const header of ["x-meta-catalog-items", "x-meta-catalog-exclusions"]) {
          requireCondition(
            /^\d+$/.test(response.headers.get(header) ?? ""),
            `${routePath}: ${header} must be an aggregate count.`,
          );
        }
        requireCondition(
          body.startsWith("id,title,description,availability,condition,price,link,image_link"),
          `${routePath}: Meta feed must retain its real catalog schema.`,
        );
      }
    } else if (!routePath.startsWith("/api/")) {
      const html = await response.text();
      verifyDocumentScripts(response, html, routePath);
      if (
        routePath === "/" ||
        routePath === "/productos" ||
        routePath === "/comparar" ||
        routePath.startsWith("/legal") ||
        routePath.startsWith("/ayuda")
      ) {
        const visibleHtml = html
          .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
          .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
        requireCondition(
          !/\{\{\s*[a-z0-9_.-]+\s*\}\}/i.test(visibleHtml) &&
            !visibleHtml.includes("{{") &&
            !visibleHtml.includes("}}"),
          `${routePath}: public HTML must not expose unresolved template tokens.`,
        );
      }
      if (routePath === "/") {
        requireCondition(
          html.includes("Tecnología que conecta tu mundo."),
          "Storefront home did not render cached content.",
        );
      }
      if (routePath === "/ingresar?reason=timeout") {
        requireCondition(html.includes("inactividad"), "Timeout notice was not rendered.");
      }
      if (routePath === "/admin/login?reason=invitation") {
        requireCondition(
          html.includes("Invitación activada"),
          "Invitation notice was not rendered.",
        );
      }
    }
  }

  const serverActionPaths = [
    "/ingresar",
    "/registro",
    "/recuperar",
    "/admin/login",
    "/admin/invitacion",
    "/carrito",
    "/rastrear",
  ];
  const syntheticActionId = "0".repeat(42);
  const actionSentinel = "a2-csrf-sentinel-7f3c";
  const actionBody = JSON.stringify([actionSentinel]);
  const actionForbiddenValues = [syntheticActionId, actionSentinel, "evil.example"];
  const incomingSessionCookies = [
    "sb-a2-csrf=expired",
    "admin_activity=expired",
    "__Host-admin_activity=expired",
    "customer_activity=expired",
    "__Host-customer_activity=expired",
  ].join("; ");
  for (const path of serverActionPaths) {
    const actionHeaderOptions =
      path === "/recuperar" || path === "/verificar-correo" || path === "/admin/invitacion"
        ? { expectedReferrerPolicy: "no-referrer" }
        : {};
    for (const requestOrigin of [undefined, "https://evil.example"]) {
      const mode = requestOrigin ? "cross-site Origin" : "missing Origin";
      const label = `${mode} POST ${path}`;
      const response = await request(
        origin,
        path,
        {
          method: "POST",
          headers: {
            "Next-Action": syntheticActionId,
            "Content-Type": "text/plain;charset=UTF-8",
            Cookie: incomingSessionCookies,
            ...(requestOrigin ? { Origin: requestOrigin } : {}),
          },
          body: actionBody,
        },
        actionHeaderOptions,
      );
      await verifyActionCsrfRejection(response, label, actionForbiddenValues);
    }
    const sameOrigin = await request(
      origin,
      path,
      {
        method: "POST",
        headers: {
          "Next-Action": syntheticActionId,
          "Content-Type": "text/plain;charset=UTF-8",
          Origin: origin,
        },
        body: actionBody,
      },
      actionHeaderOptions,
    );
    await verifySyntheticSameOriginAction(
      sameOrigin,
      `same-origin synthetic POST ${path}`,
      actionForbiddenValues,
    );
  }

  for (const [routePath, expected] of [
    ["/admin", "/admin/login"],
    ["/admin/crm", "/admin/login"],
    ["/admin/newsletter", "/admin/login"],
    ["/admin/newsletter?next=https%3A%2F%2Fevil.example", "/admin/login"],
    ["/admin/fidelizacion", "/admin/login"],
    ["/admin/segmentos", "/admin/login"],
    ["/admin/lifecycle", "/admin/login"],
    ["/admin/analitica-rfm", "/admin/login"],
    ["/admin/salud", "/admin/login"],
    ["/admin/notificaciones", "/admin/login"],
    ["/admin/usuarios", "/admin/login"],
    ["/admin/seguridad", "/admin/login"],
    ["/admin/auditoria", "/admin/login"],
    ["/admin/canales", "/admin/login"],
    ["/admin/integraciones", "/admin/login"],
    ["/admin/b2b", "/admin/login"],
    ["/admin/b2b?next=https%3A%2F%2Fevil.example", "/admin/login"],
    ["/admin/ayuda", "/admin/login"],
    ["/admin/ayuda?next=https%3A%2F%2Fevil.example", "/admin/login"],
    ["/admin/usuarios?next=https%3A%2F%2Fevil.example", "/admin/login"],
    ["/admin/usuarios?next=%2F%2Fevil.example", "/admin/login"],
    ["/admin/usuarios.svg", "/admin/login"],
    ["/mi-cuenta", "/ingresar"],
    ["/mi-cuenta/favoritos", "/ingresar"],
    ["/mi-cuenta/beneficios", "/ingresar"],
    ["/mi-cuenta.png", "/ingresar"],
  ]) {
    const response = await request(origin, routePath);
    const location = response.headers.get("location") ?? "";
    const resolvedLocation = new URL(location, origin);
    requireCondition(
      [302, 307, 308].includes(response.status) &&
        resolvedLocation.origin === origin &&
        resolvedLocation.pathname === expected,
      `${routePath}: unsafe unauthenticated response ${response.status} ${location}.`,
    );
    requireCondition(!location.includes("evil.example"), `${routePath}: open redirect detected.`);
    requireCondition(
      !response.headers.has("set-cookie"),
      `${routePath}: unauthenticated redirect must not set cookies.`,
    );
    verifyNoStoreNoIndexNosniff(response, `GET ${routePath}`);
  }

  for (const unknownPath of ["/ruta-inexistente-owasp", "/ruta-inexistente-owasp.svg"]) {
    const notFound = await request(origin, unknownPath);
    requireCondition(notFound.status === 404, `${unknownPath}: unknown routes must return 404.`);
  }
  const unknownHelp = await request(origin, "/ayuda/guia-inexistente-owasp");
  requireCondition(unknownHelp.status === 404, "/ayuda/guia-inexistente-owasp: must return 404.");
  requireCondition(
    (unknownHelp.headers.get("cache-control") ?? "").includes("no-store") &&
      (unknownHelp.headers.get("x-robots-tag") ?? "").includes("noindex"),
    "/ayuda/guia-inexistente-owasp: unknown help guide must be no-store/noindex.",
  );

  for (const transactionalPath of [
    "/carrito",
    "/checkout",
    "/pagar/token-invalido",
    "/pedido/token-invalido",
    "/propuesta/token-invalido",
    "/recibo/token-invalido",
  ]) {
    const isTokenRoute =
      transactionalPath.startsWith("/pagar/") ||
      transactionalPath.startsWith("/pedido/") ||
      transactionalPath.startsWith("/propuesta/") ||
      transactionalPath.startsWith("/recibo/");
    const headerOptions = {
      ...(isTokenRoute ? { expectedReferrerPolicy: "no-referrer" } : {}),
      ...(transactionalPath === "/checkout" ? { expectedGeolocation: "(self)" } : {}),
    };
    const response = await request(origin, transactionalPath, {}, headerOptions);
    if (transactionalPath === "/carrito") {
      requireCondition(response.ok, "Normal GET /carrito without Origin must remain available.");
    }
    const html = await response.text();
    requireCondition(
      (response.headers.get("x-robots-tag") ?? "").includes("noindex") || html.includes("noindex"),
      `${transactionalPath}: transactional surface must carry noindex.`,
    );
    requireCondition(
      (response.headers.get("cache-control") ?? "").includes("no-store"),
      `${transactionalPath}: transactional surface must carry no-store.`,
    );
  }

  for (const checkoutSubpath of ["/checkout/inexistente", "/checkout.svg"]) {
    const response = await request(origin, checkoutSubpath);
    requireCondition(
      response.status === 404,
      `${checkoutSubpath}: unexpected status ${response.status} (must return 404 with geolocation=()).`,
    );
  }

  for (const sitemapPath of ["/sitemap.xml", "/sitemaps/0.xml"]) {
    const response = await request(origin, sitemapPath);
    requireCondition(response.status === 200, `${sitemapPath}: expected the real sitemap.`);
    requireCondition(
      (response.headers.get("content-type") ?? "").includes("application/xml"),
      `${sitemapPath}: sitemap must be application/xml.`,
    );
    verifyNoStoreNoIndexNosniff(response, sitemapPath);
    requireCondition(
      (await response.text()).startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
      `${sitemapPath}: invalid sitemap XML document.`,
    );
  }
  for (const sitemapPath of ["/sitemaps/00.xml", "/sitemaps/01.xml", "/sitemaps/1000000.xml"]) {
    const response = await request(origin, sitemapPath);
    requireCondition(response.status === 404, `${sitemapPath}: non-canonical ID must return 404.`);
    verifyNoStoreNoIndexNosniff(response, sitemapPath);
  }

  const invalidReferral = await request(
    origin,
    "/referido/codigo-invalido",
    {},
    { allowIsolatedNonePolicy: true, expectedReferrerPolicy: "no-referrer" },
  );
  requireCondition(invalidReferral.status === 404, "/referido/codigo-invalido: must return 404.");
  requireCondition(
    !invalidReferral.headers.has("set-cookie"),
    "Invalid referral must not persist an attribution cookie.",
  );
  verifyNoStoreNoIndexNosniff(invalidReferral, "/referido/codigo-invalido");

  const receiptAssetPaths = [
    "/api/recibos/token-invalido/descargar",
    "/api/recibos/token-invalido/documentos/invoice/00000000-0000-4000-8000-000000000000",
  ];
  for (const receiptAssetPath of receiptAssetPaths) {
    const response = await request(
      origin,
      receiptAssetPath,
      {},
      { expectedReferrerPolicy: "no-referrer" },
    );
    requireCondition(response.status === 404, `${receiptAssetPath}: invalid token must 404.`);
    verifyNoStoreNoIndexNosniff(response, receiptAssetPath);
  }

  for (const adminPath of [
    "/admin/finanzas/exportar",
    "/admin/facturacion/documentos/invoice/00000000-0000-4000-8000-000000000000",
  ]) {
    const response = await request(origin, adminPath);
    verifyAnonymousAdminResponse(response, origin, adminPath);
  }

  const getOnlyPaths = [
    "/sitemap.xml",
    "/sitemaps/0.xml",
    "/referido/codigo-invalido",
    ...receiptAssetPaths,
    "/api/feeds/google-merchant",
    "/api/feeds/meta-catalog",
    "/api/health/live",
    "/api/health/ready",
  ];
  for (const path of getOnlyPaths) {
    const headerOptions = path.startsWith("/referido/")
      ? { allowIsolatedNonePolicy: true, expectedReferrerPolicy: "no-referrer" }
      : path.startsWith("/api/recibos/")
        ? { expectedReferrerPolicy: "no-referrer" }
        : {};
    for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await requestMethodNotAllowed(origin, path, method, "GET", headerOptions);
    }
  }

  const unsubscribePath = "/email/baja/token-invalido";
  const unsubscribeHeaderOptions = {
    allowIsolatedNonePolicy: true,
    expectedReferrerPolicy: "no-referrer",
  };
  const unsubscribeGet = await request(origin, unsubscribePath, {}, unsubscribeHeaderOptions);
  requireCondition(unsubscribeGet.status === 404, "Invalid unsubscribe GET must return 404.");
  verifyNoStoreNoIndexNosniff(unsubscribeGet, `GET ${unsubscribePath}`);
  for (const method of ["HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    await requestMethodNotAllowed(
      origin,
      unsubscribePath,
      method,
      "GET, POST",
      unsubscribeHeaderOptions,
    );
  }

  for (const contentType of [
    "application/json",
    "text/plain; application/x-www-form-urlencoded",
    "application/x-www-form-urlencoded-evil",
    "multipart/form-datax; boundary=owasp",
  ]) {
    const response = await request(
      origin,
      unsubscribePath,
      {
        method: "POST",
        headers: { "Content-Type": contentType },
        body: "List-Unsubscribe=One-Click",
      },
      unsubscribeHeaderOptions,
    );
    requireCondition(response.status === 415, `${contentType}: unsubscribe must return 415.`);
    verifyNoStoreNoIndexNosniff(response, `POST ${unsubscribePath} (${contentType})`);
  }

  for (const body of [
    "List-Unsubscribe=No",
    "List-Unsubscribe=One-Click&List-Unsubscribe=One-Click",
    "List-Unsubscribe=One-Click&unexpected=value",
  ]) {
    const response = await request(
      origin,
      unsubscribePath,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      unsubscribeHeaderOptions,
    );
    requireCondition(response.status === 400, `${body}: invalid unsubscribe form must return 400.`);
    verifyNoStoreNoIndexNosniff(response, `POST ${unsubscribePath} (${body})`);
  }

  const malformedMultipart = await request(
    origin,
    unsubscribePath,
    {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=owasp" },
      body: "not-a-multipart-body",
    },
    unsubscribeHeaderOptions,
  );
  requireCondition(malformedMultipart.status === 400, "Malformed multipart must return 400.");
  verifyNoStoreNoIndexNosniff(malformedMultipart, `POST ${unsubscribePath} (multipart)`);

  const invalidCapability = await request(
    origin,
    unsubscribePath,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: "List-Unsubscribe=One-Click",
    },
    unsubscribeHeaderOptions,
  );
  requireCondition(
    invalidCapability.status === 404,
    "A valid RFC 8058 MIME type must reach capability validation.",
  );
  verifyNoStoreNoIndexNosniff(invalidCapability, `POST ${unsubscribePath} (valid MIME)`);

  const unsubscribeOversized = await request(
    origin,
    unsubscribePath,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `List-Unsubscribe=${"x".repeat(5000)}`,
    },
    unsubscribeHeaderOptions,
  );
  requireCondition(unsubscribeOversized.status === 413, "Oversized unsubscribe must return 413.");
  verifyNoStoreNoIndexNosniff(unsubscribeOversized, `POST ${unsubscribePath} (declared size)`);

  const oversizedStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4097));
      controller.close();
    },
  });
  const unsubscribeStreamed = await request(
    origin,
    unsubscribePath,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: oversizedStream,
      duplex: "half",
    },
    unsubscribeHeaderOptions,
  );
  requireCondition(
    unsubscribeStreamed.status === 413,
    "Chunked unsubscribe body must enforce the streaming byte limit.",
  );
  verifyNoStoreNoIndexNosniff(unsubscribeStreamed, `POST ${unsubscribePath} (streamed size)`);

  for (const path of [
    "/api/jobs/orders",
    "/api/jobs/cms-publish",
    "/api/jobs/domain-events",
    "/api/jobs/health",
    "/api/jobs/channels",
  ]) {
    await requestMethodNotAllowed(origin, path, "GET", "POST");
    const response = await request(origin, path, { method: "POST" });
    requireCondition(response.status === 401, `${path}: anonymous scheduler was not rejected.`);
    requireCondition(
      !response.headers.has("set-cookie"),
      `${path}: anonymous scheduler 401 must not set cookies.`,
    );
    verifyNoStoreNoIndexNosniff(response, `POST ${path} (anonymous)`);
    const forged = await request(origin, path, {
      method: "POST",
      headers: { Authorization: "Bearer definitely-invalid" },
    });
    requireCondition(forged.status === 401, `${path}: forged scheduler bearer was accepted.`);
    requireCondition(
      !forged.headers.has("set-cookie"),
      `${path}: forged scheduler 401 must not set cookies.`,
    );
    verifyNoStoreNoIndexNosniff(forged, `POST ${path} (forged)`);
  }

  const oauthCallbackPath = "/api/channels/mercado-libre/oauth/callback";
  const oauthHeaderOptions = { expectedReferrerPolicy: "no-referrer" };
  for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    await requestMethodNotAllowed(origin, oauthCallbackPath, method, "GET", oauthHeaderOptions);
  }
  const oauthReplay = await request(
    origin,
    `${oauthCallbackPath}?code=TG-invalid&state=invalid`,
    {},
    oauthHeaderOptions,
  );
  await verifyOAuthReplay(oauthReplay, `${oauthCallbackPath} (malformed replay)`, ["TG-invalid"]);

  const oauthState = "A".repeat(43);
  const oauthAttemptId = "00000000-0000-4000-8000-0000000000a2";
  const oauthCookie = [
    `mnt_channel_oauth=${oauthAttemptId}.${oauthState}`,
    `__Secure-mnt_channel_oauth=${oauthAttemptId}.${oauthState}`,
  ].join("; ");
  const oauthDuplicateQueries = [
    `state=${oauthState}&state=${oauthState}&code=TG-invalid-one`,
    `state=${oauthState}&code=TG-invalid-one&code=TG-invalid-two`,
    `state=${oauthState}&error=access_denied&error=other`,
  ];
  for (const query of oauthDuplicateQueries) {
    const response = await request(
      origin,
      `${oauthCallbackPath}?${query}`,
      { headers: { Cookie: oauthCookie } },
      oauthHeaderOptions,
    );
    await verifyOAuthReplay(response, `${oauthCallbackPath}?${query}`, [
      oauthState,
      "TG-invalid-one",
      "TG-invalid-two",
      "access_denied",
    ]);
  }

  const unknownAttemptReplay = await request(
    origin,
    `${oauthCallbackPath}?state=${oauthState}&code=TG-invalid-one`,
    { headers: { Cookie: oauthCookie } },
    oauthHeaderOptions,
  );
  await verifyOAuthReplay(unknownAttemptReplay, `${oauthCallbackPath} (unknown attempt)`, [
    oauthState,
    "TG-invalid-one",
  ]);

  for (const path of [
    "/api/webhooks/wompi",
    "/api/webhooks/resend",
    "/api/webhooks/mercado-libre",
  ]) {
    const getMethod = await request(origin, path);
    requireCondition(
      getMethod.status === 405 && getMethod.headers.get("allow") === "POST",
      `${path}: webhook GET must return 405 with Allow: POST.`,
    );
    const response = await request(origin, path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    requireCondition(
      response.status >= 400 && response.status < 500,
      `${path}: unsigned webhook was not rejected.`,
    );
    if (path === "/api/webhooks/mercado-libre") {
      verifyNoStoreNoIndexNosniff(getMethod, `GET ${path}`);
      verifyNoStoreNoIndexNosniff(response, `POST ${path} (unsigned)`);
    }
  }
  const mlWrongType = await request(origin, "/api/webhooks/mercado-libre", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  requireCondition(
    mlWrongType.status === 415,
    "/api/webhooks/mercado-libre: non-JSON POST must return 415.",
  );
  verifyNoStoreNoIndexNosniff(mlWrongType, "POST /api/webhooks/mercado-libre (415)");
  const mlOversized = await request(origin, "/api/webhooks/mercado-libre", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: `{"topic":"orders_v2","padding":"${"x".repeat(16_384)}"}`,
  });
  requireCondition(
    mlOversized.status === 413,
    "/api/webhooks/mercado-libre: oversized POST must return 413.",
  );
  verifyNoStoreNoIndexNosniff(mlOversized, "POST /api/webhooks/mercado-libre (413)");
  const mlOversizedStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(16_385));
      controller.close();
    },
  });
  const mlStreamed = await request(origin, "/api/webhooks/mercado-libre", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: mlOversizedStream,
    duplex: "half",
  });
  requireCondition(
    mlStreamed.status === 413,
    "/api/webhooks/mercado-libre: chunked oversized POST must return 413.",
  );
  verifyNoStoreNoIndexNosniff(mlStreamed, "POST /api/webhooks/mercado-libre (chunked 413)");
  const mlDuplicateDataId = await request(
    origin,
    "/api/webhooks/mercado-libre?data.id=first&data.id=second",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  );
  requireCondition(
    mlDuplicateDataId.status === 400,
    "/api/webhooks/mercado-libre: duplicate data.id query parameter must return 400.",
  );
  verifyNoStoreNoIndexNosniff(
    mlDuplicateDataId,
    "POST /api/webhooks/mercado-libre (duplicate 400)",
  );

  const funnelGet = await request(origin, "/api/metrics/funnel");
  requireCondition(
    funnelGet.status === 405 && funnelGet.headers.get("allow") === "POST",
    "Funnel GET must return 405 with Allow: POST.",
  );
  const metricEvent = { eventId: randomUUID(), event: "page_view" };
  for (const headers of [
    {},
    { Origin: "https://evil.example", "Content-Type": "application/json" },
  ]) {
    const response = await request(origin, "/api/metrics/funnel", {
      method: "POST",
      headers,
      body: JSON.stringify(metricEvent),
    });
    requireCondition(response.status === 403, "Funnel accepted a missing or cross-site Origin.");
  }
  const wrongType = await request(origin, "/api/metrics/funnel", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: JSON.stringify(metricEvent),
  });
  requireCondition(wrongType.status === 415, "Funnel accepted a non-JSON content type.");
  const oversized = await request(origin, "/api/metrics/funnel", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: `{"eventId":"${randomUUID()}","event":"page_view","padding":"${"x".repeat(1_024)}"}`,
  });
  requireCondition(oversized.status === 413, "Funnel accepted an oversized request.");
  const malformed = await request(origin, "/api/metrics/funnel", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: "{not-json",
  });
  requireCondition(malformed.status === 400, "Funnel accepted malformed JSON.");
  const extraField = await request(origin, "/api/metrics/funnel", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ ...metricEvent, unexpected: 1 }),
  });
  requireCondition(extraField.status === 400, "Funnel accepted an unknown property.");
  const aggregate = await request(origin, "/api/metrics/funnel", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ pageViews: 1000, productViews: 1000 }),
  });
  requireCondition(aggregate.status === 400, "Funnel accepted client-supplied aggregate counters.");

  const multipartBody =
    '--a2\r\nContent-Disposition: form-data; name="altText"\r\n\r\nPrueba\r\n--a2--\r\n';
  for (const [path, maximumBytes] of [
    ["/api/admin/catalog-media/upload", 101 * 1024 * 1024],
    ["/api/admin/cms-media/upload", 21 * 1024 * 1024],
  ]) {
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await requestMethodNotAllowed(origin, path, method, "POST");
    }
    for (const requestOrigin of [undefined, "https://evil.example"]) {
      const rejected = await request(origin, path, {
        method: "POST",
        headers: {
          "Content-Type": "multipart/form-data; boundary=a2",
          ...(requestOrigin ? { Origin: requestOrigin } : {}),
        },
        body: multipartBody,
      });
      requireCondition(rejected.status === 403, `${path}: invalid Origin must return 403.`);
      verifyNoStoreNoIndexNosniff(rejected, `${path}: invalid Origin`);
    }
    const anonymous = await request(origin, path, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "multipart/form-data; boundary=a2" },
      body: multipartBody,
    });
    requireCondition(anonymous.status === 401, `${path}: anonymous upload must return 401.`);
    verifyNoStoreNoIndexNosniff(anonymous, `${path}: anonymous upload`);

    await withAdminMediaSession(async (cookie) => {
      const oversized = await rawRequest(origin, path, {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: cookie,
          "Content-Type": "multipart/form-data; boundary=a2",
          "Content-Length": String(maximumBytes + 1),
        },
        body: Buffer.alloc(maximumBytes + 1),
      });
      requireCondition(oversized.status === 413, `${path}: declared over-limit must return 413.`);
      verifyNoStoreNoIndexNosniff(oversized, `${path}: declared over-limit`);
    }, environment);
  }

  await withAdminMediaSession(async (cookie) => {
    const wrongType = await request(origin, "/api/admin/cms-media/upload", {
      method: "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "text/plain" },
      body: "not-multipart",
    });
    requireCondition(
      wrongType.status === 415,
      "Authenticated non-multipart upload must return 415.",
    );
    verifyNoStoreNoIndexNosniff(wrongType, "CMS media non-multipart upload");

    const truncatedBody = multipartBody.slice(0, -1);
    const truncated = await rawRequest(origin, "/api/admin/cms-media/upload", {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "multipart/form-data; boundary=a2",
        "Content-Length": String(Buffer.byteLength(truncatedBody)),
      },
      body: truncatedBody,
    });
    requireCondition(truncated.status === 400, "Truncated multipart must return 400.");
    verifyNoStoreNoIndexNosniff(truncated, "CMS media truncated multipart");

    for (const invalidAdminPath of ["/admin/pedidos/not-a-uuid", "/admin/catalogo/not-a-uuid"]) {
      const notFoundResponse = await request(origin, invalidAdminPath, {
        headers: { Cookie: cookie },
      });
      requireCondition(
        notFoundResponse.status === 404,
        `GET ${invalidAdminPath}: invalid dynamic admin ID must return 404, got ${notFoundResponse.status}.`,
      );
      verifyNoStoreNoIndexNosniff(notFoundResponse, `GET ${invalidAdminPath}`);
    }
  }, environment);

  const rmaBoundary = await request(origin, "/ingresar", {
    method: "POST",
    headers: {
      "Next-Action": syntheticActionId,
      "Content-Type": "text/plain;charset=UTF-8",
      Origin: origin,
    },
    body: JSON.stringify(["x".repeat(4_000_000)]),
  });
  await verifySyntheticSameOriginAction(rmaBoundary, "RMA-sized synthetic action under 5mb", [
    syntheticActionId,
    "evil.example",
  ]);
  const actionManifestSource = readFileSync(
    new URL("../apps/web/.next/server/server-reference-manifest.js", import.meta.url),
    "utf8",
  );
  const serializedManifest = JSON.parse(
    actionManifestSource
      .slice(actionManifestSource.indexOf("=") + 1)
      .trim()
      .replace(/;\s*$/, ""),
  );
  const actionManifest = JSON.parse(serializedManifest);
  const bodyLimitActionId = Object.entries(actionManifest.node).find(
    ([, entry]) => entry.exportedName === "cancelCustomerAuthRequestAction",
  )?.[0];
  requireCondition(bodyLimitActionId, "Missing the real action ID for body-limit verification.");
  const actionTooLarge = await request(origin, "/ingresar", {
    method: "POST",
    headers: {
      "Next-Action": bodyLimitActionId,
      "Content-Type": "text/plain;charset=UTF-8",
      Origin: origin,
    },
    body: JSON.stringify(["x".repeat(5 * 1024 * 1024)]),
  });
  requireCondition(
    [413, 500].includes(actionTooLarge.status),
    `Server Action over 5mb returned ${actionTooLarge.status}; expected 413 or Next 16 generic 500.`,
  );
  requireCondition(
    actionTooLarge.headers.get("x-nextjs-action-not-found") !== "1",
    "Body-limit verification must resolve a real action ID.",
  );
  requireCondition(
    !actionTooLarge.headers.has("set-cookie"),
    "Oversized Server Action must not execute or mutate cookies.",
  );
  verifyNoStoreNoIndexNosniff(actionTooLarge, "Server Action over 5mb");

  const options = await request(origin, "/api/metrics/funnel", {
    method: "OPTIONS",
    headers: {
      Origin: "https://evil.example",
      "Access-Control-Request-Method": "POST",
    },
  });
  requireCondition(
    options.status === 405 && options.headers.get("allow") === "POST",
    "POST-only route OPTIONS must return 405 with Allow: POST.",
  );
  verifyNoStoreNoIndexNosniff(options, "OPTIONS /api/metrics/funnel");
  requireCondition(
    !options.headers.has("access-control-allow-origin"),
    "Cross-site preflight received CORS permission.",
  );

  for (const postOnlyPath of [
    "/api/jobs/orders",
    "/api/jobs/cms-publish",
    "/api/jobs/domain-events",
    "/api/jobs/health",
    "/api/jobs/channels",
    "/api/webhooks/wompi",
    "/api/webhooks/resend",
    "/api/webhooks/mercado-libre",
    "/api/metrics/funnel",
    "/api/consent/cookies",
    "/api/newsletter/subscribe",
    "/api/catalog/back-in-stock",
  ]) {
    for (const method of ["HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await requestMethodNotAllowed(origin, postOnlyPath, method, "POST");
    }
  }

  for (const getOnlyPath of [
    "/api/cart/summary",
    "/api/catalog/quick-search",
    "/api/catalog/dane-municipalities",
  ]) {
    for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await requestMethodNotAllowed(origin, getOnlyPath, method, "GET");
    }
  }

  const cartSummary = await request(origin, "/api/cart/summary");
  requireCondition(cartSummary.status === 200, "GET /api/cart/summary must return 200.");
  verifyNoStoreNoIndexNosniff(cartSummary, "GET /api/cart/summary");

  const daneMunicipalities = await request(origin, "/api/catalog/dane-municipalities");
  requireCondition(
    daneMunicipalities.status === 200,
    "GET /api/catalog/dane-municipalities must return 200.",
  );
  verifyNoStoreNoIndexNosniff(daneMunicipalities, "GET /api/catalog/dane-municipalities");
  const danePayload = await daneMunicipalities.json();
  requireCondition(
    Array.isArray(danePayload?.municipalities),
    "GET /api/catalog/dane-municipalities must return a municipalities array.",
  );

  const quickSearch = await request(origin, "/api/catalog/quick-search?q=sony");
  requireCondition(quickSearch.status === 200, "GET /api/catalog/quick-search must return 200.");
  verifyNoStoreNoIndexNosniff(quickSearch, "GET /api/catalog/quick-search");

  const quickSearchControl = await request(origin, "/api/catalog/quick-search?q=sony%00");
  requireCondition(
    quickSearchControl.status === 400,
    "GET /api/catalog/quick-search must reject control characters with 400.",
  );
  verifyNoStoreNoIndexNosniff(quickSearchControl, "GET /api/catalog/quick-search?q=sony%00");

  await requestMethodNotAllowed(origin, "/api/consent/cookies", "GET", "POST");

  const consentMissingOrigin = await request(origin, "/api/consent/cookies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policyVersion: "1.1.0",
      anonymousId: "0123456789abcdef0123456789abcdef",
      functional: false,
      analytics: false,
      marketing: false,
    }),
  });
  requireCondition(
    consentMissingOrigin.status === 403,
    "POST /api/consent/cookies without Origin must return 403.",
  );
  verifyNoStoreNoIndexNosniff(consentMissingOrigin, "POST /api/consent/cookies missing origin");

  const consentCrossOrigin = await request(origin, "/api/consent/cookies", {
    method: "POST",
    headers: {
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      policyVersion: "1.1.0",
      anonymousId: "0123456789abcdef0123456789abcdef",
      functional: false,
      analytics: false,
      marketing: false,
    }),
  });
  requireCondition(
    consentCrossOrigin.status === 403,
    "POST /api/consent/cookies must reject cross-origin requests with 403.",
  );
  verifyNoStoreNoIndexNosniff(consentCrossOrigin, "POST /api/consent/cookies cross-origin");

  const consentWrongType = await request(origin, "/api/consent/cookies", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  requireCondition(
    consentWrongType.status === 415,
    "POST /api/consent/cookies must require application/json (415).",
  );
  verifyNoStoreNoIndexNosniff(consentWrongType, "POST /api/consent/cookies wrong content-type");

  const consentOversized = await request(origin, "/api/consent/cookies", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ pad: "x".repeat(5_000) }),
  });
  requireCondition(
    consentOversized.status === 413,
    "POST /api/consent/cookies must reject payloads > 4 KiB with 413.",
  );
  verifyNoStoreNoIndexNosniff(consentOversized, "POST /api/consent/cookies oversized");

  const consentVersionMismatch = await request(origin, "/api/consent/cookies", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      policyVersion: "99.9.9",
      anonymousId: "0123456789abcdef0123456789abcdef",
      functional: true,
      analytics: false,
      marketing: false,
      source: "cookie-banner",
    }),
  });
  requireCondition(
    consentVersionMismatch.status === 409,
    "POST /api/consent/cookies must reject stale/forged policyVersion with 409.",
  );
  verifyNoStoreNoIndexNosniff(consentVersionMismatch, "POST /api/consent/cookies version mismatch");

  await requestMethodNotAllowed(origin, "/api/newsletter/subscribe", "GET", "POST");

  const newsletterCrossOrigin = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    body: JSON.stringify({ email: "owasp@example.test", consentAccepted: true }),
  });
  requireCondition(
    newsletterCrossOrigin.status === 403,
    "POST /api/newsletter/subscribe must reject cross-origin requests with 403.",
  );
  verifyNoStoreNoIndexNosniff(newsletterCrossOrigin, "POST /api/newsletter/subscribe cross-origin");

  const newsletterMissingOrigin = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "owasp@example.test", consentAccepted: true }),
  });
  requireCondition(
    newsletterMissingOrigin.status === 403,
    "POST /api/newsletter/subscribe must reject requests without Origin with 403.",
  );
  verifyNoStoreNoIndexNosniff(
    newsletterMissingOrigin,
    "POST /api/newsletter/subscribe missing-origin",
  );

  const newsletterWrongType = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  requireCondition(
    newsletterWrongType.status === 415,
    "POST /api/newsletter/subscribe must require application/json (415).",
  );
  verifyNoStoreNoIndexNosniff(newsletterWrongType, "POST /api/newsletter/subscribe wrong-type");

  const newsletterOversized = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "owasp@example.test",
      consentAccepted: true,
      pad: "x".repeat(5_000),
    }),
  });
  requireCondition(
    newsletterOversized.status === 413,
    "POST /api/newsletter/subscribe must reject payloads > 4 KiB with 413.",
  );
  verifyNoStoreNoIndexNosniff(newsletterOversized, "POST /api/newsletter/subscribe oversized");

  const newsletterBadJson = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: "{not-json",
  });
  requireCondition(
    newsletterBadJson.status === 400,
    "POST /api/newsletter/subscribe must reject malformed JSON with 400.",
  );
  verifyNoStoreNoIndexNosniff(newsletterBadJson, "POST /api/newsletter/subscribe bad-json");

  const newsletterExtraField = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "owasp@example.test",
      consentAccepted: true,
      unexpected: "blocked",
    }),
  });
  requireCondition(
    newsletterExtraField.status === 400,
    "POST /api/newsletter/subscribe must reject unknown fields (.strict) with 400.",
  );
  verifyNoStoreNoIndexNosniff(newsletterExtraField, "POST /api/newsletter/subscribe extra-field");

  const newsletterNoConsent = await request(origin, "/api/newsletter/subscribe", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "owasp@example.test", consentAccepted: false }),
  });
  requireCondition(
    newsletterNoConsent.status === 400,
    "POST /api/newsletter/subscribe must require explicit Ley 1581 consent (400).",
  );
  verifyNoStoreNoIndexNosniff(newsletterNoConsent, "POST /api/newsletter/subscribe no-consent");

  // P3 — Wishlist & Back-in-Stock OWASP surface checks
  for (const method of ["HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    await requestMethodNotAllowed(origin, "/api/wishlist", method, "GET, POST");
  }
  const wishlistAnonymousGet = await request(origin, "/api/wishlist");
  requireCondition(
    wishlistAnonymousGet.status === 200,
    "GET /api/wishlist anonymous must return 200.",
  );
  verifyNoStoreNoIndexNosniff(wishlistAnonymousGet, "GET /api/wishlist");
  const wishlistAnonymousPayload = await wishlistAnonymousGet.json();
  requireCondition(
    wishlistAnonymousPayload?.authenticated === false &&
      Array.isArray(wishlistAnonymousPayload?.variantIds) &&
      wishlistAnonymousPayload.variantIds.length === 0,
    "GET /api/wishlist anonymous must return empty unauthenticated list.",
  );

  const sampleVariantId = "00000000-0000-4000-8000-000000000001";
  const wishlistCrossOrigin = await request(origin, "/api/wishlist", {
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    body: JSON.stringify({ variantId: sampleVariantId }),
  });
  requireCondition(
    wishlistCrossOrigin.status === 403,
    "POST /api/wishlist must reject cross-origin requests with 403.",
  );
  verifyNoStoreNoIndexNosniff(wishlistCrossOrigin, "POST /api/wishlist cross-origin");

  const wishlistWrongType = await request(origin, "/api/wishlist", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  requireCondition(
    wishlistWrongType.status === 415,
    "POST /api/wishlist must require application/json (415).",
  );
  verifyNoStoreNoIndexNosniff(wishlistWrongType, "POST /api/wishlist wrong-type");

  const wishlistOversized = await request(origin, "/api/wishlist", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ variantId: sampleVariantId, pad: "x".repeat(5_000) }),
  });
  requireCondition(
    wishlistOversized.status === 413,
    "POST /api/wishlist must reject payloads > 4 KiB with 413.",
  );
  verifyNoStoreNoIndexNosniff(wishlistOversized, "POST /api/wishlist oversized");

  const wishlistBadBody = await request(origin, "/api/wishlist", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ variantId: "not-a-uuid" }),
  });
  requireCondition(
    wishlistBadBody.status === 400,
    "POST /api/wishlist must reject invalid payloads with 400.",
  );
  verifyNoStoreNoIndexNosniff(wishlistBadBody, "POST /api/wishlist bad-body");

  const wishlistUnauth = await request(origin, "/api/wishlist", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ variantId: sampleVariantId }),
  });
  requireCondition(
    wishlistUnauth.status === 401,
    "POST /api/wishlist unauthenticated must return 401.",
  );
  verifyNoStoreNoIndexNosniff(wishlistUnauth, "POST /api/wishlist unauthenticated");

  await requestMethodNotAllowed(origin, "/api/catalog/back-in-stock", "GET", "POST");

  const bisCrossOrigin = await request(origin, "/api/catalog/back-in-stock", {
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    body: JSON.stringify({
      variantId: sampleVariantId,
      email: "owasp@example.test",
      consentAccepted: true,
    }),
  });
  requireCondition(
    bisCrossOrigin.status === 403,
    "POST /api/catalog/back-in-stock must reject cross-origin requests with 403.",
  );
  verifyNoStoreNoIndexNosniff(bisCrossOrigin, "POST /api/catalog/back-in-stock cross-origin");

  const bisWrongType = await request(origin, "/api/catalog/back-in-stock", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  requireCondition(
    bisWrongType.status === 415,
    "POST /api/catalog/back-in-stock must require application/json (415).",
  );
  verifyNoStoreNoIndexNosniff(bisWrongType, "POST /api/catalog/back-in-stock wrong-type");

  const bisOversized = await request(origin, "/api/catalog/back-in-stock", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      variantId: sampleVariantId,
      email: "owasp@example.test",
      consentAccepted: true,
      pad: "x".repeat(5_000),
    }),
  });
  requireCondition(
    bisOversized.status === 413,
    "POST /api/catalog/back-in-stock must reject payloads > 4 KiB with 413.",
  );
  verifyNoStoreNoIndexNosniff(bisOversized, "POST /api/catalog/back-in-stock oversized");

  const bisExtraField = await request(origin, "/api/catalog/back-in-stock", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      variantId: sampleVariantId,
      email: "owasp@example.test",
      consentAccepted: true,
      unexpected: "blocked",
    }),
  });
  requireCondition(
    bisExtraField.status === 400,
    "POST /api/catalog/back-in-stock must reject unknown fields (.strict) with 400.",
  );
  verifyNoStoreNoIndexNosniff(bisExtraField, "POST /api/catalog/back-in-stock extra-field");

  const bisNoConsent = await request(origin, "/api/catalog/back-in-stock", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      variantId: sampleVariantId,
      email: "owasp@example.test",
      consentAccepted: false,
    }),
  });
  requireCondition(
    bisNoConsent.status === 400,
    "POST /api/catalog/back-in-stock must require Ley 1581 consent (400).",
  );
  verifyNoStoreNoIndexNosniff(bisNoConsent, "POST /api/catalog/back-in-stock no-consent");

  const newsletterInvalidTokenPath =
    "/email/baja/nl.00000000-0000-4000-8000-000000000000.invalidtokenvalue00000000000000000000000000";
  const newsletterInvalidToken = await request(
    origin,
    newsletterInvalidTokenPath,
    {},
    unsubscribeHeaderOptions,
  );
  requireCondition(
    newsletterInvalidToken.status === 404,
    "GET /email/baja/nl.* with invalid token must return 404.",
  );
  verifyNoStoreNoIndexNosniff(newsletterInvalidToken, "GET /email/baja/nl.* invalid");

  const newsletterInvalidPost = await request(
    origin,
    newsletterInvalidTokenPath,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    },
    unsubscribeHeaderOptions,
  );
  requireCondition(
    newsletterInvalidPost.status === 404,
    "POST /email/baja/nl.* RFC 8058 with invalid token must return 404.",
  );
  verifyNoStoreNoIndexNosniff(newsletterInvalidPost, "POST /email/baja/nl.* invalid");

  const trackPage = await request(origin, "/rastrear");
  requireCondition(trackPage.status === 200, "GET /rastrear must return 200.");
  const trackCacheControl = (trackPage.headers.get("cache-control") ?? "").toLowerCase();
  requireCondition(
    trackCacheControl.includes("private") && trackCacheControl.includes("no-store"),
    `GET /rastrear must prevent shared caching (private, no-store), got ${JSON.stringify(trackPage.headers.get("cache-control"))}.`,
  );
  const trackPageWithGuestCookie = await request(
    origin,
    "/rastrear",
    {
      headers: { Cookie: "__Host-guest_order=probe; guest_order=probe" },
    },
    { expectedReferrerPolicy: "no-referrer" },
  );
  requireCondition(
    trackPageWithGuestCookie.status === 200,
    "GET /rastrear with guest cookie must return 200.",
  );
  verifyNoStoreNoIndexNosniff(trackPageWithGuestCookie, "GET /rastrear with guest cookie");

  const invitationPage = await request(
    origin,
    "/admin/invitacion?email=audit@example.test",
    {},
    { expectedReferrerPolicy: "no-referrer" },
  );
  requireCondition(invitationPage.status === 200, "GET /admin/invitacion must return 200.");

  const mpaWithoutOrigin = await request(origin, "/carrito", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=mpa" },
    body: `--mpa\r\nContent-Disposition: form-data; name="$ACTION_ID_${syntheticActionId}"\r\n\r\n\r\n--mpa--\r\n`,
  });
  await verifyActionCsrfRejection(
    mpaWithoutOrigin,
    "MPA multipart Server Action without Next-Action or Origin",
    [syntheticActionId],
  );

  const spoofedForwardedHost = await request(origin, "/ingresar", {
    method: "POST",
    headers: {
      "Next-Action": syntheticActionId,
      "X-Forwarded-Host": "evil.example",
      Origin: "https://evil.example",
      "Content-Type": "text/plain;charset=UTF-8",
    },
    body: "[]",
  });
  await verifyActionCsrfRejection(
    spoofedForwardedHost,
    "Server Action with spoofed X-Forwarded-Host",
    [syntheticActionId, "evil.example"],
  );

  const trailingSlashOrigin = await request(origin, "/ingresar", {
    method: "POST",
    headers: {
      "Next-Action": syntheticActionId,
      Origin: `${origin}/`,
      "Content-Type": "text/plain;charset=UTF-8",
    },
    body: "[]",
  });
  await verifyActionCsrfRejection(
    trailingSlashOrigin,
    "Server Action with non-canonical trailing-slash Origin",
    [syntheticActionId],
  );

  // Live Edit opt-in endpoints (/api/admin/live-edit/{session,enable,disable})
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
    await requestMethodNotAllowed(origin, "/api/admin/live-edit/session", method, "GET");
  }
  const liveEditSessionAnon = await request(origin, "/api/admin/live-edit/session");
  requireCondition(
    liveEditSessionAnon.status === 401,
    "GET /api/admin/live-edit/session anonymous must return 401.",
  );
  verifyNoStoreNoIndexNosniff(liveEditSessionAnon, "GET /api/admin/live-edit/session anonymous");
  requireCondition(
    (liveEditSessionAnon.headers.get("vary") ?? "").toLowerCase().includes("cookie"),
    "GET /api/admin/live-edit/session must include Vary: Cookie.",
  );
  const liveEditSessionPayload = await liveEditSessionAnon.json();
  requireCondition(
    liveEditSessionPayload?.active === false,
    "GET /api/admin/live-edit/session anonymous must return { active: false }.",
  );

  const liveEditSessionForged = await request(origin, "/api/admin/live-edit/session", {
    headers: {
      Cookie: "__Host-mnt_live_edit=1; mnt_live_edit=1; mnt_live_edit_hint=1",
    },
  });
  requireCondition(
    liveEditSessionForged.status === 401,
    "GET /api/admin/live-edit/session with forged live-edit cookies must return 401.",
  );
  verifyNoStoreNoIndexNosniff(liveEditSessionForged, "GET /api/admin/live-edit/session forged");
  const forgedCookies = liveEditSessionForged.headers.getSetCookie().join("; ");
  requireCondition(
    forgedCookies.includes("mnt_live_edit=") &&
      forgedCookies.includes("mnt_live_edit_hint=") &&
      forgedCookies.includes("Max-Age=0"),
    "GET /api/admin/live-edit/session forged must expire live-edit cookies.",
  );

  for (const endpoint of ["/api/admin/live-edit/enable", "/api/admin/live-edit/disable"]) {
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      await requestMethodNotAllowed(origin, endpoint, method, "POST");
    }
    for (const [label, headers] of [
      ["missing Origin", {}],
      ["cross-origin Origin", { Origin: "https://evil.example" }],
      ["Sec-Fetch-Site cross-site", { Origin: origin, "Sec-Fetch-Site": "cross-site" }],
    ]) {
      const rejected = await request(origin, endpoint, { method: "POST", headers });
      requireCondition(
        rejected.status === 403,
        `POST ${endpoint} (${label}) must return 403, got ${rejected.status}.`,
      );
      verifyNoStoreNoIndexNosniff(rejected, `POST ${endpoint} ${label}`);
      requireCondition(
        (rejected.headers.get("vary") ?? "").toLowerCase().includes("cookie"),
        `POST ${endpoint} (${label}) must include Vary: Cookie.`,
      );
      requireCondition(
        !rejected.headers.has("set-cookie") && !rejected.headers.has("location"),
        `POST ${endpoint} (${label}) must not emit Set-Cookie or Location.`,
      );
    }
  }

  const liveEditEnableUnauth = await request(origin, "/api/admin/live-edit/enable", {
    method: "POST",
    headers: { Origin: origin },
  });
  requireCondition(
    liveEditEnableUnauth.status === 401,
    "POST /api/admin/live-edit/enable without admin session must return 401.",
  );
  verifyNoStoreNoIndexNosniff(liveEditEnableUnauth, "POST /api/admin/live-edit/enable unauth");
  requireCondition(
    !liveEditEnableUnauth.headers.has("set-cookie"),
    "POST /api/admin/live-edit/enable unauth must not emit Set-Cookie.",
  );

  const liveEditDisableOversized = await request(origin, "/api/admin/live-edit/disable", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `returnTo=${"a".repeat(5_000)}`,
  });
  requireCondition(
    liveEditDisableOversized.status === 413,
    `POST /api/admin/live-edit/disable oversized body must return 413, got ${liveEditDisableOversized.status}.`,
  );
  verifyNoStoreNoIndexNosniff(liveEditDisableOversized, "POST /api/admin/live-edit/disable 413");

  for (const rawReturnTo of [
    "https://evil.example/phish",
    "//evil.example/phish",
    "/admin",
    "/%61dmin",
    "/productos/%2e%2e/admin",
  ]) {
    const liveEditDisableRedirect = await request(origin, "/api/admin/live-edit/disable", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `returnTo=${encodeURIComponent(rawReturnTo)}`,
    });
    requireCondition(
      liveEditDisableRedirect.status === 303,
      `POST /api/admin/live-edit/disable (${rawReturnTo}) must return 303, got ${liveEditDisableRedirect.status}.`,
    );
    const disableLocation = liveEditDisableRedirect.headers.get("location") ?? "";
    requireCondition(
      disableLocation === "/" && !disableLocation.includes("evil.example"),
      `POST /api/admin/live-edit/disable (${rawReturnTo}) must sanitize returnTo to '/', got ${disableLocation}.`,
    );
    verifyNoStoreNoIndexNosniff(
      liveEditDisableRedirect,
      `POST /api/admin/live-edit/disable ${rawReturnTo}`,
    );
    requireCondition(
      (liveEditDisableRedirect.headers.get("vary") ?? "").toLowerCase().includes("cookie"),
      "POST /api/admin/live-edit/disable must include Vary: Cookie.",
    );
    const expiredCookies = liveEditDisableRedirect.headers.getSetCookie().join("; ");
    requireCondition(
      expiredCookies.includes("mnt_live_edit=") &&
        expiredCookies.includes("mnt_live_edit_hint=") &&
        expiredCookies.includes("Max-Age=0"),
      "POST /api/admin/live-edit/disable must expire both live-edit cookies.",
    );
  }

  // Authenticated Live Edit posture: aal1 & non-content:write rejected; aal2 + content:write allowed
  await withAdminMediaSession(
    async (cookie) => {
      const enableAal1 = await request(origin, "/api/admin/live-edit/enable", {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
      });
      requireCondition(
        enableAal1.status === 401 && !enableAal1.headers.has("set-cookie"),
        `POST /api/admin/live-edit/enable with aal1 must return 401 without Set-Cookie, got ${enableAal1.status}.`,
      );
      const sessionAal1 = await request(origin, "/api/admin/live-edit/session", {
        headers: { Cookie: `${cookie}; __Host-mnt_live_edit=1; mnt_live_edit_hint=1` },
      });
      requireCondition(
        sessionAal1.status === 401,
        `GET /api/admin/live-edit/session with aal1 must return 401, got ${sessionAal1.status}.`,
      );
    },
    environment,
    { role: "CMS_EDITOR", aal: "aal1" },
  );

  await withAdminMediaSession(
    async (cookie) => {
      const enableWrongRole = await request(origin, "/api/admin/live-edit/enable", {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
      });
      requireCondition(
        enableWrongRole.status === 401 && !enableWrongRole.headers.has("set-cookie"),
        `POST /api/admin/live-edit/enable without content:write must return 401 without Set-Cookie, got ${enableWrongRole.status}.`,
      );
    },
    environment,
    { role: "FULFILLMENT", aal: "aal2" },
  );

  await withAdminMediaSession(
    async (cookie) => {
      const enableOversized = await request(origin, "/api/admin/live-edit/enable", {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: `returnTo=${"a".repeat(5_000)}`,
      });
      requireCondition(
        enableOversized.status === 413 && !enableOversized.headers.has("set-cookie"),
        `POST /api/admin/live-edit/enable oversized must return 413 without Set-Cookie, got ${enableOversized.status}.`,
      );

      const enableOk = await request(origin, "/api/admin/live-edit/enable", {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: `returnTo=${encodeURIComponent("/%61dmin")}`,
      });
      requireCondition(
        enableOk.status === 303 && enableOk.headers.get("location") === "/",
        `POST /api/admin/live-edit/enable aal2 must return 303 -> '/', got ${enableOk.status} (${enableOk.headers.get("location")}).`,
      );
      verifyNoStoreNoIndexNosniff(enableOk, "POST /api/admin/live-edit/enable aal2");
      requireCondition(
        (enableOk.headers.get("vary") ?? "").toLowerCase().includes("cookie"),
        "POST /api/admin/live-edit/enable aal2 must include Vary: Cookie.",
      );
      const setCookies = enableOk.headers.getSetCookie();
      const liveCookieHeader = setCookies.find((entry) =>
        entry.startsWith("__Host-mnt_live_edit=1"),
      );
      const hintCookieHeader = setCookies.find((entry) => entry.startsWith("mnt_live_edit_hint=1"));
      requireCondition(
        Boolean(
          liveCookieHeader &&
          /httponly/i.test(liveCookieHeader) &&
          /samesite=strict/i.test(liveCookieHeader) &&
          /secure/i.test(liveCookieHeader) &&
          /path=\//i.test(liveCookieHeader) &&
          !/domain=/i.test(liveCookieHeader),
        ),
        `__Host-mnt_live_edit cookie flags invalid: ${liveCookieHeader ?? "missing"}`,
      );
      requireCondition(
        Boolean(
          hintCookieHeader &&
          /samesite=strict/i.test(hintCookieHeader) &&
          /secure/i.test(hintCookieHeader) &&
          /path=\//i.test(hintCookieHeader),
        ),
        `mnt_live_edit_hint cookie flags invalid: ${hintCookieHeader ?? "missing"}`,
      );

      const sessionActive = await request(origin, "/api/admin/live-edit/session", {
        headers: { Cookie: `${cookie}; __Host-mnt_live_edit=1; mnt_live_edit_hint=1` },
      });
      requireCondition(
        sessionActive.status === 200,
        `GET /api/admin/live-edit/session aal2 must return 200, got ${sessionActive.status}.`,
      );
      verifyNoStoreNoIndexNosniff(sessionActive, "GET /api/admin/live-edit/session aal2");
      const activePayload = await sessionActive.json();
      requireCondition(
        activePayload?.active === true &&
          activePayload?.canWriteSettings === false &&
          Array.isArray(activePayload?.pages),
        "GET /api/admin/live-edit/session CMS_EDITOR must return active=true, canWriteSettings=false, pages=[].",
      );
    },
    environment,
    { role: "CMS_EDITOR", aal: "aal2" },
  );

  console.log(
    "OWASP HTTP verification passed: CSP, isolation, HTTPS, authn, CSRF, CORS and input limits.",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await verifyWebSecurity();
}
