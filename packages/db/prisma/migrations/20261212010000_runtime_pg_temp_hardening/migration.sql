DO $$
BEGIN
  EXECUTE format(
    'REVOKE TEMP, CREATE ON DATABASE %I FROM PUBLIC, "app_runtime", "app_runtime_grants"',
    current_database()
  );
END
$$;

DO $$
DECLARE
  routine_record RECORD;
BEGIN
  FOR routine_record IN
    SELECT proc.oid::regprocedure AS signature
    FROM pg_proc proc
    JOIN pg_namespace ns ON ns.oid = proc.pronamespace
    WHERE ns.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_depend dependency
        JOIN pg_extension extension ON extension.oid = dependency.refobjid
        WHERE dependency.classid = 'pg_proc'::regclass
          AND dependency.objid = proc.oid
          AND dependency.deptype = 'e'
          AND dependency.refclassid = 'pg_extension'::regclass
      )
    ORDER BY proc.oid::regprocedure::text
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp',
      routine_record.signature
    );
  END LOOP;
END
$$;
