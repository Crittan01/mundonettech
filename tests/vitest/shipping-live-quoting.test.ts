import { randomBytes } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  OWN_CARRIER_CODE,
  buildOwnCarrierQuote,
  filterCarrierQuotesByConfig,
  formatBogotaCutoffHour,
  formatCarrierDisplayName,
  parseShippingOperationalConfig,
} from "../../packages/core/dist/index.js";
import {
  AveonlineShippingProvider,
  computePackedPackage,
  ShippingProviderError,
  type AveonlineCredentials,
} from "../../packages/integrations/dist/index.js";
import {
  signShippingOffersToken,
  verifyShippingOffersToken,
  type SerializedShippingOffer,
} from "../../apps/web/lib/shipping-offers";

const baseCredentials: AveonlineCredentials = {
  username: "demointegracion",
  password: "demo-password-123",
  companyId: "15289",
  companyCode: "DEMO",
  companyDocument: "900123456",
  originLegalName: "Empresa Demo S.A.S.",
  originEmail: "logistica@example.test",
  agentId: "42",
  carrierId: "1009",
  authUrl: "https://app.aveonline.co/api/comunes/v2.0/autenticarusuario.php",
  labelsUrl: "https://app.aveonline.co/api/nal/v1.0/generarGuiaTransporteNacional.php",
  lookupUrl: "https://app.aveonline.co/api/nal/v1.0/consultarGuia.php?ref={requestKey}",
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("PR2 — computePackedPackage (Aveonline cotizarDoble 1-box packer)", () => {
  it("apila una caja 1D a lo largo de la dimensión menor y aplica piso $10.000 COP", () => {
    const packed = computePackedPackage([
      {
        sku: "CABLE-01",
        title: "Cable USB-C",
        quantity: 2,
        weightGrams: 120,
        lengthMillimeters: 150,
        widthMillimeters: 80,
        heightMillimeters: 30,
        unitDeclaredValueCents: 250_000n, // $2.500 COP c/u = $5.000 total → piso $10.000
      },
    ]);
    expect(packed.heightCm).toBe(15);
    expect(packed.widthCm).toBe(8);
    expect(packed.lengthCm).toBe(6); // 3cm * 2
    expect(packed.weightKg).toBe(0.2);
    expect(packed.declaredValuePesos).toBe(10_000);
    expect(packed.totalUnits).toBe(2);
  });

  it("redistribuye a cubo 3D cuando el apilamiento lineal supera 60 cm", () => {
    const packed = computePackedPackage([
      {
        sku: "ROUTER-01",
        title: "Router Wi-Fi 6",
        quantity: 12,
        weightGrams: 500,
        lengthMillimeters: 250,
        widthMillimeters: 200,
        heightMillimeters: 100, // menor=10cm × 12 = 120cm > 60cm
        unitDeclaredValueCents: 12_000_000n, // $120.000 COP c/u
      },
    ]);
    // Volumen total = 10 * 20 * 25 * 12 = 60.000 cm³ → cbrt ≈ 39.1 → ceil 40
    expect(packed.heightCm).toBe(40);
    expect(packed.widthCm).toBe(40);
    expect(packed.lengthCm).toBe(37.5);
    expect(packed.weightKg).toBe(6);
    expect(packed.declaredValuePesos).toBe(1_440_000);
  });

  it("rechaza carrito vacío fail-closed", () => {
    expect(() => computePackedPackage([])).toThrow(ShippingProviderError);
  });
});

describe("PR2 — AveonlineShippingProvider cotizarDoble, fallback 10 min, carriers y carrierId en guía", () => {
  it("cotiza en vivo con BOGOTA(CUNDINAMARCA), filtra numbererror='-0-' y usa caché 10 min ante fallo 503", async () => {
    let nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(nowMs / 1000) + 3600 }),
    ).toString("base64url")}.signature-value-padded-to-exceed-forty-characters`;

    const seenBodies: Record<string, unknown>[] = [];
    let quoteCallCount = 0;
    const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      seenBodies.push(parsed);
      if (parsed.tipo === "auth") {
        return makeJsonResponse({
          status: "ok",
          token: validToken,
          cuentas: [{ usuarios: [{ id: 15289, razon: "Demo" }] }],
        });
      }
      if (parsed.tipo === "cotizarDoble") {
        quoteCallCount += 1;
        if (quoteCallCount === 1) {
          return makeJsonResponse({
            status: "ok",
            cotizaciones: [
              {
                numbererror: "-0-",
                codTransportadora: "1009",
                nombreTransportadora: "COORDINADORA MERCANTIL",
                total: 14500,
                diasentrega: "2",
              },
              {
                numbererror: "-5",
                dataerror: "Sin cobertura",
                codTransportadora: "33",
                nombreTransportadora: "SERVIENTREGA",
                total: 0,
              },
              {
                numbererror: "-0-",
                codTransportadora: "29",
                nombreTransportadora: "ENVIA",
                total: 12900,
                diasentrega: 3,
              },
            ],
          });
        }
        return makeJsonResponse({ status: "error" }, 503);
      }
      return makeJsonResponse({ status: "error" }, 404);
    }) as unknown as typeof fetch;

    const provider = new AveonlineShippingProvider(
      { ...baseCredentials, companyId: "99001" },
      { fetchImpl, now: () => nowMs },
    );

    const request = {
      origin: {
        municipalityCode: "11001",
        municipalityName: "Bogotá, D.C.",
        departmentName: "Bogotá, D.C.",
      },
      destination: {
        municipalityCode: "05001",
        municipalityName: "Medellín",
        departmentName: "Antioquia",
      },
      items: [
        {
          sku: "SSD-1TB",
          title: "SSD NVMe 1TB",
          quantity: 1,
          weightGrams: 300,
          lengthMillimeters: 180,
          widthMillimeters: 120,
          heightMillimeters: 40,
          unitDeclaredValueCents: 35_000_000n,
        },
      ],
      cashOnDelivery: false,
    };

    const live = await provider.quoteRates(request);
    expect(live.estimated).toBe(false);
    expect(live.quotes).toHaveLength(2);
    expect(live.quotes[0]).toMatchObject({
      carrierId: "1009",
      shippingCents: 1_450_000n,
      deliveryDays: 2,
      estimated: false,
    });
    expect(live.quotes[1]).toMatchObject({
      carrierId: "29",
      shippingCents: 1_290_000n,
      deliveryDays: 3,
    });

    const sentQuote = seenBodies.find((body) => body.tipo === "cotizarDoble");
    expect(sentQuote?.origen).toBe("BOGOTA(CUNDINAMARCA)");
    expect(sentQuote?.destino).toBe("MEDELLIN(ANTIOQUIA)");
    expect(sentQuote?.plugin).toBe("apiave");

    // 2 minutos después Aveonline devuelve 503 → cae a caché last-good marcada estimated: true
    nowMs += 120_000;
    const cached = await provider.quoteRates(request);
    expect(cached.estimated).toBe(true);
    expect(cached.quotes).toHaveLength(2);
    expect(cached.quotes.every((quote) => quote.estimated)).toBe(true);

    // 11 minutos después la caché expiró → propaga error transitorio
    nowMs += 11 * 60_000;
    await expect(provider.quoteRates(request)).rejects.toThrow(ShippingProviderError);
  });

  it("createLabel usa input.carrierId elegido en checkout y ajusta relacion_envios='0' para Envía (29)", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(nowMs / 1000) + 3600 }),
    ).toString("base64url")}.signature-value-padded-to-exceed-forty-characters`;

    let capturedGuideBody: Record<string, unknown> | undefined;
    const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (parsed.tipo === "auth") {
        return makeJsonResponse({
          status: "ok",
          token: validToken,
          cuentas: [{ usuarios: [{ id: 15289, razon: "Demo" }] }],
        });
      }
      capturedGuideBody = parsed;
      return makeJsonResponse({
        status: "ok",
        resultado: {
          guia: {
            codigo: "0",
            numguia: "ENV-998877",
            dsreferencia: parsed.dsreferencia,
            transportadora: "ENVIA",
          },
        },
      });
    }) as unknown as typeof fetch;

    const provider = new AveonlineShippingProvider(baseCredentials, {
      fetchImpl,
      now: () => nowMs,
    });
    const label = await provider.createLabel({
      packageId: "11111111-1111-4111-8111-111111111111",
      requestKey: "shipment:pkg:1:v1",
      orderNumber: "MNT-2026-0001",
      carrierId: "29",
      origin: {
        name: "Bodega",
        documentNumber: "900123456",
        email: "ops@example.test",
        phoneE164: "+573001112233",
        addressLine1: "Calle 100 # 15-20",
        neighborhood: "Chico",
        departmentCode: "11",
        departmentName: "Bogotá, D.C.",
        municipalityCode: "11001",
        municipalityName: "Bogotá, D.C.",
      },
      destination: {
        name: "Cliente Prueba",
        documentNumber: "1020304050",
        email: "cliente@example.test",
        phoneE164: "+573109998877",
        addressLine1: "Carrera 43A # 1-50",
        neighborhood: "Poblado",
        departmentCode: "05",
        departmentName: "Antioquia",
        municipalityCode: "05001",
        municipalityName: "Medellín",
      },
      declaredValueCents: 25_000_000n,
      weightGrams: 500,
      lengthMillimeters: 200,
      widthMillimeters: 150,
      heightMillimeters: 80,
      cashOnDeliveryCents: 0n,
      contents: [{ sku: "SKU-1", title: "Producto", quantity: 1, declaredValueCents: 25_000_000n }],
    });

    expect(label.carrier).toBe("ENVIA");
    expect(capturedGuideBody?.idtransportador).toBe("29");
    expect(capturedGuideBody?.relacion_envios).toBe("0");
  });

  it("listEnabledCarriers consulta transportadora.php y cachea por 24 horas", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(nowMs / 1000) + 3600 }),
    ).toString("base64url")}.signature-value-padded-to-exceed-forty-characters`;

    let carrierCalls = 0;
    const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (parsed.tipo === "auth") {
        return makeJsonResponse({
          status: "ok",
          token: validToken,
          cuentas: [{ usuarios: [{ id: 99002, razon: "Demo" }] }],
        });
      }
      carrierCalls += 1;
      return makeJsonResponse({
        status: "ok",
        transportadoras: [
          { id: 1009, text: "COORDINADORA MERCANTIL" },
          { id: 29, text: "ENVIA" },
        ],
      });
    }) as unknown as typeof fetch;

    const provider = new AveonlineShippingProvider(
      { ...baseCredentials, companyId: "99002" },
      { fetchImpl, now: () => nowMs },
    );
    const first = await provider.listEnabledCarriers();
    const second = await provider.listEnabledCarriers();
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(carrierCalls).toBe(1);
  });
});

describe("PR2 — Envío propio por localidades y reglas de transportadoras (@mundonettech/core)", () => {
  it("parseShippingOperationalConfig es fail-closed si enabled=true pero 0 localidades válidas", () => {
    const parsed = parseShippingOperationalConfig({
      ownCarrier: {
        enabled: true,
        label: "Envío rápido",
        priceCents: "1500000",
        cutoffHour: 14,
        codEnabled: false,
        zones: { "11001": ["localidad-inexistente"] },
      },
    });
    expect(parsed.ownCarrier.enabled).toBe(false);
    expect(parsed.ownCarrier.zones).toEqual({});
  });

  it("buildOwnCarrierQuote respeta localidades, umbral gratis, hora de corte Bogotá y bandera COD", () => {
    const config = parseShippingOperationalConfig({
      ownCarrier: {
        enabled: true,
        label: "Mensajería Propia",
        priceCents: "1200000",
        freeShippingThresholdCents: "25000000",
        cutoffHour: 14,
        codEnabled: false,
        zones: { "11001": ["usaquen", "chapinero"] },
      },
    }).ownCarrier;

    // 10:00 AM Bogotá (15:00 UTC) → antes de corte 14:00 → deliveryDays = 0
    const morning = buildOwnCarrierQuote({
      config,
      defaultLabel: "Envío propio",
      municipalityCode: "11001",
      localityCode: "chapinero",
      merchandiseTotalCents: 15_000_000n,
      now: new Date("2026-12-10T15:00:00.000Z"),
    });
    expect(morning).not.toBeNull();
    expect(morning?.carrierCode).toBe(OWN_CARRIER_CODE);
    expect(morning?.shippingCents).toBe(1_200_000n);
    expect(morning?.deliveryDays).toBe(0);
    expect(morning?.codEligible).toBe(false);

    // 4:00 PM Bogotá (21:00 UTC) + compra >= $250.000 → envío gratis y siguiente día hábil
    const eveningFree = buildOwnCarrierQuote({
      config,
      defaultLabel: "Envío propio",
      municipalityCode: "11001",
      localityCode: "usaquen",
      merchandiseTotalCents: 26_000_000n,
      now: new Date("2026-12-10T21:00:00.000Z"),
    });
    expect(eveningFree?.shippingCents).toBe(0n);
    expect(eveningFree?.deliveryDays).toBe(1);

    // Localidad fuera de cobertura → null
    const uncovered = buildOwnCarrierQuote({
      config,
      defaultLabel: "Envío propio",
      municipalityCode: "11001",
      localityCode: "bosa",
      merchandiseTotalCents: 15_000_000n,
      now: new Date("2026-12-10T15:00:00.000Z"),
    });
    expect(uncovered).toBeNull();
  });

  it("filterCarrierQuotesByConfig excluye pausadas, aplica peso mín/máx y adjunta nota", () => {
    const config = parseShippingOperationalConfig({
      disabledCarriers: ["servientrega"],
      carrierRules: {
        envia: { minWeightKg: 0.5, maxWeightKg: 10, note: "Ideal para cajas medianas" },
      },
    });
    const sampleQuotes = [
      {
        carrierCode: "servientrega",
        carrierName: "SERVIENTREGA",
        carrierId: "33",
        quoteId: "aveonline:33",
        shippingCents: 1_500_000n,
        deliveryDays: 2,
        codEligible: true,
        isOwnCarrier: false,
        estimated: false,
      },
      {
        carrierCode: "envia",
        carrierName: "ENVIA",
        carrierId: "29",
        quoteId: "aveonline:29",
        shippingCents: 1_200_000n,
        deliveryDays: 3,
        codEligible: true,
        isOwnCarrier: false,
        estimated: false,
      },
      {
        carrierCode: "coordinadora-mercantil",
        carrierName: "COORDINADORA MERCANTIL",
        carrierId: "1009",
        quoteId: "aveonline:1009",
        shippingCents: 1_400_000n,
        deliveryDays: 2,
        codEligible: true,
        isOwnCarrier: false,
        estimated: false,
      },
    ];

    const medium = filterCarrierQuotesByConfig(sampleQuotes, config, 2.5);
    expect(medium.map((q) => q.carrierCode)).toEqual(["envia", "coordinadora-mercantil"]);
    expect(medium[0]?.note).toBe("Ideal para cajas medianas");

    // Paquete de 15 kg supera maxWeightKg=10 de Envía → solo Coordinadora
    const heavy = filterCarrierQuotesByConfig(sampleQuotes, config, 15);
    expect(heavy.map((q) => q.carrierCode)).toEqual(["coordinadora-mercantil"]);

    expect(formatCarrierDisplayName("COORDINADORA MERCANTIL")).toBe("Coordinadora Mercantil");
    expect(formatCarrierDisplayName("ENVIA")).toBe("Envía");
    expect(formatBogotaCutoffHour(14)).toBe("2:00 p. m.");
  });
});

describe("PR2 — Sello HMAC offersToken (anti-manipulación de tarifa y transportadora)", () => {
  const secret = randomBytes(32);
  const sampleOffers: SerializedShippingOffer[] = [
    {
      quoteId: "aveonline:1009",
      carrierCode: "coordinadora-mercantil",
      carrierName: "Coordinadora Mercantil",
      carrierId: "1009",
      shippingCents: "1450000",
      totalCents: "36450000",
      deliveryDays: 2,
      deliveryPromiseAt: "2026-12-12T15:00:00.000Z",
      codEligible: true,
      isOwnCarrier: false,
      estimated: false,
      cutoffHour: null,
      note: null,
      reviewFingerprint: "a".repeat(64),
    },
  ];

  it("verifica un token válido y rechaza manipulación, destino distinto o expiración", () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const token = signShippingOffersToken(
      {
        cartId: "cart-1",
        municipalityCode: "11001",
        localityCode: "chapinero",
        offers: sampleOffers,
        nowMs,
      },
      secret,
    );

    const verified = verifyShippingOffersToken(
      token,
      {
        cartId: "cart-1",
        municipalityCode: "11001",
        localityCode: "chapinero",
        nowMs: nowMs + 1000,
      },
      secret,
    );
    expect(verified?.offers[0]?.shippingCents).toBe("1450000");

    // Tampered payload (cambiando flete a 0)
    const [encoded, sig] = token.split(".");
    const tampered = Buffer.from(
      Buffer.from(encoded!, "base64url").toString("utf8").replace("1450000", "0"),
      "utf8",
    ).toString("base64url");
    expect(
      verifyShippingOffersToken(
        `${tampered}.${sig}`,
        { cartId: "cart-1", municipalityCode: "11001", localityCode: "chapinero", nowMs },
        secret,
      ),
    ).toBeNull();

    // Cambio de localidad → rechazado
    expect(
      verifyShippingOffersToken(
        token,
        { cartId: "cart-1", municipalityCode: "11001", localityCode: "suba", nowMs },
        secret,
      ),
    ).toBeNull();

    // Expirado (> 15 min) → rechazado
    expect(
      verifyShippingOffersToken(
        token,
        {
          cartId: "cart-1",
          municipalityCode: "11001",
          localityCode: "chapinero",
          nowMs: nowMs + 16 * 60_000,
        },
        secret,
      ),
    ).toBeNull();
  });
});
