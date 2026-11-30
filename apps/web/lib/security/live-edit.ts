import type { NextResponse } from "next/server";

import { readBoundedTextBody } from "../http-body";
import {
  liveEditCookie,
  liveEditHintCookie,
  liveEditHintCookieOptions,
  sessionCookieOptions,
} from "./session-policy";

export const liveEditNoStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const liveEditMaxBodyBytes = 4096;

const blockedReturnPrefixes = [
  "/admin",
  "/api",
  "/_next",
  "/ingresar",
  "/registro",
  "/recuperar",
  "/verificar-correo",
] as const;

function matchesBlockedPrefix(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return blockedReturnPrefixes.some(
    (prefix) =>
      lower === prefix || lower.startsWith(`${prefix}/`) || lower.startsWith(`${prefix}.`),
  );
}

export function sanitizeStorefrontReturnTo(raw: FormDataEntryValue | null): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 300 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return "/";
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://store.local");
  } catch {
    return "/";
  }
  if (parsed.origin !== "https://store.local") {
    return "/";
  }
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return "/";
  }
  if (decodedPathname.startsWith("//") || /[\u0000-\u001f\u007f\\]/.test(decodedPathname)) {
    return "/";
  }
  let decodedNormalized: string;
  try {
    const reparsed = new URL(decodedPathname, "https://store.local");
    if (reparsed.origin !== "https://store.local") return "/";
    decodedNormalized = reparsed.pathname;
  } catch {
    return "/";
  }
  if (
    matchesBlockedPrefix(parsed.pathname) ||
    matchesBlockedPrefix(decodedPathname) ||
    matchesBlockedPrefix(decodedNormalized)
  ) {
    return "/";
  }
  const safeLocation = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  return safeLocation.length <= 300 ? safeLocation : "/";
}

export async function readBoundedLiveEditReturnTo(
  request: Request,
): Promise<
  | { readonly ok: true; readonly returnTo: string }
  | { readonly ok: false; readonly status: 400 | 413 }
> {
  const body = await readBoundedTextBody(request, liveEditMaxBodyBytes);
  if (!body.ok) return body;
  if (!body.text) return { ok: true, returnTo: "/" };
  const rawContentType = request.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (mediaType === "application/x-www-form-urlencoded") {
    const params = new URLSearchParams(body.text);
    return { ok: true, returnTo: sanitizeStorefrontReturnTo(params.get("returnTo")) };
  }
  if (mediaType === "multipart/form-data") {
    try {
      const formData = await new Response(body.text, {
        headers: { "content-type": rawContentType },
      }).formData();
      return { ok: true, returnTo: sanitizeStorefrontReturnTo(formData.get("returnTo")) };
    } catch {
      return { ok: true, returnTo: "/" };
    }
  }
  return { ok: true, returnTo: "/" };
}

export function expireLiveEditCookies(response: NextResponse): void {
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
