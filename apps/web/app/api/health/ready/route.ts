import { REQUIRED_SCHEMA_MIGRATIONS } from "@mundonettech/db";
import { connection } from "next/server";

import { getDatabase } from "@/lib/db";

const headers = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

interface ReadinessRow {
  readonly serverVersion: number;
  readonly appliedMigrations: number;
  readonly missingRequiredMigrations: number;
  readonly unexpectedMigrations: number;
  readonly unfinishedMigrations: number;
  readonly rlsTriggerEnabled: boolean;
  readonly runtimeLeastPrivilege?: boolean;
}

const requiredMigrations = [...REQUIRED_SCHEMA_MIGRATIONS];

function requiresRuntimeLeastPrivilege(): boolean {
  const environment = process.env.INTEGRATION_ENVIRONMENT?.trim().toUpperCase();
  return process.env.NODE_ENV === "production" && (environment === "STG" || environment === "PRD");
}

function methodNotAllowed(): Response {
  return Response.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...headers, Allow: "GET" } },
  );
}

const readinessTimeoutMs = 3_000;

export async function GET() {
  await connection();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const query = getDatabase().$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '3000'`;
        return tx.$queryRaw<ReadinessRow[]>`
          SELECT
            current_setting('server_version_num')::int AS "serverVersion",
            (
              SELECT count(*)::int
              FROM "_prisma_migrations"
              WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
            ) AS "appliedMigrations",
            (
              SELECT count(*)::int
              FROM unnest(${requiredMigrations}::text[]) AS required(name)
              WHERE NOT EXISTS (
                SELECT 1
                FROM "_prisma_migrations" AS applied
                WHERE applied."migration_name" = required.name
                  AND applied."finished_at" IS NOT NULL
                  AND applied."rolled_back_at" IS NULL
              )
            ) AS "missingRequiredMigrations",
            (
              SELECT count(*)::int
              FROM "_prisma_migrations" AS applied
              WHERE applied."finished_at" IS NOT NULL
                AND applied."rolled_back_at" IS NULL
                AND NOT (applied."migration_name" = ANY(${requiredMigrations}::text[]))
            ) AS "unexpectedMigrations",
            (
              SELECT count(*)::int
              FROM "_prisma_migrations" AS m
              WHERE (m."finished_at" IS NULL AND m."rolled_back_at" IS NULL)
                 OR (m."finished_at" IS NOT NULL AND m."rolled_back_at" IS NOT NULL)
                 OR (
                   m."finished_at" IS NULL
                   AND m."rolled_back_at" IS NOT NULL
                   AND NOT EXISTS (
                     SELECT 1
                     FROM "_prisma_migrations" AS applied
                     WHERE applied."migration_name" = m."migration_name"
                       AND applied."finished_at" IS NOT NULL
                       AND applied."rolled_back_at" IS NULL
                   )
                 )
            ) AS "unfinishedMigrations",
            (
              EXISTS (
                SELECT 1
                FROM pg_event_trigger
                WHERE evtname = 'enforce_rls_on_new_table' AND evtenabled IN ('O', 'A')
              )
              AND EXISTS (
                SELECT 1
                FROM pg_event_trigger
                WHERE evtname = 'revoke_postgrest_on_new_function' AND evtenabled IN ('O', 'A')
              )
            ) AS "rlsTriggerEnabled",
            (
              current_user = 'app_runtime'
              AND NOT EXISTS (
                SELECT 1
                FROM pg_roles
                WHERE rolname = current_user
                  AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication)
              )
            ) AS "runtimeLeastPrivilege"
        `;
      },
      { maxWait: readinessTimeoutMs, timeout: readinessTimeoutMs },
    );
    const rows = await Promise.race([
      query,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("ReadinessTimeout")), readinessTimeoutMs);
      }),
    ]);
    const readiness = rows[0];
    if (
      !readiness ||
      readiness.serverVersion < 170_000 ||
      readiness.serverVersion >= 180_000 ||
      readiness.appliedMigrations !== requiredMigrations.length ||
      readiness.missingRequiredMigrations !== 0 ||
      readiness.unexpectedMigrations !== 0 ||
      readiness.unfinishedMigrations !== 0 ||
      !readiness.rlsTriggerEnabled ||
      (requiresRuntimeLeastPrivilege() && readiness.runtimeLeastPrivilege !== true)
    ) {
      return Response.json({ status: "unavailable" }, { status: 503, headers });
    }
    return Response.json({ status: "ready" }, { headers });
  } catch (error) {
    console.error(
      "Database readiness check failed.",
      error instanceof Error ? error.name : "UnknownError",
    );
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function HEAD() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
}
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
