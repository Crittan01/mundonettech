export function findGitHygieneViolations(files: readonly string[]): string[];

export function findInlineSecretSuppressionViolations(
  files: readonly string[],
  root?: string,
): string[];
