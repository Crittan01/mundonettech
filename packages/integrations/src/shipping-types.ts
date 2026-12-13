import type { IntegrationEnvironment } from "@mundonettech/db";

export class ShippingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShippingValidationError";
  }
}

export class ShippingNotFoundError extends Error {
  constructor(message = "Shipping record not found.") {
    super(message);
    this.name = "ShippingNotFoundError";
  }
}

export class ShippingAuthorizationError extends Error {
  constructor(message = "The administrator is not authorized for this fulfillment operation.") {
    super(message);
    this.name = "ShippingAuthorizationError";
  }
}

export class ShippingConflictError extends Error {
  constructor(
    message: string,
    readonly code:
      | "INVALID_STATE"
      | "PACKAGE_INCOMPLETE"
      | "PROVIDER_UNCERTAIN"
      | "SIBLING_CLAIM_ACTIVE"
      | "IDEMPOTENCY_CONFLICT"
      | "ZONE_UNAVAILABLE"
      | "COD_RISK_REVIEW_REQUIRED"
      | "COD_RISK_REJECTED"
      | "SERIAL_ASSIGNMENT_INCOMPLETE" = "INVALID_STATE",
  ) {
    super(message);
    this.name = "ShippingConflictError";
  }
}

export class ShippingProviderError extends Error {
  constructor(
    message: string,
    readonly code:
      "INVALID_CREDENTIAL" | "INVALID_RESPONSE" | "HTTP_ERROR" | "NETWORK_UNCERTAIN" | "REJECTED",
  ) {
    super(message);
    this.name = "ShippingProviderError";
  }
}

export interface ShippingAuditContext {
  readonly actorAdminUserId: string;
  readonly ipHash: Uint8Array;
  readonly userAgentHash?: Uint8Array | null;
  readonly requestId?: string;
}

export interface ShippingPackageInput {
  readonly weightGrams: number;
  readonly lengthMillimeters: number;
  readonly widthMillimeters: number;
  readonly heightMillimeters: number;
  readonly items: readonly {
    readonly shipmentItemId: string;
    readonly quantity: number;
  }[];
}

export interface ShippingParty {
  readonly name: string;
  readonly documentNumber: string;
  readonly email: string;
  readonly phoneE164: string;
  readonly addressLine1: string;
  readonly neighborhood: string | null;
  readonly departmentCode: string;
  readonly departmentName: string;
  readonly municipalityCode: string;
  readonly municipalityName: string;
}

export interface ShippingLabelRequest {
  readonly packageId: string;
  readonly requestKey: string;
  readonly orderNumber: string;
  readonly carrierId?: string | null;
  readonly carrierName?: string | null;
  readonly origin: ShippingParty;
  readonly destination: ShippingParty;
  readonly declaredValueCents: bigint;
  readonly weightGrams: number;
  readonly lengthMillimeters: number;
  readonly widthMillimeters: number;
  readonly heightMillimeters: number;
  readonly cashOnDeliveryCents: bigint;
  readonly contents: readonly {
    readonly sku: string;
    readonly title: string;
    readonly quantity: number;
    readonly declaredValueCents: bigint;
  }[];
}

export interface ShippingQuoteItem {
  readonly sku: string;
  readonly title: string;
  readonly quantity: number;
  readonly weightGrams: number;
  readonly lengthMillimeters: number;
  readonly widthMillimeters: number;
  readonly heightMillimeters: number;
  readonly unitDeclaredValueCents: bigint;
  readonly lineDeclaredValueCents?: bigint;
}

export interface PackedShippingPackage {
  readonly heightCm: number;
  readonly widthCm: number;
  readonly lengthCm: number;
  readonly weightKg: number;
  readonly declaredValuePesos: number;
  readonly totalWeightGrams: number;
  readonly totalUnits: number;
}

export interface AveonlineCarrierSummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

export interface ShippingRateQuote {
  readonly carrierCode: string;
  readonly carrierName: string;
  readonly carrierId: string;
  readonly quoteId: string;
  readonly shippingCents: bigint;
  readonly deliveryDays: number;
  readonly codEligible: boolean;
  readonly isOwnCarrier: boolean;
  readonly estimated: boolean;
}

export interface AveonlineQuoteLocation {
  readonly municipalityCode: string;
  readonly municipalityName: string;
  readonly departmentName: string;
}

export interface AveonlineQuoteRequest {
  readonly origin: AveonlineQuoteLocation;
  readonly destination: AveonlineQuoteLocation;
  readonly items: readonly ShippingQuoteItem[];
  readonly cashOnDelivery: boolean;
  readonly cashOnDeliveryCents?: bigint;
  readonly merchandiseTotalCents?: bigint;
  readonly carrierId?: string;
}

export interface AveonlineQuoteResult {
  readonly quotes: readonly ShippingRateQuote[];
  readonly packed: PackedShippingPackage;
  readonly estimated: boolean;
}

export interface ShippingLabelResult {
  readonly providerReference: string;
  readonly trackingCode: string;
  readonly carrier: string;
  readonly labelUrl: string | null;
}

export type AveonlineTrackingState =
  "PENDING" | "DISPATCHED" | "IN_TRANSIT" | "DELIVERED" | "EXCEPTION" | "RETURNED";

export interface AveonlineTrackingEvent {
  readonly status: string;
  readonly description: string;
  readonly clarification: string;
  readonly occurredAt: Date;
}

export interface AveonlineTrackingResult {
  readonly trackingCode: string;
  readonly status: AveonlineTrackingState;
  readonly carrierStatusRaw: string;
  readonly isVoided: boolean;
  readonly history: readonly AveonlineTrackingEvent[];
}

export interface AveonlineAgent {
  readonly id: string;
  readonly name: string;
  readonly contactName: string | null;
  readonly addressLine1: string | null;
  readonly phoneRaw: string | null;
  readonly phoneE164: string | null;
  readonly cityRaw: string | null;
  readonly email: string | null;
  readonly documentNumber: string | null;
  readonly isPrincipal: boolean;
}

export interface AveonlineAgentsListResult {
  readonly companyId: string;
  readonly configuredAgentId: string;
  readonly agents: readonly AveonlineAgent[];
  readonly resolvedAgent: AveonlineAgent | null;
}

export interface AveonlineDaneCandidate {
  readonly code: string;
  readonly name: string;
  readonly departmentCode: string;
  readonly departmentName: string;
}

export interface AveonlineConnectionProbeResult {
  readonly ok: true;
  readonly companyId: string;
  readonly companyName: string | null;
  readonly isDemoAccount: boolean;
  readonly companyIdMatches: boolean;
  readonly agentMatched: boolean;
  readonly agentCount: number;
  readonly resolvedAgentId: string | null;
  readonly resolvedAgentName: string | null;
  readonly resolvedAgentCity: string | null;
  readonly carrierMatched: boolean;
  readonly carrierName: string | null;
  readonly carrierCount: number;
  readonly latencyMs: number;
}

export interface ShippingLabelExpectation {
  readonly carrierId?: string;
  readonly carrierName?: string;
  readonly cashOnDeliveryCents?: bigint;
  readonly declaredValueCents?: bigint;
}

export interface ShippingProvider {
  createLabel(input: ShippingLabelRequest): Promise<ShippingLabelResult>;
  findLabel(
    requestKey: string,
    expectation?: ShippingLabelExpectation,
  ): Promise<ShippingLabelResult | null>;
}

export interface AveonlineCredentials {
  readonly username: string;
  readonly password: string;
  readonly companyId: string;
  readonly companyCode: string;
  readonly companyDocument: string;
  readonly originLegalName: string;
  readonly originEmail: string;
  readonly agentId: string;
  readonly carrierId: string;
  readonly authUrl: string;
  readonly labelsUrl: string;
  readonly lookupUrl: string;
}

export interface ShippingServiceOptions {
  readonly vault: {
    list(options: { includeRevoked?: boolean; limit: number }): Promise<{
      items: readonly {
        id: string;
        provider: string;
        revokedAt: Date | null;
        secretVersion?: number;
      }[];
    }>;
    reveal(id: string): Promise<Uint8Array>;
  };
  readonly environment: IntegrationEnvironment;
  readonly providerFactory?: (credentials: AveonlineCredentials) => ShippingProvider;
  readonly fetchImpl?: typeof fetch;
  readonly claimSeconds?: number;
}
