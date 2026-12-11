import { createHmac } from "node:crypto";

import {
  createDatabaseClient,
  createSecurityAlertProbe,
  SecurityAlertService,
} from "../../packages/db/dist/index.js";
import { SecurityAlertDispatcher } from "../../packages/integrations/dist/index.js";

export async function recoverSecurityAlertsAfterProbe(environment) {
  const db = createDatabaseClient({
    databaseUrl: environment.DATABASE_URL,
    maxConnections: 1,
  });
  try {
    const ipHash = createHmac("sha256", Buffer.from(environment.SECURITY_EVENT_PEPPER, "base64"))
      .update(`security-alert-recovery:${environment.RELEASE_ENVIRONMENT}`, "utf8")
      .digest();
    const result = await new SecurityAlertService(db).recoverFailed(
      environment.RELEASE_ENVIRONMENT,
      { ipHash },
    );
    return {
      name: "release.alertRecovery",
      passed: result.remaining === 0,
      recovered: result.recovered,
      remaining: result.remaining,
    };
  } catch {
    return { name: "release.alertRecovery", passed: false, recovered: 0, remaining: -1 };
  } finally {
    await db.$disconnect();
  }
}

export async function verifyReleaseAlertChannel(environment, fetchImplementation = fetch) {
  try {
    const dispatcher = new SecurityAlertDispatcher({
      url: environment.SECURITY_ALERT_WEBHOOK_URL,
      secret: Buffer.from(environment.SECURITY_ALERT_WEBHOOK_SECRET, "base64"),
      fetchImpl: fetchImplementation,
    });
    await dispatcher.send(createSecurityAlertProbe(environment.RELEASE_ENVIRONMENT));
    return [{ name: "release.alertChannelDelivery", passed: true }];
  } catch {
    return [{ name: "release.alertChannelDelivery", passed: false }];
  }
}
