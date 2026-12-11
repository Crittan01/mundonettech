import { verifyRuntimeDatabasePrivileges } from "../packages/db/dist/runtime-privileges.js";
import {
  readValidatedGpgPassphraseFile,
  validateGpgPassphraseValue,
} from "./lib/recovery-config.mjs";
import {
  isValidReleaseGpgPassphrase,
  validateReleaseConfiguration,
  verifyReleaseHttp,
} from "./lib/release-readiness.mjs";
import {
  recoverSecurityAlertsAfterProbe,
  verifyReleaseAlertChannel,
} from "./lib/security-alert-release.mjs";

const targetEnvironment = process.env.RELEASE_ENVIRONMENT;
if (targetEnvironment !== "STG" && targetEnvironment !== "PRD") {
  throw new Error("Set RELEASE_ENVIRONMENT=STG or RELEASE_ENVIRONMENT=PRD explicitly.");
}
if (!process.env.RELEASE_TARGET_URL) {
  throw new Error("Set RELEASE_TARGET_URL to the HTTPS deployment being verified.");
}

const passphraseFile = process.env.BACKUP_GPG_PASSPHRASE_FILE?.trim();
let passphraseFileValue;
let passphraseFilePassed = false;
if (passphraseFile) {
  try {
    const value = await readValidatedGpgPassphraseFile(passphraseFile);
    validateGpgPassphraseValue(value);
    passphraseFileValue = value;
    passphraseFilePassed = isValidReleaseGpgPassphrase(value);
  } catch {
    passphraseFilePassed = false;
  }
}
const configuration = validateReleaseConfiguration(
  process.env,
  passphraseFileValue !== undefined ? { backupGpgPassphraseFileValue: passphraseFileValue } : {},
);
if (passphraseFile) {
  configuration.push({ name: "release.backupGpgPassphraseFile", passed: passphraseFilePassed });
}
const failedConfiguration = configuration.filter((check) => !check.passed);
for (const check of configuration) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}`);
}
if (failedConfiguration.length > 0) {
  throw new Error(
    `${targetEnvironment} configuration has ${failedConfiguration.length} unmet release checks; no deployment was promoted.`,
  );
}

const runtimeRoleErrors = await verifyRuntimeDatabasePrivileges(process.env.DATABASE_URL);
console.log(
  `${runtimeRoleErrors.length === 0 ? "PASS" : "FAIL"} release.runtimeDatabase${
    runtimeRoleErrors.length === 0 ? "" : ` (${runtimeRoleErrors.length} privilege checks)`
  }`,
);
for (const error of runtimeRoleErrors) console.error(`Runtime privilege: ${error}`);
if (runtimeRoleErrors.length > 0) {
  throw new Error(`${targetEnvironment} runtime database role does not meet least privilege.`);
}

const alertChannelChecks = await verifyReleaseAlertChannel(process.env);
for (const check of alertChannelChecks) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}`);
}
if (alertChannelChecks.some((check) => !check.passed)) {
  throw new Error(`${targetEnvironment} alert channel did not accept the release probe.`);
}
const alertRecoveryCheck = await recoverSecurityAlertsAfterProbe(process.env);
console.log(
  `${alertRecoveryCheck.passed ? "PASS" : "FAIL"} ${alertRecoveryCheck.name} (${alertRecoveryCheck.recovered} recovered; ${alertRecoveryCheck.remaining} remaining)`,
);
if (!alertRecoveryCheck.passed) {
  throw new Error(`${targetEnvironment} alert recovery verification failed.`);
}

const httpChecks = await verifyReleaseHttp(process.env.RELEASE_TARGET_URL);
for (const check of httpChecks) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.name}`);
}
const failedHttp = httpChecks.filter((check) => !check.passed);
if (failedHttp.length > 0) {
  throw new Error(
    `${targetEnvironment} has ${failedHttp.length} failed HTTP checks; no deployment was promoted.`,
  );
}
console.log(
  `${targetEnvironment} release readiness passed ${configuration.length + alertChannelChecks.length + 2 + httpChecks.length} checks. Human promotion approval remains mandatory.`,
);
