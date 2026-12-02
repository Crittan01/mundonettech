import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { repositoryFiles } from "./lib/file-utils.mjs";
import { auditUxPokaYoke } from "./lib/ux-poka-yoke-guard.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = repositoryFiles();
const result = auditUxPokaYoke({
  root,
  listFiles() {
    return files;
  },
  readFile(file) {
    return readFileSync(path.resolve(root, file), "utf8");
  },
});

if (result.diagnostics.length > 0) {
  for (const issue of result.diagnostics) console.error(issue.message);
  console.error(
    `UX Poka-Yoke guard failed: ${result.diagnostics.length} findings across ${result.stats.files} UI source files.`,
  );
  process.exitCode = 1;
} else {
  console.log(`UX Poka-Yoke guard passed: ${result.stats.files} UI source files checked.`);
}
