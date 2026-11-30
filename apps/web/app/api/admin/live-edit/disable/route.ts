import { NextResponse } from "next/server";

import {
  expireLiveEditCookies,
  liveEditNoStoreHeaders,
  sanitizeStorefrontReturnTo,
} from "@/lib/security/live-edit";
import { hasCanonicalSameOrigin } from "@/lib/security/origin";

function methodNotAllowed(): Response {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...liveEditNoStoreHeaders, Allow: "POST" } },
  );
}

export async function GET() {
  return methodNotAllowed();
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...liveEditNoStoreHeaders, Allow: "POST" } });
}

export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function POST(request: Request): Promise<Response> {
  if (!hasCanonicalSameOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid origin." },
      { status: 403, headers: liveEditNoStoreHeaders },
    );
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
    headers: { ...liveEditNoStoreHeaders, Location: returnTo },
  });
  expireLiveEditCookies(response);
  return response;
}
