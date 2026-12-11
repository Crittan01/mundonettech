DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime_grants') THEN
    CREATE ROLE "app_runtime_grants"
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE "app_runtime"
      LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT BYPASSRLS NOREPLICATION;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'app_runtime_grants'
      AND (
        rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit
        OR rolbypassrls OR rolcanlogin OR rolreplication
      )
  ) OR EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'app_runtime'
      AND (
        rolsuper OR rolcreatedb OR rolcreaterole OR NOT rolinherit
        OR NOT rolbypassrls OR NOT rolcanlogin OR rolreplication
      )
  ) THEN
    RAISE EXCEPTION 'Runtime roles have incompatible pre-existing flags';
  END IF;
END
$$;

DO $$
DECLARE
  membership RECORD;
BEGIN
  FOR membership IN
    SELECT member_role.rolname AS member_name, granted_role.rolname AS granted_name
    FROM pg_auth_members auth_membership
    JOIN pg_roles member_role ON member_role.oid = auth_membership.member
    JOIN pg_roles granted_role ON granted_role.oid = auth_membership.roleid
    WHERE member_role.rolname IN ('app_runtime', 'app_runtime_grants')
       OR granted_role.rolname IN ('app_runtime', 'app_runtime_grants')
  LOOP
    IF membership.member_name <> 'app_runtime'
       OR membership.granted_name <> 'app_runtime_grants' THEN
      EXECUTE format(
        'REVOKE %I FROM %I', membership.granted_name, membership.member_name
      );
    END IF;
  END LOOP;
END
$$;

GRANT "app_runtime_grants" TO "app_runtime";

REVOKE ALL ON SCHEMA public FROM "app_runtime", "app_runtime_grants";
GRANT USAGE ON SCHEMA public TO "app_runtime_grants";
REVOKE ALL ON ALL TABLES IN SCHEMA public
  FROM "app_runtime", "app_runtime_grants";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public
  FROM "app_runtime", "app_runtime_grants";
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public
  FROM "app_runtime", "app_runtime_grants";

DO $$
DECLARE
  relation RECORD;
BEGIN
  FOR relation IN
    SELECT cls.oid::regclass::text AS identity
    FROM pg_class cls
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public' AND cls.relkind IN ('r', 'p')
      AND cls.relname <> '_prisma_migrations'
    ORDER BY cls.relname
  LOOP
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO "app_runtime_grants"',
      relation.identity
    );
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA auth FROM "app_runtime", "app_runtime_grants"';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM "app_runtime", "app_runtime_grants"';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth FROM "app_runtime", "app_runtime_grants"';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth FROM "app_runtime", "app_runtime_grants"';
  END IF;
END
$$;

GRANT SELECT ON TABLE "_prisma_migrations" TO "app_runtime_grants";

DO $$
DECLARE
  function_identity TEXT;
BEGIN
  FOREACH function_identity IN ARRAY ARRAY[
    'acquire_idempotency_key(text,bytea,bytea,bytea,timestamp with time zone,timestamp with time zone)',
    'available_stock(integer,integer,integer)',
    'claim_domain_outbox_events(text,text[],integer,timestamp with time zone)',
    'complete_domain_outbox(uuid,text,timestamp with time zone)',
    'complete_idempotency_key(text,bytea,bytea,bytea,"IdempotencyStatus",integer,character varying,character varying,timestamp with time zone)',
    'consume_admin_recovery_code(uuid,bytea,timestamp with time zone)',
    'fail_domain_outbox(uuid,text,character varying,timestamp with time zone)',
    'immutable_unaccent(text)',
    'normalize_redirect_path(text)',
    'purge_expired_idempotency_keys(integer,timestamp with time zone)',
    'refresh_product_search_vector(uuid)',
    'retry_domain_outbox(uuid,text,timestamp with time zone,character varying,timestamp with time zone)',
    'validate_copilot_output_zero_pii(jsonb)',
    'validate_gs1_check_digit(text)'
  ] LOOP
    IF to_regprocedure(function_identity) IS NULL THEN
      RAISE EXCEPTION 'Required runtime function is missing: %', function_identity;
    END IF;
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION %s TO "app_runtime_grants"', function_identity
    );
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    GRANT USAGE ON SCHEMA extensions TO "app_runtime_grants";
  END IF;
  IF to_regprocedure('extensions.unaccent(text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION extensions.unaccent(text) TO "app_runtime_grants";
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM "app_runtime"',
    current_user
  );
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_runtime_grants"',
    current_user
  );
END
$$;

CREATE OR REPLACE FUNCTION "enforce_rls_on_new_table"() RETURNS event_trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  command RECORD;
BEGIN
  FOR command IN
    SELECT command_tag, object_type, object_identity, schema_name
    FROM pg_event_trigger_ddl_commands()
    WHERE schema_name = 'public'
  LOOP
    IF command.object_type = 'table' AND command.command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') THEN
      IF command.object_identity !~ '(^|\.)"?_prisma_migrations"?$' THEN
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', command.object_identity);
        EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', command.object_identity);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime', command.object_identity);
        EXECUTE format('REVOKE MAINTAIN ON TABLE %s FROM PUBLIC, anon, authenticated, service_role', command.object_identity);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO app_runtime_grants', command.object_identity);
      END IF;
    ELSIF command.object_type IN ('view', 'materialized view', 'foreign table')
      AND command.command_tag IN ('CREATE VIEW', 'CREATE MATERIALIZED VIEW', 'CREATE FOREIGN TABLE') THEN
      EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
      EXECUTE format('REVOKE MAINTAIN ON TABLE %s FROM PUBLIC, anon, authenticated, service_role', command.object_identity);
    ELSIF command.object_type = 'sequence'
      AND command.command_tag IN ('CREATE SEQUENCE', 'CREATE TABLE') THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
    END IF;
  END LOOP;
END;
$$;
