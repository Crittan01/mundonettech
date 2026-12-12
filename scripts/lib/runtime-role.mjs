import { randomBytes } from "node:crypto";

import pg from "pg";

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
    await client.query(
      `DO $$
       BEGIN
         EXECUTE format(
           'REVOKE TEMP, CREATE ON DATABASE %I FROM PUBLIC, "app_runtime", "app_runtime_grants"',
           current_database()
         );
       END
       $$`,
    );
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
