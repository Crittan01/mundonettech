import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import {
  createDatabaseClient,
  OperationsService,
  REQUIRED_SCHEMA_MIGRATIONS,
  verifyRuntimeDatabasePrivileges,
} from "../packages/db/dist/index.js";
import { verifySecurityPosture } from "../packages/db/dist/verify-security-posture.js";
import { acquireIsolatedTestDatabase } from "../scripts/lib/postgres-test-harness.mjs";
import { sourceSchemaEvidence } from "../scripts/lib/recovery-evidence.mjs";
import {
  provisionRuntimeRole,
  reconcileRuntimeDatabasePosture,
} from "../scripts/lib/runtime-role.mjs";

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
      // MNT-SEC-007 A/B proof: give pg_temp."Product" every column read/written by refresh_product_search_vector.
      await runtime.query(`
        CREATE TEMP TABLE "Product" (
          "id" uuid PRIMARY KEY,
          "brandId" uuid,
          "name" text NOT NULL DEFAULT 'Shadow',
          "shortDescription" text,
          "searchVector" tsvector
        )
      `);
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
        `INSERT INTO pg_temp."Product" ("id", "brandId", "name", "shortDescription")
         VALUES ('00000000-0000-4000-8000-000000000001'::uuid, NULL, 'Shadow', 'Exploit')`,
      );

      // A-side (control): vulnerable SECURITY DEFINER with search_path = pg_catalog, public MUST escalate app_runtime.
      await administrator.query(`
        CREATE FUNCTION public._ab_vulnerable_refresh_product_search_vector(p_product_id uuid)
        RETURNS void
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = pg_catalog, public
        AS $$
        DECLARE
          v_brand_id uuid;
        BEGIN
          SELECT "brandId" INTO v_brand_id FROM "Product" WHERE "id" = p_product_id;
          UPDATE "Product" product
          SET "searchVector" = to_tsvector('simple', coalesce(product."name", '') || ' ' || coalesce(product."shortDescription", ''))
          WHERE product."id" = p_product_id;
        END;
        $$;
        GRANT EXECUTE ON FUNCTION public._ab_vulnerable_refresh_product_search_vector(uuid) TO app_runtime_grants;
      `);
      try {
        await runtime.query(
          "SELECT public._ab_vulnerable_refresh_product_search_vector('00000000-0000-4000-8000-000000000001'::uuid)",
        );
        const escalated = await runtime.query(
          "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
        );
        assert.equal(escalated.rows[0].rolsuper, true);
      } finally {
        await administrator.query("ALTER ROLE app_runtime NOSUPERUSER");
        await administrator.query(
          "DROP FUNCTION IF EXISTS public._ab_vulnerable_refresh_product_search_vector(uuid)",
        );
      }

      // B-side (production): hardened refresh_product_search_vector (pg_temp last) MUST NOT fire pg_temp.escalate().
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
    assert.equal(readiness.rows[0].count, REQUIRED_SCHEMA_MIGRATIONS.length);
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

  it("MNT-SEC-007: keeps _prisma_migrations read-only for app_runtime even if recreated under default ALL privileges", async () => {
    const savedRows = (
      await administrator.query(
        'SELECT * FROM public."_prisma_migrations" ORDER BY "started_at" ASC, "id" ASC',
      )
    ).rows;
    const savedDef = (
      await administrator.query(
        `SELECT pg_get_constraintdef(con.oid) AS def FROM pg_constraint con
         JOIN pg_class cls ON cls.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = cls.relnamespace
         WHERE ns.nspname = 'public' AND cls.relname = '_prisma_migrations'`,
      )
    ).rows;
    assert.ok(savedDef.length >= 1);
    await administrator.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO "app_runtime_grants"',
    );
    try {
      await administrator.query('DROP TABLE public."_prisma_migrations"');
      await administrator.query(`
        CREATE TABLE public."_prisma_migrations" (
          "id" VARCHAR(36) PRIMARY KEY NOT NULL,
          "checksum" VARCHAR(64) NOT NULL,
          "finished_at" TIMESTAMPTZ,
          "migration_name" VARCHAR(255) NOT NULL,
          "logs" TEXT,
          "rolled_back_at" TIMESTAMPTZ,
          "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "applied_steps_count" INTEGER NOT NULL DEFAULT 0
        )
      `);
      for (const row of savedRows) {
        await administrator.query(
          `INSERT INTO public."_prisma_migrations"
            ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            row.id,
            row.checksum,
            row.finished_at,
            row.migration_name,
            row.logs,
            row.rolled_back_at,
            row.started_at,
            row.applied_steps_count,
          ],
        );
      }

      // app_runtime MUST be denied INSERT/UPDATE/DELETE/REFERENCES/TRUNCATE immediately after recreation
      await assert.rejects(
        runtime.query(
          `INSERT INTO public."_prisma_migrations" ("id", "checksum", "migration_name", "applied_steps_count")
           VALUES ('exploit-id', '0', 'exploit_migration', 0)`,
        ),
        { code: "42501" },
      );
      const countCheck = await runtime.query(
        'SELECT count(*)::int AS count FROM public."_prisma_migrations"',
      );
      assert.equal(countCheck.rows[0].count, savedRows.length);
    } finally {
      await administrator.query(
        'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM "app_runtime_grants"',
      );
      await administrator.query(
        'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_runtime_grants"',
      );
      await administrator.query(
        'REVOKE ALL ON TABLE public."_prisma_migrations" FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants',
      );
      await administrator.query(
        'GRANT SELECT ON TABLE public."_prisma_migrations" TO app_runtime_grants',
      );
    }
    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);
  });

  it("MNT-SEC-007: detects WITH GRANT OPTION, global default ACLs, and dropped PostgREST event trigger with A/B redelegation proof", async () => {
    // 1. A/B WITH GRANT OPTION + live redelegation proof
    await administrator.query('GRANT SELECT ON public."Order" TO app_runtime WITH GRANT OPTION');
    try {
      const runtimeGrantErrors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      const postureGrantErrors = await verifySecurityPosture(databaseUrl);
      assert.ok(
        runtimeGrantErrors.some(
          (msg) => msg.includes("WITH GRANT OPTION") && msg.includes("Order"),
        ),
        `expected runtime WITH GRANT OPTION error on Order; got ${JSON.stringify(runtimeGrantErrors)}`,
      );
      assert.ok(
        postureGrantErrors.some(
          (msg) => msg.includes("WITH GRANT OPTION") && msg.includes("Order"),
        ),
        `expected posture WITH GRANT OPTION error on Order; got ${JSON.stringify(postureGrantErrors)}`,
      );
      // A-side: while WITH GRANT OPTION is present, app_runtime can redelegate SELECT on Order to anon
      await runtime.query('GRANT SELECT ON public."Order" TO anon');
      const delegated = await administrator.query(
        `SELECT has_table_privilege('anon', 'public."Order"', 'SELECT') AS allowed`,
      );
      assert.equal(delegated.rows[0].allowed, true);
    } finally {
      await administrator.query('REVOKE ALL ON public."Order" FROM app_runtime CASCADE');
      await administrator.query('REVOKE ALL ON public."Order" FROM anon CASCADE');
      await reconcileRuntimeDatabasePosture(administrator);
    }
    // B-side: after reconciliation, PostgreSQL emits a warning and grants NOTHING when app_runtime attempts redelegation
    await runtime.query('GRANT SELECT ON public."Order" TO anon');
    assert.equal(
      (
        await administrator.query(
          `SELECT has_table_privilege('anon', 'public."Order"', 'SELECT') AS allowed,
                  has_table_privilege('app_runtime', 'public."Order"', 'SELECT WITH GRANT OPTION') AS grantable`,
        )
      ).rows[0].allowed,
      false,
    );
    assert.equal(
      (
        await administrator.query(
          `SELECT has_table_privilege('app_runtime', 'public."Order"', 'SELECT WITH GRANT OPTION') AS grantable`,
        )
      ).rows[0].grantable,
      false,
    );

    // Also verify WITH GRANT OPTION on column, schema, database, and function via app_runtime_grants
    await administrator.query(
      'GRANT SELECT ("id") ON public."Customer" TO app_runtime_grants WITH GRANT OPTION',
    );
    await administrator.query(
      "GRANT USAGE ON SCHEMA public TO app_runtime_grants WITH GRANT OPTION",
    );
    await administrator.query(
      `DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_runtime_grants WITH GRANT OPTION', current_database()); END $$`,
    );
    await administrator.query(
      "GRANT EXECUTE ON FUNCTION public.available_stock(integer, integer, integer) TO app_runtime_grants WITH GRANT OPTION",
    );
    try {
      const errors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      assert.ok(
        errors.some((msg) => msg.includes("WITH GRANT OPTION") && msg.includes("Customer")),
      );
      assert.ok(errors.some((msg) => msg.includes("WITH GRANT OPTION") && msg.includes("public")));
      assert.ok(
        errors.some((msg) => msg.includes("WITH GRANT OPTION") && msg.includes("database")),
      );
      assert.ok(
        errors.some((msg) => msg.includes("WITH GRANT OPTION") && msg.includes("available_stock")),
      );
    } finally {
      await reconcileRuntimeDatabasePosture(administrator);
    }
    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);

    // 2. Global ALTER DEFAULT PRIVILEGES (defaclnamespace = 0) and is_grantable default ACLs
    await administrator.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON TABLES TO app_runtime",
    );
    await administrator.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON TABLES TO PUBLIC",
    );
    await administrator.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO app_runtime_grants WITH GRANT OPTION",
    );
    try {
      const runtimeDefaultErrors = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      const postureDefaultErrors = await verifySecurityPosture(databaseUrl);
      assert.ok(
        runtimeDefaultErrors.some((msg) => msg.includes("<global>") && msg.includes("app_runtime")),
        `expected global default ACL error for app_runtime; got ${JSON.stringify(runtimeDefaultErrors)}`,
      );
      assert.ok(
        runtimeDefaultErrors.some((msg) => msg.includes("<global>") && msg.includes("PUBLIC")),
        `expected global default ACL error for PUBLIC; got ${JSON.stringify(runtimeDefaultErrors)}`,
      );
      assert.ok(
        runtimeDefaultErrors.some(
          (msg) => msg.includes("WITH GRANT OPTION") && msg.includes("app_runtime_grants"),
        ),
        `expected grantable default ACL error; got ${JSON.stringify(runtimeDefaultErrors)}`,
      );
      assert.ok(
        postureDefaultErrors.some((msg) => msg.includes("<global>") && msg.includes("app_runtime")),
      );
      assert.ok(
        postureDefaultErrors.some((msg) => msg.includes("<global>") && msg.includes("PUBLIC")),
      );
    } finally {
      await reconcileRuntimeDatabasePosture(administrator);
    }
    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);
    assert.deepEqual(await verifySecurityPosture(databaseUrl), []);

    // 3. Dropped revoke_postgrest_on_new_function event trigger must fail runtime posture, full posture, and DR schema evidence
    await administrator.query("DROP EVENT TRIGGER revoke_postgrest_on_new_function");
    try {
      const runtimeErrorsAfterDrop = await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl);
      const postureErrorsAfterDrop = await verifySecurityPosture(databaseUrl);
      const schemaEvidenceAfterDrop = await sourceSchemaEvidence(administrator);
      assert.ok(
        runtimeErrorsAfterDrop.some((msg) => msg.includes("revoke_postgrest_on_new_function")),
        `expected runtime trigger error; got ${JSON.stringify(runtimeErrorsAfterDrop)}`,
      );
      assert.ok(
        postureErrorsAfterDrop.some((msg) => msg.includes("revoke_postgrest_on_new_function")),
      );
      assert.equal(schemaEvidenceAfterDrop.rlsTriggerEnabled, false);
      assert.equal(schemaEvidenceAfterDrop.postgrestFunctionTriggerEnabled, false);
    } finally {
      await administrator.query(`
        CREATE EVENT TRIGGER revoke_postgrest_on_new_function
        ON ddl_command_end
        WHEN TAG IN ('CREATE FUNCTION', 'CREATE PROCEDURE', 'CREATE AGGREGATE')
        EXECUTE FUNCTION public.revoke_postgrest_on_new_function()
      `);
    }
    assert.deepEqual(await verifyRuntimeDatabasePrivileges(runtimeDatabaseUrl), []);
    assert.deepEqual(await verifySecurityPosture(databaseUrl), []);
  });
});
