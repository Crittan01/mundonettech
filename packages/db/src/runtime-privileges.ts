import pg from "pg";

import { securityPostureManifest } from "./security-posture-manifest.js";

const runtimeDatabaseRole = "app_runtime";
const runtimeGrantRole = "app_runtime_grants";

interface RuntimeRoleRow {
  role_name: string;
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolinherit: boolean;
  rolbypassrls: boolean;
  rolcanlogin: boolean;
  rolreplication: boolean;
}

interface MembershipRow {
  member_name: string;
  granted_name: string;
  admin_option: boolean;
}

interface RelationPrivilegeRow {
  relation_name: string;
  privilege: string;
}

function pushUnexpectedPrivileges(
  errors: string[],
  rows: readonly RelationPrivilegeRow[],
  context: string,
): void {
  for (const row of rows) {
    errors.push(`Runtime role retains ${row.privilege} on ${context}.${row.relation_name}.`);
  }
}

export async function verifyRuntimeRolePosture(
  client: pg.Client,
  options: { readonly requireCurrentUser?: boolean } = {},
): Promise<string[]> {
  const errors: string[] = [];
  const roleNames = [runtimeDatabaseRole, runtimeGrantRole] as const;
  const roles = await client.query<RuntimeRoleRow>(
    `SELECT rolname AS role_name, rolsuper, rolcreatedb, rolcreaterole,
            rolinherit, rolbypassrls, rolcanlogin, rolreplication
     FROM pg_roles WHERE rolname = ANY($1::text[])`,
    [roleNames],
  );
  const login = roles.rows.find((role) => role.role_name === runtimeDatabaseRole);
  const group = roles.rows.find((role) => role.role_name === runtimeGrantRole);
  if (
    !login ||
    login.rolsuper ||
    login.rolcreatedb ||
    login.rolcreaterole ||
    !login.rolinherit ||
    !login.rolbypassrls ||
    !login.rolcanlogin ||
    login.rolreplication
  ) {
    errors.push(
      "Runtime LOGIN role must be NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT BYPASSRLS NOREPLICATION.",
    );
  }
  if (
    !group ||
    group.rolsuper ||
    group.rolcreatedb ||
    group.rolcreaterole ||
    group.rolinherit ||
    group.rolbypassrls ||
    group.rolcanlogin ||
    group.rolreplication
  ) {
    errors.push(
      "Runtime grant role must be NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION.",
    );
  }
  if (options.requireCurrentUser === true) {
    const identity = await client.query<{ current_user: string }>("SELECT current_user");
    if (identity.rows[0]?.current_user !== runtimeDatabaseRole) {
      errors.push("DATABASE_URL must authenticate as app_runtime.");
    }
  }

  const memberships = await client.query<MembershipRow>(
    `SELECT member_role.rolname AS member_name, granted_role.rolname AS granted_name,
            membership.admin_option
     FROM pg_auth_members membership
     JOIN pg_roles member_role ON member_role.oid = membership.member
     JOIN pg_roles granted_role ON granted_role.oid = membership.roleid
     WHERE member_role.rolname = ANY($1::text[])
        OR granted_role.rolname = ANY($1::text[])
     ORDER BY member_role.rolname, granted_role.rolname`,
    [roleNames],
  );
  const requiredMembership = memberships.rows.find(
    (row) => row.member_name === runtimeDatabaseRole && row.granted_name === runtimeGrantRole,
  );
  const unexpectedMemberships = memberships.rows.filter((row) => {
    if (row.member_name === runtimeDatabaseRole && row.granted_name === runtimeGrantRole) {
      return false;
    }
    const privilegedPlatformMigrator =
      (row.member_name === "postgres" || row.member_name === "supabase_admin") && row.admin_option;
    return !privilegedPlatformMigrator;
  });
  if (!requiredMembership || requiredMembership.admin_option || unexpectedMemberships.length > 0) {
    errors.push(
      "Runtime roles allow only the LOGIN-to-NOLOGIN grant and privileged platform migrators.",
    );
  }

  const schema = await client.query<{
    public_usage: boolean;
    public_create: boolean;
    auth_exists: boolean;
    auth_usage: boolean;
    auth_create: boolean;
    database_create: boolean;
    extensions_usage: boolean;
  }>(
    `SELECT has_schema_privilege($1, 'public', 'USAGE') AS public_usage,
            has_schema_privilege($1, 'public', 'CREATE') AS public_create,
            EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') AS auth_exists,
            CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth')
              THEN has_schema_privilege($1, 'auth', 'USAGE') ELSE false END AS auth_usage,
            CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth')
              THEN has_schema_privilege($1, 'auth', 'CREATE') ELSE false END AS auth_create,
            has_database_privilege($1, current_database(), 'CREATE') AS database_create,
            CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions')
              THEN has_schema_privilege($1, 'extensions', 'USAGE') ELSE false END AS extensions_usage`,
    [runtimeDatabaseRole],
  );
  const schemaRow = schema.rows[0];
  if (!schemaRow?.public_usage || schemaRow.public_create) {
    errors.push("Runtime role requires USAGE and must not have CREATE on schema public.");
  }
  if (schemaRow?.auth_exists && (schemaRow.auth_usage || schemaRow.auth_create)) {
    errors.push("Runtime role must not have USAGE or CREATE on schema auth.");
  }
  if (schemaRow?.database_create) {
    errors.push("Runtime role must not have CREATE on the current database.");
  }
  if (schemaRow?.extensions_usage) {
    errors.push("Runtime role must use the sealed public function instead of schema extensions.");
  }

  const protectedTables = await client.query<{
    table_name: string;
    select_allowed: boolean;
    insert_allowed: boolean;
    update_allowed: boolean;
    delete_allowed: boolean;
    truncate_allowed: boolean;
    references_allowed: boolean;
    trigger_allowed: boolean;
    maintain_allowed: boolean;
  }>(
    `SELECT cls.relname AS table_name,
            has_table_privilege($1, cls.oid, 'SELECT') AS select_allowed,
            has_table_privilege($1, cls.oid, 'INSERT') AS insert_allowed,
            has_table_privilege($1, cls.oid, 'UPDATE') AS update_allowed,
            has_table_privilege($1, cls.oid, 'DELETE') AS delete_allowed,
            has_table_privilege($1, cls.oid, 'TRUNCATE') AS truncate_allowed,
            has_table_privilege($1, cls.oid, 'REFERENCES') AS references_allowed,
            has_table_privilege($1, cls.oid, 'TRIGGER') AS trigger_allowed,
            has_table_privilege($1, cls.oid, 'MAINTAIN') AS maintain_allowed
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     WHERE ns.nspname = 'public' AND cls.relkind IN ('r', 'p')
     ORDER BY cls.relname`,
    [runtimeDatabaseRole],
  );
  for (const table of protectedTables.rows) {
    if (table.table_name === "_prisma_migrations") {
      if (!table.select_allowed) {
        errors.push("Runtime role requires SELECT on _prisma_migrations for readiness.");
      }
      if (
        table.insert_allowed ||
        table.update_allowed ||
        table.delete_allowed ||
        table.truncate_allowed ||
        table.references_allowed ||
        table.trigger_allowed ||
        table.maintain_allowed
      ) {
        errors.push("Runtime role must not have privileges on _prisma_migrations.");
      }
      continue;
    }
    if (
      !table.select_allowed ||
      !table.insert_allowed ||
      !table.update_allowed ||
      !table.delete_allowed
    ) {
      errors.push(`Runtime role lacks required DML on ${table.table_name}.`);
    }
    if (
      table.truncate_allowed ||
      table.references_allowed ||
      table.trigger_allowed ||
      table.maintain_allowed
    ) {
      errors.push(`Runtime role retains administrative privileges on ${table.table_name}.`);
    }
  }

  const authPrivileges = await client.query<RelationPrivilegeRow>(
    `SELECT cls.relname AS relation_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY[
       'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'
     ]) AS privilege
     WHERE ns.nspname = 'auth' AND cls.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND has_table_privilege($1, cls.oid, privilege)`,
    [runtimeDatabaseRole],
  );
  pushUnexpectedPrivileges(errors, authPrivileges.rows, "auth");

  const sequencePrivileges = await client.query<RelationPrivilegeRow>(
    `SELECT cls.relname AS relation_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS privilege
     WHERE ns.nspname = 'public' AND cls.relkind = 'S'
       AND has_sequence_privilege($1, cls.oid, privilege)`,
    [runtimeDatabaseRole],
  );
  pushUnexpectedPrivileges(errors, sequencePrivileges.rows, "public sequence");

  const functionPrivileges = await client.query<{ identity: string }>(
    `SELECT proc.oid::regprocedure::text AS identity
     FROM pg_proc proc
     JOIN pg_namespace ns ON ns.oid = proc.pronamespace
     WHERE ns.nspname IN ('public', 'extensions')
       AND has_schema_privilege($1, ns.oid, 'USAGE')
       AND has_function_privilege($1, proc.oid, 'EXECUTE')
     ORDER BY identity`,
    [runtimeDatabaseRole],
  );
  const expectedFunctions = new Set<string>(securityPostureManifest.runtimeFunctions);
  const actualFunctions = new Set(functionPrivileges.rows.map((row) => row.identity));
  for (const identity of expectedFunctions) {
    if (!actualFunctions.has(identity)) errors.push(`Runtime role lacks EXECUTE on ${identity}.`);
  }
  for (const identity of actualFunctions) {
    if (!expectedFunctions.has(identity)) {
      errors.push(`Runtime role retains unexpected EXECUTE on ${identity}.`);
    }
  }
  return errors;
}

export async function verifyRuntimeDatabasePrivileges(databaseUrl: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
  try {
    await client.connect();
    return await verifyRuntimeRolePosture(client, { requireCurrentUser: true });
  } catch {
    return ["Runtime PostgreSQL identity or privileges could not be verified."];
  } finally {
    await client.end().catch(() => undefined);
  }
}
