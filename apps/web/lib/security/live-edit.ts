import type { NextResponse } from "next/server";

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

const blockedReturnPrefixes = [
  "/admin",
  "/api",
  "/_next",
  "/ingresar",
  "/registro",
  "/recuperar",
  "/verificar-correo",
] as const;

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
  const normalizedPathname = parsed.pathname.toLowerCase();
  if (
    blockedReturnPrefixes.some(
      (prefix) =>
        normalizedPathname === prefix ||
        normalizedPathname.startsWith(`${prefix}/`) ||
        normalizedPathname.startsWith(`${prefix}.`),
    )
  ) {
    return "/";
  }
  const safeLocation = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  return safeLocation.length <= 300 ? safeLocation : "/";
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
