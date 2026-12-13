import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import { createDatabaseClient, OperationalHealthService } from "../packages/db/dist/index.js";
import { runBackup } from "../scripts/backup-r2.mjs";
import { runDisasterRecoveryDrill } from "../scripts/dr-drill.mjs";
import {
  acquireIsolatedTestDatabase,
  startFreshEmptyPostgresContainer,
} from "../scripts/lib/postgres-test-harness.mjs";
import { R2RecoveryStorage } from "../scripts/lib/r2-recovery-storage.mjs";
import { createR2RecoveryFixture } from "./helpers/r2-recovery-fixture.mjs";

const backupBucket = "recovery-backups-test";
const mediaBucket = "recovery-media-test";
const passphrase = "recovery-test-passphrase-with-at-least-32-entropy-bytes";
let harness;
let fixture;
let db;
let sql;
let health;
let environment;
let adminId;
let backup;
let drill;

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "f5-3-recovery-health-test_mundonettech",
      port: 54428,
    });
    sql = new pg.Client({ connectionString: harness.databaseUrl });
    await sql.connect();
    await sql.query("CREATE SCHEMA auth");
    await sql.query("CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT NOT NULL)");
    await sql.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [
      randomUUID(),
      "recovery-sentinel@example.test",
    ]);
    db = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 6 });
    health = new OperationalHealthService(db);
    adminId = randomUUID();
    await db.adminUser.create({
      data: {
        id: adminId,
        authUserId: randomUUID(),
        email: `recovery-admin-${randomUUID()}@example.test`,
        displayName: "Auditoría de recuperación",
        role: "SUPERADMIN",
        status: "ACTIVE",
      },
    });
    fixture = await createR2RecoveryFixture([backupBucket, mediaBucket]);
    const drUrl = new URL(harness.databaseUrl);
    drUrl.pathname = "/postgres";
    environment = {
      NODE_ENV: "test",
      CI: process.env.CI,
      EMAIL_SEND_DISABLED: "1",
      PATH: process.env.PATH,
      INTEGRATION_ENVIRONMENT: "LOCAL",
      DATABASE_URL: harness.databaseUrl,
      DR_DATABASE_URL: drUrl.toString(),
      RECOVERY_POSTGRES_RUNNER: process.env.CI === "true" ? "docker" : "podman",
      R2_ENDPOINT: fixture.endpoint,
      R2_BACKUP_ENDPOINT: fixture.endpoint,
      R2_BUCKET: mediaBucket,
      R2_BACKUP_BUCKET: backupBucket,
      R2_ACCESS_KEY_ID: "recovery-test-access",
      R2_SECRET_ACCESS_KEY: "recovery-test-secret",
      R2_BACKUP_ACCESS_KEY_ID: "recovery-backup-access",
      R2_BACKUP_SECRET_ACCESS_KEY: "recovery-backup-secret",
      R2_RECOVERY_BUCKETS: `${backupBucket},${mediaBucket}`,
      BACKUP_GPG_PASSPHRASE: passphrase,
    };
  },
  { timeout: 240_000 },
);

after(
  async () => {
    if (db) await db.$disconnect();
    if (sql) await sql.end();
    if (fixture) await fixture.close();
    if (harness) await harness.stop();
  },
  { timeout: 30_000 },
);

describe("F5.3 — streaming encrypted backups, real DR and actionable health", () => {
  it("forces bounded multipart parts and aborts an incomplete upload", async () => {
    const storage = new R2RecoveryStorage({
      endpoint: fixture.endpoint,
      backupBucket,
      accessKeyId: "recovery-test-access",
      secretAccessKey: "recovery-test-secret",
    });
    try {
      async function* chunks() {
        for (let index = 0; index < 17; index += 1) {
          yield Buffer.alloc(1024 * 1024, index % 251);
        }
        yield Buffer.alloc(127, 9);
      }
      const key = "multipart-17-mib-probe.gpg";
      await storage.uploadStream({
        key,
        body: Readable.from(chunks()),
        environment: "LOCAL",
      }).done;
      const head = await storage.headBackup(key);
      assert.equal(head.ContentLength, 17 * 1024 * 1024 + 127);
      const parts = fixture.requests.filter(
        (request) => request.path.endsWith(key) && request.query.partNumber,
      );
      assert.equal(parts.length, 3);
      assert.ok(parts.every((request) => request.byteSize <= 8 * 1024 * 1024));

      fixture.state.failPartNumber = 2;
      const failedKey = "multipart-abort-probe.gpg";
      await assert.rejects(
        storage.uploadStream({
          key: failedKey,
          body: Readable.from([Buffer.alloc(10 * 1024 * 1024, 4)]),
          environment: "LOCAL",
        }).done,
        (error) => error.code === "R2_MULTIPART_UPLOAD_FAILED",
      );
      fixture.state.failPartNumber = null;
      assert.equal(fixture.objects.has(`${backupBucket}/${failedKey}`), false);
      assert.ok(
        fixture.requests.some(
          (request) =>
            request.method === "DELETE" &&
            request.path.endsWith(failedKey) &&
            request.query.uploadId,
        ),
      );

      const utf8ManifestKey = "chunked-utf8.manifest.json";
      await storage.putManifest(utf8ManifestKey, { note: "recuperación-áéíóú-ñ-🔒" });
      fixture.state.chunkByteLimit = 1;
      const decodedManifest = await storage.getManifest(utf8ManifestKey);
      fixture.state.chunkByteLimit = null;
      assert.equal(decodedManifest.note, "recuperación-áéíóú-ñ-🔒");

      const oversizedKey = "oversized.manifest.json";
      fixture.objects.set(`${backupBucket}/${oversizedKey}`, {
        bytes: Buffer.from(`{"pad":"${"a".repeat(65_536)}"}`),
        lastModified: new Date(),
      });
      await assert.rejects(
        storage.getManifest(oversizedKey),
        (error) => error.code === "BACKUP_MANIFEST_TOO_LARGE",
      );

      const invalidUtf8Key = "invalid-utf8.manifest.json";
      fixture.objects.set(`${backupBucket}/${invalidUtf8Key}`, {
        bytes: Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]),
        lastModified: new Date(),
      });
      await assert.rejects(
        storage.getManifest(invalidUtf8Key),
        (error) => error.code === "BACKUP_MANIFEST_INVALID",
      );
    } finally {
      fixture.state.chunkByteLimit = null;
      fixture.state.failPartNumber = null;
      storage.destroy();
    }
  });

  it("rejects missing or shared R2 backup credentials before touching PostgreSQL", async () => {
    await assert.rejects(
      runBackup({
        env: { ...environment, R2_BACKUP_ACCESS_KEY_ID: "", R2_BACKUP_SECRET_ACCESS_KEY: "" },
      }),
      (error) => error.code === "R2_CONFIGURATION_INVALID",
    );
    await assert.rejects(
      runBackup({
        env: {
          ...environment,
          R2_BACKUP_ACCESS_KEY_ID: environment.R2_ACCESS_KEY_ID,
        },
      }),
      (error) => error.code === "R2_CONFIGURATION_INVALID",
    );
  });

  it(
    "creates a multipart GPG backup, restores it in isolation and resolves health alerts",
    async () => {
      const initial = await health.capture("LOCAL");
      assert.equal(initial.snapshot.status, "CRITICAL");
      assert.equal(initial.activeAlerts, 2);
      const repeated = await health.capture("LOCAL");
      assert.equal(repeated.snapshot.id, initial.snapshot.id);

      fixture.objects.set(`${mediaBucket}/catalog/probe.bin`, {
        bytes: Buffer.from("catalog-object-for-read-verification"),
        lastModified: new Date(),
      });
      backup = await runBackup({ env: environment });
      assert.equal(backup.status, "SUCCEEDED");
      const degradedBeforeDrill = await health.capture("LOCAL");
      assert.equal(degradedBeforeDrill.snapshot.status, "DEGRADED");
      assert.equal(degradedBeforeDrill.snapshot.backupFresh, true);
      assert.equal(degradedBeforeDrill.snapshot.drillCurrent, false);
      const pendingDrillAlert = await db.notification.findUniqueOrThrow({
        where: { deduplicationKey: "health-dr" },
      });
      assert.equal(pendingDrillAlert.severity, "CRITICAL");
      assert.equal(pendingDrillAlert.resolvedAt, null);
      assert.ok(BigInt(backup.byteSize) > 0n);
      const storedBackup = fixture.objects.get(`${backupBucket}/${backup.storageKey}`);
      assert.ok(storedBackup);
      assert.equal(
        storedBackup.bytes.includes(Buffer.from("recovery-sentinel@example.test")),
        false,
      );
      assert.equal(storedBackup.bytes.includes(Buffer.from(passphrase)), false);
      assert.ok(
        fixture.requests.some(
          (request) => request.method === "POST" && request.query.uploads !== undefined,
        ),
      );
      const manifest = JSON.parse(
        fixture.objects.get(`${backupBucket}/${backup.manifestKey}`).bytes.toString("utf8"),
      );
      assert.equal(manifest.authSchemaVerified, true);
      assert.ok(manifest.relations.includes("auth.users"));
      assert.deepEqual(manifest.buckets, [backupBucket, mediaBucket].sort());
      const backupEvidence = await db.backupRun.findUniqueOrThrow({
        where: { id: backup.runId },
        include: { bucketChecks: true },
      });
      assert.equal(backupEvidence.status, "SUCCEEDED");
      assert.equal(backupEvidence.bucketChecks.length, 2);
      assert.ok(backupEvidence.bucketChecks.every((bucket) => bucket.accessible));

      drill = await runDisasterRecoveryDrill({ env: environment, force: true });
      assert.equal(drill.status, "SUCCEEDED");
      const drillEvidence = await db.disasterRecoveryDrill.findUniqueOrThrow({
        where: { id: drill.drillId },
        include: { bucketChecks: true },
      });
      assert.equal(drillEvidence.authSchemaVerified, true);
      assert.equal(drillEvidence.verifiedRelationCount, manifest.relations.length);
      assert.equal(drillEvidence.bucketChecks.length, 2);
      assert.ok(
        drillEvidence.bucketChecks.every((bucket) => bucket.accessible && bucket.readVerified),
      );
      const temporaryDatabases = await sql.query(
        "SELECT count(*)::int AS count FROM pg_database WHERE datname LIKE 'mnt_dr_%'",
      );
      assert.equal(temporaryDatabases.rows[0].count, 0);

      const recovered = await health.capture("LOCAL");
      assert.equal(recovered.snapshot.status, "HEALTHY");
      assert.equal(recovered.activeAlerts, 0);
      assert.notEqual(recovered.snapshot.id, initial.snapshot.id);
      const resolved = await db.notification.findMany({
        where: { deduplicationKey: { in: ["health-backup", "health-dr"] } },
      });
      assert.ok(resolved.every((notification) => notification.resolvedAt !== null));
      const dashboard = await health.dashboard(adminId, "LOCAL");
      assert.equal(dashboard.backups[0].storageKey, undefined);
      assert.equal(dashboard.drills[0].status, "SUCCEEDED");
      await assert.rejects(health.dashboard(randomUUID(), "LOCAL"), /Active administrator/);

      const current = await runDisasterRecoveryDrill({ env: environment });
      assert.equal(current.status, "CURRENT");
      assert.equal(current.drillId, drill.drillId);
    },
    { timeout: 240_000 },
  );

  it(
    "fails closed on a wrong GPG passphrase and records the failed drill",
    async () => {
      const before = await db.disasterRecoveryDrill.count();
      await assert.rejects(
        runDisasterRecoveryDrill({
          env: { ...environment, BACKUP_GPG_PASSPHRASE: `${passphrase}-incorrect` },
          force: true,
        }),
        (error) => error.code === "GPG_DECRYPTION_FAILED",
      );
      assert.equal(await db.disasterRecoveryDrill.count(), before + 1);
      const latest = await db.disasterRecoveryDrill.findFirstOrThrow({
        orderBy: { startedAt: "desc" },
      });
      assert.equal(latest.status, "FAILED");
      assert.equal(latest.failureCode, "GPG_DECRYPTION_FAILED");
      const failedDrillHealth = await health.capture("LOCAL");
      assert.equal(failedDrillHealth.snapshot.status, "CRITICAL");
      assert.equal(failedDrillHealth.snapshot.drillCurrent, false);
      const reopenedAlert = await db.notification.findUniqueOrThrow({
        where: { deduplicationKey: "health-dr" },
      });
      assert.equal(reopenedAlert.severity, "CRITICAL");
      assert.equal(reopenedAlert.resolvedAt, null);
      const current = await runDisasterRecoveryDrill({ env: environment });
      assert.equal(current.status, "SUCCEEDED");
    },
    { timeout: 180_000 },
  );

  it("rejects stale objects and altered manifests before creating a restore database", async () => {
    const encryptedObject = fixture.objects.get(`${backupBucket}/${backup.storageKey}`);
    const manifestObject = fixture.objects.get(`${backupBucket}/${backup.manifestKey}`);
    const originalModified = encryptedObject.lastModified;
    const originalManifest = Buffer.from(manifestObject.bytes);
    try {
      encryptedObject.lastModified = new Date(Date.now() - 37 * 60 * 60 * 1000);
      await assert.rejects(
        runDisasterRecoveryDrill({ env: environment, force: true }),
        (error) => error.code === "BACKUP_NOT_FRESH",
      );
      encryptedObject.lastModified = new Date();
      const manifest = JSON.parse(originalManifest.toString("utf8"));
      manifestObject.bytes = Buffer.from(JSON.stringify({ ...manifest, buckets: [] }));
      await assert.rejects(
        runDisasterRecoveryDrill({ env: environment, force: true }),
        (error) => error.code === "BACKUP_MANIFEST_MISMATCH",
      );
      manifestObject.bytes = originalManifest;
      fixture.state.failObjectGetBucket = mediaBucket;
      await assert.rejects(
        runDisasterRecoveryDrill({ env: environment, force: true }),
        (error) => error.code === "DR_BUCKET_COVERAGE_INCOMPLETE",
      );
    } finally {
      fixture.state.failObjectGetBucket = null;
      encryptedObject.lastModified = originalModified;
      manifestObject.bytes = originalManifest;
    }
    const latest = await db.disasterRecoveryDrill.findFirstOrThrow({
      orderBy: { startedAt: "desc" },
      include: { bucketChecks: true },
    });
    assert.equal(latest.status, "FAILED");
    assert.equal(latest.failureCode, "DR_BUCKET_COVERAGE_INCOMPLETE");
    const unreadableMedia = latest.bucketChecks.find((item) => item.bucketName === mediaBucket);
    assert.equal(unreadableMedia.accessible, true);
    assert.equal(unreadableMedia.readVerified, false);
    assert.equal(unreadableMedia.objectCount, 1n);
    const restoredCurrent = await runDisasterRecoveryDrill({ env: environment, force: true });
    assert.equal(restoredCurrent.status, "SUCCEEDED");
  });

  it(
    "rejects incomplete bucket discovery and per-bucket failures without uploading a dump",
    async () => {
      const objectsBefore = fixture.objects.size;
      fixture.state.omitBucketFromDiscovery = mediaBucket;
      await assert.rejects(
        runBackup({ env: environment }),
        (error) => error.code === "R2_BUCKET_COVERAGE_MISMATCH",
      );
      fixture.state.omitBucketFromDiscovery = null;
      assert.equal(fixture.objects.size, objectsBefore);

      fixture.state.failBucket = mediaBucket;
      await assert.rejects(
        runBackup({ env: environment }),
        (error) => error.code === "R2_BUCKET_ACCESS_FAILED",
      );
      fixture.state.failBucket = null;
      assert.equal(fixture.objects.size, objectsBefore);
      const failed = await db.backupRun.findFirstOrThrow({ orderBy: { startedAt: "desc" } });
      assert.equal(failed.status, "FAILED");
      assert.equal(failed.failureCode, "R2_BUCKET_ACCESS_FAILED");
      const evidence = await db.recoveryBucketCheck.findMany({ where: { backupRunId: failed.id } });
      assert.equal(evidence.length, 2);
      assert.equal(evidence.find((bucket) => bucket.bucketName === mediaBucket).accessible, false);
    },
    { timeout: 60_000 },
  );

  it("keeps terminal recovery evidence immutable and raises outbox alerts", async () => {
    await assert.rejects(
      sql.query('UPDATE "BackupRun" SET "failureCode" = \'TAMPERED\' WHERE "id" = $1', [
        backup.runId,
      ]),
      /immutable/,
    );
    await assert.rejects(
      sql.query('DELETE FROM "RecoveryBucketCheck" WHERE "backupRunId" = $1', [backup.runId]),
    );
    await assert.rejects(
      sql.query(
        'INSERT INTO "DisasterRecoveryDrill" ("environment", "backupRunId") VALUES (\'STG\', $1)',
        [backup.runId],
      ),
      /succeeded backup from the same environment/,
    );
    const failedBackup = await db.backupRun.findFirstOrThrow({
      where: { status: "FAILED" },
      orderBy: { startedAt: "desc" },
    });
    await assert.rejects(
      sql.query(
        'INSERT INTO "DisasterRecoveryDrill" ("environment", "backupRunId") VALUES (\'LOCAL\', $1)',
        [failedBackup.id],
      ),
      /succeeded backup from the same environment/,
    );
    await db.domainOutbox.create({
      data: {
        eventType: "recovery.test",
        aggregateType: "Recovery",
        aggregateId: randomUUID(),
        deduplicationKey: `recovery-failed-${randomUUID()}`,
        payload: {},
        failedAt: new Date(),
        lastError: "terminal test failure",
      },
    });
    const degraded = await health.capture("LOCAL");
    assert.equal(degraded.snapshot.status, "CRITICAL");
    const alert = await db.notification.findUniqueOrThrow({
      where: { deduplicationKey: "health-outbox-failed" },
    });
    assert.equal(alert.category, "health.outbox");
    assert.equal(alert.href, "/admin/salud");
    assert.equal(alert.resolvedAt, null);
  });

  it("refuses symlink, world-readable, or dual BACKUP_GPG_PASSPHRASE_FILE configurations and enforces DIRECT_URL DR isolation", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "mnt-passphrase-test-"));
    try {
      const validFile = path.join(dir, "passphrase.txt");
      const looseFile = path.join(dir, "loose.txt");
      const linkFile = path.join(dir, "link.txt");
      await writeFile(validFile, `${passphrase}\n`, { mode: 0o600 });
      await chmod(validFile, 0o600);
      await writeFile(looseFile, `${passphrase}\n`, { mode: 0o644 });
      await chmod(looseFile, 0o644);
      await symlink(validFile, linkFile);

      await assert.rejects(
        runBackup({
          env: { ...environment, BACKUP_GPG_PASSPHRASE_FILE: validFile },
        }),
        (error) => error.code === "GPG_PASSPHRASE_CONFIGURATION_INVALID",
      );
      await assert.rejects(
        runBackup({
          env: {
            ...environment,
            BACKUP_GPG_PASSPHRASE: undefined,
            BACKUP_GPG_PASSPHRASE_FILE: looseFile,
          },
        }),
        (error) => error.code === "GPG_PASSPHRASE_CONFIGURATION_INVALID",
      );
      await assert.rejects(
        runBackup({
          env: {
            ...environment,
            BACKUP_GPG_PASSPHRASE: undefined,
            BACKUP_GPG_PASSPHRASE_FILE: linkFile,
          },
        }),
        (error) => error.code === "GPG_PASSPHRASE_CONFIGURATION_INVALID",
      );
      const validFileBackup = await runBackup({
        env: {
          ...environment,
          BACKUP_GPG_PASSPHRASE: undefined,
          BACKUP_GPG_PASSPHRASE_FILE: validFile,
        },
      });
      assert.equal(validFileBackup.status, "SUCCEEDED");
      await assert.rejects(
        runDisasterRecoveryDrill({
          env: {
            ...environment,
            DIRECT_URL: environment.DR_DATABASE_URL,
          },
          force: true,
        }),
        (error) => error.code === "DR_TARGET_NOT_ISOLATED",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects tampered ciphertext downloads and tolerates 0-byte bucket marker objects", async () => {
    fixture.state.tamperNextDownload = true;
    try {
      await assert.rejects(
        runDisasterRecoveryDrill({ env: environment, force: true }),
        (error) => error.code === "GPG_DECRYPTION_FAILED" || error.code === "BACKUP_HASH_MISMATCH",
      );
    } finally {
      fixture.state.tamperNextDownload = false;
    }
    const zeroKey = `${mediaBucket}/000-empty-marker/`;
    fixture.objects.set(zeroKey, { bytes: Buffer.alloc(0), lastModified: new Date() });
    try {
      const drillWithZeroMarker = await runDisasterRecoveryDrill({ env: environment, force: true });
      assert.equal(drillWithZeroMarker.status, "SUCCEEDED");
    } finally {
      fixture.objects.delete(zeroKey);
    }
    const emptyRun = await db.backupRun.create({ data: { environment: "LOCAL" } });
    await assert.rejects(
      sql.query(
        `UPDATE "BackupRun"
         SET "status" = 'SUCCEEDED', "completedAt" = CURRENT_TIMESTAMP,
             "storageKey" = 'database/LOCAL/2026/11/26/no-buckets.dump.gpg',
             "manifestKey" = 'database/LOCAL/2026/11/26/no-buckets.manifest.json',
             "byteSize" = 128, "encryptedSha256" = decode(repeat('ab', 32), 'hex'),
             "authSchemaVerified" = true
         WHERE "id" = $1`,
        [emptyRun.id],
      ),
      /passing bucket coverage/,
    );
    await db.backupRun.update({
      where: { id: emptyRun.id },
      data: { status: "FAILED", completedAt: new Date(), failureCode: "R2_BUCKET_ACCESS_FAILED" },
    });

    const latestGoodBackup = await db.backupRun.findFirstOrThrow({
      where: { environment: "LOCAL", status: "SUCCEEDED" },
      orderBy: { completedAt: "desc" },
    });
    const nullInventoryDrill = await db.disasterRecoveryDrill.create({
      data: { environment: "LOCAL", backupRunId: latestGoodBackup.id },
    });
    await db.recoveryBucketCheck.create({
      data: {
        disasterRecoveryDrillId: nullInventoryDrill.id,
        bucketName: mediaBucket,
        accessible: true,
        objectCount: null,
        readVerified: false,
      },
    });
    await assert.rejects(
      sql.query(
        `UPDATE "DisasterRecoveryDrill"
         SET "status" = 'SUCCEEDED', "completedAt" = CURRENT_TIMESTAMP,
             "authSchemaVerified" = true, "verifiedRelationCount" = 133,
             "nextDueAt" = CURRENT_TIMESTAMP + interval '30 days'
         WHERE "id" = $1`,
        [nullInventoryDrill.id],
      ),
      /passing bucket inventory/,
    );
    await db.disasterRecoveryDrill.update({
      where: { id: nullInventoryDrill.id },
      data: { status: "FAILED", completedAt: new Date(), failureCode: "R2_BUCKET_READ_FAILED" },
    });

    const { validateGpgPassphraseValue } = await import("../scripts/lib/recovery-config.mjs");
    assert.throws(
      () => validateGpgPassphraseValue("REPLACE_WITH_RANDOM_HIGH_ENTROPY_PASSPHRASE"),
      (error) => error.code === "GPG_PASSPHRASE_CONFIGURATION_INVALID",
    );

    const { settleStreamingTasks } = await import("../scripts/lib/recovery-process.mjs");
    const { RecoveryError } = await import("../scripts/lib/recovery-config.mjs");
    const fakeProc = {
      exitCode: null,
      signalCode: null,
      stdin: { destroy() {} },
      stdout: { destroy() {} },
      stderr: { destroy() {} },
      kill() {
        this.exitCode = 1;
      },
    };
    const cleanupMaskedTask = new Promise((_, reject) => {
      setTimeout(() => {
        const err = new RecoveryError("PG_DUMP_FAILED", "cleanup exit");
        if (fakeProc.recoveryTerminatedByCleanup) err.recoveryCleanup = true;
        reject(err);
      }, 20);
    });
    const rootCauseTask = Promise.reject(
      new RecoveryError("R2_MULTIPART_UPLOAD_FAILED", "r2 failed first"),
    );
    await assert.rejects(
      settleStreamingTasks([cleanupMaskedTask, rootCauseTask], [fakeProc]),
      (error) => error.code === "R2_MULTIPART_UPLOAD_FAILED",
    );
  });

  it("MNT-SEC-007: proves --no-owner --no-privileges restore breaks app_runtime until reconcileRuntimeDatabasePosture restores operational access and least privilege", async () => {
    const { reconcileRuntimeDatabasePosture, provisionRuntimeRole } =
      await import("../scripts/lib/runtime-role.mjs");
    const { verifyRuntimeDatabasePrivileges } = await import("../packages/db/dist/index.js");
    const { spawnPostgresRecoveryProcess, waitForSuccessfulExit } =
      await import("../scripts/lib/recovery-process.mjs");
    const { postgresProcessEnvironment } = await import("../scripts/lib/recovery-config.mjs");
    const restoreDbName = `mnt_dr_rt_${randomBytes(6).toString("hex")}`;
    await sql.query(`CREATE DATABASE "${restoreDbName}"`);
    const restoredUrl = new URL(harness.databaseUrl);
    restoredUrl.pathname = `/${restoreDbName}`;
    let restoredAdmin;
    let runtimeBefore;
    let runtimeAfter;
    try {
      const dumpProc = spawnPostgresRecoveryProcess(
        "pg_dump",
        ["--format=custom", "--compress=1", "--no-owner", "--no-privileges"],
        {
          runner: environment.RECOVERY_POSTGRES_RUNNER,
          ci: process.env.CI === "true",
          env: {
            ...process.env,
            ...postgresProcessEnvironment(harness.databaseUrl, "mnt-test-dump"),
          },
        },
      );
      const restoreProc = spawnPostgresRecoveryProcess(
        "pg_restore",
        [
          "--format=custom",
          "--exit-on-error",
          "--single-transaction",
          "--no-owner",
          "--no-privileges",
          "--dbname",
          restoreDbName,
        ],
        {
          runner: environment.RECOVERY_POSTGRES_RUNNER,
          ci: process.env.CI === "true",
          env: {
            ...process.env,
            ...postgresProcessEnvironment(restoredUrl.toString(), "mnt-test-restore"),
          },
        },
      );
      dumpProc.stdout.pipe(restoreProc.stdin);
      await Promise.all([
        waitForSuccessfulExit(dumpProc, "PG_DUMP_FAILED"),
        waitForSuccessfulExit(restoreProc, "PG_RESTORE_FAILED"),
      ]);

      // Before reconciliation, a raw --no-owner --no-privileges restore leaves app_runtime denied (42501) on Order
      const runtimePassword = `DrRuntime-${randomBytes(24).toString("base64url")}`;
      const quotedPassword = (
        await sql.query("SELECT quote_literal($1) AS value", [runtimePassword])
      ).rows[0].value;
      await sql.query(`ALTER ROLE "app_runtime" WITH LOGIN PASSWORD ${quotedPassword}`);
      const rawRuntimeUrl = new URL(restoredUrl.toString());
      rawRuntimeUrl.username = "app_runtime";
      rawRuntimeUrl.password = runtimePassword;
      runtimeBefore = new pg.Client({ connectionString: rawRuntimeUrl.toString() });
      await runtimeBefore.connect();
      await assert.rejects(runtimeBefore.query('SELECT count(*)::int FROM public."Order"'), {
        code: "42501",
      });
      await runtimeBefore.end();
      runtimeBefore = undefined;

      // Reconcile runtime posture (the exact same path executed by scripts/dr-drill.mjs and db:provision-runtime)
      restoredAdmin = new pg.Client({ connectionString: restoredUrl.toString() });
      await restoredAdmin.connect();
      await reconcileRuntimeDatabasePosture(restoredAdmin);
      await restoredAdmin.end();
      restoredAdmin = undefined;

      const provisionedUrl = await provisionRuntimeRole(restoredUrl.toString(), runtimePassword);
      assert.deepEqual(await verifyRuntimeDatabasePrivileges(provisionedUrl), []);

      runtimeAfter = new pg.Client({ connectionString: provisionedUrl });
      await runtimeAfter.connect();
      const orderCount = await runtimeAfter.query(
        'SELECT count(*)::int AS count FROM public."Order"',
      );
      assert.equal(typeof orderCount.rows[0].count, "number");
      await assert.rejects(runtimeAfter.query("SELECT * FROM auth.users"), { code: "42501" });
      await assert.rejects(runtimeAfter.query('CREATE TEMP TABLE "DrExploit" (id int)'), {
        code: "42501",
      });
      await assert.rejects(
        runtimeAfter.query(
          `INSERT INTO public."_prisma_migrations" ("id", "checksum", "migration_name", "applied_steps_count")
           VALUES ('dr-exploit', '0', 'dr-exploit', 0)`,
        ),
        { code: "42501" },
      );
    } finally {
      await runtimeBefore?.end().catch(() => undefined);
      await runtimeAfter?.end().catch(() => undefined);
      await restoredAdmin?.end().catch(() => undefined);
      await sql.query(`DROP DATABASE IF EXISTS "${restoreDbName}" WITH (FORCE)`);
    }
  });

  it(
    "MNT-SEC-007: rejects extra migrations in OperationalHealthService and DR, rejects dropped revoke_postgrest_on_new_function, and restores onto a brand-new PG17 cluster with zero pre-existing roles",
    async () => {
      // 1. Extra unknown migration row must mark OperationalHealthService.capture() NOT ready (CRITICAL)
      const extraMigrationId = randomUUID();
      await sql.query(
        `INSERT INTO public."_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "applied_steps_count")
         VALUES ($1, '0000000000000000000000000000000000000000000000000000000000000000', CURRENT_TIMESTAMP, '99999999999999_rogue_extra_migration', 1)`,
        [extraMigrationId],
      );
      try {
        const extraHealth = await health.capture("LOCAL");
        assert.equal(extraHealth.snapshot.databaseReady, false);
        assert.equal(extraHealth.snapshot.status, "CRITICAL");
      } finally {
        await sql.query('DELETE FROM public."_prisma_migrations" WHERE "id" = $1', [
          extraMigrationId,
        ]);
      }

      // 2. Dropped revoke_postgrest_on_new_function must fail backup sourceSchemaEvidence
      await sql.query("DROP EVENT TRIGGER revoke_postgrest_on_new_function");
      try {
        await assert.rejects(
          runBackup({ env: environment }),
          (error) => error.code === "DATABASE_RLS_TRIGGER_MISSING",
        );
      } finally {
        await sql.query(`
          CREATE EVENT TRIGGER revoke_postgrest_on_new_function
          ON ddl_command_end
          WHEN TAG IN ('CREATE FUNCTION', 'CREATE PROCEDURE', 'CREATE AGGREGATE')
          EXECUTE FUNCTION public.revoke_postgrest_on_new_function()
        `);
      }

      // 3. Brand-new empty PostgreSQL 17 cluster with ZERO pre-existing roles (anon, authenticated, service_role, app_runtime, app_runtime_grants absent)
      const freshCluster = await startFreshEmptyPostgresContainer({
        containerName: "mnt-sec-007-dr-fresh-cluster_mundonettech",
        port: 54427,
        runner: environment.RECOVERY_POSTGRES_RUNNER,
      });
      let freshClient;
      try {
        freshClient = new pg.Client({ connectionString: freshCluster.databaseUrl });
        await freshClient.connect();
        const preExistingRoles = await freshClient.query(
          `SELECT rolname FROM pg_roles
           WHERE rolname = ANY(ARRAY['anon', 'authenticated', 'service_role', 'app_runtime', 'app_runtime_grants'])`,
        );
        assert.deepEqual(preExistingRoles.rows, []);
        await freshClient.end();
        freshClient = undefined;

        // Run a real backup and DR drill targeting the completely independent empty cluster
        const freshBackup = await runBackup({ env: environment });
        assert.equal(freshBackup.status, "SUCCEEDED");
        const freshDrill = await runDisasterRecoveryDrill({
          env: { ...environment, DR_DATABASE_URL: freshCluster.databaseUrl },
          force: true,
        });
        assert.equal(freshDrill.status, "SUCCEEDED");

        // Verify temporary DR database was cleaned up on the fresh cluster
        freshClient = new pg.Client({ connectionString: freshCluster.databaseUrl });
        await freshClient.connect();
        const remainingTempDbs = await freshClient.query(
          "SELECT count(*)::int AS count FROM pg_database WHERE datname LIKE 'mnt_dr_%'",
        );
        assert.equal(remainingTempDbs.rows[0].count, 0);
      } finally {
        await freshClient?.end().catch(() => undefined);
        await freshCluster.stop();
      }
    },
    { timeout: 240_000 },
  );

  it("refuses to create a backup when the required auth schema is incomplete", async () => {
    await sql.query("DROP TABLE auth.users");
    const objectsBefore = fixture.objects.size;
    await assert.rejects(
      runBackup({ env: environment }),
      (error) => error.code === "AUTH_SCHEMA_MISSING",
    );
    assert.equal(fixture.objects.size, objectsBefore);
    const latest = await db.backupRun.findFirstOrThrow({ orderBy: { startedAt: "desc" } });
    assert.equal(latest.status, "FAILED");
    assert.equal(latest.failureCode, "AUTH_SCHEMA_MISSING");
  });
});
