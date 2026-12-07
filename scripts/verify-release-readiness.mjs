import {
  readValidatedGpgPassphraseFile,
  validateGpgPassphraseValue,
} from "./lib/recovery-config.mjs";
import {
  isValidReleaseGpgPassphrase,
  validateReleaseConfiguration,
  verifyReleaseHttp,
} from "./lib/release-readiness.mjs";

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
  `${targetEnvironment} release readiness passed ${configuration.length + httpChecks.length} checks. Human promotion approval remains mandatory.`,
);
