export function parsePositiveSafeInteger(raw: unknown): number | null;

export interface MercadoLibreFixture {
  readonly origin: string;
  readonly calls: unknown[];
  readonly items: Map<string, unknown>;
  readonly stocks: Map<string, unknown>;
  readonly orders: Map<string, unknown>;
  readonly packs: Map<string, unknown>;
  readonly shipments: Map<string, unknown>;
  stop(): Promise<void>;
}

export function startMercadoLibreFixture(options?: {
  readonly host?: string;
  readonly port?: number;
  readonly externalAccountId?: number | string;
}): Promise<MercadoLibreFixture>;
