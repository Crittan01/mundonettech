CREATE OR REPLACE FUNCTION "enforce_rls_on_new_table"() RETURNS event_trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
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
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
        EXECUTE format('REVOKE MAINTAIN ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO app_runtime_grants', command.object_identity);
      ELSE
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
        EXECUTE format('REVOKE MAINTAIN ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
        EXECUTE format('GRANT SELECT ON TABLE %s TO app_runtime_grants', command.object_identity);
      END IF;
    ELSIF command.object_type IN ('view', 'materialized view', 'foreign table')
      AND command.command_tag IN ('CREATE VIEW', 'CREATE MATERIALIZED VIEW', 'CREATE FOREIGN TABLE') THEN
      EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
      EXECUTE format('REVOKE MAINTAIN ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
    ELSIF command.object_type = 'sequence'
      AND command.command_tag IN ('CREATE SEQUENCE', 'CREATE TABLE') THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role, app_runtime, app_runtime_grants', command.object_identity);
    END IF;
  END LOOP;
END;
$$;
