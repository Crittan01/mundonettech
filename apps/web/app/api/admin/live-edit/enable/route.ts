import { NextResponse } from "next/server";

import { getAdminSession } from "@/lib/security/admin-auth";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";
import {
  adminIdleSeconds,
  liveEditCookie,
  liveEditHintCookie,
  sessionCookieOptions,
} from "@/lib/security/session-policy";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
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

function sanitizeStorefrontReturnTo(raw: FormDataEntryValue | null): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return "/";
  }
  const pathname = trimmed.split(/[?#]/)[0] ?? "/";
  if (
    blockedReturnPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  ) {
    return "/";
  }
  return trimmed.slice(0, 300);
}

function methodNotAllowed(): Response {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...noStoreHeaders, Allow: "POST" } },
  );
}

export async function GET() {
  return methodNotAllowed();
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...noStoreHeaders, Allow: "POST" } });
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function POST(request: Request): Promise<Response> {
  if (!hasCanonicalSameOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid origin." },
      { status: 403, headers: noStoreHeaders },
    );
  }
  try {
    await getAdminSession({ permission: "content:write" });
  } catch {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: noStoreHeaders });
  }
  let returnTo = "/";
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const formData = await request.formData();
      returnTo = sanitizeStorefrontReturnTo(formData.get("returnTo"));
    }
  } catch {
    returnTo = "/";
  }
  const response = new NextResponse(null, {
    status: 303,
    headers: { ...noStoreHeaders, Location: returnTo },
  });
  response.cookies.set(liveEditCookie, "1", {
    ...sessionCookieOptions,
    maxAge: adminIdleSeconds,
  });
  response.cookies.set(liveEditHintCookie, "1", {
    httpOnly: false,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: adminIdleSeconds,
  });
  return response;
}
