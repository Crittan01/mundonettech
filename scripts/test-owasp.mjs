import { acquireIsolatedTestDatabase } from "./lib/postgres-test-harness.mjs";
import { seedCanonicalCatalog } from "./lib/catalog-seed.mjs";
import { startStandaloneRuntime } from "./lib/standalone-runtime.mjs";
import { startSupabaseAuthFixture } from "./lib/supabase-auth-fixture.mjs";
import { provisionRuntimeRole } from "./lib/runtime-role.mjs";
import { verifyWebSecurity } from "./verify-web-security.mjs";

const harness = await acquireIsolatedTestDatabase({
  containerName: "f4a3-owasp-test_mundonettech",
  port: 54428,
  migrate: true,
});
let authFixture;
let runtime;
try {
  authFixture = await startSupabaseAuthFixture();
  await seedCanonicalCatalog(harness.databaseUrl);
  const runtimeDatabaseUrl = await provisionRuntimeRole(harness.databaseUrl);
  runtime = await startStandaloneRuntime({
    databaseUrl: runtimeDatabaseUrl,
    authOrigin: authFixture.origin,
    port: 4110,
  });
  await verifyWebSecurity(runtime.origin, {
    ...runtime.environment,
    TEST_DATABASE_URL: harness.databaseUrl,
  });
} finally {
  await Promise.allSettled([runtime?.stop(), authFixture?.stop()]);
  await harness.stop();
}
