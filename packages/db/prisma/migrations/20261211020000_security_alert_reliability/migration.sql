ALTER TABLE "SecurityEvent"
  ADD COLUMN "occurrences" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "SecurityEvent_occurrences_positive" CHECK ("occurrences" >= 1);

CREATE FUNCTION "enforce_security_event_history"() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Security event history is immutable' USING ERRCODE = '55000';
  END IF;
  IF (to_jsonb(NEW) - 'occurrences') IS DISTINCT FROM (to_jsonb(OLD) - 'occurrences')
     OR NEW."occurrences" <= OLD."occurrences" THEN
    RAISE EXCEPTION 'Only security event occurrences can increase' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER "SecurityEvent_append_only" ON "SecurityEvent";
CREATE TRIGGER "SecurityEvent_append_only" BEFORE UPDATE OR DELETE ON "SecurityEvent"
FOR EACH ROW EXECUTE FUNCTION "enforce_security_event_history"();

REVOKE ADMIN OPTION FOR "app_runtime_grants" FROM "app_runtime";

DO $$
BEGIN
  EXECUTE format(
    'REVOKE CREATE ON DATABASE %I FROM "app_runtime", "app_runtime_grants"',
    current_database()
  );
END
$$;

REVOKE ALL ON SCHEMA extensions FROM "app_runtime", "app_runtime_grants";

DO $$
BEGIN
  IF to_regprocedure('extensions.unaccent(text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION extensions.unaccent(text) FROM "app_runtime", "app_runtime_grants";
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_extension extension
    JOIN pg_namespace ns ON ns.oid = extension.extnamespace
    WHERE extension.extname = 'pgcrypto' AND ns.nspname <> 'extensions'
  ) THEN
    ALTER EXTENSION pgcrypto SET SCHEMA extensions;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION "immutable_unaccent"(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
  SELECT extensions.unaccent(value);
$$;

REVOKE ALL ON FUNCTION "immutable_unaccent"(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "immutable_unaccent"(text) TO "app_runtime_grants";
