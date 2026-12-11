import "server-only";

import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { IntegrationEnvironment } from "@mundonettech/db";
import { DomainEventWorker } from "@mundonettech/integrations";

import { receiptTokenForSubmission } from "@/lib/checkout";
import { getDatabase } from "@/lib/db";
import {
  emailService,
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  getPublicSiteUrl,
  invoiceService,
  metaCapiService,
  shippingService,
} from "@/lib/integrations";
import { securityAlertDispatcher } from "@/lib/security-alerts";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export function domainEventWorker(): DomainEventWorker {
  const db = getDatabase();
  const environment = getIntegrationEnvironment();
  let alertDispatcher = null;
  try {
    alertDispatcher = securityAlertDispatcher();
  } catch (error) {
    console.error(
      "Security alert channel configuration is invalid.",
      error instanceof Error ? error.name : "UnknownError",
    );
  }
  return new DomainEventWorker(db, {
    workerId: `worker:${randomUUID()}`,
    shipping: shippingService(db),
    email: emailService(db),
    invoice: invoiceService(db),
    metaCapi: metaCapiService(db),
    ...(alertDispatcher ? { securityAlerts: alertDispatcher } : {}),
    vault: getIntegrationCredentialVault().forSystemProvider("resend"),
    publicSiteUrl: getPublicSiteUrl(),
    allowLoopback: environment === IntegrationEnvironment.LOCAL,
    storeName: storeConfig.name,
    receiptTokenForSubmission,
    eraseAuthUser: async (authUserId) => {
      const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(authUserId);
      if (error && error.code !== "user_not_found") throw error;
    },
  });
}
