import { hasAdminPermission } from "@mundonettech/core";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getDatabase } from "@/lib/db";
import { getAdminSession } from "@/lib/security/admin-auth";
import { expireLiveEditCookies, liveEditNoStoreHeaders } from "@/lib/security/live-edit";
import { liveEditCookie, liveEditHintCookie } from "@/lib/security/session-policy";

function methodNotAllowed(): Response {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...liveEditNoStoreHeaders, Allow: "GET" } },
  );
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...liveEditNoStoreHeaders, Allow: "GET" } });
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;

export async function GET(): Promise<Response> {
  const cookieStore = await cookies();
  const hasLiveCookie = cookieStore.has(liveEditCookie);
  const hasHintCookie = cookieStore.has(liveEditHintCookie);
  if (!hasLiveCookie) {
    const response = NextResponse.json(
      { active: false },
      { status: 401, headers: liveEditNoStoreHeaders },
    );
    if (hasHintCookie) expireLiveEditCookies(response);
    return response;
  }
  let session: Awaited<ReturnType<typeof getAdminSession>>;
  try {
    session = await getAdminSession({ permission: "content:write" });
  } catch {
    const response = NextResponse.json(
      { active: false },
      { status: 401, headers: liveEditNoStoreHeaders },
    );
    expireLiveEditCookies(response);
    return response;
  }

  const pages = await getDatabase().cmsPage.findMany({
    where: { deletedAt: null },
    select: { id: true, slug: true, title: true },
    orderBy: [{ updatedAt: "desc" }],
    take: 60,
  });

  const canWriteSettings = hasAdminPermission(session.profile.role, "settings:write");

  return NextResponse.json(
    { active: true, canWriteSettings, pages },
    { status: 200, headers: liveEditNoStoreHeaders },
  );
}
