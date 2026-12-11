import { createHash } from "node:crypto";

import { IntegrationEnvironment, type PrismaClient } from "./generated/client.js";

const securityAlertWindowSeconds = 300;
const securityAlertCatchupSeconds = 24 * 3_600;

export const securityAlertRules = [
  "WEBHOOK_SIGNATURE_SPIKE",
  "AUTH_FAILURE_SPIKE",
  "RATE_LIMIT_SPIKE",
  "APPLICATION_ERROR_SPIKE",
  "PAYMENT_ANOMALY_OPEN",
  "CHANNEL_PROBE",
] as const;

export type SecurityAlertRule = (typeof securityAlertRules)[number];
export type SecurityAlertSeverity = "WARNING" | "CRITICAL";

export interface SecurityAlertMessage {
  readonly alertId: string;
  readonly rule: SecurityAlertRule;
  readonly environment: IntegrationEnvironment;
  readonly severity: SecurityAlertSeverity;
  readonly count: number;
  readonly windowStartedAt: string;
  readonly windowSeconds: number;
}

interface SecurityAlertEvaluation {
  readonly windowStartedAt: string;
  readonly queued: number;
  readonly replayed: number;
  readonly counts: Readonly<Record<SecurityAlertRule, number>>;
}

type AlertCounts = Record<SecurityAlertRule, number>;

interface GroupedCountRow {
  windowStartedAt: Date;
  webhookSignatures: number;
  authFailures: number;
  rateLimits: number;
  applicationErrors: number;
}

interface PaymentCountRow {
  open: number;
  critical: number;
}

interface FailedAlertRow {
  id: string;
  payload: unknown;
  failedAt: Date;
}

function emptyCounts(): AlertCounts {
  return {
    WEBHOOK_SIGNATURE_SPIKE: 0,
    AUTH_FAILURE_SPIKE: 0,
    RATE_LIMIT_SPIKE: 0,
    APPLICATION_ERROR_SPIKE: 0,
    PAYMENT_ANOMALY_OPEN: 0,
    CHANNEL_PROBE: 0,
  };
}

function alertIdentity(
  environment: IntegrationEnvironment,
  rule: SecurityAlertRule,
  windowStartedAt: string,
): string {
  return createHash("sha256")
    .update(`security-alert:v1:${environment}:${rule}:${windowStartedAt}`, "utf8")
    .digest("hex");
}

export function securityAlertDedupKey(alertId: string): string {
  if (!/^[a-f0-9]{64}$/.test(alertId)) throw new TypeError("alertId must be a SHA-256 digest.");
  return `security-alert:v1:${alertId}`;
}

export function parseSecurityAlertMessage(value: unknown): SecurityAlertMessage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Security alert payload must be an object.");
  }
  const input = value as Record<string, unknown>;
  const expectedKeys = [
    "alertId",
    "count",
    "environment",
    "rule",
    "severity",
    "windowSeconds",
    "windowStartedAt",
  ];
  if (JSON.stringify(Object.keys(input).sort()) !== JSON.stringify(expectedKeys)) {
    throw new TypeError("Security alert payload fields are invalid.");
  }
  const environment = input.environment;
  const rule = input.rule;
  const severity = input.severity;
  const windowStartedAt = input.windowStartedAt;
  if (
    typeof input.alertId !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.alertId) ||
    typeof rule !== "string" ||
    !securityAlertRules.includes(rule as SecurityAlertRule) ||
    !Object.values(IntegrationEnvironment).includes(environment as IntegrationEnvironment) ||
    (severity !== "WARNING" && severity !== "CRITICAL") ||
    typeof input.count !== "number" ||
    !Number.isSafeInteger(input.count) ||
    input.count < 1 ||
    input.count > 2_147_483_647 ||
    input.windowSeconds !== securityAlertWindowSeconds ||
    typeof windowStartedAt !== "string" ||
    Number.isNaN(Date.parse(windowStartedAt)) ||
    new Date(windowStartedAt).toISOString() !== windowStartedAt
  ) {
    throw new TypeError("Security alert payload values are invalid.");
  }
  const typedEnvironment = environment as IntegrationEnvironment;
  const typedRule = rule as SecurityAlertRule;
  if (input.alertId !== alertIdentity(typedEnvironment, typedRule, windowStartedAt)) {
    throw new TypeError("Security alert identity does not match its sealed fields.");
  }
  return {
    alertId: input.alertId,
    rule: typedRule,
    environment: typedEnvironment,
    severity,
    count: input.count,
    windowStartedAt,
    windowSeconds: securityAlertWindowSeconds,
  };
}

export function createSecurityAlertProbe(
  environment: IntegrationEnvironment,
  now = new Date(),
): SecurityAlertMessage {
  if (!Object.values(IntegrationEnvironment).includes(environment) || Number.isNaN(now.getTime())) {
    throw new TypeError("Security alert probe input is invalid.");
  }
  const windowStartedAt = new Date(
    Math.floor(now.getTime() / (securityAlertWindowSeconds * 1000)) *
      securityAlertWindowSeconds *
      1000,
  ).toISOString();
  return {
    alertId: alertIdentity(environment, "CHANNEL_PROBE", windowStartedAt),
    rule: "CHANNEL_PROBE",
    environment,
    severity: "WARNING",
    count: 1,
    windowStartedAt,
    windowSeconds: securityAlertWindowSeconds,
  };
}

export class SecurityAlertService {
  constructor(private readonly db: PrismaClient) {}

  private async queue(
    environment: IntegrationEnvironment,
    rule: SecurityAlertRule,
    severity: SecurityAlertSeverity,
    count: number,
    windowStartedAt: string,
  ): Promise<"queued" | "replayed" | "below"> {
    const thresholds: Readonly<Partial<Record<SecurityAlertRule, number>>> = {
      WEBHOOK_SIGNATURE_SPIKE: 5,
      AUTH_FAILURE_SPIKE: 10,
      RATE_LIMIT_SPIKE: 20,
      APPLICATION_ERROR_SPIKE: 3,
      PAYMENT_ANOMALY_OPEN: 1,
    };
    const threshold = thresholds[rule];
    if (!threshold || count < threshold) return "below";
    const alertId = alertIdentity(environment, rule, windowStartedAt);
    const message: SecurityAlertMessage = {
      alertId,
      rule,
      environment,
      severity,
      count,
      windowStartedAt,
      windowSeconds: securityAlertWindowSeconds,
    };
    const inserted = await this.db.$queryRaw<[{ id: string }?]>`
      INSERT INTO "DomainOutbox" (
        "eventType", "aggregateType", "aggregateId", "deduplicationKey", "payload"
      ) VALUES (
        'security.alert.dispatch.v1', 'SecurityAlert', ${alertId},
        ${securityAlertDedupKey(alertId)}, ${JSON.stringify(message)}::jsonb
      )
      ON CONFLICT ("deduplicationKey") DO NOTHING
      RETURNING "id"
    `;
    return inserted.length === 1 ? "queued" : "replayed";
  }

  async evaluate(
    environment: IntegrationEnvironment,
    evaluatedAt?: Date,
  ): Promise<SecurityAlertEvaluation> {
    if (!Object.values(IntegrationEnvironment).includes(environment)) {
      throw new TypeError("Security alert environment is invalid.");
    }
    const clock = evaluatedAt
      ? evaluatedAt
      : (
          await this.db.$queryRaw<[{ now: Date }]>`
            SELECT CURRENT_TIMESTAMP AS "now"
          `
        )[0]?.now;
    if (!clock || Number.isNaN(clock.getTime())) {
      throw new Error("Security alert evaluation requires a valid database clock.");
    }
    const openWindowStartMs =
      Math.floor(clock.getTime() / (securityAlertWindowSeconds * 1000)) *
      securityAlertWindowSeconds *
      1000;
    const closedThrough = new Date(openWindowStartMs);
    const catchupFrom = new Date(
      openWindowStartMs - securityAlertCatchupSeconds * 1000,
    ).toISOString();
    const latestClosedWindow = new Date(
      openWindowStartMs - securityAlertWindowSeconds * 1000,
    ).toISOString();
    const rows = await this.db.$queryRaw<GroupedCountRow[]>`
      WITH events_by_window AS (
        SELECT to_timestamp(
            floor(extract(epoch FROM "occurredAt") / ${securityAlertWindowSeconds})
            * ${securityAlertWindowSeconds}
          ) AS "windowStartedAt",
          "eventType", sum("occurrences")::int AS "occurrences"
        FROM "SecurityEvent"
        WHERE "occurredAt" >= ${catchupFrom}::timestamptz
          AND "occurredAt" < ${closedThrough}::timestamptz
        GROUP BY 1, 2
      )
      SELECT "windowStartedAt",
        coalesce(sum("occurrences") FILTER (WHERE "eventType" IN (
          'WEBHOOK_WOMPI_SIGNATURE_REJECTED', 'WEBHOOK_RESEND_SIGNATURE_REJECTED',
          'WEBHOOK_MERCADO_LIBRE_SIGNATURE_REJECTED'
        )), 0)::int AS "webhookSignatures",
        coalesce(sum("occurrences") FILTER (WHERE "eventType" IN (
          'ADMIN_LOGIN_FAILED', 'ADMIN_RECOVERY_CODE_FAILED', 'ADMIN_MFA_FAILED',
          'ADMIN_STEP_UP_FAILED', 'CUSTOMER_OTP_FAILED', 'CHECKOUT_CONFIRM_CAPTCHA_FAILED',
          'SCHEDULER_AUTH_FAILED'
        )), 0)::int AS "authFailures",
        coalesce(sum("occurrences") FILTER (
          WHERE right("eventType", 13) = '_RATE_LIMITED'
        ), 0)::int AS "rateLimits",
        coalesce(sum("occurrences") FILTER (
          WHERE "eventType" = 'APPLICATION_ERROR'
        ), 0)::int AS "applicationErrors"
      FROM events_by_window
      GROUP BY "windowStartedAt"
      ORDER BY "windowStartedAt"
    `;
    let queued = 0;
    let replayed = 0;
    let latestCounts = emptyCounts();
    for (const row of rows) {
      const windowStartedAt = row.windowStartedAt.toISOString();
      const counts: AlertCounts = {
        ...emptyCounts(),
        WEBHOOK_SIGNATURE_SPIKE: row.webhookSignatures,
        AUTH_FAILURE_SPIKE: row.authFailures,
        RATE_LIMIT_SPIKE: row.rateLimits,
        APPLICATION_ERROR_SPIKE: row.applicationErrors,
      };
      if (windowStartedAt === latestClosedWindow) latestCounts = counts;
      for (const [rule, severity] of [
        ["WEBHOOK_SIGNATURE_SPIKE", "CRITICAL"],
        ["AUTH_FAILURE_SPIKE", "CRITICAL"],
        ["RATE_LIMIT_SPIKE", "WARNING"],
        ["APPLICATION_ERROR_SPIKE", "CRITICAL"],
      ] as const) {
        const result = await this.queue(environment, rule, severity, counts[rule], windowStartedAt);
        if (result === "queued") queued += 1;
        else if (result === "replayed") replayed += 1;
      }
    }
    const paymentRows = await this.db.$queryRaw<[PaymentCountRow]>`
      SELECT count(*)::int AS "open",
        count(*) FILTER (WHERE "severity" = 'CRITICAL')::int AS "critical"
      FROM "Notification"
      WHERE "resolvedAt" IS NULL
        AND "category" IN ('payments.review', 'payments.partial-review')
    `;
    const payment = paymentRows[0];
    if (!payment) throw new Error("Security alert payment evaluation returned no row.");
    latestCounts.PAYMENT_ANOMALY_OPEN = payment.open;
    const paymentResult = await this.queue(
      environment,
      "PAYMENT_ANOMALY_OPEN",
      payment.critical > 0 ? "CRITICAL" : "WARNING",
      payment.open,
      new Date(openWindowStartMs).toISOString(),
    );
    if (paymentResult === "queued") queued += 1;
    else if (paymentResult === "replayed") replayed += 1;
    return { windowStartedAt: latestClosedWindow, queued, replayed, counts: latestCounts };
  }

  private failedRecoveryBatch(environment: IntegrationEnvironment): Promise<FailedAlertRow[]> {
    return this.db.$queryRaw<FailedAlertRow[]>`
      SELECT DISTINCT ON (failed_alert."payload"->>'alertId')
        failed_alert."id", failed_alert."payload", failed_alert."failedAt"
      FROM "DomainOutbox" AS failed_alert
      WHERE failed_alert."eventType" = 'security.alert.dispatch.v1'
        AND failed_alert."processedAt" IS NULL AND failed_alert."failedAt" IS NOT NULL
        AND failed_alert."payload"->>'environment' = ${environment}
        AND NOT EXISTS (
          SELECT 1 FROM "DomainOutbox" AS delivered
          WHERE delivered."eventType" = 'security.alert.dispatch.v1'
            AND delivered."processedAt" IS NOT NULL
            AND delivered."payload"->>'alertId' = failed_alert."payload"->>'alertId'
        )
        AND NOT EXISTS (
          SELECT 1 FROM "DomainOutbox" AS live_recovery
          WHERE live_recovery."eventType" = 'security.alert.dispatch.v1'
            AND live_recovery."processedAt" IS NULL AND live_recovery."failedAt" IS NULL
            AND live_recovery."payload"->>'alertId' = failed_alert."payload"->>'alertId'
        )
      ORDER BY failed_alert."payload"->>'alertId', failed_alert."failedAt" DESC,
        failed_alert."id" DESC
      LIMIT 100
    `;
  }

  async recoverFailed(
    environment: IntegrationEnvironment,
    audit: { readonly ipHash: Uint8Array },
  ): Promise<{ readonly recovered: number; readonly remaining: number }> {
    if (
      !Object.values(IntegrationEnvironment).includes(environment) ||
      audit.ipHash.length !== 32
    ) {
      throw new TypeError("Security alert recovery context is invalid.");
    }
    let recovered = 0;
    for (let batch = 0; batch < 100; batch += 1) {
      const failed = await this.failedRecoveryBatch(environment);
      if (failed.length === 0) break;
      let recoveredInBatch = 0;
      for (const row of failed) {
        let alert: SecurityAlertMessage;
        try {
          alert = parseSecurityAlertMessage(row.payload);
        } catch {
          continue;
        }
        const recoveryId = createHash("sha256")
          .update(`security-alert-recovery:v1:${row.id}:${row.failedAt.toISOString()}`, "utf8")
          .digest("hex");
        const inserted = await this.db.$transaction(async (tx) => {
          const created = await tx.$queryRaw<[{ id: string }?]>`
            INSERT INTO "DomainOutbox" (
              "eventType", "aggregateType", "aggregateId", "deduplicationKey", "payload"
            ) VALUES (
              'security.alert.dispatch.v1', 'SecurityAlert', ${alert.alertId},
              ${`security-alert:v1:recovery:${recoveryId}`}, ${JSON.stringify(alert)}::jsonb
            )
            ON CONFLICT ("deduplicationKey") DO NOTHING
            RETURNING "id"
          `;
          if (created.length === 0) return false;
          await tx.$executeRaw`
            INSERT INTO "SecurityEvent" ("eventType", "ipHash", "metadata")
            VALUES (
              'SECURITY_ALERT_RECOVERY_QUEUED', ${Uint8Array.from(audit.ipHash)},
              ${JSON.stringify({ alertId: alert.alertId, reason: "CHANNEL_RESTORED" })}::jsonb
            )
            ON CONFLICT ("eventType", "ipHash", "dedupMinute")
            WHERE "adminUserId" IS NULL
            DO UPDATE SET "occurrences" = "SecurityEvent"."occurrences" + 1
          `;
          return true;
        });
        if (inserted) {
          recovered += 1;
          recoveredInBatch += 1;
        }
      }
      if (recoveredInBatch === 0) break;
    }
    const pending = await this.failedRecoveryBatch(environment);
    return { recovered, remaining: pending.length };
  }
}
