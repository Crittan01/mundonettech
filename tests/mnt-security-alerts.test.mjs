import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import {
  createDatabaseClient,
  createSecurityAlertProbe,
  IntegrationEnvironment,
  SecurityAlertService,
  securityAlertDedupKey,
} from "../packages/db/dist/index.js";
import { DomainEventWorker, SecurityAlertDispatcher } from "../packages/integrations/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";
import { provisionRuntimeRole } from "../scripts/lib/runtime-role.mjs";

const channelSecret = randomBytes(32);
let harness;
let administrator;
let prisma;
let service;
let channel;
let channelOrigin;
let evaluationNow;
const deliveries = [];
let rejectNext = false;
let rejectAll = false;

function worker(workerId, maximumAttempts = 3) {
  return new DomainEventWorker(prisma, {
    workerId,
    shipping: {},
    email: {},
    invoice: {},
    vault: { list: async () => ({ items: [] }) },
    publicSiteUrl: "http://127.0.0.1:4010",
    allowLoopback: true,
    storeName: "Security Test",
    receiptTokenForSubmission: () => "unused",
    maximumAttempts,
    securityAlerts: new SecurityAlertDispatcher({
      url: `${channelOrigin}/on-call`,
      secret: channelSecret,
      allowLoopback: true,
    }),
  });
}

async function insertEvents(eventType, count, metadata = {}) {
  await prisma.securityEvent.createMany({
    data: Array.from({ length: count }, () => ({
      eventType,
      ipHash: randomBytes(32),
      userAgentHash: randomBytes(32),
      metadata,
    })),
  });
}

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "mnt-sec-008-alerts-test_mundonettech",
      port: 54428,
    });
    administrator = new pg.Client({ connectionString: harness.databaseUrl });
    await administrator.connect();
    const runtimeUrl = await provisionRuntimeRole(harness.databaseUrl);
    prisma = createDatabaseClient({ databaseUrl: runtimeUrl, maxConnections: 16 });
    service = new SecurityAlertService(prisma);
    const clock = await prisma.$queryRaw`SELECT CURRENT_TIMESTAMP AS "now"`;
    evaluationNow = new Date(Math.floor(clock[0].now.getTime() / 300_000) * 300_000 + 300_000);

    channel = createServer(async (request, response) => {
      try {
        let body = "";
        for await (const chunk of request) {
          body += chunk.toString("utf8");
          if (Buffer.byteLength(body, "utf8") > 65_536) throw new RangeError("Too large");
        }
        const timestamp = request.headers["x-security-alert-timestamp"];
        const supplied = request.headers["x-security-alert-signature"];
        const expected = createHmac("sha256", channelSecret)
          .update(`${timestamp}.${body}`, "utf8")
          .digest("hex");
        const verified = supplied === `sha256=${expected}`;
        const parsed = JSON.parse(body);
        if (!rejectNext && !rejectAll && verified) {
          deliveries.push({ body: parsed, headers: request.headers });
          response.writeHead(204).end();
        } else {
          response.writeHead(verified ? 500 : 401).end();
        }
        rejectNext = false;
      } catch {
        response.writeHead(400).end();
      }
    });
    await new Promise((resolve, reject) => {
      channel.once("error", reject);
      channel.listen(54427, "127.0.0.1", resolve);
    });
    channelOrigin = "http://127.0.0.1:54427";
  },
  { timeout: 240_000 },
);

after(async () => {
  await prisma?.$disconnect();
  await administrator?.end().catch(() => undefined);
  if (channel) await new Promise((resolve) => channel.close(resolve));
  await harness?.stop();
});

describe("MNT-SEC-008 centralized security alerts", () => {
  it("stays below thresholds and deduplicates twelve concurrent evaluators", async () => {
    await insertEvents("WEBHOOK_WOMPI_SIGNATURE_REJECTED", 4, {
      provider: "wompi",
      reason: "INVALID_SIGNATURE",
      email: "buyer@example.test",
      token: "raw-webhook-secret",
    });
    const below = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(below.counts.WEBHOOK_SIGNATURE_SPIKE, 4);
    assert.equal(below.queued, 0);
    assert.equal(await prisma.domainOutbox.count(), 0);

    await insertEvents("WEBHOOK_RESEND_SIGNATURE_REJECTED", 1);
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow),
      ),
    );
    assert.equal(
      results.reduce((sum, result) => sum + result.queued, 0),
      1,
    );
    assert.equal(
      results.reduce((sum, result) => sum + result.replayed, 0),
      11,
    );
    const events = await prisma.domainOutbox.findMany();
    assert.equal(events.length, 1);
    assert.equal(events[0].eventType, "security.alert.dispatch.v1");
    assert.equal(events[0].payload.rule, "WEBHOOK_SIGNATURE_SPIKE");
    assert.equal(events[0].payload.count, 5);
    assert.equal(events[0].deduplicationKey, securityAlertDedupKey(events[0].payload.alertId));
    assert.equal(JSON.stringify(events[0].payload).includes("buyer@example.test"), false);
    assert.equal(JSON.stringify(events[0].payload).includes("raw-webhook-secret"), false);
  });

  it("delivers once to a verified real HTTP channel under worker races and replays", async () => {
    const results = await Promise.all([
      worker("alert-worker-a").runBatch(10),
      worker("alert-worker-b").runBatch(10),
    ]);
    assert.equal(
      results.reduce((sum, result) => sum + result.completed, 0),
      1,
    );
    assert.equal(deliveries.length, 1);
    const delivery = deliveries[0];
    assert.equal(delivery.body.schemaVersion, "security-alert.v1");
    assert.equal(delivery.body.rule, "WEBHOOK_SIGNATURE_SPIKE");
    assert.equal(delivery.body.runbook, "RUNBOOK_SECURITY_INCIDENT");
    assert.equal(delivery.headers["idempotency-key"], delivery.body.alertId);
    assert.equal(
      JSON.stringify(delivery.body).includes(channelSecret.toString("base64url")),
      false,
    );
    assert.equal(JSON.stringify(delivery.body).includes("buyer@example.test"), false);

    const replay = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(replay.counts.WEBHOOK_SIGNATURE_SPIKE, 5);
    assert.equal(replay.queued, 0);
    assert.equal(await prisma.domainOutbox.count(), 1);
    assert.equal((await worker("alert-worker-replay").runBatch(10)).claimed, 0);
    assert.equal(deliveries.length, 1);
  });

  it("exports payment anomalies and rejects a tampered alert before HTTP", async () => {
    await prisma.notification.create({
      data: {
        deduplicationKey: `payment-review-${randomBytes(8).toString("hex")}`,
        category: "payments.review",
        severity: "CRITICAL",
        title: "Payment review",
        message: "Review required",
        href: "/admin/hoy",
      },
    });
    const evaluated = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(evaluated.counts.PAYMENT_ANOMALY_OPEN, 1);
    const payment = await prisma.domainOutbox.findFirstOrThrow({
      where: { eventType: "security.alert.dispatch.v1", processedAt: null },
    });
    assert.equal(payment.payload.rule, "PAYMENT_ANOMALY_OPEN");
    assert.equal(payment.payload.severity, "CRITICAL");
    assert.equal((await worker("payment-alert-worker").runBatch(10)).completed, 1);
    assert.equal(deliveries.length, 2);

    const tamperedKey = `security-alert:tampered:${randomBytes(8).toString("hex")}`;
    await prisma.domainOutbox.create({
      data: {
        eventType: "security.alert.dispatch.v1",
        aggregateType: "SecurityAlert",
        aggregateId: "tampered",
        deduplicationKey: tamperedKey,
        payload: {
          ...payment.payload,
          alertId: "0".repeat(64),
          email: "attacker-controlled@example.test",
        },
      },
    });
    const rejected = await worker("tampered-alert-worker", 1).runBatch(10);
    assert.equal(rejected.failed, 1);
    assert.equal(deliveries.length, 2);
    const failed = await prisma.domainOutbox.findUniqueOrThrow({
      where: { deduplicationKey: tamperedKey },
    });
    assert.ok(failed.failedAt instanceof Date);
    assert.equal(JSON.stringify(failed.lastError).includes("attacker-controlled"), false);
    await prisma.domainOutbox.delete({ where: { id: failed.id } });
  });

  it("covers authentication, quotas and application errors and retries a rejected channel", async () => {
    await insertEvents("ADMIN_LOGIN_FAILED", 5);
    await insertEvents("SCHEDULER_AUTH_FAILED", 5);
    await insertEvents("WEBHOOK_WOMPI_RATE_LIMITED", 20);
    await insertEvents("APPLICATION_ERROR", 3);
    const evaluated = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(evaluated.counts.AUTH_FAILURE_SPIKE, 10);
    assert.equal(evaluated.counts.RATE_LIMIT_SPIKE, 20);
    assert.equal(evaluated.counts.APPLICATION_ERROR_SPIKE, 3);
    assert.equal(evaluated.queued, 3);

    const pending = await prisma.domainOutbox.findFirstOrThrow({
      where: { eventType: "security.alert.dispatch.v1", processedAt: null, failedAt: null },
      orderBy: { occurredAt: "desc" },
    });
    const dispatcher = new SecurityAlertDispatcher({
      url: `${channelOrigin}/on-call`,
      secret: channelSecret,
      allowLoopback: true,
    });
    rejectNext = true;
    await assert.rejects(dispatcher.send(pending.payload), { code: "REJECTED" });
    const acceptedBefore = deliveries.length;
    await dispatcher.send(pending.payload);
    assert.equal(deliveries.length, acceptedBefore + 1);
  });

  it("counts occurrences from the same subject instead of losing deduplicated bursts", async () => {
    await prisma.securityEvent.create({
      data: {
        eventType: "WEBHOOK_WOMPI_SIGNATURE_REJECTED",
        ipHash: randomBytes(32),
        occurrences: 5,
        metadata: { provider: "wompi", reason: "INVALID_SIGNATURE" },
      },
    });
    const evaluated = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(evaluated.counts.WEBHOOK_SIGNATURE_SPIKE, 10);
    assert.equal(evaluated.queued, 0);
  });

  it("evaluates a closed earlier bucket without skipping it at the scheduler boundary", async () => {
    const olderWindow = new Date(evaluationNow.getTime() - 600_000);
    const occurredAt = new Date(olderWindow.getTime() + 1_000);
    await prisma.securityEvent.create({
      data: {
        eventType: "WEBHOOK_RESEND_SIGNATURE_REJECTED",
        ipHash: randomBytes(32),
        occurrences: 5,
        occurredAt,
        metadata: { provider: "resend", reason: "INVALID_SIGNATURE" },
      },
    });
    const before = await prisma.domainOutbox.count();
    const evaluated = await service.evaluate(IntegrationEnvironment.LOCAL, evaluationNow);
    assert.equal(evaluated.queued, 1);
    const inserted = await prisma.domainOutbox.findFirstOrThrow({
      where: { eventType: "security.alert.dispatch.v1" },
      orderBy: { occurredAt: "desc" },
    });
    assert.equal(await prisma.domainOutbox.count(), before + 1);
    assert.equal(inserted.payload.windowStartedAt, olderWindow.toISOString());
    assert.equal(inserted.payload.rule, "WEBHOOK_SIGNATURE_SPIKE");
  });

  it("recovers a dead-letter once after the channel probe recovers, preserving alertId", async () => {
    for (;;) {
      const drained = await worker(`drain-${randomBytes(4).toString("hex")}`).runBatch(100);
      if (drained.claimed === 0) break;
    }
    const acceptedBefore = deliveries.length;
    const alert = createSecurityAlertProbe(IntegrationEnvironment.LOCAL, evaluationNow);
    const original = await prisma.domainOutbox.create({
      data: {
        eventType: "security.alert.dispatch.v1",
        aggregateType: "SecurityAlert",
        aggregateId: alert.alertId,
        deduplicationKey: securityAlertDedupKey(alert.alertId),
        payload: alert,
      },
    });
    rejectNext = true;
    assert.equal((await worker("dead-letter-once", 1).runBatch(10)).failed, 1);
    assert.equal(deliveries.length, acceptedBefore);
    assert.ok(
      (await prisma.domainOutbox.findUniqueOrThrow({ where: { id: original.id } })).failedAt,
    );

    const auditIpHash = randomBytes(32);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 1, remaining: 0 },
    );
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 0, remaining: 0 },
    );
    const recovery = await prisma.domainOutbox.findFirstOrThrow({
      where: { deduplicationKey: { startsWith: "security-alert:v1:recovery:" } },
    });
    assert.deepEqual(recovery.payload, alert);
    assert.equal((await worker("recovered-alert").runBatch(10)).completed, 1);
    assert.equal(deliveries.length, acceptedBefore + 1);
    assert.equal(deliveries.at(-1).body.alertId, alert.alertId);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 0, remaining: 0 },
    );
    assert.equal(
      await prisma.securityEvent.count({
        where: { eventType: "SECURITY_ALERT_RECOVERY_QUEUED", ipHash: auditIpHash },
      }),
      1,
    );
  });

  it("recovers and audits multiple incidents in the same minute without collisions", async () => {
    for (;;) {
      const drained = await worker(`drain-${randomBytes(4).toString("hex")}`).runBatch(100);
      if (drained.claimed === 0) break;
    }
    const acceptedBefore = deliveries.length;
    const alerts = [300_000, 600_000].map((offset) =>
      createSecurityAlertProbe(
        IntegrationEnvironment.LOCAL,
        new Date(evaluationNow.getTime() + offset),
      ),
    );
    await Promise.all(
      alerts.map((alert) =>
        prisma.domainOutbox.create({
          data: {
            eventType: "security.alert.dispatch.v1",
            aggregateType: "SecurityAlert",
            aggregateId: alert.alertId,
            deduplicationKey: securityAlertDedupKey(alert.alertId),
            payload: alert,
          },
        }),
      ),
    );
    rejectAll = true;
    const rejected = await worker("dead-letter-multiple", 1).runBatch(100);
    rejectAll = false;
    assert.equal(rejected.failed, 2);

    const auditIpHash = randomBytes(32);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 2, remaining: 0 },
    );
    const audit = await prisma.securityEvent.findFirstOrThrow({
      where: { eventType: "SECURITY_ALERT_RECOVERY_QUEUED", ipHash: auditIpHash },
    });
    assert.equal(audit.occurrences, 2);
    assert.equal((await worker("recovered-multiple").runBatch(100)).completed, 2);
    assert.equal(deliveries.length, acceptedBefore + 2);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 0, remaining: 0 },
    );
  });

  it("drains 101 dead-letters without replaying live recoveries or losing the remainder", async () => {
    for (;;) {
      const drained = await worker(`drain-${randomBytes(4).toString("hex")}`).runBatch(100);
      if (drained.claimed === 0) break;
    }
    const acceptedBefore = deliveries.length;
    const recoveryBefore = await prisma.domainOutbox.count({
      where: { deduplicationKey: { startsWith: "security-alert:v1:recovery:" } },
    });
    const alerts = Array.from({ length: 101 }, (_, index) =>
      createSecurityAlertProbe(
        IntegrationEnvironment.LOCAL,
        new Date(evaluationNow.getTime() + (index + 10) * 300_000),
      ),
    );
    await prisma.domainOutbox.createMany({
      data: alerts.map((alert) => ({
        eventType: "security.alert.dispatch.v1",
        aggregateType: "SecurityAlert",
        aggregateId: alert.alertId,
        deduplicationKey: securityAlertDedupKey(alert.alertId),
        payload: alert,
        failedAt: new Date(),
        lastError: "SecurityAlertDispatchError:REJECTED",
      })),
    });
    const auditIpHash = randomBytes(32);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 101, remaining: 0 },
    );
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 0, remaining: 0 },
    );
    assert.equal(
      await prisma.domainOutbox.count({
        where: { deduplicationKey: { startsWith: "security-alert:v1:recovery:" } },
      }),
      recoveryBefore + 101,
    );
    const audit = await prisma.securityEvent.findFirstOrThrow({
      where: { eventType: "SECURITY_ALERT_RECOVERY_QUEUED", ipHash: auditIpHash },
    });
    assert.equal(audit.occurrences, 101);
    assert.equal((await worker("recovered-batch-100").runBatch(100)).completed, 100);
    assert.equal((await worker("recovered-batch-remainder").runBatch(100)).completed, 1);
    assert.equal(deliveries.length, acceptedBefore + 101);
    assert.deepEqual(
      await service.recoverFailed(IntegrationEnvironment.LOCAL, { ipHash: auditIpHash }),
      { recovered: 0, remaining: 0 },
    );
  });
});
