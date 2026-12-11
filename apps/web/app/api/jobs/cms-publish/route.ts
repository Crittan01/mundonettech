import { randomUUID } from "node:crypto";

import { CmsService } from "@mundonettech/cms";
import { hasAdminPermission, verifyCronBearer } from "@mundonettech/core";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import {
  recordSchedulerAuthFailure,
  recordSchedulerServerError,
} from "@/lib/security/scheduler-events";

const noStoreHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

function methodNotAllowed(): Response {
  return Response.json(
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

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization");
  const auth = verifyCronBearer(authorization, process.env.CMS_CRON_SECRET);
  if (auth === "UNCONFIGURED") {
    console.error("CMS scheduler secret is not configured.");
    if (!authorization) {
      await recordSchedulerAuthFailure(getDatabase(), "cms-publish");
      return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStoreHeaders });
    }
    return Response.json(
      { error: "CMS scheduler is not configured." },
      { status: 503, headers: noStoreHeaders },
    );
  }
  if (auth === "UNAUTHORIZED") {
    await recordSchedulerAuthFailure(getDatabase(), "cms-publish");
    return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStoreHeaders });
  }
  const actorId = process.env.CMS_JOB_ACTOR_ID?.trim() ?? "";
  if (!z.uuid().safeParse(actorId).success) {
    return Response.json(
      { error: "CMS scheduler is not configured." },
      { status: 503, headers: noStoreHeaders },
    );
  }

  try {
    const db = getDatabase();
    const actor = await db.adminUser.findFirst({
      where: { id: actorId, status: "ACTIVE", deletedAt: null },
      select: { id: true, role: true },
    });
    if (!actor || !hasAdminPermission(actor.role, "content:write")) {
      return Response.json(
        { error: "Scheduler actor is not authorized." },
        { status: 403, headers: noStoreHeaders },
      );
    }

    const security = await getRequestSecurityContext();
    const result = await new CmsService(db).publishScheduled({
      actorAdminUserId: actor.id,
      requestId: randomUUID(),
      ipHash: security.ipHash,
      userAgentHash: security.userAgentHash,
    });

    if (result.versions > 0 || result.pages > 0) {
      revalidateTag("cms", { expire: 0 });
      revalidateTag("storefront:cms", { expire: 0 });
      revalidateTag("storefront:home", { expire: 0 });
      revalidateTag("seo", { expire: 0 });
      revalidateTag("sitemap", { expire: 0 });
      for (const slug of result.affectedSlugs) {
        revalidateTag(`cms:page:${slug}`, { expire: 0 });
      }
      revalidatePath("/admin/paginas");
    }

    return Response.json(
      {
        versions: result.versions,
        pages: result.pages,
        pagesDeferred: result.pagesDeferred,
      },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    console.error(
      "CMS scheduler execution failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    await recordSchedulerServerError(getDatabase(), "cms-publish");
    return Response.json(
      { error: "CMS scheduler execution failed." },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
