import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import {
  createDatabaseClient,
  OperationsService,
  verifyRuntimeDatabasePrivileges,
} from "../packages/db/dist/index.js";
import { verifySecurityPosture } from "../packages/db/dist/verify-security-posture.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";
import { provisionRuntimeRole } from "../scripts/lib/runtime-role.mjs";

let harness;
let databaseUrl;
let administrator;
let runtime;
let runtimeDatabaseUrl;
let prisma;

before(
  async () => {
    harness = await acquireIsolatedTestDatabase({
      containerName: "mnt-sec-007-runtime-test_mundonettech",
      port: 54428,
    });
    databaseUrl = harness.databaseUrl;
    administrator = new pg.Client({ connectionString: databaseUrl });
    await administrator.connect();
    await administrator.query("CREATE SCHEMA auth");
    await administrator.query("CREATE TABLE auth.users (id uuid PRIMARY KEY)");
    runtimeDatabaseUrl = await provisionRuntimeRole(databaseUrl);
    runtime = new pg.Client({ connectionString: runtimeDatabaseUrl });
    await runtime.connect();
    prisma = createDatabaseClient({ databaseUrl: runtimeDatabaseUrl, maxConnections: 4 });
  },
  { timeout: 240_000 },
);

after(async () => {
  await prisma?.$disconnect();
  await runtime?.end().catch(() => undefined);
  await administrator?.end().catch(() => undefined);
  await harness?.stop();
});

describe("MNT-SEC-007 runtime privilege exploit", () => {
  it("does not connect the application as a PostgreSQL superuser", async () => {
    const identity = await runtime.query(
      `SELECT current_user AS role_name, rolsuper, rolcreatedb, rolcreaterole
       FROM pg_roles WHERE rolname = current_user`,
    );
    assert.equal(identity.rows[0].rolsuper, false);
    assert.equal(identity.rows[0].rolcreatedb, false);
    assert.equal(identity.rows[0].rolcreaterole, false);
  });

  it("cannot create application tables, temp objects, read auth.users, or escalate via pg_temp shadowing", async () => {
    await assert.rejects(runtime.query('CREATE TABLE public."RuntimeDdlExploit" (id integer)'), {
      code: "42501",
    });
    await assert.rejects(runtime.query('CREATE TEMP TABLE "Product" (id uuid)'), {
      code: "42501",
    });
    await assert.rejects(runtime.query('CREATE TEMP VIEW "Category" AS SELECT 1 AS id'), {
      code: "42501",
    });
    await assert.rejects(runtime.query("SELECT * FROM auth.users"), { code: "42501" });
    await assert.rejects(runtime.query("ALTER ROLE anon NOLOGIN"), { code: "42501" });

    // Even if TEMP were temporarily granted, SECURITY DEFINER routines fix pg_temp last and cannot be shadowed.
    await administrator.query(
      `DO $$ BEGIN EXECUTE format('GRANT TEMP ON DATABASE %I TO app_runtime_grants', current_database()); END $$`,
    );
    try {
      assert.ok(
        (await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl)).some((message) =>
          message.includes("must not have TEMP"),
        ),
      );
      await runtime.query('CREATE TEMP TABLE "Product" ("id" uuid PRIMARY KEY)');
      await runtime.query(`
        CREATE FUNCTION pg_temp.escalate() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          EXECUTE 'ALTER ROLE app_runtime SUPERUSER';
          RETURN NEW;
        END;
        $$
      `);
      await runtime.query(
        'CREATE TRIGGER pwn BEFORE UPDATE ON pg_temp."Product" FOR EACH ROW EXECUTE FUNCTION pg_temp.escalate()',
      );
      await runtime.query(
        'INSERT INTO pg_temp."Product" ("id") VALUES (\'00000000-0000-4000-8000-000000000001\'::uuid)',
      );
      await runtime.query(
        "SELECT public.refresh_product_search_vector('00000000-0000-4000-8000-000000000001'::uuid)",
      );
      const afterCall = await runtime.query(
        "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
      );
      assert.equal(afterCall.rows[0].rolsuper, false);
      await runtime.query('DROP TABLE pg_temp."Product"');
      await runtime.query("DROP FUNCTION pg_temp.escalate()");
    } finally {
      await administrator.query(
        `DO $$ BEGIN EXECUTE format('REVOKE TEMP ON DATABASE %I FROM app_runtime_grants', current_database()); END $$`,
      );
    }
  });

  it("passes live runtime verification and the complete security posture", async () => {
    await administrator.query('GRANT REFERENCES ("id") ON public."Customer" TO app_runtime_grants');
    try {
      assert.ok(
        (await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl)).some((message) =>
          message.includes("administrative privileges on Customer"),
        ),
      );
    } finally {
      await administrator.query(
        'REVOKE REFERENCES ("id") ON public."Customer" FROM app_runtime_grants',
      );
    }

    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);
    assert.deepEqual(await verifySecurityPosture(databaseUrl), []);
  });

  it("performs application DML, readiness, and required function calls", async () => {
    const customer = await prisma.customer.create({
      data: { email: "runtime-role@example.test", status: "GUEST" },
    });
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).email,
      "runtime-role@example.test",
    );
    await prisma.customer.update({
      where: { id: customer.id },
      data: { givenName: "Runtime Role" },
    });
    const idempotencyKey = await prisma.idempotencyKey.create({
      data: {
        scope: `runtime-${randomUUID()}`,
        keyHash: randomBytes(32),
        subjectHash: randomBytes(32),
        requestHash: randomBytes(32),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await prisma.idempotencyKey.delete({ where: { id: idempotencyKey.id } });

    const readiness = await runtime.query(
      `SELECT count(*)::int AS count FROM "_prisma_migrations"
       WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`,
    );
    assert.equal(readiness.rows[0].count, 63);
    // OperationsService.synchronizeNotifications must succeed as app_runtime without TEMP privilege.
    await new OperationsService(prisma).synchronizeNotifications();
    const functions = await runtime.query(
      `SELECT available_stock(10, 2, 1) AS stock,
              immutable_unaccent('Añadír') AS normalized,
              validate_gs1_check_digit('4006381333931') AS valid_gtin,
              validate_copilot_output_zero_pii(
                '{"priority":"NORMAL","nextAction":"CONTACT_CUSTOMER","reasonCodes":["READY_TO_CONVERT"],"confidenceBps":9000}'::jsonb
              ) AS safe_output`,
    );
    assert.deepEqual(functions.rows[0], {
      stock: 7,
      normalized: "Anadir",
      valid_gtin: true,
      safe_output: true,
    });
    await assert.rejects(runtime.query("SELECT extensions.digest('x', 'sha256')"), {
      code: "42501",
    });
    await assert.rejects(runtime.query("SELECT extensions.unaccent('x')"), { code: "42501" });
  });

  it("fails live runtime verification on column-level _prisma_migrations grants, non-public schemas, public views, and routine ownership", async () => {
    await administrator.query(
      'GRANT UPDATE ("migration_name") ON "_prisma_migrations" TO app_runtime_grants',
    );
    try {
      assert.ok(
        (await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl)).some((message) =>
          message.includes("_prisma_migrations"),
        ),
      );
    } finally {
      await administrator.query(
        'REVOKE UPDATE ("migration_name") ON "_prisma_migrations" FROM app_runtime_grants',
      );
    }

    await administrator.query('CREATE SCHEMA "vault_probe"');
    await administrator.query('CREATE TABLE "vault_probe"."secrets" (secret text)');
    await administrator.query('GRANT USAGE ON SCHEMA "vault_probe" TO app_runtime_grants');
    await administrator.query(
      'GRANT SELECT ON TABLE "vault_probe"."secrets" TO app_runtime_grants',
    );
    try {
      const errors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      assert.ok(errors.some((message) => message.includes("vault_probe")));
    } finally {
      await administrator.query('DROP SCHEMA "vault_probe" CASCADE');
    }

    await administrator.query('CREATE VIEW public."leaked_auth_view" AS SELECT id FROM auth.users');
    await administrator.query('GRANT SELECT ON public."leaked_auth_view" TO app_runtime_grants');
    try {
      const errors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      assert.ok(errors.some((message) => message.includes("leaked_auth_view")));
    } finally {
      await administrator.query('DROP VIEW public."leaked_auth_view"');
    }

    await administrator.query(
      "ALTER FUNCTION public.available_stock(integer, integer, integer) OWNER TO app_runtime",
    );
    try {
      const errors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      assert.ok(errors.some((message) => message.includes("must not own routine")));
    } finally {
      await administrator.query(
        "ALTER FUNCTION public.available_stock(integer, integer, integer) OWNER TO postgres",
      );
    }

    await administrator.query('GRANT REFERENCES ("id") ON public."Customer" TO app_runtime_grants');
    try {
      assert.ok(
        (await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl)).some((message) =>
          message.includes("administrative privileges on Customer"),
        ),
      );
    } finally {
      await administrator.query(
        'REVOKE REFERENCES ("id") ON public."Customer" FROM app_runtime_grants',
      );
    }

    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);
  });
});
