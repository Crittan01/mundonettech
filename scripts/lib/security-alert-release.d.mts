export interface ReleaseAlertCheck {
  name: string;
  passed: boolean;
}

export function verifyReleaseAlertChannel(
  environment: Record<string, string | undefined>,
  fetchImplementation?: typeof fetch,
): Promise<ReleaseAlertCheck[]>;

export function recoverSecurityAlertsAfterProbe(
  environment: Record<string, string | undefined>,
): Promise<ReleaseAlertCheck & { recovered: number; remaining: number }>;
