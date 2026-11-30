import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getDatabase } from "@/lib/db";
import { getAdminSession } from "@/lib/security/admin-auth";
import { liveEditCookie } from "@/lib/security/session-policy";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...noStoreHeaders, Allow: "GET" } },
  );
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...noStoreHeaders, Allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function GET(): Promise<Response> {
  const cookieStore = await cookies();
  if (!cookieStore.has(liveEditCookie)) {
    return NextResponse.json({ active: false }, { status: 401, headers: noStoreHeaders });
  }
  try {
    await getAdminSession({ permission: "content:write" });
  } catch {
    return NextResponse.json({ active: false }, { status: 401, headers: noStoreHeaders });
  }

  const pages = await getDatabase().cmsPage.findMany({
    where: { deletedAt: null },
    select: { id: true, slug: true, title: true },
    orderBy: [{ updatedAt: "desc" }],
    take: 60,
  });

  return NextResponse.json({ active: true, pages }, { status: 200, headers: noStoreHeaders });
}
