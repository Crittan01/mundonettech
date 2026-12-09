import type { OperationalProvider } from "@/components/admin/integration-provider-guides";
import type { IntegrationCredentialView } from "@/components/admin/integration-credential-forms";

type ConnectorGroupKey = "pagos" | "logistica" | "comunicacion-fiscal" | "crecimiento-canales";

export type VaultConnectorKey = "wompi" | OperationalProvider;

export type ConnectorKey = VaultConnectorKey | "mercado-libre";

export interface ConnectorDefinition {
  readonly key: ConnectorKey;
  readonly group: ConnectorGroupKey;
  readonly shortName: string;
  readonly title: string;
  readonly roleSummary: string;
  readonly description: string;
  readonly testable: boolean;
  readonly supportsMultipleAccounts?: boolean;
  readonly managedExternallyHref?: string;
  readonly managedExternallyLabel?: string;
}

export interface ActiveConnectorSummary {
  readonly id: string;
  readonly provider: VaultConnectorKey;
  readonly environment: string;
  readonly count: number;
  readonly keyVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly updatedAtLabel: string;
}

export const connectorGroups: ReadonlyArray<{
  readonly key: ConnectorGroupKey;
  readonly title: string;
  readonly description: string;
}> = [
  {
    key: "pagos",
    title: "Pagos",
    description: "Pasarela alojada y verificación criptográfica de webhooks.",
  },
  {
    key: "logistica",
    title: "Logística y despachos",
    description: "Generación de guías nacionales, DANE de 8 dígitos y conciliación.",
  },
  {
    key: "comunicacion-fiscal",
    title: "Correo y facturación electrónica",
    description: "Correos transaccionales verificados y emisión DIAN con sello X.509.",
  },
  {
    key: "crecimiento-canales",
    title: "Marketing, IA y canales",
    description: "Atribución server-side, copiloto B2B sin PII y canales externos.",
  },
];

export const connectorDefinitions: readonly ConnectorDefinition[] = [
  {
    key: "wompi",
    group: "pagos",
    shortName: "Wompi",
    title: "Wompi",
    roleSummary: "Pagos · Web Checkout y webhooks",
    description: "Cobro alojado firmado en servidor con PSE, Nequi, Bancolombia y tarjetas.",
    testable: true,
    supportsMultipleAccounts: true,
  },
  {
    key: "aveonline",
    group: "logistica",
    shortName: "Aveonline",
    title: "Aveonline",
    roleSummary: "Logística · Guías y rastreo",
    description:
      "Emisión de guías nacionales, consulta de estado y conciliación sin duplicar cobro.",
    testable: true,
  },
  {
    key: "resend",
    group: "comunicacion-fiscal",
    shortName: "Resend",
    title: "Resend",
    roleSummary: "Correo transaccional y webhooks",
    description: "Confirmaciones de pedido, recuperación, webhooks Svix y baja en un clic.",
    testable: false,
  },
  {
    key: "dian",
    group: "comunicacion-fiscal",
    shortName: "DIAN",
    title: "Proveedor DIAN",
    roleSummary: "Facturación electrónica y notas crédito",
    description: "Transmisión y firma de XML UBL con verificación de ancla X.509.",
    testable: false,
  },
  {
    key: "meta",
    group: "crecimiento-canales",
    shortName: "Meta CAPI",
    title: "Meta Conversions API",
    roleSummary: "Atribución server-side y catálogo",
    description: "Envía compras confirmadas al píxel de Meta sin exponer PII en texto plano.",
    testable: false,
  },
  {
    key: "gemini",
    group: "crecimiento-canales",
    shortName: "Gemini",
    title: "Google Gemini",
    roleSummary: "Copiloto B2B sin PII",
    description:
      "Asistente de cotizaciones corporativas alimentado solo con catálogo e inventario.",
    testable: false,
  },
  {
    key: "mercado-libre",
    group: "crecimiento-canales",
    shortName: "Mercado Libre",
    title: "Mercado Libre",
    roleSummary: "OAuth PKCE oficial en Canales",
    description: "Sincronización de publicaciones, inventario y pedidos desde Canales de venta.",
    testable: false,
    managedExternallyHref: "/admin/canales",
    managedExternallyLabel: "Ir a canales de venta",
  },
];

const vaultConnectorKeys = new Set<VaultConnectorKey>([
  "wompi",
  "aveonline",
  "resend",
  "dian",
  "gemini",
  "meta",
]);

export function buildActiveConnectorSummaries(
  items: readonly IntegrationCredentialView[],
  environment: string,
  formatDate: (iso: string) => string,
): Partial<Record<VaultConnectorKey, ActiveConnectorSummary>> {
  const summaries: Partial<Record<VaultConnectorKey, ActiveConnectorSummary>> = {};
  for (const item of items) {
    if (item.revokedAt !== null || item.environment !== environment) continue;
    const provider = item.provider as VaultConnectorKey;
    if (!vaultConnectorKeys.has(provider)) continue;
    const existing = summaries[provider];
    if (!existing) {
      summaries[provider] = {
        id: item.id,
        provider,
        environment: item.environment,
        count: 1,
        keyVersion: item.keyVersion,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        updatedAtLabel: formatDate(item.updatedAt),
      };
    } else {
      summaries[provider] = {
        ...existing,
        count: existing.count + 1,
      };
    }
  }
  return summaries;
}
