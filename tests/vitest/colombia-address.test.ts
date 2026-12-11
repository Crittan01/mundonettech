import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  composeStructuredRuralAddress,
  composeStructuredUrbanAddress,
  defaultPostalCodeForMunicipality,
  detectEmailTypo,
  formatDaneDisplayName,
  getCityZone,
  getCityZoneCatalog,
  inferBogotaLocalityFromAddress,
  inferBogotaLocalityFromNeighborhood,
  inferBogotaLocalityFromPostalCode,
  normalizePersonName,
  suggestEmailDomains,
  validateCruceNumber,
  validatePersonName,
  validateViaNumber,
} from "../../packages/core/dist/index.js";
import * as core from "../../packages/core/dist/index.js";
import * as dbModule from "../../packages/db/dist/index.js";
import * as integrations from "../../packages/integrations/dist/index.js";
import {
  WompiPaymentProvider,
  type WompiCredentials,
} from "../../packages/integrations/dist/index.js";
import * as numericUtils from "../../apps/web/components/forms/numeric-utils";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  formString,
  type ActionState,
} from "../../apps/web/lib/action-state";
import { loadActionModule } from "./a2-action-loader.js";

describe("Colombian checkout geography, localities, postal codes and address composer", () => {
  it("expone las 20 localidades oficiales de Bogotá y rechaza localidades o ciudades inválidas", () => {
    const bogota = getCityZoneCatalog("11001");
    expect(bogota).not.toBeNull();
    expect(bogota?.zones).toHaveLength(20);
    expect(getCityZone("11001", "chapinero")?.name).toBe("Chapinero");
    expect(getCityZone("11001", "USAQUEN")?.defaultPostalCode).toBe("110111");
    expect(getCityZone("11001", "localidad-inexistente")).toBeNull();
    expect(getCityZoneCatalog("05001")).toBeNull();
    expect(getCityZone("05001", "chapinero")).toBeNull();
  });

  it("resuelve códigos postales MinTIC de 6 dígitos para ciudades principales", () => {
    expect(defaultPostalCodeForMunicipality("11001")).toBe("110111");
    expect(defaultPostalCodeForMunicipality("05001")).toBe("050001");
    expect(defaultPostalCodeForMunicipality("76001")).toBe("760001");
    expect(defaultPostalCodeForMunicipality("08001")).toBe("080001");
    expect(defaultPostalCodeForMunicipality("99999")).toBeNull();
  });

  it("infiere la localidad de Bogotá desde código postal, barrio y nomenclatura urbana", () => {
    expect(inferBogotaLocalityFromPostalCode("110111")?.code).toBe("usaquen");
    expect(inferBogotaLocalityFromPostalCode("110231")?.code).toBe("chapinero");
    expect(inferBogotaLocalityFromPostalCode("111111")?.code).toBe("suba");
    expect(inferBogotaLocalityFromPostalCode("110821")?.code).toBe("kennedy");
    expect(inferBogotaLocalityFromPostalCode("050001")).toBeNull();

    expect(inferBogotaLocalityFromNeighborhood("Chicó Norte")?.code).toBe("chapinero");
    expect(inferBogotaLocalityFromNeighborhood("CEDRITOS")?.code).toBe("usaquen");
    expect(inferBogotaLocalityFromNeighborhood("Colina Campestre")?.code).toBe("suba");
    expect(inferBogotaLocalityFromNeighborhood("Modelia")?.code).toBe("fontibon");
    expect(inferBogotaLocalityFromNeighborhood("barrio inventado xyz")).toBeNull();

    expect(
      inferBogotaLocalityFromAddress({ viaType: "Calle", viaNumber: "140", cruceNumber: "15-20" })
        ?.code,
    ).toBe("usaquen");
    expect(
      inferBogotaLocalityFromAddress({ viaType: "Carrera", viaNumber: "7", cruceNumber: "71-21" })
        ?.code,
    ).toBe("chapinero");
    expect(
      inferBogotaLocalityFromAddress({ viaType: "Calle", viaNumber: "170", cruceNumber: "55-10" })
        ?.code,
    ).toBe("suba");
  });

  it("valida y compone direcciones urbanas y rurales estructuradas de Colombia", () => {
    expect(validateViaNumber("127A")).toBeNull();
    expect(validateViaNumber("abc")).toBeTypeOf("string");
    expect(validateCruceNumber("15-24")).toBeNull();
    expect(validateCruceNumber("15")).toContain("placa");
    expect(validateCruceNumber("sin-numeros")).toBeTypeOf("string");

    const urban = composeStructuredUrbanAddress({
      viaType: "Carrera",
      viaNumber: "7",
      viaBis: true,
      viaCardinal: "Norte",
      cruceNumber: "71A-21",
      destination: {
        apartment: "402",
        tower: "B",
        complexName: "Altos del Parque",
        referencePoint: "Frente al parque",
      },
    });
    expect(urban).toBe(
      "Carrera 7 Bis Norte # 71A-21 (Apto 402, Torre B, Altos del Parque · Ref: Frente al parque)",
    );

    const rural = composeStructuredRuralAddress({
      vereda: "El Hato",
      finca: "La Esperanza",
      reference: "Km 4 vía principal",
      altPhoneDigits: "3001234567",
    });
    expect(rural).toBe(
      "Vereda El Hato · Finca La Esperanza · Ref: Km 4 vía principal · Tel. zona: 3001234567",
    );
  });

  it("normaliza y valida nombres de personas, formato DANE y sugerencias/typos de correo", () => {
    expect(normalizePersonName("  maría de los ángeles o'connor  ")).toBe(
      "María de los Ángeles O'Connor",
    );
    expect(normalizePersonName("JUAN CARLOS")).toBe("Juan Carlos");
    expect(validatePersonName("Laura Rodríguez", { maxWords: 3 })).toBeUndefined();
    expect(validatePersonName("Laura 123", { maxWords: 3 })).toContain("solo letras");
    expect(validatePersonName("A", { maxWords: 3 })).toContain("2 letras");
    expect(validatePersonName("Uno Dos Tres Cuatro", { maxWords: 3 })).toContain("máximo 3");

    expect(formatDaneDisplayName("BOGOTÁ, D.C.")).toBe("Bogotá, D.C.");
    expect(formatDaneDisplayName("MEDELLÍN")).toBe("Medellín");
    expect(formatDaneDisplayName("VALLE DEL CAUCA")).toBe("Valle del Cauca");

    expect(suggestEmailDomains("ana@gm")).toEqual(["ana@gmail.com"]);
    expect(suggestEmailDomains("ana@").length).toBeGreaterThanOrEqual(4);
    expect(suggestEmailDomains("ana@gmail.com")).toEqual([]);
    expect(suggestEmailDomains("ana")).toEqual([]);
    expect(detectEmailTypo("ana@gmial.com")).toBe("ana@gmail.com");
    expect(detectEmailTypo("ana@hotmal.com")).toBe("ana@hotmail.com");
    expect(detectEmailTypo("ana@gmail.com")).toBeNull();
  });
});

describe("Wompi hosted checkout security and loopback behavior", () => {
  const credentials: WompiCredentials = {
    publicKey: "pub_test_12345678901234567890",
    privateKey: "prv_test_12345678901234567890",
    integritySecret: "test_integrity_12345678901234567890",
    eventsSecret: "test_events_12345678901234567890",
    mode: "test",
  };
  const now = new Date("2026-12-10T10:00:00.000Z");
  const expiresAt = new Date("2026-12-10T10:30:00.000Z");

  it("firma importe y referencia, omite redirect en loopback y no expone PII ni secretos", async () => {
    const provider = new WompiPaymentProvider(credentials);
    const result = await provider.start({
      attemptId: "attempt-1",
      reference: "mnt_ref_20261210_01",
      amountCents: 12_500_000n,
      returnUrl: "http://127.0.0.1:4010/recibo/token123",
      expiresAt,
      now,
      customer: {
        email: "comprador@example.co",
        fullName: "Laura Rodríguez",
        phoneE164: "+573143066212",
        legalIdType: "CC",
        legalId: "1032456789",
      },
    });

    const expectedSignature = createHash("sha256")
      .update(
        `mnt_ref_20261210_0112500000COP${expiresAt.toISOString()}${credentials.integritySecret}`,
        "utf8",
      )
      .digest("hex");
    expect(result.checkoutUrl).not.toBeNull();
    if (!result.checkoutUrl) throw new Error("Expected a Wompi hosted checkout URL.");
    const url = new URL(result.checkoutUrl);

    expect(url.searchParams.get("signature:integrity")).toBe(expectedSignature);
    expect(url.searchParams.get("amount-in-cents")).toBe("12500000");
    expect(url.searchParams.get("reference")).toBe("mnt_ref_20261210_01");
    expect(url.searchParams.has("redirect-url")).toBe(false);
    expect([...url.searchParams.keys()].filter((key) => key.startsWith("customer-data:"))).toEqual(
      [],
    );

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(credentials.privateKey);
    expect(serialized).not.toContain(credentials.integritySecret);
    expect(serialized).not.toContain(credentials.eventsSecret);
    expect(serialized).not.toContain("comprador@example.co");
    expect(serialized).not.toContain("1032456789");
  });

  it("incluye redirect-url HTTPS en ambientes públicos (STG/PRD)", async () => {
    const provider = new WompiPaymentProvider(credentials);
    const result = await provider.start({
      attemptId: "attempt-2",
      reference: "mnt_ref_20261210_02",
      amountCents: 5_000_000n,
      returnUrl: "https://mundonettech.co/recibo/token456",
      expiresAt,
      now,
    });
    expect(result.checkoutUrl).not.toBeNull();
    if (!result.checkoutUrl) throw new Error("Expected a Wompi hosted checkout URL.");
    const url = new URL(result.checkoutUrl);

    expect(url.searchParams.get("redirect-url")).toBe("https://mundonettech.co/recibo/token456");
  });
});

describe("Admin COD toggle action (toggleCodEnabledAction)", () => {
  class TestAdminAuthorizationError extends Error {
    constructor(readonly code: string) {
      super(code);
      this.name = "AdminAuthorizationError";
    }
  }

  const idle: ActionState = { status: "idle", message: "" };
  const setCodEnabled = vi.fn();
  const revalidatePath = vi.fn();
  const updateTag = vi.fn();
  const getAdminSession = vi.fn();
  const getRequestSecurityContext = vi.fn();

  const actions = loadActionModule<
    Record<string, (previous: ActionState, formData: FormData) => Promise<ActionState>>
  >("admin-payments", {
    "@mundonettech/core": core,
    "@mundonettech/db": dbModule,
    "@mundonettech/integrations": integrations,
    "next/cache": { revalidatePath, updateTag },
    "@/components/forms/numeric-utils": numericUtils,
    "@/lib/action-state": {
      actionError,
      actionSuccess,
      closedFormObject,
      formSnapshot,
      formString,
    },
    "@/lib/db": { getDatabase: () => ({}) },
    "@/lib/integrations": {
      paymentService: () => ({ setCodEnabled }),
      codReconciliationService: () => ({}),
      paymentRefundService: () => ({}),
      storeCreditService: () => ({}),
      blockedIdentityService: () => ({}),
    },
    "@/lib/payment-identities": {
      documentIdentityHash: vi.fn(),
      emailIdentityHash: vi.fn(),
      phoneIdentityHash: vi.fn(),
    },
    "@/lib/security/admin-auth": {
      AdminAuthorizationError: TestAdminAuthorizationError,
      getAdminSession,
    },
    "@/lib/security/request-context": { getRequestSecurityContext },
  });

  it("activa y desactiva COD con MFA reciente, audita e invalida caché del storefront", async () => {
    vi.clearAllMocks();
    getAdminSession.mockResolvedValue({
      profile: { id: "11111111-1111-4111-8111-111111111111", role: "SUPERADMIN" },
    });
    getRequestSecurityContext.mockResolvedValue({
      ipHash: new Uint8Array(32).fill(1),
      userAgentHash: new Uint8Array(32).fill(2),
    });
    setCodEnabled.mockResolvedValueOnce({ codEnabled: false, previousCodEnabled: true });

    const form = new FormData();
    form.set("codEnabled", "false");
    const result = await actions.toggleCodEnabledAction!(idle, form);

    expect(result.status).toBe("success");
    expect(result.message).toContain("desactivado");
    expect(setCodEnabled).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    expect(updateTag).toHaveBeenCalledWith("storefront:settings");
    expect(revalidatePath).toHaveBeenCalledWith("/checkout");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/pagos");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/configuracion");
  });

  it("devuelve mfaStale: true cuando el step-up MFA expiró y rechaza valores o campos inválidos", async () => {
    vi.clearAllMocks();
    getAdminSession.mockRejectedValueOnce(new TestAdminAuthorizationError("MFA_STALE"));
    const staleForm = new FormData();
    staleForm.set("codEnabled", "true");
    const staleResult = await actions.toggleCodEnabledAction!(idle, staleForm);
    expect(staleResult.status).toBe("error");
    expect(staleResult.mfaStale).toBe(true);
    expect(setCodEnabled).not.toHaveBeenCalled();

    getAdminSession.mockResolvedValue({
      profile: { id: "11111111-1111-4111-8111-111111111111", role: "SUPERADMIN" },
    });
    getRequestSecurityContext.mockResolvedValue({
      ipHash: new Uint8Array(32).fill(1),
      userAgentHash: new Uint8Array(32).fill(2),
    });

    const invalidValue = new FormData();
    invalidValue.set("codEnabled", "yes");
    expect((await actions.toggleCodEnabledAction!(idle, invalidValue)).status).toBe("error");

    const extraField = new FormData();
    extraField.set("codEnabled", "true");
    extraField.set("__proto__", "polluted");
    expect((await actions.toggleCodEnabledAction!(idle, extraField)).status).toBe("error");
    expect(setCodEnabled).not.toHaveBeenCalled();
  });
});
