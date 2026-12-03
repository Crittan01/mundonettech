import "server-only";

import {
  hasAdminPermission,
  isAdminRole,
  verifyTimeoutToken,
  type AdminPermission,
  type AdminRoleValue,
} from "@mundonettech/core";
import type { AdminUser } from "@mundonettech/db";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { getSessionHmacSecret } from "@/lib/env";
import {
  adminActivityCookie,
  adminIdleSeconds,
  adminAbsoluteSeconds,
  recentMfaSeconds,
} from "@/lib/security/session-policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export class AdminAuthorizationError extends Error {
  constructor(
    readonly code: "NO_SESSION" | "NO_PROFILE" | "AAL1" | "TIMEOUT" | "FORBIDDEN" | "MFA_STALE",
  ) {
    super(code);
    this.name = "AdminAuthorizationError";
  }
}

export interface AdminSession {
  supabase: SupabaseClient;
  user: User;
  profile: Omit<AdminUser, "role"> & { role: AdminRoleValue };
  lastMfaAt: Date | null;
}

function latestMfaTimestamp(
  methods: { method: string; timestamp: number }[] | string[],
): number | null {
  const timestamps = methods
    .filter((entry): entry is { method: string; timestamp: number } => typeof entry !== "string")
    .filter(
      (entry) =>
        ["totp", "mfa/totp"].includes(entry.method) &&
        Number.isSafeInteger(entry.timestamp) &&
        entry.timestamp > 0,
    )
    .map((entry) => entry.timestamp);
  return timestamps.length > 0 ? Math.max(...timestamps) : null;
}

export async function getAdminSession(
  options: {
    permission?: AdminPermission;
    requireAal2?: boolean;
    requireRecentMfa?: boolean;
  } = {},
): Promise<AdminSession> {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new AdminAuthorizationError("NO_SESSION");
  const profile = await getDatabase().adminUser.findFirst({
    where: { authUserId: userData.user.id, status: "ACTIVE", deletedAt: null },
  });
  if (!profile || !isAdminRole(profile.role)) throw new AdminAuthorizationError("NO_PROFILE");
  if (options.permission && !hasAdminPermission(profile.role, options.permission)) {
    throw new AdminAuthorizationError("FORBIDDEN");
  }

  const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || !aal) throw new AdminAuthorizationError("NO_SESSION");
  const timestamp = latestMfaTimestamp(aal.currentAuthenticationMethods);
  const lastMfaAt = timestamp !== null ? new Date(timestamp * 1000) : null;
  const requiresAal2 = options.requireAal2 !== false || options.requireRecentMfa === true;
  if (requiresAal2 && aal.currentLevel !== "aal2") {
    throw new AdminAuthorizationError("AAL1");
  }
  if (requiresAal2) {
    const store = await cookies();
    const token = store.get(adminActivityCookie)?.value;
    try {
      if (!token) throw new Error("missing");
      verifyTimeoutToken({
        token,
        expectedKind: "admin",
        expectedSubject: userData.user.id,
        secret: getSessionHmacSecret(),
        idleSeconds: adminIdleSeconds,
        maximumAbsoluteSeconds: adminAbsoluteSeconds,
      });
    } catch {
      throw new AdminAuthorizationError("TIMEOUT");
    }
  }
  if (options.requireRecentMfa) {
    const now = (await getDatabaseClock(getDatabase())).getTime();
    if (
      !lastMfaAt ||
      now - lastMfaAt.getTime() > recentMfaSeconds * 1000 ||
      lastMfaAt.getTime() > now + 30_000
    ) {
      throw new AdminAuthorizationError("MFA_STALE");
    }
  }
  return { supabase, user: userData.user, profile: profile as AdminSession["profile"], lastMfaAt };
}

const loadPageAdminSession = cache(async (): Promise<AdminSession> => getAdminSession());

export async function requireAdminPage(
  permission: AdminPermission = "dashboard:read",
): Promise<AdminSession> {
  try {
    const session = await loadPageAdminSession();
    if (!hasAdminPermission(session.profile.role, permission)) {
      throw new AdminAuthorizationError("FORBIDDEN");
    }
    return session;
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      if (error.code === "AAL1") redirect("/admin/login/mfa");
      redirect(`/admin/login?reason=${error.code === "TIMEOUT" ? "timeout" : "security"}`);
    }
    throw error;
  }
}
