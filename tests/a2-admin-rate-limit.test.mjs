import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import {
  AdminOperationRateLimitError,
  OperationRateLimitError,
  consumeAdminOperationRateLimit,
  consumeOperationRateLimit,
  createDatabaseClient,
  purgeExpiredOperationRateLimits,
} from "../packages/db/dist/index.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";

let harness;
let sql;
let first;
let second;
const actorId = randomUUID();
const ipHash = randomBytes(32);

function options(overrides = {}) {
  return {
    operation: "crm.duplicates.detect",
    actorAdminUserId: actorId,
    ipHash,
    limit: 20,
    windowSeconds: 60,
    throwOnLimit: false,
    ...overrides,
  };
}

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "a2-admin-rate-limit-test_mundonettech",
      port: 54428,
    });
    sql = new pg.Client({ connectionString: harness.databaseUrl });
    await sql.connect();
    first = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 5 });
    second = createDatabaseClient({ databaseUrl: harness.databaseUrl, maxConnections: 5 });
  },
  { timeout: 240_000 },
);

after(async () => {
  if (first) await first.$disconnect();
  if (second) await second.$disconnect();
  if (sql) await sql.end();
  if (harness) await harness.stop();
});

describe("A2 — cuota administrativa persistente y distribuida", () => {
  it("serializa dos instancias concurrentes y devuelve Retry-After exacto", async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        consumeAdminOperationRateLimit(index % 2 === 0 ? first : second, options()),
      ),
    );
    assert.equal(results.filter((result) => result.allowed).length, 20);
    const rejected = results.filter((result) => !result.allowed);
    assert.equal(rejected.length, 20);
    assert.ok(rejected.every((result) => result.retryAfterSeconds >= 1));
    assert.ok(rejected.every((result) => result.retryAfterSeconds <= 60));
    assert.ok(rejected.every((result) => result.remaining === 0));
    const stored = await sql.query(
      `SELECT "count", "subjectType", "subjectHash", "ipHash" FROM "OperationRateLimit"
       WHERE "operation" = 'crm.duplicates.detect'`,
    );
    assert.equal(stored.rows.length, 1);
    assert.equal(stored.rows[0].count, 40);
    assert.equal(stored.rows[0].subjectType, "ADMIN_USER");
    assert.equal(stored.rows[0].subjectHash.length, 32);
    assert.equal(stored.rows[0].ipHash.length, 32);
    assert.notEqual(stored.rows[0].subjectHash.toString("utf8"), actorId);
  });

  it("separa operación y actor, bloquea rotación de IP en ADMIN_USER y lanza error fail-closed", async () => {
    const base = { limit: 1, windowSeconds: 60, actorAdminUserId: randomUUID() };
    assert.equal((await consumeAdminOperationRateLimit(first, options(base))).allowed, true);
    assert.equal(
      (await consumeAdminOperationRateLimit(second, options({ ...base, ipHash: randomBytes(32) })))
        .allowed,
      false,
    );
    assert.equal(
      (
        await consumeAdminOperationRateLimit(
          second,
          options({ ...base, actorAdminUserId: randomUUID() }),
        )
      ).allowed,
      true,
    );
    assert.equal(
      (
        await consumeAdminOperationRateLimit(
          second,
          options({ ...base, operation: "lifecycle.segment.refresh" }),
        )
      ).allowed,
      true,
    );
    await assert.rejects(
      consumeAdminOperationRateLimit(first, { ...options(base), throwOnLimit: true }),
      (error) =>
        error instanceof AdminOperationRateLimitError &&
        error.retryAfterSeconds >= 1 &&
        error.remaining === 0,
    );
    await assert.rejects(
      consumeAdminOperationRateLimit(first, options({ ipHash: randomBytes(31) })),
      TypeError,
    );
    await assert.rejects(
      consumeAdminOperationRateLimit(
        {
          $queryRaw: async () => {
            throw new Error("database unavailable");
          },
        },
        options(),
      ),
      /database unavailable/,
    );
  });

  it("comparte buckets ORDER entre instancias y frena rotación de pedidos con sujeto IP", async () => {
    const orderId = randomUUID();
    const orderOptions = {
      operation: "payments.wompi.verify.order",
      subject: { type: "ORDER", orderId },
      ipHash,
      limit: 3,
      windowSeconds: 60,
      throwOnLimit: false,
    };
    const concurrent = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        consumeOperationRateLimit(index % 2 === 0 ? first : second, orderOptions),
      ),
    );
    assert.equal(concurrent.filter((result) => result.allowed).length, 3);
    assert.equal(concurrent.filter((result) => !result.allowed).length, 5);
    assert.ok(
      concurrent
        .filter((result) => !result.allowed)
        .every((result) => result.retryAfterSeconds > 0),
    );
    assert.equal(
      (
        await consumeOperationRateLimit(first, {
          ...orderOptions,
          subject: { type: "ORDER", orderId: randomUUID() },
        })
      ).allowed,
      true,
    );
    assert.equal(
      (await consumeOperationRateLimit(first, { ...orderOptions, ipHash: randomBytes(32) }))
        .allowed,
      true,
    );
    const globalOrderOptions = {
      operation: "payments.wompi.verify.order.global",
      subject: { type: "ORDER", orderId: randomUUID() },
      ipHash,
      scope: "subject",
      limit: 1,
      windowSeconds: 60,
      throwOnLimit: false,
    };
    assert.equal((await consumeOperationRateLimit(first, globalOrderOptions)).allowed, true);
    assert.equal(
      (await consumeOperationRateLimit(second, { ...globalOrderOptions, ipHash: randomBytes(32) }))
        .allowed,
      false,
    );

    const globalResults = [];
    for (let index = 0; index < 6; index += 1) {
      const perOrder = await consumeOperationRateLimit(first, {
        ...orderOptions,
        subject: { type: "ORDER", orderId: randomUUID() },
        limit: 1,
      });
      assert.equal(perOrder.allowed, true);
      globalResults.push(
        await consumeOperationRateLimit(second, {
          operation: "payments.wompi.verify.ip",
          subject: { type: "IP" },
          ipHash,
          limit: 3,
          windowSeconds: 60,
          throwOnLimit: false,
        }),
      );
    }
    assert.equal(globalResults.filter((result) => result.allowed).length, 3);
    assert.equal(globalResults.filter((result) => !result.allowed).length, 3);
    await assert.rejects(
      consumeOperationRateLimit(first, {
        operation: "payments.wompi.verify.ip",
        subject: { type: "IP" },
        ipHash,
        limit: 3,
        windowSeconds: 60,
      }),
      (error) => error instanceof OperationRateLimitError && error.retryAfterSeconds > 0,
    );
    await assert.rejects(
      consumeOperationRateLimit(first, {
        operation: "payments.wompi.verify.ip",
        subject: { type: "IP" },
        ipHash: randomBytes(31),
        limit: 3,
        windowSeconds: 60,
      }),
      TypeError,
    );
  });

  it("comparte sujetos HMAC entre clientes e IPs sin almacenar el identificador original", async () => {
    const subjectHash = randomBytes(32);
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        consumeOperationRateLimit(index % 2 === 0 ? first : second, {
          operation: "checkout.confirm.identity",
          subject: { type: "SUBJECT", subjectHash },
          ipHash: randomBytes(32),
          limit: 5,
          windowSeconds: 60,
          throwOnLimit: false,
        }),
      ),
    );
    assert.equal(results.filter((result) => result.allowed).length, 5);
    assert.equal(results.filter((result) => !result.allowed).length, 7);
    const buckets = await sql.query(
      `SELECT "count", "subjectHash", "ipHash" FROM "OperationRateLimit"
       WHERE "operation" = 'checkout.confirm.identity'`,
    );
    assert.equal(buckets.rows.length, 1);
    assert.equal(buckets.rows[0].count, 12);
    assert.equal(Buffer.compare(buckets.rows[0].subjectHash, subjectHash), 0);
    assert.equal(Buffer.compare(buckets.rows[0].ipHash, Buffer.alloc(32)), 0);
    assert.equal(
      (
        await consumeOperationRateLimit(second, {
          operation: "checkout.confirm.identity",
          subject: { type: "SUBJECT", subjectHash: randomBytes(32) },
          ipHash,
          limit: 5,
          windowSeconds: 60,
          throwOnLimit: false,
        })
      ).allowed,
      true,
    );
  });

  it("coordina buckets SUBJECT e IP entre procesos Node independientes", async () => {
    const subjectHash = randomBytes(32);
    const processIpHash = randomBytes(32);
    const moduleUrl = new URL("../packages/db/dist/index.js", import.meta.url).href;
    const source = `
      import { randomBytes } from "node:crypto";
      import { consumeOperationRateLimit, createDatabaseClient } from ${JSON.stringify(moduleUrl)};
      const db = createDatabaseClient({ databaseUrl: process.env.DATABASE_URL, maxConnections: 2 });
      let allowed = 0;
      let ipAllowed = 0;
      try {
        for (let index = 0; index < 6; index += 1) {
          const result = await consumeOperationRateLimit(db, {
            operation: "checkout.confirm.process",
            subject: { type: "SUBJECT", subjectHash: Buffer.from(process.argv[1], "hex") },
            ipHash: randomBytes(32),
            limit: 5,
            windowSeconds: 60,
            throwOnLimit: false,
          });
          if (result.allowed) allowed += 1;
          const ipResult = await consumeOperationRateLimit(db, {
            operation: "webhooks.wompi.process",
            subject: { type: "IP" },
            ipHash: Buffer.from(process.argv[2], "hex"),
            limit: 5,
            windowSeconds: 60,
            throwOnLimit: false,
          });
          if (ipResult.allowed) ipAllowed += 1;
        }
      } finally {
        await db.$disconnect();
      }
      console.log(JSON.stringify({ allowed, ipAllowed }));
    `;
    const execute = () =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            source,
            subjectHash.toString("hex"),
            processIpHash.toString("hex"),
          ],
          {
            env: { ...process.env, DATABASE_URL: harness.databaseUrl },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => {
          stdout += String(chunk);
        });
        child.stderr.on("data", (chunk) => {
          stderr += String(chunk);
        });
        child.once("error", reject);
        child.once("close", (code) => {
          if (code !== 0) {
            reject(new Error(`Rate-limit child failed (${code}): ${stderr}`));
            return;
          }
          resolve(JSON.parse(stdout));
        });
      });
    const results = await Promise.all([execute(), execute()]);
    assert.equal(
      results.reduce((sum, result) => sum + result.allowed, 0),
      5,
    );
    assert.equal(
      results.reduce((sum, result) => sum + result.ipAllowed, 0),
      5,
    );
    const bucket = await sql.query(
      `SELECT "count" FROM "OperationRateLimit" WHERE "operation" = 'checkout.confirm.process'`,
    );
    assert.equal(bucket.rows.length, 1);
    assert.equal(bucket.rows[0].count, 12);
    const ipBucket = await sql.query(
      `SELECT "count" FROM "OperationRateLimit" WHERE "operation" = 'webhooks.wompi.process'`,
    );
    assert.equal(ipBucket.rows.length, 1);
    assert.equal(ipBucket.rows[0].count, 12);
  });

  it("purga expirados por lotes y mantiene RLS/Data API deny-by-default", async () => {
    await sql.query(
      `UPDATE "OperationRateLimit" SET
        "windowStartedAt" = "windowStartedAt" - INTERVAL '2 hours',
        "expiresAt" = "expiresAt" - INTERVAL '2 hours'`,
    );
    const purged = await purgeExpiredOperationRateLimits(first, 1000);
    assert.ok(purged >= 5);
    const remaining = await sql.query(
      `SELECT count(*)::int AS count FROM "OperationRateLimit" WHERE "expiresAt" <= CURRENT_TIMESTAMP`,
    );
    assert.equal(remaining.rows[0].count, 0);
    const posture = await sql.query(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = '"OperationRateLimit"'::regclass`,
    );
    assert.deepEqual(posture.rows[0], { relrowsecurity: true, relforcerowsecurity: true });
    for (const role of ["anon", "authenticated", "service_role"]) {
      const privileges = await sql.query(
        `SELECT has_table_privilege($1, '"OperationRateLimit"', 'SELECT') AS allowed`,
        [role],
      );
      assert.equal(privileges.rows[0].allowed, false);
    }
  });
});
