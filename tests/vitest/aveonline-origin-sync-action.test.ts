import { randomBytes, randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import * as core from "../../packages/core/dist/index.js";
import * as dbModule from "../../packages/db/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";
import * as actionState from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader";

class MockAdminAuthorizationError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AdminAuthorizationError";
  }
}

class MockOperationRateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("rate limit");
    this.name = "OperationRateLimitError";
  }
}

const mocks = {
  getAdminSession: vi.fn(),
  getRequestSecurityContext: vi.fn(),
  consumeOperationRateLimit: vi.fn(),
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
  vaultList: vi.fn(),
  vaultReveal: vi.fn(),
  listAgents: vi.fn(),
  stockLocationFindFirst: vi.fn(),
  daneMunicipalityFindMany: vi.fn(),
  stockLocationUpdate: vi.fn(),
  adminActionLogCreate: vi.fn(),
  queryRaw: vi.fn(),
};

interface AdminLogisticsActions {
  syncOriginFromAveonlineAction: (
    previous: actionState.ActionState,
    formData: FormData,
  ) => Promise<actionState.ActionState>;
}

const { syncOriginFromAveonlineAction } = loadActionModule<AdminLogisticsActions>(
  "admin-logistics",
  {
    "next/cache": {
      revalidatePath: mocks.revalidatePath,
      updateTag: mocks.updateTag,
    },
    "@mundonettech/config/store": {
      storeConfig: {
        name: "MundoNetTech",
        currency: "COP",
        timeZone: "America/Bogota",
        tax: { regime: "NO_RESPONSABLE_IVA" },
        orderNumber: { prefix: "MNT" },
      },
    },
    "@mundonettech/core": core,
    "@mundonettech/db": {
      ...dbModule,
      consumeOperationRateLimit: mocks.consumeOperationRateLimit,
      OperationRateLimitError: MockOperationRateLimitError,
    },
    "@mundonettech/integrations": {
      ...integrations,
      AveonlineShippingProvider: class {
        listAgents() {
          return mocks.listAgents();
        }
      },
    },
    "@/lib/action-state": actionState,
    "@/lib/security/admin-auth": {
      AdminAuthorizationError: MockAdminAuthorizationError,
      getAdminSession: mocks.getAdminSession,
    },
    "@/lib/security/request-context": {
      getRequestSecurityContext: mocks.getRequestSecurityContext,
    },
    "@/lib/db": {
      getDatabase: () => ({
        stockLocation: { findFirst: mocks.stockLocationFindFirst },
        daneMunicipality: { findMany: mocks.daneMunicipalityFindMany },
        $transaction: async (
          fn: (tx: {
            stockLocation: { update: typeof mocks.stockLocationUpdate };
            adminActionLog: { create: typeof mocks.adminActionLogCreate };
            $queryRaw: typeof mocks.queryRaw;
          }) => Promise<unknown>,
        ) =>
          fn({
            stockLocation: { update: mocks.stockLocationUpdate },
            adminActionLog: { create: mocks.adminActionLogCreate },
            $queryRaw: mocks.queryRaw,
          }),
      }),
    },
    "@/lib/integrations": {
      getIntegrationEnvironment: () => dbModule.IntegrationEnvironment.LOCAL,
      getIntegrationCredentialVault: () => ({
        forSystemProvider: () => ({
          list: mocks.vaultList,
          reveal: mocks.vaultReveal,
        }),
      }),
      shippingService: vi.fn(),
    },
  },
);

const validAveonlinePlaintext = new TextEncoder().encode(
  JSON.stringify({
    username: "demointegracion",
    password: "demo-password-valid",
    companyId: "15289",
    companyCode: "15289",
    companyDocument: "120001000",
    originLegalName: "Demo Aveonline",
    originEmail: "desarrollo1@aveonline.co",
    agentId: "20362",
    carrierId: "1009",
    authUrl: "https://app.aveonline.co/api/comunes/v1.0/autenticarusuario.php",
    labelsUrl: "https://app.aveonline.co/api/nal/v1.0/generarGuiaTransporteNacional.php",
    lookupUrl:
      "https://app.aveonline.co/api/nal/v1.0/generarGuiaTransporteNacional.php?ref={requestKey}",
  }),
);

describe("syncOriginFromAveonlineAction", () => {
  const actorId = randomUUID();
  const locationId = randomUUID();
  const credentialId = randomUUID();
  let lastRevealedBuffer: Uint8Array | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    lastRevealedBuffer = null;
    mocks.getAdminSession.mockResolvedValue({
      profile: { id: actorId, role: "SUPERADMIN" },
    });
    mocks.getRequestSecurityContext.mockResolvedValue({
      ipHash: Uint8Array.from(randomBytes(32)),
      userAgentHash: Uint8Array.from(randomBytes(32)),
    });
    mocks.consumeOperationRateLimit.mockResolvedValue(undefined);
    mocks.stockLocationFindFirst.mockResolvedValue({ id: locationId, code: "MAIN" });
    mocks.vaultList.mockResolvedValue({
      items: [{ id: credentialId, provider: "aveonline", revokedAt: null }],
    });
    mocks.vaultReveal.mockImplementation(async () => {
      lastRevealedBuffer = Uint8Array.from(validAveonlinePlaintext);
      return lastRevealedBuffer;
    });
    mocks.daneMunicipalityFindMany.mockResolvedValue([
      {
        code: "05001",
        name: "MEDELLÍN",
        departmentCode: "05",
        department: { name: "ANTIOQUIA" },
      },
      {
        code: "11001",
        name: "BOGOTÁ, D.C.",
        departmentCode: "11",
        department: { name: "BOGOTÁ, D.C." },
      },
    ]);
    mocks.stockLocationUpdate.mockResolvedValue(undefined);
    mocks.adminActionLogCreate.mockResolvedValue(undefined);
    mocks.queryRaw.mockResolvedValue([
      {
        id: actorId,
        authUserId: randomUUID(),
        email: "admin@example.test",
        role: "SUPERADMIN",
      },
    ]);
  });

  it("returns mfaStale=true when recent step-up MFA expired", async () => {
    mocks.getAdminSession.mockRejectedValueOnce(new MockAdminAuthorizationError("MFA_STALE"));
    const form = new FormData();
    form.set("locationId", locationId);
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);
    expect(result.status).toBe("error");
    expect(result.mfaStale).toBe(true);
    expect(mocks.stockLocationUpdate).not.toHaveBeenCalled();
  });

  it("rejects extra/unknown fields via closedFormObject", async () => {
    const form = new FormData();
    form.set("locationId", locationId);
    form.set("extra", "malicious");
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);
    expect(result.status).toBe("error");
    expect(mocks.vaultList).not.toHaveBeenCalled();
  });

  it("fails closed when the Aveonline agent has incomplete or invalid phone/city data and zeros secret buffer", async () => {
    mocks.listAgents.mockResolvedValueOnce({
      companyId: "15289",
      configuredAgentId: "28873",
      agents: [],
      resolvedAgent: {
        id: "28873",
        name: "Agente incompleto",
        contactName: null,
        addressLine1: "Cll",
        phoneRaw: "+573031221",
        phoneE164: null,
        cityRaw: "CIUDAD DESCONOCIDA(ANTIOQUIA)",
        email: null,
        documentNumber: null,
        isPrincipal: false,
      },
    });
    const form = new FormData();
    form.set("locationId", locationId);
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);
    expect(result.status).toBe("error");
    expect(result.message).toContain("dirección física válida");
    expect(result.message).toContain("teléfono colombiano de 10 dígitos");
    expect(result.message).toContain("catálogo DANE");
    expect(mocks.stockLocationUpdate).not.toHaveBeenCalled();
    expect(lastRevealedBuffer).not.toBeNull();
    expect(lastRevealedBuffer?.every((byte) => byte === 0)).toBe(true);
  });

  it("syncs StockLocation from Aveonline agent, resolves DANE, audits without PII and revalidates", async () => {
    mocks.listAgents.mockResolvedValueOnce({
      companyId: "15289",
      configuredAgentId: "20362",
      agents: [],
      resolvedAgent: {
        id: "20362",
        name: "Aveonline",
        contactName: "Aveonline",
        addressLine1: "calle 50 50 50",
        phoneRaw: "3000000000",
        phoneE164: "+573000000000",
        cityRaw: "MEDELLIN(ANTIOQUIA)",
        email: "desarrollo1@aveonline.co",
        documentNumber: "120001000",
        isPrincipal: false,
      },
    });
    const form = new FormData();
    form.set("locationId", locationId);
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);

    expect(result.status).toBe("success");
    expect(result.message).toContain("MAIN");
    expect(result.message).toContain("#20362");
    expect(result.message).toContain("05001");
    expect(mocks.consumeOperationRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        operation: "admin.logistics.aveonline.sync-origin",
      }),
    );
    expect(mocks.stockLocationUpdate).toHaveBeenCalledWith({
      where: { id: locationId },
      data: {
        departmentCode: "05",
        municipalityCode: "05001",
        addressLine1: "calle 50 50 50",
        phoneE164: "+573000000000",
      },
    });
    expect(mocks.adminActionLogCreate).toHaveBeenCalledTimes(1);
    const auditCall = mocks.adminActionLogCreate.mock.calls[0]?.[0] as {
      data: { action: string; metadata: Record<string, unknown> };
    };
    expect(auditCall.data.action).toBe("STOCK_LOCATION_ORIGIN_SYNCED_AVEONLINE");
    expect(JSON.stringify(auditCall.data.metadata)).not.toContain("desarrollo1@aveonline.co");
    expect(JSON.stringify(auditCall.data.metadata)).not.toContain("+573000000000");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/logistica");
    expect(lastRevealedBuffer?.every((byte) => byte === 0)).toBe(true);
  });

  it("handles rate limits with a human retry message", async () => {
    mocks.consumeOperationRateLimit.mockRejectedValueOnce(new MockOperationRateLimitError(42));
    const form = new FormData();
    form.set("locationId", locationId);
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);
    expect(result.status).toBe("error");
    expect(result.message).toContain("42 segundos");
  });

  it("zeros secret buffer and returns human error when Aveonline rejects credentials", async () => {
    mocks.listAgents.mockRejectedValueOnce(
      new integrations.ShippingProviderError("Aveonline auth failed.", "HTTP_ERROR"),
    );
    const form = new FormData();
    form.set("locationId", locationId);
    const result = await syncOriginFromAveonlineAction(actionState.initialActionState, form);
    expect(result.status).toBe("error");
    expect(result.message).toContain("rechazó las credenciales");
    expect(mocks.stockLocationUpdate).not.toHaveBeenCalled();
    expect(lastRevealedBuffer?.every((byte) => byte === 0)).toBe(true);
  });
});
