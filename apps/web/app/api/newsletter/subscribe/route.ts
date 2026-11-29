import {
  NewsletterError,
  OperationRateLimitError,
  consumeOperationRateLimit,
} from "@mundonettech/db";
import { storeConfig } from "@mundonettech/config/store";
import { z } from "zod";

import { optionalCustomerId } from "@/lib/cart";
import { getDatabase } from "@/lib/db";
import { newsletterService } from "@/lib/newsletter";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_PER_WINDOW = 10;

function hasValidOrigin(request: Request): boolean {
  return hasCanonicalSameOrigin(request);
}

const payloadSchema = z
  .object({
    email: z.string().trim().email().max(320),
    givenName: z.string().trim().max(100).optional(),
    source: z.enum(["footer", "home", "promo"]).default("footer"),
    consentAccepted: z.literal(true),
    website: z.string().max(120).optional(),
  })
  .strict();

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...responseHeaders, Allow: "POST" } },
  );
}

function headMethodNotAllowed(): Response {
  return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: "POST" } });
}

async function readBoundedText(
  request: Request,
  maxBytes: number,
): Promise<
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly status: 400 | 413 }
> {
  const rawLength = request.headers.get("content-length");
  if (rawLength !== null) {
    const trimmed = rawLength.trim();
    if (!/^[0-9]+$/.test(trimmed)) return { ok: false, status: 400 };
    const declared = Number(trimmed);
    if (!Number.isSafeInteger(declared) || declared > maxBytes) {
      return { ok: false, status: 413 };
    }
  }
  if (!request.body) return { ok: true, text: "" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, total));
    return { ok: true, text };
  } catch {
    return { ok: false, status: 400 };
  }
}

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return Response.json(
      { ok: false, error: "Origen de solicitud no permitido." },
      { status: 403, headers: responseHeaders },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  const mediaType = contentType.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    return Response.json(
      { ok: false, error: "Tipo de contenido no admitido." },
      { status: 415, headers: responseHeaders },
    );
  }

  const bodyResult = await readBoundedText(request, 4096);
  if (!bodyResult.ok) {
    return Response.json(
      {
        ok: false,
        error:
          bodyResult.status === 413
            ? "La solicitud supera el tamaño permitido."
            : "Formato de solicitud inválido.",
      },
      { status: bodyResult.status, headers: responseHeaders },
    );
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(bodyResult.text);
  } catch {
    return Response.json(
      { ok: false, error: "Formato JSON inválido." },
      { status: 400, headers: responseHeaders },
    );
  }

  const parsed = payloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Ingresa un correo electrónico válido y acepta la autorización Ley 1581.",
      },
      { status: 400, headers: responseHeaders },
    );
  }

  // Silent honeypot rejection to avoid signaling bots
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return Response.json(
      { ok: true, status: "SUBSCRIBED" },
      { status: 200, headers: responseHeaders },
    );
  }

  let security: Awaited<ReturnType<typeof getRequestSecurityContext>>;
  try {
    security = await getRequestSecurityContext();
  } catch {
    return Response.json(
      { ok: false, error: "No pudimos procesar tu suscripción en este momento." },
      { status: 503, headers: responseHeaders },
    );
  }

  try {
    await consumeOperationRateLimit(getDatabase(), {
      operation: "newsletter.subscribe",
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
          headers: { ...responseHeaders, "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    return Response.json(
      { ok: false, error: "No pudimos procesar tu suscripción en este momento." },
      { status: 500, headers: responseHeaders },
    );
  }

  try {
    const customerId = await optionalCustomerId();
    await newsletterService().subscribe({
      email: parsed.data.email,
      ...(parsed.data.givenName ? { givenName: parsed.data.givenName } : {}),
      source: parsed.data.source,
      consentAccepted: parsed.data.consentAccepted,
      fallbackPolicyVersion: storeConfig.storefront.privacyPolicyVersion,
      authenticatedCustomerId: customerId,
      ipHash: security.ipHash,
      userAgentHash: security.userAgentHash,
    });

    // Uniform non-enumerating public response (SUBSCRIBED / ALREADY_SUBSCRIBED / SUPPRESSED).
    return Response.json(
      {
        ok: true,
        status: "SUBSCRIBED",
      },
      { status: 200, headers: responseHeaders },
    );
  } catch (error) {
    if (error instanceof NewsletterError && error.code === "VALIDATION") {
      return Response.json(
        {
          ok: false,
          error: "Revisa tu correo electrónico y confirma la autorización Ley 1581.",
        },
        { status: 400, headers: responseHeaders },
      );
    }
    return Response.json(
      { ok: false, error: "No pudimos registrar tu suscripción. Inténtalo de nuevo." },
      { status: 500, headers: responseHeaders },
    );
  }
}

export const GET = methodNotAllowed;
export const HEAD = headMethodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
