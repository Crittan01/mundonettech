import "server-only";

import { verifyTimeoutToken } from "@mundonettech/core";
import { CatalogEngagementService } from "@mundonettech/db";
import { cookies } from "next/headers";

import { getDatabase } from "@/lib/db";
import { getSessionHmacSecret } from "@/lib/env";
import {
  customerAbsoluteSeconds,
  customerActivityCookie,
  customerIdleSeconds,
} from "@/lib/security/session-policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export function catalogEngagementService(): CatalogEngagementService {
  return new CatalogEngagementService(getDatabase());
}

export interface OptionalAuthenticatedCustomer {
  readonly id: string;
  readonly email: string;
  readonly givenName: string | null;
}

export async function getOptionalAuthenticatedCustomer(): Promise<OptionalAuthenticatedCustomer | null> {
  const store = await cookies();
  const activityToken = store.get(customerActivityCookie)?.value;
  if (!activityToken) return null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  try {
    verifyTimeoutToken({
      token: activityToken,
      expectedKind: "customer",
      expectedSubject: data.user.id,
      secret: getSessionHmacSecret(),
      idleSeconds: customerIdleSeconds,
      maximumAbsoluteSeconds: customerAbsoluteSeconds,
    });
  } catch {
    return null;
  }

  return getDatabase().customer.findFirst({
    where: { authUserId: data.user.id, deletedAt: null, status: "ACTIVE" },
    select: { id: true, email: true, givenName: true },
  });
}
