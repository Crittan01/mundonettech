import {
  CatalogEngagementError,
  OperationRateLimitError,
  consumeOperationRateLimit,
} from "@mundonettech/db";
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

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_PER_WINDOW = 10;

function hasValidOrigin(request: Request): boolean {
  return hasCanonicalSameOrigin(request);
}

const payloadSchema = z
  .object({
    variantId: z.string().uuid(),
    email: z.string().trim().email().max(320),
    consentAccepted: z.literal(true),
    website: z.string().max(120).optional(),
  })
  .strict();

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...privateApiResponseHeaders, Allow: "POST" } },
  );
}

export async function HEAD() {
  return new Response(null, {
    status: 405,
    headers: { ...privateApiResponseHeaders, Allow: "POST" },
  });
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

  const parsed = payloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Ingresa un correo electrónico válido y acepta la autorización Ley 1581.",
      },
      { status: 400, headers: privateApiResponseHeaders },
    );
  }

  // Silent honeypot rejection to avoid signaling bots
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return Response.json(
      { ok: true, status: "SUBSCRIBED" },
      { status: 200, headers: privateApiResponseHeaders },
    );
  }

  let security: Awaited<ReturnType<typeof getRequestSecurityContext>>;
  try {
    security = await getRequestSecurityContext();
  } catch {
    return Response.json(
      { ok: false, error: "No pudimos registrar tu aviso en este momento." },
      { status: 503, headers: privateApiResponseHeaders },
    );
  }

  try {
    await consumeOperationRateLimit(getDatabase(), {
      operation: "catalog.back-in-stock",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: RATE_LIMIT_MAX_PER_WINDOW,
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
      { ok: false, error: "No pudimos registrar tu aviso en este momento." },
      { status: 500, headers: privateApiResponseHeaders },
    );
  }

  try {
    const customer = await getOptionalAuthenticatedCustomer();
    await catalogEngagementService().subscribeBackInStock({
      variantId: parsed.data.variantId,
      email: parsed.data.email,
      consentAccepted: parsed.data.consentAccepted,
      customerId: customer?.id ?? null,
      ipHash: security.ipHash,
      userAgentHash: security.userAgentHash,
    });

    // Uniform non-enumerating public response (SUBSCRIBED / ALREADY_SUBSCRIBED).
    return Response.json(
      { ok: true, status: "SUBSCRIBED" },
      { status: 200, headers: privateApiResponseHeaders },
    );
  } catch (error) {
    if (error instanceof CatalogEngagementError) {
      if (error.code === "CONFLICT") {
        return Response.json(
          {
            ok: false,
            error: "Esta variante ya tiene unidades disponibles. Recarga para añadirla al carrito.",
          },
          { status: 409, headers: privateApiResponseHeaders },
        );
      }
      if (error.code === "NOT_FOUND") {
        return Response.json(
          { ok: false, error: "Esta variante ya no está disponible en el catálogo." },
          { status: 404, headers: privateApiResponseHeaders },
        );
      }
      return Response.json(
        {
          ok: false,
          error: "Revisa tu correo electrónico y confirma la autorización Ley 1581.",
        },
        { status: 400, headers: privateApiResponseHeaders },
      );
    }
    return Response.json(
      { ok: false, error: "No pudimos registrar tu aviso. Inténtalo de nuevo." },
      { status: 500, headers: privateApiResponseHeaders },
    );
  }
}

export const GET = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
