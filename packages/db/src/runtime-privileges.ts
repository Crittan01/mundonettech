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
  schema_name?: string;
  relation_name: string;
  privilege: string;
}

interface NonPublicSchemaRow {
  schema_name: string;
  has_usage: boolean;
  has_create: boolean;
}

interface OwnedObjectRow {
  kind: string;
  identity: string;
  owner_name: string;
}

interface GrantOptionRow {
  kind: string;
  identity: string;
  grantee_name: string;
  privilege: string;
}

interface DefaultAclRow {
  grantor_name: string;
  schema_name: string;
  object_type: string;
  grantee_name: string;
  privilege: string;
  is_grantable: boolean;
}

function pushUnexpectedPrivileges(
  errors: string[],
  rows: readonly RelationPrivilegeRow[],
  context: string,
): void {
  for (const row of rows) {
    const scope = row.schema_name ? `${context} ${row.schema_name}` : context;
    errors.push(`Runtime role retains ${row.privilege} on ${scope}.${row.relation_name}.`);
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
    public_usage_grantable: boolean;
    public_create: boolean;
    public_create_grantable: boolean;
    database_connect_grantable: boolean;
    database_create: boolean;
    database_create_grantable: boolean;
    database_temp: boolean;
    database_temp_grantable: boolean;
  }>(
    `SELECT has_schema_privilege($1, 'public', 'USAGE') AS public_usage,
            has_schema_privilege($1, 'public', 'USAGE WITH GRANT OPTION') AS public_usage_grantable,
            has_schema_privilege($1, 'public', 'CREATE') AS public_create,
            has_schema_privilege($1, 'public', 'CREATE WITH GRANT OPTION') AS public_create_grantable,
            has_database_privilege($1, current_database(), 'CONNECT WITH GRANT OPTION') AS database_connect_grantable,
            has_database_privilege($1, current_database(), 'CREATE') AS database_create,
            has_database_privilege($1, current_database(), 'CREATE WITH GRANT OPTION') AS database_create_grantable,
            has_database_privilege($1, current_database(), 'TEMP') AS database_temp,
            has_database_privilege($1, current_database(), 'TEMP WITH GRANT OPTION') AS database_temp_grantable`,
    [runtimeDatabaseRole],
  );
  const schemaRow = schema.rows[0];
  if (!schemaRow?.public_usage || schemaRow.public_create) {
    errors.push("Runtime role requires USAGE and must not have CREATE on schema public.");
  }
  if (schemaRow?.public_usage_grantable || schemaRow?.public_create_grantable) {
    errors.push("Runtime role must not hold WITH GRANT OPTION on schema public.");
  }
  if (schemaRow?.database_create) {
    errors.push("Runtime role must not have CREATE on the current database.");
  }
  if (schemaRow?.database_temp) {
    errors.push("Runtime role must not have TEMP on the current database.");
  }
  if (
    schemaRow?.database_connect_grantable ||
    schemaRow?.database_create_grantable ||
    schemaRow?.database_temp_grantable
  ) {
    errors.push("Runtime role must not hold WITH GRANT OPTION on the current database.");
  }

  const nonPublicSchemas = await client.query<NonPublicSchemaRow>(
    `SELECT ns.nspname AS schema_name,
            has_schema_privilege($1, ns.oid, 'USAGE') AS has_usage,
            has_schema_privilege($1, ns.oid, 'CREATE') AS has_create
     FROM pg_namespace ns
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname NOT IN ('information_schema', 'public')
     ORDER BY ns.nspname`,
    [runtimeDatabaseRole],
  );
  for (const row of nonPublicSchemas.rows) {
    if (!row.has_usage && !row.has_create) continue;
    if (row.schema_name === "auth") {
      errors.push("Runtime role must not have USAGE or CREATE on schema auth.");
    } else if (row.schema_name === "extensions") {
      errors.push("Runtime role must use the sealed public function instead of schema extensions.");
    } else {
      errors.push(`Runtime role must not have USAGE or CREATE on schema ${row.schema_name}.`);
    }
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
    column_references_allowed: boolean;
    column_write_allowed: boolean;
  }>(
    `SELECT cls.relname AS table_name,
            has_table_privilege($1, cls.oid, 'SELECT') AS select_allowed,
            has_table_privilege($1, cls.oid, 'INSERT') AS insert_allowed,
            has_table_privilege($1, cls.oid, 'UPDATE') AS update_allowed,
            has_table_privilege($1, cls.oid, 'DELETE') AS delete_allowed,
            has_table_privilege($1, cls.oid, 'TRUNCATE') AS truncate_allowed,
            has_table_privilege($1, cls.oid, 'REFERENCES') AS references_allowed,
            has_table_privilege($1, cls.oid, 'TRIGGER') AS trigger_allowed,
            has_table_privilege($1, cls.oid, 'MAINTAIN') AS maintain_allowed,
            has_any_column_privilege($1, cls.oid, 'REFERENCES') AS column_references_allowed,
            (
              has_any_column_privilege($1, cls.oid, 'INSERT')
              OR has_any_column_privilege($1, cls.oid, 'UPDATE')
              OR has_any_column_privilege($1, cls.oid, 'REFERENCES')
            ) AS column_write_allowed
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     WHERE ns.nspname = 'public' AND cls.relkind IN ('r', 'p')
     ORDER BY cls.relname`,
    [runtimeDatabaseRole],
  );
  const seenTables = new Set<string>();
  for (const table of protectedTables.rows) {
    seenTables.add(table.table_name);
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
        table.maintain_allowed ||
        table.column_write_allowed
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
      table.column_references_allowed ||
      table.trigger_allowed ||
      table.maintain_allowed
    ) {
      errors.push(`Runtime role retains administrative privileges on ${table.table_name}.`);
    }
  }
  if (!seenTables.has("_prisma_migrations")) {
    errors.push("Runtime role cannot verify _prisma_migrations table.");
  }
  for (const expectedTable of securityPostureManifest.tables) {
    if (!seenTables.has(expectedTable)) {
      errors.push(`Expected application table ${expectedTable} is missing from runtime posture.`);
    }
  }

  const publicNonTablePrivileges = await client.query<RelationPrivilegeRow>(
    `SELECT cls.relname AS relation_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY[
       'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'
     ]) AS privilege
     WHERE ns.nspname = 'public' AND cls.relkind IN ('v', 'm', 'f')
       AND (
         has_table_privilege($1, cls.oid, privilege)
         OR (
           privilege IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
           AND has_any_column_privilege($1, cls.oid, privilege)
         )
       )
     ORDER BY cls.relname, privilege`,
    [runtimeDatabaseRole],
  );
  pushUnexpectedPrivileges(errors, publicNonTablePrivileges.rows, "public relation");

  const nonPublicRelationPrivileges = await client.query<RelationPrivilegeRow>(
    `SELECT ns.nspname AS schema_name, cls.relname AS relation_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY[
       'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'
     ]) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname NOT IN ('information_schema', 'public', 'extensions')
       AND cls.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND (
         has_table_privilege($1, cls.oid, privilege)
         OR (
           privilege IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
           AND has_any_column_privilege($1, cls.oid, privilege)
         )
       )
     ORDER BY ns.nspname, cls.relname, privilege`,
    [runtimeDatabaseRole],
  );
  pushUnexpectedPrivileges(errors, nonPublicRelationPrivileges.rows, "non-public schema");

  const sequencePrivileges = await client.query<RelationPrivilegeRow>(
    `SELECT ns.nspname AS schema_name, cls.relname AS relation_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND cls.relkind = 'S'
       AND has_sequence_privilege($1, cls.oid, privilege)
     ORDER BY ns.nspname, cls.relname, privilege`,
    [runtimeDatabaseRole],
  );
  pushUnexpectedPrivileges(errors, sequencePrivileges.rows, "sequence");

  const ownedObjects = await client.query<OwnedObjectRow>(
    `SELECT 'relation' AS kind, ns.nspname || '.' || cls.relname AS identity, owner.rolname AS owner_name
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     JOIN pg_roles owner ON owner.oid = cls.relowner
     WHERE owner.rolname = ANY($1::text[])
     UNION ALL
     SELECT 'routine' AS kind,
            ns.nspname || '.' || regexp_replace(proc.oid::regprocedure::text, '^' || ns.nspname || '\\.', '') AS identity,
            owner.rolname AS owner_name
     FROM pg_proc proc
     JOIN pg_namespace ns ON ns.oid = proc.pronamespace
     JOIN pg_roles owner ON owner.oid = proc.proowner
     WHERE owner.rolname = ANY($1::text[])
     UNION ALL
     SELECT 'schema' AS kind, ns.nspname AS identity, owner.rolname AS owner_name
     FROM pg_namespace ns
     JOIN pg_roles owner ON owner.oid = ns.nspowner
     WHERE owner.rolname = ANY($1::text[])
     UNION ALL
     SELECT 'type' AS kind, ns.nspname || '.' || typ.typname AS identity, owner.rolname AS owner_name
     FROM pg_type typ
     JOIN pg_namespace ns ON ns.oid = typ.typnamespace
     JOIN pg_roles owner ON owner.oid = typ.typowner
     WHERE owner.rolname = ANY($1::text[])
     UNION ALL
     SELECT 'database' AS kind, db.datname AS identity, owner.rolname AS owner_name
     FROM pg_database db
     JOIN pg_roles owner ON owner.oid = db.datdba
     WHERE db.datname = current_database() AND owner.rolname = ANY($1::text[])
     ORDER BY kind, identity`,
    [roleNames],
  );
  for (const row of ownedObjects.rows) {
    errors.push(`Runtime role ${row.owner_name} must not own ${row.kind} ${row.identity}.`);
  }

  const functionPrivileges = await client.query<{ identity: string }>(
    `SELECT CASE WHEN ns.nspname = 'public' THEN proc.oid::regprocedure::text
                 ELSE ns.nspname || '.' || proc.oid::regprocedure::text END AS identity
     FROM pg_proc proc
     JOIN pg_namespace ns ON ns.oid = proc.pronamespace
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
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

  // Detect WITH GRANT OPTION across all objects (effective and direct ACLs)
  // so app_runtime / app_runtime_grants / PUBLIC can never redelegate privileges.
  const effectiveGrantOptions = await client.query<GrantOptionRow>(
    `SELECT 'table' AS kind, ns.nspname || '.' || cls.relname AS identity,
            $1::text AS grantee_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY[
       'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'
     ]) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND cls.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND has_table_privilege($1, cls.oid, privilege || ' WITH GRANT OPTION')
     UNION ALL
     SELECT 'column' AS kind, ns.nspname || '.' || cls.relname AS identity,
            $1::text AS grantee_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND cls.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND has_any_column_privilege($1, cls.oid, privilege || ' WITH GRANT OPTION')
     UNION ALL
     SELECT 'sequence' AS kind, ns.nspname || '.' || cls.relname AS identity,
            $1::text AS grantee_name, privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND cls.relkind = 'S'
       AND has_sequence_privilege($1, cls.oid, privilege || ' WITH GRANT OPTION')
     UNION ALL
     SELECT 'function' AS kind,
            ns.nspname || '.' || regexp_replace(proc.oid::regprocedure::text, '^' || ns.nspname || '\\.', '') AS identity,
            $1::text AS grantee_name, 'EXECUTE' AS privilege
     FROM pg_proc proc
     JOIN pg_namespace ns ON ns.oid = proc.pronamespace
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND has_function_privilege($1, proc.oid, 'EXECUTE WITH GRANT OPTION')
     UNION ALL
     SELECT 'type' AS kind, ns.nspname || '.' || typ.typname AS identity,
            $1::text AS grantee_name, 'USAGE' AS privilege
     FROM pg_type typ
     JOIN pg_namespace ns ON ns.oid = typ.typnamespace
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND typ.typtype IN ('c', 'd', 'e', 'r', 'm')
       AND has_type_privilege($1, typ.oid, 'USAGE WITH GRANT OPTION')
     UNION ALL
     SELECT 'schema' AS kind, ns.nspname AS identity,
            $1::text AS grantee_name, privilege
     FROM pg_namespace ns
     CROSS JOIN LATERAL unnest(ARRAY['USAGE', 'CREATE']) AS privilege
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND has_schema_privilege($1, ns.oid, privilege || ' WITH GRANT OPTION')
     ORDER BY kind, identity, privilege`,
    [runtimeDatabaseRole],
  );
  for (const row of effectiveGrantOptions.rows) {
    errors.push(
      `Runtime role ${row.grantee_name} retains WITH GRANT OPTION (${row.privilege}) on ${row.kind} ${row.identity}.`,
    );
  }

  const directAclGrantOptions = await client.query<GrantOptionRow>(
    `SELECT 'database' AS kind, db.datname AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_database db
     CROSS JOIN LATERAL aclexplode(db.datacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE db.datname = current_database()
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     UNION ALL
     SELECT 'schema' AS kind, ns.nspname AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_namespace ns
     CROSS JOIN LATERAL aclexplode(ns.nspacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     UNION ALL
     SELECT 'relation' AS kind, ns.nspname || '.' || cls.relname AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_class cls
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL aclexplode(cls.relacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     UNION ALL
     SELECT 'column' AS kind, ns.nspname || '.' || cls.relname || '.' || att.attname AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_attribute att
     JOIN pg_class cls ON cls.oid = att.attrelid
     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
     CROSS JOIN LATERAL aclexplode(att.attacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND att.attnum > 0 AND NOT att.attisdropped
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     UNION ALL
     SELECT 'function' AS kind,
            ns.nspname || '.' || regexp_replace(proc.oid::regprocedure::text, '^' || ns.nspname || '\\.', '') AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_proc proc
     JOIN pg_namespace ns ON ns.oid = proc.pronamespace
     CROSS JOIN LATERAL aclexplode(proc.proacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     UNION ALL
     SELECT 'type' AS kind, ns.nspname || '.' || typ.typname AS identity,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name, acl.privilege_type AS privilege
     FROM pg_type typ
     JOIN pg_namespace ns ON ns.oid = typ.typnamespace
     CROSS JOIN LATERAL aclexplode(typ.typacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE ns.nspname NOT LIKE 'pg_%'
       AND ns.nspname <> 'information_schema'
       AND acl.is_grantable
       AND (acl.grantee = 0 OR grantee.rolname = ANY($1::text[]))
     ORDER BY kind, identity, grantee_name, privilege`,
    [roleNames],
  );
  for (const row of directAclGrantOptions.rows) {
    errors.push(
      `ACL WITH GRANT OPTION (${row.privilege}) exposed to ${row.grantee_name} on ${row.kind} ${row.identity}.`,
    );
  }

  // Detect global (defaclnamespace = 0) and schema-scoped default ACLs
  // granting unsafe or grantable privileges to runtime roles or PUBLIC.
  const defaultAclRows = await client.query<DefaultAclRow>(
    `SELECT grantor.rolname AS grantor_name,
            COALESCE(ns.nspname, '<global>') AS schema_name,
            default_acl.defaclobjtype AS object_type,
            COALESCE(grantee.rolname, 'PUBLIC') AS grantee_name,
            acl.privilege_type AS privilege,
            acl.is_grantable AS is_grantable
     FROM pg_default_acl default_acl
     LEFT JOIN pg_namespace ns ON ns.oid = default_acl.defaclnamespace
     JOIN pg_roles grantor ON grantor.oid = default_acl.defaclrole
     CROSS JOIN LATERAL aclexplode(default_acl.defaclacl) AS acl
     LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
     WHERE (
       grantee.rolname = 'app_runtime'
       OR (
         grantee.rolname = 'app_runtime_grants'
         AND (
           default_acl.defaclnamespace = 0
           OR ns.nspname IS DISTINCT FROM 'public'
           OR default_acl.defaclobjtype <> 'r'
           OR acl.privilege_type NOT IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
           OR acl.is_grantable
         )
       )
       OR (
         acl.grantee = 0
         AND grantor.rolname <> 'supabase_admin'
         AND (
           default_acl.defaclnamespace = 0
           OR (ns.nspname NOT LIKE 'pg_%' AND ns.nspname <> 'information_schema')
         )
       )
     )
     ORDER BY grantor.rolname, schema_name, default_acl.defaclobjtype, grantee_name, acl.privilege_type`,
  );
  for (const row of defaultAclRows.rows) {
    const grantableNote = row.is_grantable ? " WITH GRANT OPTION" : "";
    errors.push(
      `Default privilege in ${row.schema_name} from ${row.grantor_name} exposes ${row.object_type} (${row.privilege}${grantableNote}) to ${row.grantee_name}.`,
    );
  }

  // Both application security event triggers must be present and enabled in origin mode.
  const requiredTriggers = [
    "enforce_rls_on_new_table",
    "revoke_postgrest_on_new_function",
  ] as const;
  const eventTriggers = await client.query<{ name: string; enabled: string }>(
    `SELECT evtname AS name, evtenabled AS enabled
     FROM pg_event_trigger
     WHERE evtname = ANY($1::text[])`,
    [requiredTriggers],
  );
  for (const triggerName of requiredTriggers) {
    const row = eventTriggers.rows.find((item) => item.name === triggerName);
    if (!row || row.enabled !== "O") {
      errors.push(
        `Required security event trigger ${triggerName} is missing or not enabled in origin mode.`,
      );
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
