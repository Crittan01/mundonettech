import { randomBytes } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  OWN_CARRIER_CODE,
  STANDARD_CARRIER_CODE,
  buildOwnCarrierQuote,
  filterCarrierQuotesByConfig,
  formatBogotaCutoffHour,
  formatCarrierDisplayName,
  parseShippingOperationalConfig,
} from "../../packages/core/dist/index.js";
import {
  AveonlineShippingProvider,
  computePackedPackage,
  parseAveonlineCodFlag,
  parseAveonlineQuoteResponse,
  ShippingProviderError,
  type AveonlineCredentials,
  type AveonlineQuoteRequest,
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

  it("MNT-SEC-006 A/B: mantiene paridad exacta de valor declarado con 1.000 unidades con descuento (10.001 pesos vs 10.000 redondeado por unidad)", () => {
    // 1,000 discounted units with exact gross line total = 1,000,100 cents ($10,001.00 COP)
    const exactLineGrossCents = 1_000_100n;
    const roundedUnitCents = (exactLineGrossCents + 500n) / 1_000n; // 1,000 cents/unit (drifts -100 cents when multiplied by 1,000)

    // A-side (legacy unit-rounded input): drifts down to 10,000 pesos
    const legacyPacked = computePackedPackage([
      {
        sku: "DISC-1000",
        title: "Accesorio promocional",
        quantity: 1_000,
        weightGrams: 10,
        lengthMillimeters: 10,
        widthMillimeters: 10,
        heightMillimeters: 10,
        unitDeclaredValueCents: roundedUnitCents,
      },
    ]);
    expect(legacyPacked.declaredValuePesos).toBe(10_000);

    // B-side (production exact lineDeclaredValueCents): matches packing/createLabel exact 10,001 pesos
    const exactPacked = computePackedPackage([
      {
        sku: "DISC-1000",
        title: "Accesorio promocional",
        quantity: 1_000,
        weightGrams: 10,
        lengthMillimeters: 10,
        widthMillimeters: 10,
        heightMillimeters: 10,
        unitDeclaredValueCents: roundedUnitCents,
        lineDeclaredValueCents: exactLineGrossCents,
      },
    ]);
    expect(exactPacked.declaredValuePesos).toBe(10_001);
  });
});

describe("PR2 — AveonlineShippingProvider cotizarDoble, fallback 10 min, carriers y carrierId en guía", () => {
  it("cotiza en vivo con BOGOTA(CUNDINAMARCA), filtra numbererror='-0-' y usa caché 10 min ante fallo 503", async () => {
    let nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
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

  it("no reutiliza fallback entre valores declarados distintos con el mismo bulto", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
    ).toString("base64url")}.signature-value-padded-to-exceed-forty-characters`;
    const declaredValues: number[] = [];
    let quoteCallCount = 0;
    const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (parsed.tipo === "auth") {
        return makeJsonResponse({
          status: "ok",
          token: validToken,
          cuentas: [{ usuarios: [{ id: 99003, razon: "Demo" }] }],
        });
      }
      if (parsed.tipo === "cotizarDoble") {
        quoteCallCount += 1;
        const products = parsed.productos as Array<{ valorDeclarado: number }>;
        declaredValues.push(products[0]!.valorDeclarado);
        if (quoteCallCount === 1) {
          return makeJsonResponse({
            status: "ok",
            cotizaciones: [
              {
                numbererror: "-0-",
                codTransportadora: "1009",
                nombreTransportadora: "COORDINADORA MERCANTIL",
                total: 14500,
                diasentrega: 2,
              },
            ],
          });
        }
        return makeJsonResponse({ status: "error" }, 503);
      }
      return makeJsonResponse({ status: "error" }, 404);
    }) as unknown as typeof fetch;
    const provider = new AveonlineShippingProvider(
      { ...baseCredentials, companyId: "99003" },
      { fetchImpl, now: () => nowMs },
    );
    const baseRequest = {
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
      cashOnDelivery: false,
    } as const;
    const item = {
      sku: "SSD-1TB",
      title: "SSD NVMe 1TB",
      quantity: 1,
      weightGrams: 300,
      lengthMillimeters: 180,
      widthMillimeters: 120,
      heightMillimeters: 40,
    } as const;

    await provider.quoteRates({
      ...baseRequest,
      items: [{ ...item, unitDeclaredValueCents: 35_000_000n }],
    });
    const expensiveQuote = provider.quoteRates({
      ...baseRequest,
      items: [{ ...item, unitDeclaredValueCents: 350_000_000n }],
    });

    await expect(expensiveQuote).rejects.toThrow(ShippingProviderError);
    expect(declaredValues).toEqual([350_000, 3_500_000, 3_500_000]);
  });

  it("no convierte una respuesta COD ambigua en elegibilidad afirmativa", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
    ).toString("base64url")}.signature-value-padded-to-exceed-forty-characters`;
    const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (parsed.tipo === "auth") {
        return makeJsonResponse({
          status: "ok",
          token: validToken,
          cuentas: [{ usuarios: [{ id: 99004, razon: "Demo" }] }],
        });
      }
      return makeJsonResponse({
        status: "ok",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "1009",
            nombreTransportadora: "COORDINADORA MERCANTIL",
            total: 14500,
            diasentrega: 2,
          },
        ],
      });
    }) as unknown as typeof fetch;
    const provider = new AveonlineShippingProvider(
      { ...baseCredentials, companyId: "99004" },
      { fetchImpl, now: () => nowMs },
    );

    const result = await provider.quoteRates({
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
      cashOnDelivery: true,
      cashOnDeliveryCents: 36_450_000n,
      merchandiseTotalCents: 35_000_000n,
    });

    expect(result.quotes).toHaveLength(1);
    expect(result.quotes.every((quote) => quote.codEligible === false)).toBe(true);
  });

  it("createLabel usa input.carrierId elegido en checkout y ajusta relacion_envios='0' para Envía (29)", async () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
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
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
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

describe("MNT-SEC-006 — cotización COD exacta y fallback fail-closed", () => {
  const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
  const merchandiseTotalCents = 35_000_000n;
  const exactCashOnDeliveryCents = 36_540_000n;
  const origin = {
    municipalityCode: "11001",
    municipalityName: "Bogotá, D.C.",
    departmentName: "Bogotá, D.C.",
  } as const;
  const destination = {
    municipalityCode: "05001",
    municipalityName: "Medellín",
    departmentName: "Antioquia",
  } as const;
  const items = [
    {
      sku: "SSD-1TB",
      title: "SSD NVMe 1TB",
      quantity: 1,
      weightGrams: 300,
      lengthMillimeters: 180,
      widthMillimeters: 120,
      heightMillimeters: 40,
      unitDeclaredValueCents: merchandiseTotalCents,
    },
  ] as const;

  function makeCodRequest(
    cashOnDeliveryCents: bigint | undefined,
    carrierId: string | undefined = "1009",
  ): AveonlineQuoteRequest {
    return {
      origin,
      destination,
      items,
      cashOnDelivery: true,
      merchandiseTotalCents,
      ...(cashOnDeliveryCents === undefined ? {} : { cashOnDeliveryCents }),
      ...(carrierId === undefined ? {} : { carrierId }),
    };
  }

  function validCodRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      numbererror: "-0-",
      codTransportadora: "1009",
      nombreTransportadora: "COORDINADORA MERCANTIL",
      valoracion: "350000",
      valorTotal: "14500",
      valorOtrosRecaudos: "900",
      total: "15400",
      contraentrega: true,
      valorrecaudo: "365400",
      diasentrega: 2,
      ...overrides,
    };
  }

  function makeProviderHarness(
    companyId: string,
    onQuote: (body: Record<string, unknown>, call: number) => Response,
  ) {
    const validToken = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ exp: Math.floor(Math.max(nowMs, Date.now()) / 1000) + 3600 }),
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
          cuentas: [{ usuarios: [{ id: companyId, razon: "Demo" }] }],
        });
      }
      if (parsed.tipo === "cotizarDoble") {
        quoteCallCount += 1;
        return onQuote(parsed, quoteCallCount);
      }
      return makeJsonResponse({ status: "error" }, 404);
    }) as unknown as typeof fetch;
    const provider = new AveonlineShippingProvider(
      { ...baseCredentials, companyId },
      { fetchImpl, now: () => nowMs },
    );
    return { provider, seenBodies, quoteCalls: () => quoteCallCount };
  }

  it("exige importes COD explícitos, positivos y exactos en pesos antes de llamar al proveedor", async () => {
    const { provider, seenBodies } = makeProviderHarness("99110", () =>
      makeJsonResponse({ status: "ok", cotizaciones: [validCodRow()] }),
    );

    await expect(provider.quoteRates(makeCodRequest(undefined))).rejects.toMatchObject({
      code: "REJECTED",
    });
    await expect(
      provider.quoteRates({
        origin,
        destination,
        items,
        cashOnDelivery: true,
        cashOnDeliveryCents: exactCashOnDeliveryCents,
      }),
    ).rejects.toMatchObject({ code: "REJECTED" });
    await expect(
      provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents + 50n)),
    ).rejects.toMatchObject({ code: "REJECTED" });
    expect(seenBodies).toHaveLength(0);
  });

  it("confirma COD solo con recaudo exacto, evidencia oficial íntegra y quoteId diferenciado", async () => {
    const { provider, seenBodies } = makeProviderHarness("99111", () =>
      makeJsonResponse({ status: "ok", cotizaciones: [validCodRow()] }),
    );

    const result = await provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents));

    expect(result.estimated).toBe(false);
    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]).toMatchObject({
      carrierId: "1009",
      quoteId: "aveonline:1009:cod:36540000",
      shippingCents: 1_540_000n,
      codEligible: true,
      estimated: false,
    });
    expect(seenBodies.find((body) => body.tipo === "cotizarDoble")).toMatchObject({
      contraentrega: 0,
      idasumecosto: 0,
      valorrecaudo: "365400",
      idtransportador: "1009",
    });
  });

  it.each([
    {
      name: "un importe que no cuadra mercancía más envío",
      companyId: "99112",
      requestedCash: 36_450_000n,
      echoedCollection: "364500",
    },
    {
      name: "un recaudo devuelto distinto al solicitado",
      companyId: "99113",
      requestedCash: exactCashOnDeliveryCents,
      echoedCollection: "364500",
    },
  ])("no confirma COD con $name", async ({ companyId, requestedCash, echoedCollection }) => {
    const { provider } = makeProviderHarness(companyId, () =>
      makeJsonResponse({
        status: "ok",
        cotizaciones: [validCodRow({ valorrecaudo: echoedCollection })],
      }),
    );

    const result = await provider.quoteRates(makeCodRequest(requestedCash));

    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]?.codEligible).toBe(false);
  });

  it.each([
    {
      name: "valoración distinta del bulto",
      companyId: "99114",
      row: validCodRow({ valoracion: "349999" }),
    },
    {
      name: "cuadre total discordante",
      companyId: "99115",
      row: validCodRow({ valorTotal: "14501" }),
    },
    {
      name: "cuadre con importe fraccionario",
      companyId: "99116",
      row: validCodRow({ valorOtrosRecaudos: "900.5" }),
    },
    {
      name: "booleano de proveedor no literal",
      companyId: "99118",
      row: validCodRow({ contraentrega: "true" }),
    },
    {
      name: "recaudo no confirmado por el proveedor",
      companyId: "99119",
      row: validCodRow({ valorrecaudo: undefined }),
    },
  ])("deja COD no elegible ante $name", async ({ companyId, row }) => {
    const { provider } = makeProviderHarness(companyId, () =>
      makeJsonResponse({ status: "ok", cotizaciones: [row] }),
    );

    const result = await provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents));

    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]?.codEligible).toBe(false);
  });

  it("separa fallback por recaudo y nunca devuelve un fallback COD elegible", async () => {
    const { provider, seenBodies, quoteCalls } = makeProviderHarness("99117", (_body, call) => {
      if (call === 1) {
        return makeJsonResponse({ status: "ok", cotizaciones: [validCodRow()] });
      }
      return makeJsonResponse({ status: "error" }, 503);
    });

    const live = await provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents));
    expect(live.quotes[0]?.codEligible).toBe(true);

    await expect(
      provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents + 10_000n)),
    ).rejects.toThrow(ShippingProviderError);

    const fallback = await provider.quoteRates(makeCodRequest(exactCashOnDeliveryCents));
    expect(fallback.estimated).toBe(true);
    expect(fallback.quotes[0]).toMatchObject({ codEligible: false, estimated: true });
    expect(quoteCalls()).toBe(5);
    expect(
      seenBodies.filter((body) => body.tipo === "cotizarDoble").map((body) => body.valorrecaudo),
    ).toEqual(["365400", "365500", "365500", "365400", "365400"]);
  });

  it("MNT-SEC-006: rechaza cotizaciones duplicadas, contradictorias o prepago con flags COD", async () => {
    const basePrepaidReq = {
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
          lineDeclaredValueCents: 35_000_000n,
        },
      ],
      cashOnDelivery: false,
    };

    const cases = [
      {
        name: "filas duplicadas para la misma transportadora",
        companyId: "99201",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "29",
            nombreTransportadora: "ENVIA",
            total: 12000,
            diasentrega: 2,
          },
          {
            numbererror: "-0-",
            codTransportadora: "29",
            nombreTransportadora: "ENVIA",
            total: 18000,
            diasentrega: 2,
          },
        ],
      },
      {
        name: "nombre de transportadora contradictorio con su ID",
        companyId: "99202",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "29",
            nombreTransportadora: "SERVIENTREGA",
            total: 12000,
            diasentrega: 2,
          },
        ],
      },
      {
        name: "tarifa contraentrega en cotización prepago",
        companyId: "99203",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "29",
            nombreTransportadora: "ENVIA",
            total: 12000,
            diasentrega: 2,
            contraentrega: true,
          },
        ],
      },
      {
        name: "valoración declarada divergente en cotización prepago",
        companyId: "99204",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "29",
            nombreTransportadora: "ENVIA",
            total: 12000,
            diasentrega: 2,
            valoracion: 10000,
          },
        ],
      },
    ];
    for (const testCase of cases) {
      const { provider } = makeProviderHarness(testCase.companyId, () =>
        makeJsonResponse({ status: "ok", cotizaciones: testCase.cotizaciones }),
      );
      await expect(provider.quoteRates(basePrepaidReq), testCase.name).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
      });
    }
  });

  it("MNT-SEC-006 A/B: rechaza alias codeTransportador contradictorio (1009/1009/29), acepta coincidentes y ausentes", async () => {
    const codContext = {
      cashOnDelivery: true,
      cashOnDeliveryCents: exactCashOnDeliveryCents,
      merchandiseTotalCents,
      declaredValuePesos: 350_000,
      carrierId: "1009",
    } as const;
    const prepaidContext = {
      cashOnDelivery: false,
      cashOnDeliveryCents: 0n,
      merchandiseTotalCents: 0n,
      declaredValuePesos: 350_000,
      carrierId: null,
    } as const;

    // A-side (contradictory alias): codTransportadora=1009, idtransportador=1009, codeTransportador=29
    const contradictoryRows: ReadonlyArray<{ name: string; row: Record<string, unknown> }> = [
      {
        name: "numeric codTransportadora=1009, idtransportador=1009, codeTransportador=29",
        row: validCodRow({
          codTransportadora: 1009,
          idtransportador: 1009,
          codeTransportador: 29,
        }),
      },
      {
        name: "string codTransportadora='1009', idtransportador='1009', codeTransportador='29'",
        row: validCodRow({
          codTransportadora: "1009",
          idtransportador: "1009",
          codeTransportador: "29",
        }),
      },
      {
        name: "codTransportadora='1009' con codeTransportador='29' sin idtransportador",
        row: validCodRow({
          codTransportadora: "1009",
          idtransportador: undefined,
          codeTransportador: "29",
        }),
      },
      {
        name: "idtransportador='1009' con codeTransportador='29' sin codTransportadora",
        row: validCodRow({
          codTransportadora: undefined,
          idtransportador: "1009",
          codeTransportador: "29",
        }),
      },
      {
        name: "codeTransportador objeto malformado",
        row: validCodRow({
          codTransportadora: "1009",
          idtransportador: "1009",
          codeTransportador: { id: 1009 },
        }),
      },
      {
        name: "codeTransportador decimal no entero",
        row: validCodRow({
          codTransportadora: "1009",
          codeTransportador: 1009.5,
        }),
      },
      {
        name: "codeTransportador con caracter de control",
        row: validCodRow({
          codTransportadora: "1009",
          codeTransportador: "1009\n",
        }),
      },
    ];

    for (const testCase of contradictoryRows) {
      expect(
        () =>
          parseAveonlineQuoteResponse({ status: "ok", cotizaciones: [testCase.row] }, codContext),
        `COD ${testCase.name}`,
      ).toThrow(ShippingProviderError);
      try {
        parseAveonlineQuoteResponse({ status: "ok", cotizaciones: [testCase.row] }, codContext);
      } catch (error) {
        expect(error).toMatchObject({ code: "INVALID_RESPONSE" });
      }

      const prepaidRow = {
        ...testCase.row,
        contraentrega: false,
        valorrecaudo: "0",
      };
      try {
        parseAveonlineQuoteResponse({ status: "ok", cotizaciones: [prepaidRow] }, prepaidContext);
        expect.unreachable(`Expected INVALID_RESPONSE for prepaid ${testCase.name}`);
      } catch (error) {
        expect(error).toMatchObject({ code: "INVALID_RESPONSE" });
      }
    }

    // Provider-level reproduction of exact case codTransportadora=1009, idtransportador=1009, codeTransportador=29
    const { provider: contradictoryProvider } = makeProviderHarness("99210", () =>
      makeJsonResponse({
        status: "ok",
        cotizaciones: [
          validCodRow({
            codTransportadora: 1009,
            idtransportador: 1009,
            codeTransportador: 29,
          }),
        ],
      }),
    );
    await expect(
      contradictoryProvider.quoteRates(makeCodRequest(exactCashOnDeliveryCents)),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // B-side (matching aliases across all three keys, mixed string/number)
    const matchingCodQuotes = parseAveonlineQuoteResponse(
      {
        status: "ok",
        cotizaciones: [
          validCodRow({
            codTransportadora: 1009,
            idtransportador: "1009",
            codeTransportador: 1009,
            transportadora: "COORDINADORA",
            valorDeclarado: 350_000,
            valorRecaudo: 365_400,
            moneda: "COP",
            currency: "cop",
          }),
        ],
      },
      codContext,
    );
    expect(matchingCodQuotes).toHaveLength(1);
    expect(matchingCodQuotes[0]).toMatchObject({
      carrierId: "1009",
      codEligible: true,
      shippingCents: 1_540_000n,
    });

    // Allowed absent alias fields (undefined, null, empty string on carrier aliases; undefined/null on contraentrega)
    const absentAliasQuotes = parseAveonlineQuoteResponse(
      {
        status: "ok",
        cotizaciones: [
          {
            numbererror: "-0-",
            codTransportadora: "1009",
            idtransportador: undefined,
            codeTransportador: null,
            nombreTransportadora: "COORDINADORA MERCANTIL",
            total: 14_500,
            diasentrega: 2,
          },
          {
            numbererror: "-0-",
            codTransportadora: "29",
            idtransportador: "",
            codeTransportador: "   ",
            nombreTransportadora: "ENVIA",
            total: 12_900,
            contraentrega: null,
            diasentrega: 3,
          },
        ],
      },
      prepaidContext,
    );
    expect(absentAliasQuotes).toHaveLength(2);
    expect(absentAliasQuotes.map((quote) => quote.carrierId)).toEqual(["1009", "29"]);
  });

  it("MNT-SEC-006 A/B: parseAveonlineCodFlag y cotizaciones aceptan solo booleanos documentados y rechazan 'yes', {} y valores ambiguos", () => {
    const prepaidContext = {
      cashOnDelivery: false,
      cashOnDeliveryCents: 0n,
      merchandiseTotalCents: 0n,
      declaredValuePesos: 350_000,
      carrierId: null,
    } as const;
    const codContext = {
      cashOnDelivery: true,
      cashOnDeliveryCents: exactCashOnDeliveryCents,
      merchandiseTotalCents,
      declaredValuePesos: 350_000,
      carrierId: "1009",
    } as const;

    // Absent allowed
    expect(parseAveonlineCodFlag(undefined)).toBeNull();
    expect(parseAveonlineCodFlag(null)).toBeNull();

    // Explicitly documented true values
    for (const truthy of [true, 1, "1", " 1 ", "true", "TRUE", "si", "SI", "sí", "SÍ"] as const) {
      expect(parseAveonlineCodFlag(truthy)).toBe(true);
      try {
        parseAveonlineQuoteResponse(
          {
            status: "ok",
            cotizaciones: [
              {
                numbererror: "-0-",
                codTransportadora: "1009",
                nombreTransportadora: "COORDINADORA MERCANTIL",
                total: 14_500,
                contraentrega: truthy,
                diasentrega: 2,
              },
            ],
          },
          prepaidContext,
        );
        expect.unreachable(`Expected INVALID_RESPONSE for prepaid contraentrega=${String(truthy)}`);
      } catch (error) {
        expect(error).toMatchObject({ code: "INVALID_RESPONSE" });
      }
    }

    // Explicitly documented false values accepted on prepaid quotes
    for (const falsy of [false, 0, "0", " 0 ", "false", "FALSE", "no", "NO"] as const) {
      expect(parseAveonlineCodFlag(falsy)).toBe(false);
      const quotes = parseAveonlineQuoteResponse(
        {
          status: "ok",
          cotizaciones: [
            {
              numbererror: "-0-",
              codTransportadora: "1009",
              nombreTransportadora: "COORDINADORA MERCANTIL",
              total: 14_500,
              contraentrega: falsy,
              diasentrega: 2,
            },
          ],
        },
        prepaidContext,
      );
      expect(quotes).toHaveLength(1);
      expect(quotes[0]?.codEligible).toBe(false);
    }

    // Undocumented, ambiguous, or object values MUST fail closed (never accepted as prepaid or COD)
    const ambiguousValues: readonly unknown[] = [
      "yes",
      "YES",
      {},
      { value: false },
      [],
      [0],
      "",
      "   ",
      "y",
      "n",
      "s",
      "on",
      "off",
      "enabled",
      "contraentrega",
      2,
      -1,
      0.5,
      Number.NaN,
      "false\n",
    ];
    for (const ambiguous of ambiguousValues) {
      expect(() => parseAveonlineCodFlag(ambiguous)).toThrow(ShippingProviderError);
      for (const [label, context, row] of [
        [
          "prepaid",
          prepaidContext,
          {
            numbererror: "-0-",
            codTransportadora: "1009",
            nombreTransportadora: "COORDINADORA MERCANTIL",
            total: 14_500,
            contraentrega: ambiguous,
            diasentrega: 2,
          },
        ],
        ["cod", codContext, validCodRow({ contraentrega: ambiguous })],
      ] as const) {
        try {
          parseAveonlineQuoteResponse({ status: "ok", cotizaciones: [row] }, context);
          expect.unreachable(
            `Expected INVALID_RESPONSE for ${label} contraentrega=${JSON.stringify(ambiguous)}`,
          );
        } catch (error) {
          expect(error).toMatchObject({ code: "INVALID_RESPONSE" });
        }
      }
    }
  });

  it("MNT-SEC-006: preserva coherencia de transportadora, recaudo, valoración y moneda en cotizaciones", () => {
    const codContext = {
      cashOnDelivery: true,
      cashOnDeliveryCents: exactCashOnDeliveryCents,
      merchandiseTotalCents,
      declaredValuePesos: 350_000,
      carrierId: "1009",
    } as const;

    const invalidPayloads: ReadonlyArray<{ name: string; payload: Record<string, unknown> }> = [
      {
        name: "moneda USD en raíz",
        payload: { status: "ok", moneda: "USD", cotizaciones: [validCodRow()] },
      },
      {
        name: "moneda EUR en fila",
        payload: { status: "ok", cotizaciones: [validCodRow({ currency: "EUR" })] },
      },
      {
        name: "alias de moneda contradictorios (COP vs USD)",
        payload: {
          status: "ok",
          cotizaciones: [validCodRow({ moneda: "COP", currency: "USD" })],
        },
      },
      {
        name: "alias de nombre de transportadora contradictorios",
        payload: {
          status: "ok",
          cotizaciones: [
            validCodRow({
              nombreTransportadora: "COORDINADORA MERCANTIL",
              transportadora: "ENVIA",
            }),
          ],
        },
      },
      {
        name: "alias de recaudo contradictorios",
        payload: {
          status: "ok",
          cotizaciones: [validCodRow({ valorrecaudo: "365400", valorRecaudo: "100000" })],
        },
      },
      {
        name: "alias de valoración contradictorios",
        payload: {
          status: "ok",
          cotizaciones: [validCodRow({ valoracion: "350000", valorDeclarado: "10000" })],
        },
      },
    ];

    for (const testCase of invalidPayloads) {
      try {
        parseAveonlineQuoteResponse(testCase.payload, codContext);
        expect.unreachable(`Expected INVALID_RESPONSE for ${testCase.name}`);
      } catch (error) {
        expect(error).toMatchObject({ code: "INVALID_RESPONSE" });
      }
    }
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
  const sampleOriginId = "11111111-1111-4111-8111-111111111111";
  const sampleCredentialId = "22222222-2222-4222-8222-222222222222";
  const sampleOffers: SerializedShippingOffer[] = [
    {
      quoteId: "aveonline:1009",
      carrierCode: "coordinadora-mercantil",
      carrierName: "Coordinadora Mercantil",
      carrierId: "1009",
      originLocationId: sampleOriginId,
      originMunicipalityCode: "11001",
      credentialId: sampleCredentialId,
      credentialVersion: 1,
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
      codTerms: {
        quoteId: "aveonline:1009:cod:36450000",
        shippingCents: "1450000",
        totalCents: "36450000",
        deliveryPromiseAt: "2026-12-12T15:00:00.000Z",
        reviewFingerprint: "a".repeat(64),
      },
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

    expect(
      verifyShippingOffersToken(
        token,
        { cartId: "cart-2", municipalityCode: "11001", localityCode: "chapinero", nowMs },
        secret,
      ),
    ).toBeNull();
    expect(
      verifyShippingOffersToken(
        token,
        { cartId: "cart-1", municipalityCode: "05001", localityCode: "chapinero", nowMs },
        secret,
      ),
    ).toBeNull();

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

  it("rechaza totales menores al flete, estándar COD y quoteId COD inconsistente con totalCents", () => {
    const nowMs = Date.UTC(2026, 11, 10, 15, 0, 0);
    const target = {
      cartId: "cart-1",
      municipalityCode: "11001",
      localityCode: "chapinero",
      nowMs,
    };
    const baseWithoutCod: SerializedShippingOffer = {
      quoteId: sampleOffers[0]!.quoteId,
      carrierCode: sampleOffers[0]!.carrierCode,
      carrierName: sampleOffers[0]!.carrierName,
      carrierId: sampleOffers[0]!.carrierId,
      originLocationId: sampleOriginId,
      credentialId: sampleCredentialId,
      shippingCents: sampleOffers[0]!.shippingCents,
      totalCents: sampleOffers[0]!.totalCents,
      deliveryDays: sampleOffers[0]!.deliveryDays,
      deliveryPromiseAt: sampleOffers[0]!.deliveryPromiseAt,
      codEligible: false,
      isOwnCarrier: false,
      estimated: false,
      cutoffHour: null,
      note: null,
      reviewFingerprint: sampleOffers[0]!.reviewFingerprint,
    };

    const validStandard = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...baseWithoutCod,
            quoteId: STANDARD_CARRIER_CODE,
            carrierCode: STANDARD_CARRIER_CODE,
            carrierName: "Envío estándar nacional",
            carrierId: STANDARD_CARRIER_CODE,
            codEligible: false,
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(validStandard, target, secret)?.offers[0]?.carrierCode).toBe(
      STANDARD_CARRIER_CODE,
    );

    const standardCod = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...baseWithoutCod,
            quoteId: STANDARD_CARRIER_CODE,
            carrierCode: STANDARD_CARRIER_CODE,
            carrierName: "Envío estándar nacional",
            carrierId: STANDARD_CARRIER_CODE,
            codEligible: true,
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(standardCod, target, secret)).toBeNull();

    const totalBelowShipping = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...baseWithoutCod,
            shippingCents: "1450000",
            totalCents: "1000000",
            codEligible: false,
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(totalBelowShipping, target, secret)).toBeNull();

    const mismatchedCodQuoteId = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...sampleOffers[0]!,
            codTerms: {
              ...sampleOffers[0]!.codTerms!,
              quoteId: "aveonline:1009:cod:99999999",
            },
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(mismatchedCodQuoteId, target, secret)).toBeNull();

    const unboundAveonlineOffer: SerializedShippingOffer = {
      quoteId: sampleOffers[0]!.quoteId,
      carrierCode: sampleOffers[0]!.carrierCode,
      carrierName: sampleOffers[0]!.carrierName,
      carrierId: sampleOffers[0]!.carrierId,
      shippingCents: sampleOffers[0]!.shippingCents,
      totalCents: sampleOffers[0]!.totalCents,
      deliveryDays: sampleOffers[0]!.deliveryDays,
      deliveryPromiseAt: sampleOffers[0]!.deliveryPromiseAt,
      codEligible: sampleOffers[0]!.codEligible,
      ...(sampleOffers[0]!.codTerms ? { codTerms: sampleOffers[0]!.codTerms } : {}),
      isOwnCarrier: sampleOffers[0]!.isOwnCarrier,
      estimated: sampleOffers[0]!.estimated,
      cutoffHour: sampleOffers[0]!.cutoffHour,
      note: sampleOffers[0]!.note,
      reviewFingerprint: sampleOffers[0]!.reviewFingerprint,
    };
    const unboundAveonline = signShippingOffersToken(
      {
        ...target,
        offers: [unboundAveonlineOffer],
      },
      secret,
    );
    expect(verifyShippingOffersToken(unboundAveonline, target, secret)).toBeNull();

    const missingVersionAveonline = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...unboundAveonlineOffer,
            originLocationId: sampleOriginId,
            originMunicipalityCode: "11001",
            credentialId: sampleCredentialId,
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(missingVersionAveonline, target, secret)).toBeNull();

    const missingOriginCityAveonline = signShippingOffersToken(
      {
        ...target,
        offers: [
          {
            ...unboundAveonlineOffer,
            originLocationId: sampleOriginId,
            credentialId: sampleCredentialId,
            credentialVersion: 1,
          },
        ],
      },
      secret,
    );
    expect(verifyShippingOffersToken(missingOriginCityAveonline, target, secret)).toBeNull();
  });
});
