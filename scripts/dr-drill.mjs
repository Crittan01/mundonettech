import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  createRecoveryPgClient,
  loadRecoveryConfig,
  parseDatabaseUrl,
  postgresProcessEnvironment,
  recoveryFailureCode,
  RecoveryError,
} from "./lib/recovery-config.mjs";
import {
  acquireRecoveryLock,
  completeDrillRun,
  expireStaleRun,
  failRunWithFallback,
  insertBucketEvidence,
  insertDrillRun,
  sourceSchemaEvidence,
} from "./lib/recovery-evidence.mjs";
import {
  encryptedMeter,
  settleStreamingTasks,
  spawnPostgresRecoveryProcess,
  spawnRecoveryProcess,
  terminateRecoveryProcesses,
  waitForSuccessfulExit,
} from "./lib/recovery-process.mjs";
import {
  REQUIRED_SCHEMA_MIGRATIONS,
  verifyRuntimeRolePosture,
  verifySecurityPosture,
} from "../packages/db/dist/index.js";
import { R2RecoveryStorage } from "./lib/r2-recovery-storage.mjs";
import { reconcileRuntimeDatabasePosture } from "./lib/runtime-role.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const maximumBackupAgeMs = 36 * 60 * 60 * 1000;

function validateManifest(manifest, backup, config) {
  const validRelations =
    Array.isArray(manifest?.relations) &&
    manifest.relations.length >= 2 &&
    manifest.relations.includes("auth.users") &&
    manifest.relations.every(
      (relation, index) =>
        /^(public|auth)\.[a-zA-Z0-9_]+$/.test(relation) &&
        (index === 0 || manifest.relations[index - 1] < relation),
    );
  const validAppliedMigrations =
    manifest?.appliedMigrations === undefined ||
    (Number.isSafeInteger(manifest.appliedMigrations) && manifest.appliedMigrations >= 1);
  if (
    !manifest ||
    manifest.formatVersion !== 1 ||
    manifest.runId !== backup.id ||
    manifest.environment !== config.environment ||
    manifest.format !== "postgresql-custom-gpg-aes256" ||
    manifest.storageKey !== backup.storageKey ||
    manifest.manifestKey !== backup.manifestKey ||
    manifest.byteSize !== backup.byteSize ||
    manifest.encryptedSha256 !== backup.encryptedSha256 ||
    manifest.authSchemaVerified !== true ||
    !validRelations ||
    !validAppliedMigrations ||
    !Array.isArray(manifest.buckets) ||
    JSON.stringify([...manifest.buckets].sort()) !== JSON.stringify(config.bucketNames)
  ) {
    throw new RecoveryError(
      "BACKUP_MANIFEST_MISMATCH",
      "The backup manifest does not match its persisted evidence.",
    );
  }
  return manifest;
}

async function latestSuccessfulBackup(client, environment) {
  const result = await client.query(
    `SELECT "id", "completedAt", "storageKey", "manifestKey", "byteSize"::text,
      encode("encryptedSha256", 'hex') AS "encryptedSha256"
     FROM "BackupRun"
     WHERE "environment" = $1::"IntegrationEnvironment" AND "status" = 'SUCCEEDED'
     ORDER BY "completedAt" DESC, "id" DESC LIMIT 1`,
    [environment],
  );
  const backup = result.rows[0];
  if (!backup)
    throw new RecoveryError("BACKUP_NOT_FOUND", "No successful encrypted backup is available.");
  return backup;
}

async function createRestoredDatabase(client) {
  const version = await client.query(
    "SELECT current_setting('server_version_num')::int AS version",
  );
  const serverVersion = version.rows[0]?.version ?? 0;
  if (serverVersion < 170000 || serverVersion >= 180000) {
    throw new RecoveryError(
      "DR_DATABASE_VERSION_UNSUPPORTED",
      "The DR target requires PostgreSQL 17.",
    );
  }
  const databaseName = `mnt_dr_${randomBytes(10).toString("hex")}`;
  await client.query(`CREATE DATABASE "${databaseName}"`);
  await client.query(`REVOKE TEMP, CREATE ON DATABASE "${databaseName}" FROM PUBLIC`);
  return databaseName;
}

async function dropRestoredDatabase(client, databaseName, fallbackConnectionString) {
  try {
    if (client) {
      await client.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
      return;
    }
  } catch {
    if (!fallbackConnectionString) throw new Error("Unable to drop DR database.");
  }
  if (!fallbackConnectionString) return;
  const fallback = createRecoveryPgClient(fallbackConnectionString, "mundonettech-dr-cleanup");
  try {
    await fallback.connect();
    await fallback.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  } finally {
    await fallback.end().catch(() => undefined);
  }
}

export async function runDisasterRecoveryDrill(options = {}) {
  const environment = options.env ?? process.env;
  const config = await loadRecoveryConfig(environment, {
    databaseUrl: options.databaseUrl,
    drDatabaseUrl: options.drDatabaseUrl,
    requireDrTarget: true,
  });
  const storage = new R2RecoveryStorage(config.r2);
  const source = createRecoveryPgClient(config.databaseUrl, "mundonettech-dr-source");
  let targetAdmin;
  let restoredClient;
  let restoredDatabase;
  let drillId;
  let unlock;
  let temporaryGpgHome;
  const spawnedProcesses = [];
  let downloadBody;
  try {
    await source.connect();
    unlock = await acquireRecoveryLock(source, `disaster-recovery:${config.environment}`);
    if (options.force !== true) {
      const current = await source.query(
        `SELECT "id", "status", "nextDueAt", "nextDueAt" > CURRENT_TIMESTAMP AS current
         FROM "DisasterRecoveryDrill"
         WHERE "environment" = $1::"IntegrationEnvironment"
         ORDER BY "startedAt" DESC, "id" DESC LIMIT 1`,
        [config.environment],
      );
      if (current.rows[0]?.status === "SUCCEEDED" && current.rows[0].current) {
        return {
          drillId: current.rows[0].id,
          status: "CURRENT",
          nextDueAt: current.rows[0].nextDueAt,
        };
      }
    }
    await expireStaleRun(source, "drill", config.environment, config.drillTimeoutMinutes);
    const backup = await latestSuccessfulBackup(source, config.environment);
    const drill = await insertDrillRun(source, config.environment, backup.id);
    drillId = drill.id;
    try {
      const sourceClock = await source.query("SELECT CURRENT_TIMESTAMP AS now");
      const backupAge = sourceClock.rows[0].now.getTime() - backup.completedAt.getTime();
      if (backupAge > maximumBackupAgeMs || backupAge < -300_000) {
        throw new RecoveryError(
          "BACKUP_NOT_FRESH",
          "The latest successful backup exceeds the 36-hour freshness window.",
        );
      }
      const [manifestValue, head] = await Promise.all([
        storage.getManifest(backup.manifestKey),
        storage.headBackup(backup.storageKey),
      ]);
      const manifest = validateManifest(manifestValue, backup, config);
      if (
        head.ContentLength === undefined ||
        BigInt(head.ContentLength) !== BigInt(backup.byteSize)
      ) {
        throw new RecoveryError(
          "BACKUP_SIZE_MISMATCH",
          "The encrypted object size does not match its manifest.",
        );
      }
      const objectAge = head.LastModified
        ? sourceClock.rows[0].now.getTime() - head.LastModified.getTime()
        : Number.POSITIVE_INFINITY;
      if (objectAge > maximumBackupAgeMs || objectAge < -300_000) {
        throw new RecoveryError(
          "BACKUP_NOT_FRESH",
          "The encrypted object exceeds the 36-hour freshness window.",
        );
      }
      await storage.assertExactBucketCoverage(config.bucketNames);
      const bucketResults = [];
      for (const bucketName of config.bucketNames) {
        let result;
        try {
          result = await storage.inspectBucket(bucketName);
        } catch {
          result = { bucketName, accessible: false, readVerified: false, objectCount: null };
        }
        await insertBucketEvidence(source, { drillId, ...result });
        bucketResults.push(result);
      }
      if (
        bucketResults.some(
          (result) => !result.accessible || (result.objectCount > 0n && !result.readVerified),
        )
      ) {
        throw new RecoveryError(
          "DR_BUCKET_COVERAGE_INCOMPLETE",
          "Not every recovery bucket passed inventory and read verification.",
        );
      }

      targetAdmin = createRecoveryPgClient(config.drDatabaseUrl, "mundonettech-dr-admin");
      await targetAdmin.connect();
      restoredDatabase = await createRestoredDatabase(targetAdmin);
      const restoredUrl = parseDatabaseUrl(config.drDatabaseUrl, "DR_DATABASE_URL");
      restoredUrl.pathname = `/${restoredDatabase}`;
      await mkdir(path.join(repositoryRoot, "tmp"), { recursive: true });
      temporaryGpgHome = await mkdtemp(path.join(repositoryRoot, "tmp", "recovery-gpg-"), {
        mode: 0o700,
      });
      const commonEnvironment = {
        PATH: environment.PATH ?? process.env.PATH,
        GNUPGHOME: temporaryGpgHome,
        LC_ALL: "C",
      };
      const response = await storage.getBackupStream(backup.storageKey);
      downloadBody = response.Body;
      const meter = encryptedMeter();
      const gpg = spawnRecoveryProcess(
        "gpg",
        [
          "--no-options",
          "--batch",
          "--yes",
          "--no-tty",
          "--no-autostart",
          "--pinentry-mode",
          "loopback",
          "--passphrase-fd",
          "3",
          "--decrypt",
          "--output",
          "-",
        ],
        { env: commonEnvironment, passphrase: config.gpgPassphrase },
      );
      spawnedProcesses.push(gpg);
      const restore = spawnPostgresRecoveryProcess(
        "pg_restore",
        [
          "--format=custom",
          "--exit-on-error",
          "--single-transaction",
          "--no-owner",
          "--no-privileges",
          "--dbname",
          restoredDatabase,
        ],
        {
          runner: config.postgresRunner,
          ci: config.ci,
          env: {
            ...commonEnvironment,
            ...postgresProcessEnvironment(restoredUrl.toString(), "mundonettech-dr-restore"),
          },
        },
      );
      spawnedProcesses.push(restore);
      const tasks = [
        waitForSuccessfulExit(gpg, "GPG_DECRYPTION_FAILED"),
        waitForSuccessfulExit(restore, "PG_RESTORE_FAILED"),
        pipeline(response.Body, meter.stream, gpg.stdin),
        pipeline(gpg.stdout, restore.stdin),
      ];
      await settleStreamingTasks(
        tasks,
        spawnedProcesses,
        () => {
          response.Body.destroy();
          meter.stream.destroy();
        },
        {
          timeoutMs: config.drillTimeoutMinutes * 60_000,
          timeoutFailureCode: "DR_STALE_RUN",
        },
      );
      if (
        meter.digest() !== manifest.encryptedSha256 ||
        meter.byteSize().toString() !== manifest.byteSize
      ) {
        throw new RecoveryError(
          "BACKUP_HASH_MISMATCH",
          "The encrypted backup digest does not match its manifest.",
        );
      }

      restoredClient = createRecoveryPgClient(restoredUrl.toString(), "mundonettech-dr-verify");
      await restoredClient.connect();
      await reconcileRuntimeDatabasePosture(restoredClient);
      const restoredSchema = await sourceSchemaEvidence(restoredClient);
      if (
        JSON.stringify(restoredSchema.relations) !== JSON.stringify(manifest.relations) ||
        !restoredSchema.rlsTriggerEnabled ||
        !restoredSchema.postgrestFunctionTriggerEnabled
      ) {
        throw new RecoveryError(
          "DR_SCHEMA_MISMATCH",
          "The restored public/auth relations or security event triggers differ from the backup manifest.",
        );
      }
      const requiredMigrations = [...REQUIRED_SCHEMA_MIGRATIONS];
      const migrations = await restoredClient.query(
        `SELECT
          (
            SELECT count(*)::int
            FROM "_prisma_migrations"
            WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
          ) AS applied,
          (
            SELECT count(*)::int
            FROM unnest($1::text[]) AS required(name)
            WHERE NOT EXISTS (
              SELECT 1
              FROM "_prisma_migrations" AS applied_row
              WHERE applied_row."migration_name" = required.name
                AND applied_row."finished_at" IS NOT NULL
                AND applied_row."rolled_back_at" IS NULL
            )
          ) AS missing,
          (
            SELECT count(*)::int
            FROM "_prisma_migrations" AS applied_row
            WHERE applied_row."finished_at" IS NOT NULL
              AND applied_row."rolled_back_at" IS NULL
              AND NOT (applied_row."migration_name" = ANY($1::text[]))
          ) AS unexpected,
          (
            SELECT count(*)::int
            FROM "_prisma_migrations" AS m
            WHERE (m."finished_at" IS NULL AND m."rolled_back_at" IS NULL)
               OR (m."finished_at" IS NOT NULL AND m."rolled_back_at" IS NOT NULL)
               OR (
                 m."finished_at" IS NULL
                 AND m."rolled_back_at" IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1
                   FROM "_prisma_migrations" AS applied
                   WHERE applied."migration_name" = m."migration_name"
                     AND applied."finished_at" IS NOT NULL
                     AND applied."rolled_back_at" IS NULL
                 )
               )
          ) AS unfinished`,
        [requiredMigrations],
      );
      const applied = migrations.rows[0]?.applied ?? 0;
      const missing = migrations.rows[0]?.missing ?? requiredMigrations.length;
      const unexpected = migrations.rows[0]?.unexpected ?? 0;
      const unfinished = migrations.rows[0]?.unfinished ?? 0;
      if (
        applied !== requiredMigrations.length ||
        missing !== 0 ||
        unexpected !== 0 ||
        unfinished !== 0 ||
        (manifest.appliedMigrations !== undefined && applied !== manifest.appliedMigrations)
      ) {
        throw new RecoveryError(
          "DR_MIGRATIONS_INVALID",
          "The restored migration ledger does not match the required migration set.",
        );
      }

      const postureErrors = await verifyRuntimeRolePosture(restoredClient);
      if (postureErrors.length > 0) {
        throw new RecoveryError(
          "DR_RUNTIME_POSTURE_INVALID",
          `Restored database failed runtime privilege posture: ${postureErrors[0]}`,
        );
      }

      const securityPostureErrors = await verifySecurityPosture(
        restoredUrl.toString(),
        restoredClient,
      );
      if (securityPostureErrors.length > 0) {
        throw new RecoveryError(
          "DR_SECURITY_POSTURE_INVALID",
          `Restored database failed complete security posture verification: ${securityPostureErrors[0]}`,
        );
      }

      // Prove operational app_runtime recovery and negative security boundaries on the restored DB.
      await restoredClient.query("BEGIN");
      try {
        await restoredClient.query('SET LOCAL ROLE "app_runtime"');
        const identity = await restoredClient.query(
          `SELECT current_user AS role_name, rolsuper FROM pg_roles WHERE rolname = current_user`,
        );
        if (identity.rows[0]?.role_name !== "app_runtime" || identity.rows[0]?.rolsuper !== false) {
          throw new RecoveryError(
            "DR_RUNTIME_RECOVERY_FAILED",
            "Restored runtime verification did not execute as non-superuser app_runtime.",
          );
        }
        await restoredClient.query('SELECT count(*)::int AS count FROM public."Order"');
        const runtimeMigrations = await restoredClient.query(
          `SELECT count(*)::int AS count FROM public."_prisma_migrations"
           WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`,
        );
        if (runtimeMigrations.rows[0]?.count !== applied) {
          throw new RecoveryError(
            "DR_RUNTIME_RECOVERY_FAILED",
            "app_runtime could not read the restored migration ledger.",
          );
        }
        const forbiddenStatements = [
          'CREATE TEMP TABLE "DrTempProbe" (id integer)',
          "SELECT count(*) FROM auth.users",
          `INSERT INTO public."_prisma_migrations" ("id", "checksum", "migration_name", "applied_steps_count")
           VALUES ('dr-probe', '0', 'dr-probe', 0)`,
          'CREATE TABLE public."DrDdlProbe" (id integer)',
        ];
        for (const [index, statement] of forbiddenStatements.entries()) {
          const savepoint = `dr_probe_${index}`;
          await restoredClient.query(`SAVEPOINT ${savepoint}`);
          let denied = false;
          try {
            await restoredClient.query(statement);
          } catch (probeError) {
            if (probeError && typeof probeError === "object" && probeError.code === "42501") {
              denied = true;
            } else {
              throw probeError;
            }
          } finally {
            await restoredClient.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          }
          if (!denied) {
            throw new RecoveryError(
              "DR_RUNTIME_POSTURE_INVALID",
              `app_runtime was not denied forbidden statement #${index + 1} on the restored database.`,
            );
          }
        }
        // Prove app_runtime cannot redelegate SELECT on Order to anon (PG emits a warning and grants nothing).
        await restoredClient.query("SAVEPOINT dr_probe_redelegate");
        try {
          await restoredClient.query('GRANT SELECT ON public."Order" TO anon');
          const delegated = await restoredClient.query(
            `SELECT has_table_privilege('anon', 'public."Order"', 'SELECT') AS delegated_select`,
          );
          if (delegated.rows[0]?.delegated_select !== false) {
            throw new RecoveryError(
              "DR_RUNTIME_POSTURE_INVALID",
              'app_runtime was able to redelegate SELECT on public."Order" to anon on the restored database.',
            );
          }
        } finally {
          await restoredClient.query("ROLLBACK TO SAVEPOINT dr_probe_redelegate");
        }
      } finally {
        await restoredClient.query("ROLLBACK").catch(() => undefined);
      }
      await restoredClient.end();
      restoredClient = undefined;
      await dropRestoredDatabase(targetAdmin, restoredDatabase, config.drDatabaseUrl);
      restoredDatabase = undefined;
      await targetAdmin.end();
      targetAdmin = undefined;
      const completed = await completeDrillRun(source, {
        id: drillId,
        verifiedRelationCount: restoredSchema.relations.length,
      });
      return { drillId, status: "SUCCEEDED", nextDueAt: completed.nextDueAt };
    } catch (error) {
      await failRunWithFallback(
        source,
        config.databaseUrl,
        "drill",
        drillId,
        recoveryFailureCode(error),
      );
      throw error;
    }
  } finally {
    downloadBody?.destroy?.();
    terminateRecoveryProcesses(spawnedProcesses);
    if (restoredClient) await restoredClient.end().catch(() => undefined);
    if (restoredDatabase) {
      await dropRestoredDatabase(targetAdmin, restoredDatabase, config.drDatabaseUrl).catch(
        () => undefined,
      );
    }
    if (targetAdmin) await targetAdmin.end().catch(() => undefined);
    if (unlock) await unlock().catch(() => undefined);
    await source.end().catch(() => undefined);
    storage.destroy();
    if (temporaryGpgHome) await rm(temporaryGpgHome, { recursive: true, force: true });
  }
}

async function main() {
  try {
    const result = await runDisasterRecoveryDrill({ force: process.argv.includes("--force") });
    console.log(JSON.stringify({ status: result.status, drillId: result.drillId }));
  } catch (error) {
    console.error(`Disaster recovery drill failed (${recoveryFailureCode(error)}).`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
