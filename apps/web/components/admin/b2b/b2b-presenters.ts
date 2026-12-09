import {
  copilotActionLabels,
  copilotPriorityLabels,
  copilotReasonLabels,
} from "@mundonettech/core";

import type { B2bPriceListFormView } from "@/components/admin/b2b-price-list-forms";
import type { AdminDataTableColumn, AdminStatusTone } from "@/components/admin/ui";
import { bogotaInputValue } from "@/lib/admin-pricing-presenters";

export const b2bDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

export const readonlyPriceListColumns: readonly AdminDataTableColumn[] = [
  { key: "product", header: "Producto", hideOnMobile: true },
  { key: "sku", header: "SKU", mono: true },
  { key: "unitPrice", header: "Precio unitario", align: "right", mono: true },
];

export const proposalItemColumns: readonly AdminDataTableColumn[] = [
  { key: "title", header: "Producto / Ítem", hideOnMobile: true },
  { key: "sku", header: "SKU", mono: true },
  { key: "quantity", header: "Cantidad", align: "right", mono: true },
  { key: "unitPrice", header: "Valor unitario", align: "right", mono: true },
  { key: "tax", header: "IVA", align: "right", mono: true },
  { key: "lineTotal", header: "Total línea", align: "right", mono: true },
];

export interface SerializedPriceListCard {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly statusLabel: string;
  readonly itemCount: number;
  readonly organizationCount: number;
  readonly version: number;
  readonly href: string;
}

export interface SerializedSelectedPriceList {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly statusLabel: string;
  readonly version: number;
  readonly validityLabel: string | null;
  readonly formView: B2bPriceListFormView;
  readonly items: ReadonlyArray<{
    readonly id: string;
    readonly productName: string;
    readonly sku: string;
    readonly unitPriceCents: string;
    readonly formattedUnitPrice: string;
  }>;
}

const copilotFailureLabels: Record<string, string> = {
  INVALID_CREDENTIALS: "La credencial de Google Gemini es inválida, falta o fue revocada",
  INVALID_INPUT: "El resumen numérico de la oportunidad no cumplió las validaciones esperadas",
  HTTP_ERROR: "Google Gemini devolvió un error HTTP al evaluar la oportunidad",
  NETWORK_UNCERTAIN: "Error de red o tiempo de espera agotado al consultar Google Gemini",
  INVALID_RESPONSE: "La respuesta del modelo no cumplió el contrato estructurado",
  BLOCKED: "La solicitud fue bloqueada por las políticas de seguridad de Google Gemini",
  ACTOR_REVOKED: "La cuenta administrativa perdió autorización durante la ejecución",
  PROVIDER_FAILURE: "Error temporal al consultar el proveedor de IA",
};

export function toB2bPriceListFormView(record: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  version: number;
  validFrom: Date | null;
  validTo: Date | null;
}): B2bPriceListFormView {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    version: record.version,
    validFromInput: bogotaInputValue(record.validFrom),
    validToInput: bogotaInputValue(record.validTo),
  };
}

export function formatCopilotFailure(code: string): string {
  return (
    copilotFailureLabels[code] ??
    "No pudimos completar el análisis con el Copiloto. Inténtalo de nuevo."
  );
}

export function defaultProposalExpiry(): string {
  return bogotaInputValue(new Date(Date.now() + 7 * 86_400_000));
}

export function copilotOutput(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  const priority =
    typeof root.priority === "string" && root.priority in copilotPriorityLabels
      ? copilotPriorityLabels[root.priority as keyof typeof copilotPriorityLabels]
      : null;
  const action =
    typeof root.nextAction === "string" && root.nextAction in copilotActionLabels
      ? copilotActionLabels[root.nextAction as keyof typeof copilotActionLabels]
      : null;
  const confidence =
    typeof root.confidenceBps === "number" &&
    Number.isSafeInteger(root.confidenceBps) &&
    root.confidenceBps >= 0 &&
    root.confidenceBps <= 10_000
      ? root.confidenceBps
      : null;
  const reasons = Array.isArray(root.reasonCodes)
    ? root.reasonCodes
        .filter(
          (reason): reason is keyof typeof copilotReasonLabels =>
            typeof reason === "string" && reason in copilotReasonLabels,
        )
        .map((reason) => copilotReasonLabels[reason])
    : [];
  return priority && action && confidence !== null
    ? { priority, action, confidence, reasons }
    : null;
}

export function copilotRunTone(status: string): AdminStatusTone {
  if (status === "SUCCEEDED") return "success";
  if (status === "FAILED") return "destructive";
  return "info";
}
