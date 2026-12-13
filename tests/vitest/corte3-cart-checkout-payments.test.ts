import { describe, expect, it } from "vitest";

import {
  calculateCartPricing,
  calculateOrderTaxes,
  formatCopCents,
  formatSignedCopCents,
} from "../../packages/core/src/index";
import {
  isWithinLaw2300ContactWindow,
  nextLaw2300ContactWindowStart,
} from "../../packages/legal-co/src/index";
import {
  calculateCude,
  calculateCufe,
  parseDianCredentials,
} from "../../packages/integrations/src/dian";
import { parseEmailCredentials } from "../../packages/integrations/src/resend";
import {
  AveonlineShippingProvider,
  parseAveonlineCredentials,
} from "../../packages/integrations/src/shipping-providers";
import { assertPaidOrder } from "../../packages/integrations/src/shipping-shared";
import {
  computeTimelineData,
  formatStatusEventReason,
} from "../../apps/web/components/orders/order-timeline";
import { validateOperationalCredentialValues } from "../../apps/web/components/admin/integration-credential-validation";
import { estimateShippingForMunicipality } from "../../apps/web/lib/pdp-cro-helpers";

const enc = (obj: Record<string, unknown>) => new TextEncoder().encode(JSON.stringify(obj));

describe("Corte 3 — Core arithmetic, UVT boundaries and Law 2300", () => {
  it("rejects oversized or malformed strings before BigInt parsing in money formatters", () => {
    expect(() => formatCopCents("9".repeat(25))).toThrow(TypeError);
    expect(() => formatCopCents("0x100")).toThrow(TypeError);
    expect(() => formatCopCents("")).toThrow(TypeError);
    expect(() => formatSignedCopCents("1".repeat(25))).toThrow(TypeError);
    expect(formatCopCents("145000000")).toContain("1.450.000");
  });

  it("evaluates UVT_THRESHOLD_EXCLUDED with exact integer multiplication (no rounding loophole)", () => {
    // 3 units with threshold T = 50 * 100_00 = 500_000 cents per unit; netCents = 3*T + 1 strictly exceeds T/unit.
    const uvtValueCents = 10_000n;
    const uvtLimit = 50;
    const thresholdCents = uvtValueCents * BigInt(uvtLimit);
    const result = calculateOrderTaxes(
      [
        {
          lineId: "line-1",
          quantity: 3,
          netCents: thresholdCents * 3n + 1n,
          taxGroupCode: "TECH_50_UVT",
          taxGroupName: "Portátiles tope 50 UVT",
          treatment: "UVT_THRESHOLD_EXCLUDED",
          catalogRateBps: 0,
          uvtLimit,
          aboveUvtRateBps: 1900,
        },
      ],
      { regime: "RESPONSABLE_IVA", uvtValueCents, uvtYear: 2026 },
    );
    expect(result.lines[0]?.rule).toBe("UVT_STANDARD_ABOVE_LIMIT");
    expect(result.lines[0]?.appliedRateBps).toBe(1900);
  });

  it("omits wholesaleTierId when the matched tier does not reduce line unitPriceCents", () => {
    const pricing = calculateCartPricing(
      [
        {
          id: "l1",
          productId: "p1",
          categoryId: "c1",
          variantId: "v1",
          bundleId: null,
          bundleQuantity: null,
          quantity: 5,
          unitPriceCents: 100_000n,
        },
      ],
      [
        {
          id: "tier-non-improving",
          scope: "PRODUCT",
          productId: "p1",
          categoryId: null,
          variantId: null,
          minimumQuantity: 3,
          unitPriceCents: 120_000n,
        },
      ],
      new Map(),
      null,
    );
    expect(pricing.wholesaleDiscountCents).toBe(0n);
    expect(pricing.lines[0]?.wholesaleTierId).toBeNull();
  });

  it("enforces Colombian Law 2300 commercial contact window (America/Bogota)", () => {
    // Monday 2026-08-03 10:00 Bogota (non-holiday) -> allowed
    expect(isWithinLaw2300ContactWindow("2026-08-03T10:00:00-05:00")).toBe(true);
    // Monday 2026-08-03 20:00 Bogota -> outside window -> Tuesday 07:00 Bogota
    expect(isWithinLaw2300ContactWindow("2026-08-03T20:00:00-05:00")).toBe(false);
    expect(nextLaw2300ContactWindowStart("2026-08-03T20:00:00-05:00").toISOString()).toBe(
      new Date("2026-08-04T07:00:00-05:00").toISOString(),
    );
    // Friday 2026-08-07 is Batalla de Boyacá (holiday) -> Saturday 08:00 Bogota
    expect(isWithinLaw2300ContactWindow("2026-08-07T11:00:00-05:00")).toBe(false);
    expect(nextLaw2300ContactWindowStart("2026-08-07T11:00:00-05:00").toISOString()).toBe(
      new Date("2026-08-08T08:00:00-05:00").toISOString(),
    );
    // Saturday 15:00 Bogota -> Monday 07:00 Bogota (skips Sunday)
    expect(isWithinLaw2300ContactWindow("2026-08-08T15:00:00-05:00")).toBe(false);
    expect(nextLaw2300ContactWindowStart("2026-08-08T15:00:00-05:00").toISOString()).toBe(
      new Date("2026-08-10T07:00:00-05:00").toISOString(),
    );
  });
});

describe("Corte 3 — Integrations & Sandbox hardening", () => {
  it("blocks fulfillment on partial COD that does not cover full order.totalCents", async () => {
    const fakeTx = {
      $queryRaw: async () => [{ now: new Date("2026-12-06T00:00:00Z") }],
      orderFulfillment: { findFirst: async () => null },
      shipment: { findFirst: async () => null },
      paymentAttempt: {
        findMany: async () => [
          {
            provider: "COD",
            status: "PENDING",
            amountCents: 10_000n,
            expiresAt: new Date("2030-01-01T00:00:00Z"),
            transactions: [],
          },
        ],
      },
    } as unknown as Parameters<typeof assertPaidOrder>[0];
    await expect(
      assertPaidOrder(
        fakeTx,
        {
          id: "00000000-0000-4000-8000-000000000001",
          orderStatus: "CONFIRMED",
          paymentStatus: "UNPAID",
          totalCents: 1_000_000n,
        } as Parameters<typeof assertPaidOrder>[1],
        { requireFullCodCoverage: true },
      ),
    ).rejects.toThrow(/Only paid orders or open cash-on-delivery/);
    // MNT-SEC-006: default guard MUST also reject under-covered COD (e.g. 60.000 COD on 100.000 order)
    await expect(
      assertPaidOrder(fakeTx, {
        id: "00000000-0000-4000-8000-000000000001",
        orderStatus: "CONFIRMED",
        paymentStatus: "UNPAID",
        codRiskStatus: "APPROVED",
        totalCents: 1_000_000n,
      } as Parameters<typeof assertPaidOrder>[1]),
    ).rejects.toThrow(/Only paid orders or open cash-on-delivery/);

    const partialSixtyOnHundredTx = {
      ...fakeTx,
      paymentAttempt: {
        findMany: async () => [
          {
            provider: "COD",
            status: "PENDING",
            amountCents: 6_000_000n,
            expiresAt: new Date("2030-01-01T00:00:00Z"),
            transactions: [],
          },
        ],
      },
    } as unknown as Parameters<typeof assertPaidOrder>[0];
    await expect(
      assertPaidOrder(partialSixtyOnHundredTx, {
        id: "00000000-0000-4000-8000-000000000002",
        orderStatus: "CONFIRMED",
        paymentStatus: "UNPAID",
        codRiskStatus: "APPROVED",
        totalCents: 10_000_000n,
      } as Parameters<typeof assertPaidOrder>[1]),
    ).rejects.toThrow(/Only paid orders or open cash-on-delivery/);
  });

  it("validates decoded byte lengths for Resend svixSecret and unsubscribeSecret (server + client)", () => {
    const validBase = {
      apiKey: "re_test_12345678901234567890",
      fromEmail: "pedidos@example.test",
      fromName: "Tienda",
      replyTo: null,
      svixSecret: `whsec_${Buffer.from("1234567890123456").toString("base64")}`,
      unsubscribeSecret: Buffer.from("a".repeat(32)).toString("base64"),
      apiUrl: "https://api.resend.com/emails",
    };
    expect(() => parseEmailCredentials(enc(validBase), "LOCAL")).not.toThrow();

    // 32 ASCII chars base64 decode to only 24 bytes (< 32 bytes required by email-service.ts)
    expect(() =>
      parseEmailCredentials(enc({ ...validBase, unsubscribeSecret: "u".repeat(32) }), "LOCAL"),
    ).toThrow(/invalid/i);

    // 14 base64 chars after whsec_ decode to 10 bytes (< 16 bytes required by svix.ts)
    expect(() =>
      parseEmailCredentials(
        enc({ ...validBase, svixSecret: `whsec_${Buffer.from("short10byt").toString("base64")}` }),
        "LOCAL",
      ),
    ).toThrow(/invalid/i);

    const clientErrors = validateOperationalCredentialValues(
      "resend",
      {
        accountName: "Resend sandbox",
        svixSecret: "whsec_c2hvcnQ=",
        unsubscribeSecret: "u".repeat(32),
      },
      "LOCAL",
      true,
    );
    expect(clientErrors.svixSecret).toBeTruthy();
    expect(clientErrors.unsubscribeSecret).toBeTruthy();
  });

  it("preserves {requestKey} inside Aveonline REST path URLs and rejects HTML 404 on findLabel", async () => {
    const creds = parseAveonlineCredentials(
      enc({
        username: "ave-user",
        password: "ave-password-123",
        companyId: "123",
        companyCode: "COMP",
        companyDocument: "900123456",
        originLegalName: "Comercio Pruebas SAS",
        originEmail: "logistica@example.test",
        agentId: "1",
        carrierId: "2",
        authUrl: "https://app.aveonline.co/api/comunes/v1.0/autenticarusuario.php",
        labelsUrl: "https://app.aveonline.co/api/nacional/v1.0/generarGuia2.php",
        lookupUrl: "https://app.aveonline.co/api/guias/{requestKey}",
      }),
      "PRD",
    );
    expect(creds.lookupUrl).toBe("https://app.aveonline.co/api/guias/{requestKey}");

    let callCount = 0;
    let calledLookupUrl = "";
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const jwtPayload = Buffer.from(JSON.stringify({ exp: futureExp })).toString("base64url");
    const mockJwt = `eyJhbGciOiJIUzI1NiJ9.${jwtPayload}.sig`;
    const provider = new AveonlineShippingProvider(creds, {
      allowLoopback: false,
      fetchImpl: async (url) => {
        callCount += 1;
        if (callCount === 1) {
          return new Response(JSON.stringify({ status: "ok", token: mockJwt }), { status: 200 });
        }
        calledLookupUrl = String(url);
        return new Response("<!DOCTYPE html><html><body>404 Not Found</body></html>", {
          status: 404,
          headers: { "content-type": "text/html" },
        });
      },
    });
    await expect(provider.findLabel("req-key-path-1")).rejects.toMatchObject({
      code: "NETWORK_UNCERTAIN",
    });
    expect(calledLookupUrl).toBe("https://app.aveonline.co/api/guias/req-key-path-1");
  });

  it("uses invoiceTechnicalKey (ClTec) for CUFE while keeping softwarePin for CUDE", () => {
    const common = {
      fullNumber: "SETT1",
      issueDate: new Date("2026-12-06T12:00:00-05:00"),
      subtotalCents: 100_000n,
      discountCents: 0n,
      taxCents: 19_000n,
      totalCents: 119_000n,
      issuerNit: "9010000001",
      buyerDocumentNumber: "1020304050",
      buyerDocumentType: "CC",
      softwarePin: "pin-software-123",
      technicalKey: "cltec-resolution-key-999",
      production: false,
    };
    const cufeWithClTec = calculateCufe(common);
    const cufeWithPin = calculateCufe({ ...common, technicalKey: null });
    const cude = calculateCude(common);
    expect(cufeWithClTec).not.toBe(cufeWithPin);
    expect(cude).toBe(cufeWithPin);

    const parsed = parseDianCredentials(
      enc({
        bearerToken: "b".repeat(32),
        providerUrl: "https://dian.example.test",
        issuerNit: "9010000001",
        issuerDv: "1",
        issuerLegalName: "Comercio Pruebas SAS",
        issuerEmail: "facturacion@example.test",
        issuerAddress: "Carrera 7 # 71-21",
        issuerDepartmentCode: "11",
        issuerDepartmentName: "Bogotá, D.C.",
        issuerMunicipalityCode: "11001",
        issuerMunicipalityName: "Bogotá, D.C.",
        issuerPostalCode: "110231",
        issuerPhoneE164: "+573001234567",
        softwareId: "soft-123456",
        softwarePin: "12345",
        invoiceTechnicalKey: "cltec-resolution-key-999",
        invoicePrefix: "SETT",
        invoiceResolutionNumber: "18760000001",
        invoiceResolutionStart: 1,
        invoiceResolutionEnd: 5000,
        invoiceResolutionDate: "2026-01-01",
        invoiceResolutionValidFrom: "2026-01-01",
        invoiceResolutionValidTo: "2027-01-01",
        creditNotePrefix: "NC",
      }),
      "LOCAL",
    );
    expect(parsed.invoiceTechnicalKey).toBe("cltec-resolution-key-999");
  });
});

describe("Corte 3 — Storefront timeline & shipping estimator accuracy", () => {
  it("does not mark PARTIALLY_FULFILLED order as Delivered even when its only shipment is DELIVERED", () => {
    const timeline = computeTimelineData({
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      fulfillmentStatus: "PARTIALLY_FULFILLED",
      createdAt: new Date("2026-12-01T10:00:00Z"),
      shipments: [
        {
          id: "s1",
          status: "DELIVERED",
          carrier: "Aveonline",
          trackingCode: "GUIA-1",
          promisedAt: new Date("2026-12-05T15:00:00Z"),
          readyAt: new Date("2026-12-02T10:00:00Z"),
          shippedAt: new Date("2026-12-02T16:00:00Z"),
          deliveredAt: new Date("2026-12-03T15:00:00Z"),
        },
      ],
    });
    const deliveredStage = timeline.stages.find((stage) => stage.key === "delivered");
    expect(deliveredStage?.state).toBe("active");
    expect(deliveredStage?.detail).toContain("Entrega parcial");
    expect(formatStatusEventReason("Some raw internal note")).toBe("Actualización operativa");
  });

  it("distinguishes partial-zone vs all-zone free local shipping in multi-zone municipalities", () => {
    const estimate = estimateShippingForMunicipality(
      {
        localDeliveryEnabled: true,
        clickAndCollectEnabled: false,
        standardShippingCents: "1800000",
        deliveryPromiseDays: 5,
        deliveryPromiseText: "Entrega en 2 a 5 días hábiles",
        daneCoverageText: "Cobertura nacional verificada",
        localZones: [
          {
            code: "BOG_NORTE",
            name: "Zona Norte",
            municipalityCodes: ["11001"],
            baseFeeCents: "1000000",
            freeShippingThresholdCents: "20000000",
            cutoffMinutes: 900,
            deliveryPromiseMinutes: 180,
          },
          {
            code: "BOG_PERIF",
            name: "Zona Periferia",
            municipalityCodes: ["11001"],
            baseFeeCents: "1500000",
            freeShippingThresholdCents: null,
            cutoffMinutes: 900,
            deliveryPromiseMinutes: 360,
          },
        ],
      },
      "11001",
      "25000000",
    );
    expect(estimate?.kind).toBe("local");
    if (estimate?.kind === "local") {
      expect(estimate.qualifiesFreeShipping).toBe(true);
      expect(estimate.allZonesQualifyFreeShipping).toBe(false);
    }
  });
});
