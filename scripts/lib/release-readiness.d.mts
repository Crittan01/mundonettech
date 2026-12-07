export interface ReleaseCheck {
  readonly name: string;
  readonly passed: boolean;
}

export interface ReleaseConfigurationOptions {
  readonly backupGpgPassphraseFileValue?: string | undefined;
}

export function isValidReleaseGpgPassphrase(value: string): boolean;

export function validateReleaseConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  options?: ReleaseConfigurationOptions,
): ReleaseCheck[];

export function verifyReleaseHttp(
  target: string,
  fetchImplementation?: typeof fetch,
): Promise<ReleaseCheck[]>;
