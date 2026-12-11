import "server-only";

import { parseHmacSecret } from "@mundonettech/core";
import { IntegrationEnvironment } from "@mundonettech/db";
import {
  SecurityAlertDispatcher,
  validateSecurityAlertChannelUrl,
} from "@mundonettech/integrations";

import { getIntegrationEnvironment } from "@/lib/integrations";

export function getSecurityAlertChannel(): { url: string; secret: Uint8Array } | null {
  const url = process.env.SECURITY_ALERT_WEBHOOK_URL?.trim();
  const secret = process.env.SECURITY_ALERT_WEBHOOK_SECRET?.trim();
  if (!url && !secret) return null;
  if (!url || !secret) {
    throw new Error("SECURITY_ALERT_WEBHOOK_URL and SECURITY_ALERT_WEBHOOK_SECRET are paired.");
  }
  const validatedUrl = validateSecurityAlertChannelUrl(url, {
    allowLoopback: getIntegrationEnvironment() === IntegrationEnvironment.LOCAL,
  });
  return { url: validatedUrl, secret: parseHmacSecret(secret) };
}

export function securityAlertDispatcher(): SecurityAlertDispatcher | null {
  const channel = getSecurityAlertChannel();
  if (!channel) return null;
  return new SecurityAlertDispatcher({
    ...channel,
    allowLoopback: getIntegrationEnvironment() === IntegrationEnvironment.LOCAL,
  });
}
