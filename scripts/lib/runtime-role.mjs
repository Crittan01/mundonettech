import { randomBytes } from "node:crypto";

import pg from "pg";

import { REQUIRED_RUNTIME_FUNCTIONS } from "../../packages/db/dist/index.js";

/**
 * Idempotently reapplies least-privilege runtime roles, database/schema/table/function ACLs,
 * and PostgREST revocations — required after `--no-owner --no-privileges` restores.
 */
export async function reconcileRuntimeDatabasePosture(
  client,
  { runtimeFunctions = REQUIRED_RUNTIME_FUNCTIONS } = {},
) {
  await client.query(`
    DO $$
    DECLARE
      baseline_role text;
    BEGIN
      FOREACH baseline_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = baseline_role) THEN
          EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION',
            baseline_role
          );
        END IF;
      END LOOP;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime_grants') THEN
        CREATE ROLE "app_runtime_grants"
          NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;
      ELSE
        ALTER ROLE "app_runtime_grants"
          NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        CREATE ROLE "app_runtime"
          LOGIN INHERIT BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
      ELSE
        ALTER ROLE "app_runtime"
          LOGIN INHERIT BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
      END IF;
      GRANT "app_runtime_grants" TO "app_runtime";
      REVOKE ADMIN OPTION FOR "app_runtime_grants" FROM "app_runtime";
    END
    $$;
  `);

  await client.query(`
    DO $$
    DECLARE
      postgrest_role text;
      schema_rec record;
      rel_rec record;
      default_rec record;
    BEGIN
      EXECUTE format(
        'REVOKE ALL ON DATABASE %I FROM "app_runtime", "app_runtime_grants" CASCADE',
        current_database()
      );
      EXECUTE format(
        'REVOKE TEMP, CREATE ON DATABASE %I FROM PUBLIC CASCADE',
        current_database()
      );
      EXECUTE format(
        'REVOKE GRANT OPTION FOR ALL ON DATABASE %I FROM PUBLIC CASCADE',
        current_database()
      );
      EXECUTE format(
        'GRANT CONNECT ON DATABASE %I TO "app_runtime_grants"',
        current_database()
      );

      REVOKE ALL ON SCHEMA public FROM PUBLIC, "app_runtime", "app_runtime_grants" CASCADE;
      GRANT USAGE ON SCHEMA public TO "app_runtime_grants";

      FOREACH postgrest_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'authenticator'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = postgrest_role) THEN
          EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I CASCADE', postgrest_role);
          EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I CASCADE', postgrest_role);
          EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I CASCADE', postgrest_role);
          EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I CASCADE', postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TABLES FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SEQUENCES FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON FUNCTIONS FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TYPES FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SCHEMAS FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', current_user, postgrest_role);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TYPES FROM %I', current_user, postgrest_role);
        END IF;
      END LOOP;

      FOR schema_rec IN
        SELECT nspname FROM pg_namespace
        WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('information_schema', 'public')
      LOOP
        EXECUTE format('REVOKE ALL ON SCHEMA %I FROM "app_runtime", "app_runtime_grants"', schema_rec.nspname);
        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM "app_runtime", "app_runtime_grants"', schema_rec.nspname);
        EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM "app_runtime", "app_runtime_grants"', schema_rec.nspname);
        EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM "app_runtime", "app_runtime_grants"', schema_rec.nspname);
        IF schema_rec.nspname = 'auth' THEN
          EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', schema_rec.nspname);
          EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC', schema_rec.nspname);
          EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC', schema_rec.nspname);
          EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC', schema_rec.nspname);
        END IF;
      END LOOP;

      FOR rel_rec IN
        SELECT cls.relname, cls.relkind
        FROM pg_class cls
        JOIN pg_namespace ns ON ns.oid = cls.relnamespace
        WHERE ns.nspname = 'public' AND cls.relkind IN ('r', 'p', 'v', 'm', 'f')
      LOOP
        EXECUTE format(
          'REVOKE ALL ON TABLE public.%I FROM PUBLIC, "app_runtime", "app_runtime_grants" CASCADE',
          rel_rec.relname
        );
        EXECUTE format(
          'REVOKE MAINTAIN ON TABLE public.%I FROM PUBLIC, "app_runtime", "app_runtime_grants" CASCADE',
          rel_rec.relname
        );
        IF rel_rec.relkind IN ('r', 'p') THEN
          IF rel_rec.relname = '_prisma_migrations' THEN
            EXECUTE format(
              'GRANT SELECT ON TABLE public.%I TO "app_runtime_grants"',
              rel_rec.relname
            );
          ELSE
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rel_rec.relname);
            EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', rel_rec.relname);
            EXECUTE format(
              'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO "app_runtime_grants"',
              rel_rec.relname
            );
          END IF;
        END IF;
      END LOOP;

      REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, "app_runtime", "app_runtime_grants" CASCADE;
      REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, "app_runtime", "app_runtime_grants" CASCADE;

      FOR default_rec IN
        SELECT DISTINCT grantor.rolname AS grantor_name, ns.nspname AS schema_name
        FROM pg_default_acl default_acl
        JOIN pg_roles grantor ON grantor.oid = default_acl.defaclrole
        LEFT JOIN pg_namespace ns ON ns.oid = default_acl.defaclnamespace
        WHERE grantor.rolname <> 'supabase_admin'
          AND (
            default_acl.defaclnamespace = 0
            OR (ns.nspname NOT LIKE 'pg_%' AND ns.nspname <> 'information_schema')
          )
      LOOP
        IF default_rec.schema_name IS NULL THEN
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TABLES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SEQUENCES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON FUNCTIONS FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TYPES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SCHEMAS FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name);
        ELSE
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON TABLES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name, default_rec.schema_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name, default_rec.schema_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name, default_rec.schema_name);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I REVOKE ALL ON TYPES FROM PUBLIC, "app_runtime", "app_runtime_grants"', default_rec.grantor_name, default_rec.schema_name);
        END IF;
      END LOOP;

      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TABLES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SEQUENCES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON FUNCTIONS FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TYPES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SCHEMAS FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TYPES FROM PUBLIC, "app_runtime", "app_runtime_grants"', current_user);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_runtime_grants"', current_user);
    END
    $$;
  `);

  const { rows: grantRows } = await client.query(
    `SELECT
       req.fn_identity,
       (p.oid IS NOT NULL AND n.oid IS NOT NULL) AS exists_in_public,
       CASE
         WHEN p.oid IS NOT NULL AND n.oid IS NOT NULL THEN format(
           'GRANT EXECUTE ON FUNCTION %I.%I(%s) TO "app_runtime_grants"',
           n.nspname,
           p.proname,
           pg_get_function_identity_arguments(p.oid)
         )
         ELSE NULL
       END AS grant_sql
     FROM unnest($1::text[]) AS req(fn_identity)
     LEFT JOIN pg_proc p ON p.oid = to_regprocedure(req.fn_identity)
     LEFT JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'`,
    [[...runtimeFunctions]],
  );
  for (const row of grantRows) {
    if (!row.exists_in_public || !row.grant_sql) {
      throw new Error(`Required runtime function is missing after restore: ${row.fn_identity}`);
    }
    await client.query(row.grant_sql);
  }
}

export async function provisionRuntimeRole(administratorUrl, suppliedPassword) {
  const password = suppliedPassword ?? randomBytes(32).toString("base64url");
  if (
    typeof password !== "string" ||
    password.length < 32 ||
    password.length > 128 ||
    [...password].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127;
    })
  ) {
    throw new Error("RUNTIME_DATABASE_PASSWORD must contain 32 to 128 printable characters.");
  }
  const client = new pg.Client({
    connectionString: administratorUrl,
    connectionTimeoutMillis: 5_000,
  });
  try {
    await client.connect();
    const role = await client.query(
      "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'app_runtime'",
    );
    if (!role.rows[0]?.rolcanlogin) {
      throw new Error("Apply the runtime role migration before provisioning credentials.");
    }
    const quoted = await client.query("SELECT quote_literal($1) AS value", [password]);
    await client.query(`ALTER ROLE "app_runtime" WITH LOGIN PASSWORD ${quoted.rows[0].value}`);
    await reconcileRuntimeDatabasePosture(client);
    const runtimeUrl = new URL(administratorUrl);
    runtimeUrl.username = "app_runtime";
    runtimeUrl.password = password;
    return runtimeUrl.toString();
  } catch {
    throw new Error("Runtime role credentials could not be provisioned.");
  } finally {
    await client.end().catch(() => undefined);
  }
}
