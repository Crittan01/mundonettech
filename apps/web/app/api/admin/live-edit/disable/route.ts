import { NextResponse } from "next/server";

import {
  expireLiveEditCookies,
  liveEditNoStoreHeaders,
  readBoundedLiveEditReturnTo,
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
  const parsedBody = await readBoundedLiveEditReturnTo(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.status === 413 ? "Payload too large." : "Invalid request body." },
      { status: parsedBody.status, headers: liveEditNoStoreHeaders },
    );
  }
  const returnTo = parsedBody.returnTo;
  const response = new NextResponse(null, {
    status: 303,
    headers: { ...liveEditNoStoreHeaders, Location: returnTo },
  });
  expireLiveEditCookies(response);
  return response;
}
