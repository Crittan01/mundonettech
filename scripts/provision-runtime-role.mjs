import { verifyRuntimeDatabasePrivileges } from "../packages/db/dist/runtime-privileges.js";
import { provisionRuntimeRole } from "./lib/runtime-role.mjs";

const administratorUrl = process.env.DIRECT_URL;
if (!administratorUrl) {
  throw new Error("DIRECT_URL is required to provision the runtime role.");
}
const password = process.env.RUNTIME_DATABASE_PASSWORD;
if (!password) {
  throw new Error(
    "RUNTIME_DATABASE_PASSWORD is required; store it in the environment secret manager.",
  );
}
const runtimeUrl = await provisionRuntimeRole(administratorUrl, password);
const errors = await verifyRuntimeDatabasePrivileges(runtimeUrl);
if (errors.length > 0) {
  throw new Error(`Runtime role verification failed with ${errors.length} checks.`);
}
console.log("Runtime role provisioned and verified. Configure DATABASE_URL in the secret manager.");
