import { helpArticles } from "@mundonettech/config/help";
import { isReservedRedirectSource, refreshTimeoutToken } from "@mundonettech/core";
import { requiredLegalSlugs } from "@mundonettech/legal-co";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getPublicMediaOrigin, getSessionHmacSecret, getSupabasePublicConfig } from "@/lib/env";
import { resolveCachedUrlRedirect } from "@/lib/redirects";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import {
  adminAbsoluteSeconds,
  adminActivityCookie,
  adminIdleSeconds,
  customerAbsoluteSeconds,
  customerActivityCookie,
  customerIdleSeconds,
  guestOrderCookie,
  liveEditCookie,
  liveEditHintCookie,
  liveEditHintCookieOptions,
  sessionCookieOptions,
} from "@/lib/security/session-policy";

const helpArticlePaths = new Set(helpArticles.map((article) => `/ayuda/${article.slug}`));
const legalDocumentPaths = new Set(requiredLegalSlugs.map((slug) => `/legal/${slug}`));
const strictDocumentCsp =
  "default-src 'none'; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; manifest-src 'none'";
const uuidSegmentPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedLegacyPricingTypes = new Set([
  "cupones",
  "mayoristas",
  "mayorista",
  "bundles",
  "paquetes",
]);
const staticRedirectBypassPattern =
  /^\/(?:favicon\.ico|manifest\.webmanifest|apple-touch-icon(?:\.[^/]+)?|apple-icon(?:\.[^/]+)?|icon(?:\.[^/]+)?|opengraph-image(?:\.[^/]+)?|twitter-image(?:\.[^/]+)?)$|\.(?:ico|png|jpe?g|webp|avif|gif|svg|woff2?|css|js|mjs|map)$/i;

function remainingCookieMaxAge(exp: number | undefined, maximumSeconds: number): number {
  if (typeof exp !== "number" || !Number.isFinite(exp)) return maximumSeconds;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return Math.min(maximumSeconds, Math.max(1, exp - nowSeconds));
}

function hasPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function hasProtectedPathPrefix(pathname: string, prefix: string): boolean {
  return hasPathPrefix(pathname, prefix) || pathname.startsWith(`${prefix}.`);
}

function requiresDynamicCspNonce(pathname: string): boolean {
  return (
    hasPathPrefix(pathname, "/admin") ||
    hasPathPrefix(pathname, "/mi-cuenta") ||
    hasPathPrefix(pathname, "/carrito") ||
    hasPathPrefix(pathname, "/checkout") ||
    hasPathPrefix(pathname, "/pagar") ||
    hasPathPrefix(pathname, "/pedido") ||
    hasPathPrefix(pathname, "/recibo") ||
    hasPathPrefix(pathname, "/propuesta") ||
    hasPathPrefix(pathname, "/rastrear") ||
    hasPathPrefix(pathname, "/ingresar") ||
    hasPathPrefix(pathname, "/registro") ||
    hasPathPrefix(pathname, "/recuperar") ||
    hasPathPrefix(pathname, "/verificar-correo") ||
    pathname === "/empresas" ||
    pathname === "/empresas/"
  );
}

function securityPolicy(
  supabaseUrl: string,
  mediaOrigin: string | null,
  isDevelopment: boolean,
  requestNonce: string | null,
): string {
  const scriptNonce = requestNonce ? `'nonce-${requestNonce}'` : "'unsafe-inline'";
  const directives = [
    "default-src 'self'",
    `script-src 'self' ${scriptNonce} https://challenges.cloudflare.com${isDevelopment ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${mediaOrigin ? ` ${mediaOrigin}` : ""}`,
    "font-src 'self' data:",
    `connect-src 'self' blob: ${supabaseUrl}${mediaOrigin ? ` ${mediaOrigin}` : ""} https://challenges.cloudflare.com${isDevelopment ? " ws:" : ""}`,
    "frame-src https://challenges.cloudflare.com",
    `media-src 'self' blob:${mediaOrigin ? ` ${mediaOrigin}` : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ];
  if (!isDevelopment) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

function applyHeaders(
  response: NextResponse,
  csp: string,
  isDevelopment: boolean,
  pathname = "/",
  referrerPolicy:
    "strict-origin-when-cross-origin" | "no-referrer" = "strict-origin-when-cross-origin",
): void {
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", referrerPolicy);
  const geolocationPolicy = pathname === "/checkout" || pathname === "/checkout/" ? "(self)" : "()";
  response.headers.set(
    "Permissions-Policy",
    `camera=(), microphone=(), geolocation=${geolocationPolicy}, payment=(), usb=(), interest-cohort=()`,
  );
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  response.headers.set("Origin-Agent-Cluster", "?1");
  response.headers.set("X-DNS-Prefetch-Control", "off");
  response.headers.set("X-Permitted-Cross-Domain-Policies", "none");
  if (!isDevelopment) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
}

function loginRedirect(request: NextRequest, destination: string, reason: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = destination;
  url.search = "";
  url.searchParams.set("reason", reason);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

function isPrivateNoStorePath(pathname: string): boolean {
  return (
    hasPathPrefix(pathname, "/api") ||
    hasProtectedPathPrefix(pathname, "/admin") ||
    hasProtectedPathPrefix(pathname, "/mi-cuenta") ||
    hasProtectedPathPrefix(pathname, "/pedido") ||
    hasProtectedPathPrefix(pathname, "/recibo") ||
    hasProtectedPathPrefix(pathname, "/pagar") ||
    hasProtectedPathPrefix(pathname, "/propuesta") ||
    hasProtectedPathPrefix(pathname, "/referido") ||
    hasProtectedPathPrefix(pathname, "/email/baja") ||
    hasProtectedPathPrefix(pathname, "/carrito") ||
    hasProtectedPathPrefix(pathname, "/checkout") ||
    hasProtectedPathPrefix(pathname, "/rastrear") ||
    hasProtectedPathPrefix(pathname, "/ingresar") ||
    hasProtectedPathPrefix(pathname, "/registro") ||
    hasProtectedPathPrefix(pathname, "/recuperar") ||
    hasProtectedPathPrefix(pathname, "/verificar-correo")
  );
}

function isCapabilityTokenPath(pathname: string): boolean {
  return (
    hasProtectedPathPrefix(pathname, "/api/channels/mercado-libre/oauth/callback") ||
    hasProtectedPathPrefix(pathname, "/recibo") ||
    hasProtectedPathPrefix(pathname, "/api/recibos") ||
    hasProtectedPathPrefix(pathname, "/pagar") ||
    hasProtectedPathPrefix(pathname, "/propuesta") ||
    hasProtectedPathPrefix(pathname, "/referido") ||
    hasProtectedPathPrefix(pathname, "/pedido") ||
    hasProtectedPathPrefix(pathname, "/email/baja")
  );
}

function isNonApiRouteHandlerPath(pathname: string): boolean {
  return (
    pathname === "/sitemap.xml" ||
    hasPathPrefix(pathname, "/sitemaps") ||
    hasPathPrefix(pathname, "/referido") ||
    hasPathPrefix(pathname, "/email/baja") ||
    hasPathPrefix(pathname, "/admin/finanzas/exportar") ||
    hasPathPrefix(pathname, "/admin/facturacion/documentos")
  );
}

function isServerActionPost(request: NextRequest): boolean {
  if (request.method !== "POST") return false;
  if (request.headers.has("next-action")) return true;
  const pathname = request.nextUrl.pathname;
  return !hasPathPrefix(pathname, "/api") && !isNonApiRouteHandlerPath(pathname);
}

function requiresNoReferrer(pathname: string, searchParams: URLSearchParams): boolean {
  return (
    isCapabilityTokenPath(pathname) ||
    hasProtectedPathPrefix(pathname, "/admin/invitacion") ||
    hasProtectedPathPrefix(pathname, "/verificar-correo") ||
    hasProtectedPathPrefix(pathname, "/recuperar") ||
    (hasProtectedPathPrefix(pathname, "/mi-cuenta/beneficios") && searchParams.has("codigo")) ||
    ((hasProtectedPathPrefix(pathname, "/ingresar") ||
      hasProtectedPathPrefix(pathname, "/registro") ||
      hasProtectedPathPrefix(pathname, "/admin/login")) &&
      searchParams.has("next"))
  );
}

export async function proxy(request: NextRequest) {
  const isDevelopment = process.env.NODE_ENV === "development";
  const isProduction = process.env.NODE_ENV === "production";
  const requestNonce = requiresDynamicCspNonce(request.nextUrl.pathname)
    ? Buffer.from(crypto.randomUUID()).toString("base64")
    : null;
  const config = getSupabasePublicConfig();
  const mediaOrigin = getPublicMediaOrigin();
  const csp = securityPolicy(config.url, mediaOrigin, isDevelopment, requestNonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-nonce");
  if (requestNonce) requestHeaders.set("x-nonce", requestNonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const serverActionPost = isServerActionPost(request);
  if (
    serverActionPost &&
    !hasCanonicalSameOrigin(request, { fallbackHost: request.nextUrl.host })
  ) {
    const rejected = new NextResponse(null, {
      status: 403,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" },
    });
    applyHeaders(
      rejected,
      csp,
      isDevelopment,
      request.nextUrl.pathname,
      requiresNoReferrer(request.nextUrl.pathname, request.nextUrl.searchParams)
        ? "no-referrer"
        : "strict-origin-when-cross-origin",
    );
    return rejected;
  }
  const isSafeNavigationMethod = request.method === "GET" || request.method === "HEAD";
  const normalizedPath = request.nextUrl.pathname.replace(/\/+$/, "");
  if (
    isSafeNavigationMethod &&
    ((normalizedPath.startsWith("/ayuda/") && !helpArticlePaths.has(normalizedPath)) ||
      (normalizedPath.startsWith("/legal/") && !legalDocumentPaths.has(normalizedPath)))
  ) {
    const notFoundUrl = request.nextUrl.clone();
    notFoundUrl.pathname = "/_not-found";
    notFoundUrl.search = "";
    const notFound = NextResponse.rewrite(notFoundUrl, {
      status: 404,
      request: { headers: requestHeaders },
    });
    notFound.headers.set("Cache-Control", "no-store");
    notFound.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    applyHeaders(notFound, csp, isDevelopment);
    return notFound;
  }
  const capabilityTokenInvalid = (() => {
    if (!isSafeNavigationMethod) return false;
    const pagarMatch = /^\/pagar\/([^/]+)$/.exec(normalizedPath);
    if (pagarMatch) return !/^[A-Za-z0-9_-]{43}$/.test(pagarMatch[1]!);
    const reciboMatch = /^\/recibo\/([^/]+)$/.exec(normalizedPath);
    if (reciboMatch) return !/^[A-Za-z0-9_-]{43}$/.test(reciboMatch[1]!);
    const propuestaMatch = /^\/propuesta\/([^/]+)$/.exec(normalizedPath);
    if (propuestaMatch) return !/^[A-Za-z0-9_-]{43}$/.test(propuestaMatch[1]!);
    const pedidoMatch = /^\/pedido\/([^/]+)$/.exec(normalizedPath);
    if (pedidoMatch) return !/^[A-Za-z0-9_-]{32,128}$/.test(pedidoMatch[1]!);
    return false;
  })();
  if (capabilityTokenInvalid) {
    const notFoundUrl = request.nextUrl.clone();
    notFoundUrl.pathname = "/_not-found";
    notFoundUrl.search = "";
    requestHeaders.set("x-mnt-no-referrer", "1");
    const notFound = NextResponse.rewrite(notFoundUrl, {
      status: 404,
      request: { headers: requestHeaders },
    });
    notFound.headers.set("Cache-Control", "private, no-store, max-age=0");
    notFound.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    applyHeaders(notFound, csp, isDevelopment, request.nextUrl.pathname, "no-referrer");
    return notFound;
  }
  const hasCookie = (name: string): boolean =>
    typeof request.cookies.has === "function"
      ? request.cookies.has(name)
      : request.cookies.getAll().some((cookie) => cookie.name === name);
  const hasRawLiveEditCookie = hasCookie(liveEditCookie);
  const hasLiveEditHintCookie = hasCookie(liveEditHintCookie);
  const hasAdminActivityCookie = hasCookie(adminActivityCookie);
  const hasLiveEditCookie = hasRawLiveEditCookie && hasAdminActivityCookie;
  const isLiveEditRequest =
    hasLiveEditCookie ||
    (request.nextUrl.pathname.startsWith("/pagina/") &&
      request.nextUrl.searchParams.getAll("liveEdit").includes("1"));
  if (
    isSafeNavigationMethod &&
    !request.headers.has("next-action") &&
    !isLiveEditRequest &&
    !isReservedRedirectSource(request.nextUrl.pathname) &&
    !staticRedirectBypassPattern.test(request.nextUrl.pathname)
  ) {
    const persistedRedirect = await resolveCachedUrlRedirect(request.nextUrl.pathname);
    if (persistedRedirect) {
      const destination = request.nextUrl.clone();
      destination.pathname = persistedRedirect.toPath;
      const redirect = NextResponse.redirect(destination, persistedRedirect.statusCode);
      redirect.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      applyHeaders(redirect, csp, isDevelopment);
      return redirect;
    }
  }
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        const priorCookies = response.cookies.getAll();
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        requestHeaders.set("cookie", request.cookies.toString());
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const cookie of priorCookies) {
          response.cookies.set(cookie);
        }
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            secure: isProduction,
            sameSite: "lax",
            path: "/",
          });
        }
      },
    },
  });

  const hasAuthCookie = request.cookies.getAll().some(({ name }) => /^(?:sb-|supabase)/.test(name));
  const user = hasAuthCookie
    ? await supabase.auth
        .getUser()
        .then(({ data }) => data.user)
        .catch(() => null)
    : null;
  const pathname = request.nextUrl.pathname;
  const isAdmin =
    hasProtectedPathPrefix(pathname, "/admin") &&
    !hasProtectedPathPrefix(pathname, "/admin/login") &&
    !hasProtectedPathPrefix(pathname, "/admin/invitacion");
  const isCustomer = hasProtectedPathPrefix(pathname, "/mi-cuenta");
  let redirectResponse: NextResponse | null = null;

  const isPrefetch =
    request.headers.get("purpose") === "prefetch" ||
    request.headers.get("sec-purpose")?.includes("prefetch") === true;

  if ((isAdmin || isCustomer) && !user) {
    redirectResponse = loginRedirect(request, isAdmin ? "/admin/login" : "/ingresar", "security");
  } else if (user && (isAdmin || isCustomer)) {
    const kind = isAdmin ? "admin" : "customer";
    const cookieName = isAdmin ? adminActivityCookie : customerActivityCookie;
    const token = request.cookies.get(cookieName)?.value;
    try {
      if (!token) throw new Error("missing");
      const maximumAbsoluteSeconds = isAdmin ? adminAbsoluteSeconds : customerAbsoluteSeconds;
      const refreshed = refreshTimeoutToken({
        token,
        expectedKind: kind,
        expectedSubject: user.id,
        secret: getSessionHmacSecret(),
        idleSeconds: isAdmin ? adminIdleSeconds : customerIdleSeconds,
        maximumAbsoluteSeconds,
      });
      if (refreshed.refreshed && !isPrefetch) {
        response.cookies.set(cookieName, refreshed.token, {
          ...sessionCookieOptions,
          maxAge: remainingCookieMaxAge(refreshed.payload?.exp, maximumAbsoluteSeconds),
        });
      }
    } catch {
      redirectResponse = loginRedirect(
        request,
        isAdmin ? "/admin/login" : "/ingresar",
        !token && isAdmin ? "security" : "timeout",
      );
      if (token && !isPrefetch) {
        response.cookies.set(cookieName, "", {
          ...sessionCookieOptions,
          maxAge: 0,
          expires: new Date(0),
        });
      }
      if (isAdmin && (hasRawLiveEditCookie || hasLiveEditHintCookie) && !isPrefetch) {
        response.cookies.set(liveEditCookie, "", {
          ...sessionCookieOptions,
          maxAge: 0,
          expires: new Date(0),
        });
        response.cookies.set(liveEditHintCookie, "", {
          ...liveEditHintCookieOptions,
          maxAge: 0,
          expires: new Date(0),
        });
      }
    }
  } else if (user && (pathname.startsWith("/pagina/") || hasRawLiveEditCookie) && !isPrefetch) {
    const adminToken = request.cookies.get(adminActivityCookie)?.value;
    if (adminToken) {
      try {
        const refreshed = refreshTimeoutToken({
          token: adminToken,
          expectedKind: "admin",
          expectedSubject: user.id,
          secret: getSessionHmacSecret(),
          idleSeconds: adminIdleSeconds,
          maximumAbsoluteSeconds: adminAbsoluteSeconds,
        });
        if (refreshed.refreshed) {
          response.cookies.set(adminActivityCookie, refreshed.token, {
            ...sessionCookieOptions,
            maxAge: remainingCookieMaxAge(refreshed.payload?.exp, adminAbsoluteSeconds),
          });
        }
      } catch {
        response.cookies.set(adminActivityCookie, "", {
          ...sessionCookieOptions,
          maxAge: 0,
          expires: new Date(0),
        });
        if (hasRawLiveEditCookie || hasLiveEditHintCookie) {
          response.cookies.set(liveEditCookie, "", {
            ...sessionCookieOptions,
            maxAge: 0,
            expires: new Date(0),
          });
          response.cookies.set(liveEditHintCookie, "", {
            ...liveEditHintCookieOptions,
            maxAge: 0,
            expires: new Date(0),
          });
        }
      }
    } else if (hasRawLiveEditCookie || hasLiveEditHintCookie) {
      response.cookies.set(liveEditCookie, "", {
        ...sessionCookieOptions,
        maxAge: 0,
        expires: new Date(0),
      });
      response.cookies.set(liveEditHintCookie, "", {
        ...liveEditHintCookieOptions,
        maxAge: 0,
        expires: new Date(0),
      });
    }
  } else if (!user && (hasRawLiveEditCookie || hasLiveEditHintCookie) && !isPrefetch) {
    response.cookies.set(liveEditCookie, "", {
      ...sessionCookieOptions,
      maxAge: 0,
      expires: new Date(0),
    });
    response.cookies.set(liveEditHintCookie, "", {
      ...liveEditHintCookieOptions,
      maxAge: 0,
      expires: new Date(0),
    });
  } else if (
    user &&
    !isPrefetch &&
    (pathname === "/carrito" ||
      pathname === "/empresas" ||
      hasPathPrefix(pathname, "/rastrear") ||
      hasPathPrefix(pathname, "/checkout") ||
      pathname.startsWith("/pagar/") ||
      pathname.startsWith("/pedido/") ||
      pathname.startsWith("/referido/") ||
      pathname.startsWith("/propuesta/") ||
      pathname.startsWith("/recibo/"))
  ) {
    const customerToken = request.cookies.get(customerActivityCookie)?.value;
    if (customerToken) {
      try {
        const refreshed = refreshTimeoutToken({
          token: customerToken,
          expectedKind: "customer",
          expectedSubject: user.id,
          secret: getSessionHmacSecret(),
          idleSeconds: customerIdleSeconds,
          maximumAbsoluteSeconds: customerAbsoluteSeconds,
        });
        if (refreshed.refreshed) {
          response.cookies.set(customerActivityCookie, refreshed.token, {
            ...sessionCookieOptions,
            maxAge: remainingCookieMaxAge(refreshed.payload?.exp, customerAbsoluteSeconds),
          });
        }
      } catch {
        response.cookies.set(customerActivityCookie, "", {
          ...sessionCookieOptions,
          maxAge: 0,
          expires: new Date(0),
        });
      }
    }
  }

  if (!redirectResponse && user && isSafeNavigationMethod && (isAdmin || isCustomer)) {
    const malformedProtectedUuid = (() => {
      const custOrder = /^\/mi-cuenta\/pedidos\/([^/]+)$/.exec(normalizedPath);
      if (custOrder) return !uuidSegmentPattern.test(custOrder[1]!);
      const adminDirect = /^\/admin\/(?:crm|b2b|pedidos|venta-asistida)\/([^/]+)$/.exec(
        normalizedPath,
      );
      if (adminDirect) return !uuidSegmentPattern.test(adminDirect[1]!);
      const adminWithNuevo =
        /^\/admin\/(?:mayorista|catalogo|cupones|paginas|paquetes)\/([^/]+)$/.exec(normalizedPath);
      if (adminWithNuevo && adminWithNuevo[1] !== "nuevo") {
        return !uuidSegmentPattern.test(adminWithNuevo[1]!);
      }
      const adminContenido = /^\/admin\/contenido\/([^/]+)$/.exec(normalizedPath);
      if (
        adminContenido &&
        adminContenido[1] !== "nuevo" &&
        adminContenido[1] !== "medios" &&
        adminContenido[1] !== "redirecciones"
      ) {
        return !uuidSegmentPattern.test(adminContenido[1]!);
      }
      const adminLegacyPricing = /^\/admin\/precios\/([^/]+)\/([^/]+)$/.exec(normalizedPath);
      if (adminLegacyPricing) {
        return (
          !allowedLegacyPricingTypes.has(adminLegacyPricing[1]!) ||
          !uuidSegmentPattern.test(adminLegacyPricing[2]!)
        );
      }
      return false;
    })();
    if (malformedProtectedUuid) {
      const notFoundUrl = request.nextUrl.clone();
      notFoundUrl.pathname = "/_not-found";
      notFoundUrl.search = "";
      const notFound = NextResponse.rewrite(notFoundUrl, {
        status: 404,
        request: { headers: requestHeaders },
      });
      for (const cookie of response.cookies.getAll()) notFound.cookies.set(cookie);
      notFound.headers.set("Cache-Control", "private, no-store, max-age=0");
      notFound.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      applyHeaders(notFound, csp, isDevelopment, pathname);
      return notFound;
    }
  }

  if (redirectResponse) {
    for (const cookie of response.cookies.getAll()) redirectResponse.cookies.set(cookie);
    response = redirectResponse;
  }
  const effectiveCsp =
    hasPathPrefix(pathname, "/email/baja") || hasPathPrefix(pathname, "/referido")
      ? strictDocumentCsp
      : csp;
  applyHeaders(response, effectiveCsp, isDevelopment, pathname);
  if (serverActionPost) {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  const isOrderTrackingPath = hasProtectedPathPrefix(pathname, "/rastrear");
  const hasGuestOrderTrackingSession = isOrderTrackingPath && request.cookies.has(guestOrderCookie);
  if (isOrderTrackingPath || hasLiveEditCookie) {
    response.headers.append("Vary", "Cookie");
  }
  if (
    isPrivateNoStorePath(pathname) ||
    pathname === "/_not-found" ||
    isLiveEditRequest ||
    hasGuestOrderTrackingSession
  ) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  } else {
    const isPlpPath =
      pathname === "/productos" ||
      pathname.startsWith("/categoria/") ||
      pathname.startsWith("/marca/");
    const isComparePath = pathname === "/comparar";
    const isFilteredHelpPath = pathname === "/ayuda" && request.nextUrl.searchParams.size > 0;
    if (isComparePath || isFilteredHelpPath) {
      response.headers.set("X-Robots-Tag", "noindex, follow");
    } else if (isPlpPath && request.nextUrl.searchParams.size > 0) {
      const keys = [...new Set(request.nextUrl.searchParams.keys())];
      const pageValues = request.nextUrl.searchParams.getAll("page");
      const isCleanPaginated =
        keys.length === 1 &&
        keys[0] === "page" &&
        pageValues.length === 1 &&
        /^[2-9][0-9]*$|^1[0-9]+$/.test(pageValues[0] ?? "");
      if (!isCleanPaginated) {
        response.headers.set("X-Robots-Tag", "noindex, follow");
      }
    }
  }
  if (
    requiresNoReferrer(pathname, request.nextUrl.searchParams) ||
    (pathname === "/_not-found" && request.headers.get("x-mnt-no-referrer") === "1") ||
    hasGuestOrderTrackingSession
  ) {
    response.headers.set("Referrer-Policy", "no-referrer");
    if (hasProtectedPathPrefix(pathname, "/api/channels/mercado-libre/oauth/callback")) {
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
