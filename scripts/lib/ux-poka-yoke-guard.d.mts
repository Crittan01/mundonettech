export type UxPokaYokeDiagnosticCategory = "ui-jargon" | "numeric-input";

export interface UxPokaYokeDiagnostic {
  readonly category: UxPokaYokeDiagnosticCategory;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

export interface UxPokaYokeHost {
  readonly root?: string | undefined;
  listFiles(): readonly string[];
  readFile(file: string): string;
}

export interface UxPokaYokeAuditResult {
  readonly diagnostics: UxPokaYokeDiagnostic[];
  readonly stats: { readonly files: number };
}

export function isUxPokaYokeSource(file: string): boolean;

export function analyzeUxPokaYokeSource(file: string, text: string): UxPokaYokeDiagnostic[];

export function createUxPokaYokeVirtualHost(
  files: Readonly<Record<string, string>>,
  options?: { readonly root?: string | undefined },
): UxPokaYokeHost;

export function auditUxPokaYoke(host: UxPokaYokeHost): UxPokaYokeAuditResult;
