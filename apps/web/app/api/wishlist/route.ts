import {
  CatalogEngagementError,
  OperationRateLimitError,
  consumeOperationRateLimit,
} from "@mundonettech/db";
import { cookies } from "next/headers";
import { z } from "zod";

import { getDatabase } from "@/lib/db";
import { catalogEngagementService, getOptionalAuthenticatedCustomer } from "@/lib/engagement";
import {
  parseJsonContentType,
  privateApiResponseHeaders,
  readBoundedTextBody,
} from "@/lib/http-body";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { customerActivityCookie } from "@/lib/security/session-policy";

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_POST_PER_WINDOW = 60;

const wishlistRateState = globalThis as typeof globalThis & {
  __wishlistGetWindow?: {
    readonly startedAt: number;
    globalCount: number;
    readonly perClient: Map<string, number>;
  };
};

function acceptGetRate(clientKey: string): boolean {
  const now = Date.now();
  if (
    !wishlistRateState.__wishlistGetWindow ||
    now - wishlistRateState.__wishlistGetWindow.startedAt >= 60_000
  ) {
    wishlistRateState.__wishlistGetWindow = {
      startedAt: now,
      globalCount: 1,
      perClient: new Map([[clientKey, 1]]),
    };
    return true;
  }
  const window = wishlistRateState.__wishlistGetWindow;
  if (window.globalCount >= 6_000) return false;
  const current = window.perClient.get(clientKey) ?? 0;
  if (current >= 120) return false;
  if (!window.perClient.has(clientKey) && window.perClient.size >= 5_000) return false;
  window.globalCount += 1;
  window.perClient.set(clientKey, current + 1);
  return true;
}

function hasValidOrigin(request: Request): boolean {
  return hasCanonicalSameOrigin(request);
}

const togglePayloadSchema = z
  .object({
    variantId: z.string().uuid(),
    mode: z.enum(["toggle", "add", "remove"]).default("toggle"),
  })
  .strict();

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...privateApiResponseHeaders, Allow: "GET, POST" } },
  );
}

export async function HEAD() {
  return new Response(null, {
    status: 405,
    headers: { ...privateApiResponseHeaders, Allow: "GET, POST" },
  });
}

export async function GET() {
  let security: Awaited<ReturnType<typeof getRequestSecurityContext>>;
  try {
    security = await getRequestSecurityContext();
  } catch {
    return Response.json(
      { error: "Servicio temporalmente no disponible." },
      { status: 503, headers: privateApiResponseHeaders },
    );
  }

  const clientKey = Buffer.from(security.ipHash).toString("hex");
  if (!acceptGetRate(clientKey)) {
    return Response.json(
      { error: "Demasiadas consultas. Espera un momento." },
      {
        status: 429,
        headers: { ...privateApiResponseHeaders, "Retry-After": "60" },
      },
    );
  }

  const store = await cookies();
  if (!store.get(customerActivityCookie)?.value) {
    return Response.json(
      { authenticated: false, variantIds: [] },
      { status: 200, headers: privateApiResponseHeaders },
    );
  }

  try {
    const customer = await getOptionalAuthenticatedCustomer();
    if (!customer) {
      return Response.json(
        { authenticated: false, variantIds: [] },
        { status: 200, headers: privateApiResponseHeaders },
      );
    }
    const variantIds = await catalogEngagementService().listWishlistVariantIds(customer.id);
    return Response.json(
      { authenticated: true, variantIds },
      { status: 200, headers: privateApiResponseHeaders },
    );
  } catch (error) {
    if (error instanceof CatalogEngagementError && error.code === "FORBIDDEN") {
      return Response.json(
        { authenticated: false, variantIds: [] },
        { status: 200, headers: privateApiResponseHeaders },
      );
    }
    return Response.json(
      { error: "No pudimos consultar tus favoritos en este momento." },
      { status: 503, headers: privateApiResponseHeaders },
    );
  }
}

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return Response.json(
      { ok: false, error: "Origen de solicitud no permitido." },
      { status: 403, headers: privateApiResponseHeaders },
    );
  }

  if (!parseJsonContentType(request)) {
    return Response.json(
      { ok: false, error: "Tipo de contenido no admitido." },
      { status: 415, headers: privateApiResponseHeaders },
    );
  }

  const bodyResult = await readBoundedTextBody(request, 4096);
  if (!bodyResult.ok) {
    return Response.json(
      {
        ok: false,
        error:
          bodyResult.status === 413
            ? "La solicitud supera el tamaño permitido."
            : "Formato de solicitud inválido.",
      },
      { status: bodyResult.status, headers: privateApiResponseHeaders },
    );
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(bodyResult.text);
  } catch {
    return Response.json(
      { ok: false, error: "Formato JSON inválido." },
      { status: 400, headers: privateApiResponseHeaders },
    );
  }

  const parsed = togglePayloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "La variante seleccionada no es válida." },
      { status: 400, headers: privateApiResponseHeaders },
    );
  }

  let security: Awaited<ReturnType<typeof getRequestSecurityContext>>;
  try {
    security = await getRequestSecurityContext();
  } catch {
    return Response.json(
      { ok: false, error: "No pudimos procesar tu solicitud en este momento." },
      { status: 503, headers: privateApiResponseHeaders },
    );
  }

  try {
    await consumeOperationRateLimit(getDatabase(), {
      operation: "wishlist.toggle",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: RATE_LIMIT_MAX_POST_PER_WINDOW,
      windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    });
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return Response.json(
        { ok: false, error: "Demasiados intentos. Espera un momento e inténtalo de nuevo." },
        {
          status: 429,
          headers: {
            ...privateApiResponseHeaders,
            "Retry-After": String(error.retryAfterSeconds),
          },
        },
      );
    }
    return Response.json(
      { ok: false, error: "No pudimos procesar tu solicitud en este momento." },
      { status: 500, headers: privateApiResponseHeaders },
    );
  }

  const customer = await getOptionalAuthenticatedCustomer();
  if (!customer) {
    return Response.json(
      {
        ok: false,
        requiresAuth: true,
        error: "Inicia sesión para guardar productos en tus favoritos.",
      },
      { status: 401, headers: privateApiResponseHeaders },
    );
  }

  try {
    const result = await catalogEngagementService().toggleWishlistItem(
      customer.id,
      parsed.data.variantId,
      parsed.data.mode,
    );
    return Response.json(
      {
        ok: true,
        saved: result.saved,
        variantId: result.variantId,
        totalCount: result.totalCount,
      },
      { status: 200, headers: privateApiResponseHeaders },
    );
  } catch (error) {
    if (error instanceof CatalogEngagementError) {
      const status =
        error.code === "NOT_FOUND"
          ? 404
          : error.code === "FORBIDDEN"
            ? 403
            : error.code === "CONFLICT"
              ? 409
              : 400;
      const message =
        error.code === "NOT_FOUND"
          ? "Este producto ya no está disponible en el catálogo."
          : error.code === "CONFLICT"
            ? "Alcanzaste el máximo de favoritos guardados."
            : error.code === "FORBIDDEN"
              ? "Tu cuenta no está habilitada para guardar favoritos."
              : "La variante seleccionada no es válida.";
      return Response.json(
        { ok: false, error: message },
        { status, headers: privateApiResponseHeaders },
      );
    }
    return Response.json(
      { ok: false, error: "No pudimos actualizar tus favoritos. Inténtalo de nuevo." },
      { status: 500, headers: privateApiResponseHeaders },
    );
  }
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
