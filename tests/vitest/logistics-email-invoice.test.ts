import { createHash, createHmac, randomUUID } from "node:crypto";

import { createXmlDsigSigner, signFiscalDocument } from "../helpers/xml-dsig-fixtures.mjs";
import { describe, expect, it } from "vitest";

import {
  DeliveryValidationError,
  OutboundEmailDisabledError,
  assertDeliveryPolygon,
  localDeliveryPromise,
  pointInDeliveryPolygon,
} from "../../packages/core/dist/index.js";
import { IntegrationEnvironment } from "../../packages/db/dist/index.js";
import { validateEmailTemplate } from "../../packages/integrations/dist/email-templates.js";
import { publicHttpsUrl } from "../../packages/integrations/dist/integration-utils.js";
import {
  AveonlineShippingProvider,
  DianInvoiceProvider,
  EmailValidationError,
  ResendEmailProvider,
  buildCreditNoteUbl,
  buildInvoiceUbl,
  calculateCude,
  calculateCufe,
  defaultEmailTemplate,
  normalizeColombianPhoneE164,
  parseAveonlineCredentials,
  parseDianCredentials,
  parseEmailCredentials,
  renderEmailTemplate,
  resolveDaneFromAveonlineCity,
  verifySvixWebhook,
  type AveonlineAgent,
  type AveonlineAgentsListResult,
  type AveonlineDaneCandidate,
  type FiscalParty,
  type ShippingLabelRequest,
} from "../../packages/integrations/dist/index.js";

const square = [
  { latitudeE6: 4_000_000, longitudeE6: -74_000_000 },
  { latitudeE6: 4_000_000, longitudeE6: -73_000_000 },
  { latitudeE6: 5_000_000, longitudeE6: -73_000_000 },
  { latitudeE6: 5_000_000, longitudeE6: -74_000_000 },
] as const;

function encodedCredentials(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

const aveonline = {
  username: "integration-user",
  password: "a-secure-password",
  companyId: "6077",
  companyCode: "company-code",
  companyDocument: "9010000001",
  originLegalName: "Razón social de pruebas",
  originEmail: "logistica@example.test",
  agentId: "2600",
  carrierId: "29",
  authUrl: "https://app.aveonline.co/api/comunes/v1.0/autenticarusuario.php",
  labelsUrl: "https://app.aveonline.co/api/nacional/v1.0/generarGuia2.php",
  lookupUrl:
    "https://app.aveonline.co/api/nacional/v1.0/consultarGuia.php?dsreferencia={requestKey}",
};

const party: FiscalParty & { name: string; neighborhood: string | null } = {
  name: "Comprador de Prueba",
  neighborhood: "Chapinero",
  taxRegime: "NO_RESPONSABLE_IVA",
  documentType: "13",
  documentNumber: "1020304050",
  legalName: "Comprador de Prueba",
  email: "buyer@example.test",
  phoneE164: "+573001234567",
  addressLine1: "Carrera 7 # 71-21",
  departmentCode: "11",
  departmentName: "Bogotá, D.C.",
  municipalityCode: "11001",
  municipalityName: "Bogotá, D.C.",
  postalCode: "110231",
};

const issuer = {
  ...party,
  documentType: "31",
  documentNumber: "9010000001",
  legalName: "Emisor de Prueba",
};
const issueDate = new Date("2026-11-21T20:00:00.000Z");
const dianSigner = createXmlDsigSigner("Logistics DIAN Signer");

function fiscalInput() {
  const hashInput = {
    fullNumber: "FE1",
    issueDate,
    subtotalCents: 100_000n,
    discountCents: 5_000n,
    taxCents: 18_050n,
    totalCents: 118_050n,
    issuerNit: issuer.documentNumber,
    buyerDocumentNumber: party.documentNumber,
    buyerDocumentType: party.documentType,
    softwarePin: "software-secret-pin",
    production: false,
  };
  return {
    fullNumber: "FE1",
    issueDate,
    cufe: calculateCufe(hashInput),
    resolution: {
      authorizationNumber: "18760000001",
      prefix: "FE",
      rangeStart: 1,
      rangeEnd: 1000,
      validFrom: "2026-01-01",
      validTo: "2027-12-31",
    },
    issuer,
    buyer: party,
    lines: [
      {
        sku: "SKU-1",
        title: "Producto <seguro>",
        quantity: 1,
        unitPriceCents: 100_000n,
        discountCents: 5_000n,
        lineTotalCents: 95_000n,
        taxCents: 18_050n,
        taxRateBps: 1900,
      },
    ],
    subtotalCents: 100_000n,
    discountCents: 5_000n,
    taxCents: 18_050n,
    shippingCents: 5_000n,
    totalCents: 118_050n,
  };
}

describe("F3.4 Flex polygons and local schedule", () => {
  it("uses exact integer boundaries and rejects self-intersections", () => {
    expect(
      pointInDeliveryPolygon({ latitudeE6: 4_500_000, longitudeE6: -73_500_000 }, square),
    ).toBe(true);
    expect(
      pointInDeliveryPolygon({ latitudeE6: 4_000_000, longitudeE6: -73_500_000 }, square),
    ).toBe(true);
    expect(
      pointInDeliveryPolygon({ latitudeE6: 6_000_000, longitudeE6: -73_500_000 }, square),
    ).toBe(false);
    expect(() => assertDeliveryPolygon([square[0], square[1], square[2], square[0]])).toThrow(
      DeliveryValidationError,
    );
    expect(() =>
      assertDeliveryPolygon([
        { latitudeE6: 0, longitudeE6: 0 },
        { latitudeE6: 3_000_000, longitudeE6: 3_000_000 },
        { latitudeE6: 0, longitudeE6: 2_000_000 },
        { latitudeE6: 2_000_000, longitudeE6: 0 },
      ]),
    ).toThrow(/intersect/);
  });

  it("moves promises after cutoff without floating point money or coordinates", () => {
    const now = new Date("2026-11-21T20:00:00.000Z");
    expect(
      localDeliveryPromise({
        now,
        cutoffMinutes: 720,
        deliveryPromiseMinutes: 90,
        timeZone: "America/Bogota",
      }).toISOString(),
    ).toBe("2026-11-22T21:30:00.000Z");
    expect(
      localDeliveryPromise({
        now,
        cutoffMinutes: 960,
        deliveryPromiseMinutes: 90,
        timeZone: "America/Bogota",
      }).toISOString(),
    ).toBe("2026-11-21T21:30:00.000Z");
  });
});

describe("F3.4 templates and Svix authentication", () => {
  it("escapes HTML variables and rejects active content or missing variables", () => {
    const template = defaultEmailTemplate("order.paid");
    const rendered = renderEmailTemplate(template, {
      orderNumber: "MNT-2026-0001",
      storeName: "Tienda <script>alert(1)</script>",
      receiptUrl: "https://example.test/recibo/token",
      unsubscribeUrl: "https://example.test/email/baja/token",
    });
    expect(rendered.htmlBody).toContain("Tienda &lt;script&gt;");
    expect(rendered.subject).not.toContain("<script>");
    expect(() =>
      renderEmailTemplate(template, {
        orderNumber: "X",
        storeName: "Y",
        receiptUrl: "https://example.test",
        unsubscribeUrl: "https://example.test/baja",
      }),
    ).not.toThrow();
    expect(() =>
      renderEmailTemplate(
        { ...template, htmlBody: "<script>alert(1)</script>{{unsubscribeUrl}}" },
        {},
      ),
    ).toThrow(/unsafe/);
  });

  it("verifies Svix HMAC and rejects tampering and stale timestamps", () => {
    const secret = `whsec_${Buffer.from("a-very-long-test-secret-with-32-bytes").toString("base64")}`;
    const id = `msg_${randomUUID().replaceAll("-", "")}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "email-123", created_at: new Date(timestamp * 1000).toISOString() },
    });
    const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
      .update(`${id}.${timestamp}.${body}`)
      .digest("base64");
    const event = verifySvixWebhook({
      body,
      secret,
      id,
      timestamp: String(timestamp),
      signature: `v1,${signature}`,
    });
    expect(event.eventType).toBe("email.delivered");
    expect(() =>
      verifySvixWebhook({
        body: `${body} `,
        secret,
        id,
        timestamp: String(timestamp),
        signature: `v1,${signature}`,
      }),
    ).toThrow(EmailValidationError);
    expect(() =>
      verifySvixWebhook({
        body,
        secret,
        id,
        timestamp: String(timestamp - 1000),
        signature: `v1,${signature}`,
      }),
    ).toThrow(/replay/);
  });
});

describe("F3.4 provider HTTP contracts", () => {
  it("authenticates Aveonline and sends exact COD cents with a deterministic request key", async () => {
    const requests: { url: string; body: string }[] = [];
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async (input, init) => {
          const body = String(init?.body ?? "");
          requests.push({ url: String(input), body });
          if (body.includes('"tipo":"auth"'))
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [
                  { servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077, razon: "Demo" }] },
                ],
              }),
              { status: 200 },
            );
          return new Response(
            JSON.stringify({
              status: "ok",
              resultado: {
                guia: {
                  codigo: "0",
                  numguia: 21027846356,
                  idtransportador: "29",
                  codeTransportador: "29",
                  valorrecaudo: "123456",
                  rutaguia: "https://app.aveonline.co/guia/21027846356",
                },
              },
            }),
            { status: 200 },
          );
        },
      },
    );
    const request: ShippingLabelRequest = {
      packageId: randomUUID(),
      requestKey: `shipment:${randomUUID()}:package:1:v1`,
      orderNumber: "MNT-2026-0001",
      origin: { ...party, name: "Bodega MundoNetTech" },
      destination: { ...party, name: "Laura Cliente", municipalityCode: "05001" },
      declaredValueCents: 123_456n,
      weightGrams: 1250,
      lengthMillimeters: 300,
      widthMillimeters: 200,
      heightMillimeters: 100,
      cashOnDeliveryCents: 12_345_600n,
      contents: [{ sku: "SKU-1", title: "Producto", quantity: 1, declaredValueCents: 123_456n }],
    };
    const label = await provider.createLabel(request);
    expect(label.trackingCode).toBe("21027846356");
    expect(label.carrier).toBe("ENVIA");
    const generated = JSON.parse(requests[1]!.body);
    expect(generated.productos[0].valorDeclarado).toBe("10000");
    expect(generated.dsvalor_pedido).toBe("10000");
    expect(generated.contraentrega).toBe(0);
    expect(generated.idasumecosto).toBe(0);
    expect(generated.valorrecaudo).toBe("123456");
    expect(generated.origen).toBe("11001000");
    expect(generated.destino).toBe("05001000");
    expect(generated.dsnombre).toBe("Bodega MundoNetTech");
    expect(generated.dsnombrecompleto).toBe("Laura Cliente");
    expect(generated.bloquegenerarguia).toBe("1");
    expect(generated.relacion_envios).toBe("0");
    expect(generated.dsreferencia).toBe(request.requestKey);
    expect(generated.enviarcorreos).toBe("0");
    expect(requests[1]!.body).not.toContain(aveonline.password);
  });

  it("MNT-SEC-006: rejects fractional/negative COD rounding and contrasts carrier and valorrecaudo in guide responses", async () => {
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const baseRequest: ShippingLabelRequest = {
      packageId: randomUUID(),
      requestKey: `shipment:${randomUUID()}:package:1:v1`,
      orderNumber: "MNT-2026-0099",
      carrierId: "29",
      origin: { ...party, name: "Bodega MundoNetTech" },
      destination: { ...party, name: "Laura Cliente", municipalityCode: "05001" },
      declaredValueCents: 1_500_000n,
      weightGrams: 1000,
      lengthMillimeters: 200,
      widthMillimeters: 150,
      heightMillimeters: 100,
      cashOnDeliveryCents: 12_345_600n,
      contents: [{ sku: "SKU-1", title: "Producto", quantity: 1, declaredValueCents: 1_500_000n }],
    };
    const makeProvider = (guideOverride: Record<string, unknown>) =>
      new AveonlineShippingProvider(parseAveonlineCredentials(encodedCredentials(aveonline)), {
        fetchImpl: async (_input, init) => {
          const body = String(init?.body ?? "");
          if (body.includes('"tipo":"auth"')) {
            return new Response(JSON.stringify({ status: "ok", token }), { status: 200 });
          }
          return new Response(
            JSON.stringify({
              status: "ok",
              resultado: {
                guia: {
                  codigo: "0",
                  numguia: 21027846999,
                  idtransportador: "29",
                  valorrecaudo: "123456",
                  rutaguia: "https://app.aveonline.co/guia/21027846999",
                  ...guideOverride,
                },
              },
            }),
            { status: 200 },
          );
        },
      });

    // Fractional COD cents must be rejected instead of rounded half-up or down to 0
    await expect(
      makeProvider({}).createLabel({ ...baseRequest, cashOnDeliveryCents: 12_345_650n }),
    ).rejects.toMatchObject({ code: "REJECTED" });
    await expect(
      makeProvider({}).createLabel({ ...baseRequest, cashOnDeliveryCents: 49n }),
    ).rejects.toMatchObject({ code: "REJECTED" });
    await expect(
      makeProvider({}).createLabel({ ...baseRequest, cashOnDeliveryCents: -100n }),
    ).rejects.toMatchObject({ code: "REJECTED" });

    // Carrier mismatch in response must be rejected
    await expect(
      makeProvider({ idtransportador: "1009", codeTransportador: "1009" }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Missing or mismatched valorrecaudo on COD guide must be rejected
    await expect(
      makeProvider({ valorrecaudo: undefined }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({ valorrecaudo: "100000" }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Unexpected non-zero valorrecaudo on prepaid guide must be rejected
    await expect(
      makeProvider({ valorrecaudo: "50000" }).createLabel({
        ...baseRequest,
        cashOnDeliveryCents: 0n,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Reconciliation findLabel must also contrast expected carrier and COD collection
    await expect(
      makeProvider({
        dsreferencia: baseRequest.requestKey,
        idtransportador: "1009",
        valorrecaudo: "123456",
      }).findLabel(baseRequest.requestKey, {
        carrierId: "29",
        cashOnDeliveryCents: 12_345_600n,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        dsreferencia: baseRequest.requestKey,
        idtransportador: "29",
        valorrecaudo: "99999",
      }).findLabel(baseRequest.requestKey, {
        carrierId: "29",
        cashOnDeliveryCents: 12_345_600n,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    const reconciledMatch = await makeProvider({
      dsreferencia: baseRequest.requestKey,
      idtransportador: "29",
      valorrecaudo: "123456",
    }).findLabel(baseRequest.requestKey, {
      carrierId: "29",
      cashOnDeliveryCents: 12_345_600n,
    });
    expect(reconciledMatch?.carrier).toBe("ENVIA");

    // MNT-SEC-006 follow-up: reject contradictory carrier ID + carrier name (29 + SERVIENTREGA)
    await expect(
      makeProvider({
        idtransportador: "29",
        transportadora: "SERVIENTREGA",
        valorrecaudo: "123456",
      }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Reject unknown carrier ID (999999) when response omits ID and returns only unverified name (OTRA)
    await expect(
      makeProvider({
        idtransportador: undefined,
        codeTransportador: undefined,
        transportadora: "OTRA",
        valorrecaudo: "123456",
      }).createLabel({ ...baseRequest, carrierId: "999999" }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Reject unknown carrier ID (999999) with a known name belonging to another carrier (SERVIENTREGA -> 33)
    await expect(
      makeProvider({
        idtransportador: "999999",
        transportadora: "SERVIENTREGA",
        valorrecaudo: "123456",
      }).createLabel({ ...baseRequest, carrierId: "999999" }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // Accept unknown carrier ID when explicit carrierName matches the requested carrierName
    const customCarrierLabel = await makeProvider({
      idtransportador: undefined,
      transportadora: "Mi Transportadora Regional",
      valorrecaudo: "123456",
    }).createLabel({
      ...baseRequest,
      carrierId: "999999",
      carrierName: "Mi Transportadora Regional",
    });
    expect(customCarrierLabel.carrier).toBe("Mi Transportadora Regional");

    // Reject contradictory carrier ID aliases, empty-string-masked COD, prepaid contraentrega, and wrong declared value
    await expect(
      makeProvider({
        idtransportador: "29",
        codeTransportador: "1009",
        valorrecaudo: "123456",
      }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        idtransportador: "29",
        valorrecaudo: "",
        valorRecaudo: "50000",
      }).createLabel({ ...baseRequest, cashOnDeliveryCents: 0n }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        idtransportador: "29",
        valorrecaudo: "0",
        contraentrega: true,
      }).createLabel({ ...baseRequest, cashOnDeliveryCents: 0n }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        idtransportador: "29",
        valorrecaudo: "123456",
        valorDeclarado: "10000",
      }).createLabel({ ...baseRequest, declaredValueCents: 1_500_000n }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });

    // MNT-SEC-006 A/B: carrier ID aliases (contradictory vs matching vs absent) on guides
    await expect(
      makeProvider({
        codTransportadora: 1009,
        idtransportador: 1009,
        codeTransportador: 29,
        valorrecaudo: "123456",
      }).createLabel({ ...baseRequest, carrierId: "1009" }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    const matchingAliasGuide = await makeProvider({
      codTransportadora: 1009,
      idtransportador: "1009",
      codeTransportador: 1009,
      transportadora: "COORDINADORA MERCANTIL",
      nombreTransportadora: "COORDINADORA",
      valorrecaudo: "123456",
      valorRecaudo: 123456,
      moneda: "COP",
      currency: "cop",
    }).createLabel({ ...baseRequest, carrierId: "1009" });
    expect(matchingAliasGuide.carrier).toBe("COORDINADORA MERCANTIL");

    // Documented false COD flags and absent flag are accepted on prepaid guides
    for (const allowedPrepaidFlag of [
      undefined,
      null,
      false,
      0,
      "0",
      "false",
      "FALSE",
      "no",
      "NO",
    ] as const) {
      const prepaidGuide = await makeProvider({
        idtransportador: "29",
        valorrecaudo: "0",
        contraentrega: allowedPrepaidFlag,
      }).createLabel({ ...baseRequest, cashOnDeliveryCents: 0n });
      expect(prepaidGuide.carrier).toBe("ENVIA");
    }

    // Documented true COD flags are rejected on prepaid guides
    for (const forbiddenPrepaidFlag of [
      true,
      1,
      "1",
      "true",
      "TRUE",
      "si",
      "SI",
      "sí",
      "SÍ",
    ] as const) {
      await expect(
        makeProvider({
          idtransportador: "29",
          valorrecaudo: "0",
          contraentrega: forbiddenPrepaidFlag,
        }).createLabel({ ...baseRequest, cashOnDeliveryCents: 0n }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }

    // Ambiguous, unknown, or object contraentrega values MUST be rejected on both prepaid and COD guides (createLabel & findLabel)
    for (const ambiguousFlag of [
      "yes",
      "YES",
      {},
      { cod: false },
      [],
      "",
      "   ",
      "on",
      "off",
      2,
      -1,
      "false\n",
    ] as const) {
      await expect(
        makeProvider({
          idtransportador: "29",
          valorrecaudo: "0",
          contraentrega: ambiguousFlag,
        }).createLabel({ ...baseRequest, cashOnDeliveryCents: 0n }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
      await expect(
        makeProvider({
          idtransportador: "29",
          valorrecaudo: "123456",
          contraentrega: ambiguousFlag,
        }).createLabel(baseRequest),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
      await expect(
        makeProvider({
          dsreferencia: baseRequest.requestKey,
          idtransportador: "29",
          valorrecaudo: "0",
          contraentrega: ambiguousFlag,
        }).findLabel(baseRequest.requestKey, { carrierId: "29", cashOnDeliveryCents: 0n }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }

    // Currency and carrier name alias coherence on guides
    await expect(
      makeProvider({
        idtransportador: "29",
        valorrecaudo: "123456",
        moneda: "USD",
      }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        idtransportador: "29",
        valorrecaudo: "123456",
        moneda: "COP",
        currency: "USD",
      }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(
      makeProvider({
        idtransportador: "29",
        transportadora: "ENVIA",
        nombreTransportadora: "SERVIENTREGA",
        valorrecaudo: "123456",
      }).createLabel(baseRequest),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("rejects Aveonline auth when status is ok but cuentas is empty and verifies connection and tracking", async () => {
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const badProvider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ status: "ok", token, cuentas: [] }), { status: 200 }),
      },
    );
    await expect(badProvider.verifyConnection()).rejects.toMatchObject({ code: "HTTP_ERROR" });

    const goodProvider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async (input, init) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
          if (body.tipo === "auth") {
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [
                  {
                    servicio: "AVEONLINE COURIER",
                    usuarios: [{ id: 6077, razon: "Empresa Pruebas SAS" }],
                  },
                ],
              }),
              { status: 200 },
            );
          }
          if (String(input).includes("/agentes.php")) {
            return new Response(
              JSON.stringify({ status: "ok", agentes: [{ id: 2600, nombre: "Principal" }] }),
              { status: 200 },
            );
          }
          if (String(input).includes("/transportadora.php")) {
            return new Response(
              JSON.stringify({
                status: "ok",
                transportadoras: [{ id: 29, text: "ENVIA" }],
              }),
              { status: 200 },
            );
          }
          if (String(input).includes("/guia.php")) {
            return new Response(
              JSON.stringify({
                status: "ok",
                guias: [
                  {
                    estado: "EN REPARTO",
                    historicos: [
                      {
                        estado: "EN REPARTO",
                        descripcion: "En camino al destinatario",
                        fechamostrar: "2026-12-07 11:30:00",
                      },
                    ],
                  },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 404 });
        },
      },
    );
    const probe = await goodProvider.verifyConnection();
    expect(probe.ok).toBe(true);
    expect(probe.companyId).toBe("6077");
    expect(probe.companyIdMatches).toBe(true);
    expect(probe.agentMatched).toBe(true);
    expect(probe.resolvedAgentId).toBe("2600");
    expect(probe.resolvedAgentName).toBe("Principal");
    expect(probe.carrierMatched).toBe(true);
    expect(probe.carrierName).toBe("ENVIA");
    expect(probe.isDemoAccount).toBe(false);

    const tracking = await goodProvider.getTracking("86732809430");
    expect(tracking.status).toBe("IN_TRANSIT");
    expect(tracking.isVoided).toBe(false);
    expect(tracking.history[0]?.occurredAt.toISOString()).toBe("2026-12-07T16:30:00.000Z");
  });

  it("parses Aveonline agents, normalizes Colombian phones and resolves DANE municipalities fail-closed", async () => {
    expect(normalizeColombianPhoneE164("3000000000")).toBe("+573000000000");
    expect(normalizeColombianPhoneE164("+57 (314) 662-2696")).toBe("+573146622696");
    expect(normalizeColombianPhoneE164("+573031221")).toBeNull();
    expect(normalizeColombianPhoneE164("")).toBeNull();

    const daneDirectory: readonly AveonlineDaneCandidate[] = [
      { code: "05001", name: "MEDELLÍN", departmentCode: "05", departmentName: "ANTIOQUIA" },
      { code: "11001", name: "BOGOTÁ, D.C.", departmentCode: "11", departmentName: "BOGOTÁ, D.C." },
      {
        code: "76001",
        name: "SANTIAGO DE CALI",
        departmentCode: "76",
        departmentName: "VALLE DEL CAUCA",
      },
      {
        code: "13001",
        name: "CARTAGENA DE INDIAS",
        departmentCode: "13",
        departmentName: "BOLÍVAR",
      },
      { code: "05615", name: "RIONEGRO", departmentCode: "05", departmentName: "ANTIOQUIA" },
      { code: "68615", name: "RIONEGRO", departmentCode: "68", departmentName: "SANTANDER" },
    ];
    expect(resolveDaneFromAveonlineCity("05001000", daneDirectory)?.code).toBe("05001");
    expect(resolveDaneFromAveonlineCity("05001", daneDirectory)?.code).toBe("05001");
    expect(resolveDaneFromAveonlineCity("MEDELLIN(ANTIOQUIA)", daneDirectory)?.code).toBe("05001");
    expect(resolveDaneFromAveonlineCity("BOGOTA(CUNDINAMARCA)", daneDirectory)?.code).toBe("11001");
    expect(resolveDaneFromAveonlineCity("CALI(VALLE)", daneDirectory)?.code).toBe("76001");
    expect(resolveDaneFromAveonlineCity("CARTAGENA(BOLIVAR)", daneDirectory)?.code).toBe("13001");
    expect(resolveDaneFromAveonlineCity("RIONEGRO(SANTANDER)", daneDirectory)?.code).toBe("68615");
    // Ambiguous municipality without department must fail closed.
    expect(resolveDaneFromAveonlineCity("RIONEGRO", daneDirectory)).toBeNull();
    expect(resolveDaneFromAveonlineCity("CIUDAD INEXISTENTE(ANTIOQUIA)", daneDirectory)).toBeNull();

    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials({ ...aveonline, agentId: "20362" })),
      {
        fetchImpl: async (input, init) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
          if (body.tipo === "auth") {
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [{ usuarios: [{ id: 15289, razon: "Demo" }] }],
              }),
              { status: 200 },
            );
          }
          if (String(input).includes("/agentes.php")) {
            return new Response(
              JSON.stringify({
                status: "ok",
                agentes: [
                  {
                    id: 6135,
                    nombre: "Demo- Integracion",
                    direccion: "calle 50 50 10",
                    telefono: "3000000000",
                    idciudad: "MEDELLIN(ANTIOQUIA)",
                    principal: "SI",
                  },
                  {
                    id: 20362,
                    nombre: "Aveonline\u0000",
                    nombrecontacto: "Aveonline",
                    direccion: "calle 50 50 50",
                    telefono: "3146622696",
                    idciudad: "MEDELLIN(ANTIOQUIA)",
                    email: "desarrollo1@aveonline.co",
                    identificacion: 120001000,
                    principal: "NO",
                  },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 404 });
        },
      },
    );
    const listed: AveonlineAgentsListResult = await provider.listAgents();
    expect(listed.companyId).toBe("15289");
    expect(listed.agents).toHaveLength(2);
    const resolved: AveonlineAgent | null = listed.resolvedAgent;
    expect(resolved).toMatchObject({
      id: "20362",
      name: "Aveonline",
      addressLine1: "calle 50 50 50",
      phoneE164: "+573146622696",
      cityRaw: "MEDELLIN(ANTIOQUIA)",
      isPrincipal: false,
    });

    // When configured agentId is absent, falls back to principal="SI".
    const principalFallbackProvider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials({ ...aveonline, agentId: "99999" })),
      {
        fetchImpl: async (input, init) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
          if (body.tipo === "auth") {
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [{ usuarios: [{ id: 15289, razon: "Demo" }] }],
              }),
              { status: 200 },
            );
          }
          if (String(input).includes("/agentes.php")) {
            return new Response(
              JSON.stringify({
                status: "ok",
                agentes: [
                  { id: 1001, nombre: "Secundario", principal: "NO" },
                  { id: 6135, nombre: "Principal Demo", principal: "SI" },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response("{}", { status: 404 });
        },
      },
    );
    const fallbackListed = await principalFallbackProvider.listAgents();
    expect(fallbackListed.resolvedAgent?.id).toBe("6135");
    expect(fallbackListed.resolvedAgent?.isPrincipal).toBe(true);
  });

  it("keeps the reconciliation token out of the URL and binds the lookup to requestKey", async () => {
    const requests: { url: string; body: string; method: string }[] = [];
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async (input, init) => {
          const body = String(init?.body ?? "");
          requests.push({ url: String(input), body, method: init?.method ?? "GET" });
          if (body.includes('"tipo":"auth"'))
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [{ servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077 }] }],
              }),
              {
                status: 200,
              },
            );
          return new Response(
            JSON.stringify({
              status: "ok",
              resultado: {
                guia: {
                  codigo: "0",
                  numguia: 21027846356,
                  transportadora: "SERVIENTREGA",
                  dsreferencia: requestKey,
                },
              },
            }),
            { status: 200 },
          );
        },
      },
    );
    const requestKey = `shipment:${randomUUID()}:package:1:v1`;
    const result = await provider.findLabel(requestKey);
    expect(result?.trackingCode).toBe("21027846356");
    expect(requests[1]!.url).not.toContain(token);
    expect(requests[1]!.method).toBe("POST");
    expect(JSON.parse(requests[1]!.body).dsreferencia).toBe(requestKey);
  });

  it.each(["404", "provider-not-found"] as const)(
    "confirms Aveonline label absence through %s without another creation",
    async (absence) => {
      const expiration = Math.floor(Date.now() / 1000) + 3600;
      const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
      const operations: string[] = [];
      const provider = new AveonlineShippingProvider(
        parseAveonlineCredentials(encodedCredentials(aveonline)),
        {
          fetchImpl: async (_input, init) => {
            const operation = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
            operations.push(operation.tipo ?? "unknown");
            if (operation.tipo === "auth") {
              return new Response(
                JSON.stringify({
                  status: "ok",
                  token,
                  cuentas: [{ servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077 }] }],
                }),
                {
                  status: 200,
                },
              );
            }
            if (absence === "404") return new Response(null, { status: 404 });
            return new Response(
              JSON.stringify({ status: "error", message: "No se encontró la guía solicitada" }),
              { status: 200 },
            );
          },
        },
      );
      const requestKey = `shipment:${randomUUID()}:package:1:v1`;
      await expect(provider.findLabel(requestKey)).resolves.toBeNull();
      expect(operations).toEqual(["auth", "consultarGuia"]);
      expect(operations).not.toContain("generarGuia2");
    },
  );

  it("rejects an Aveonline guide whose dsreferencia belongs to another package", async () => {
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const operations: string[] = [];
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async (_input, init) => {
          const operation = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
          operations.push(operation.tipo ?? "unknown");
          if (operation.tipo === "auth") {
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [{ servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077 }] }],
              }),
              {
                status: 200,
              },
            );
          }
          return new Response(
            JSON.stringify({
              status: "ok",
              resultado: {
                guia: {
                  codigo: "0",
                  numguia: 21027846356,
                  transportadora: "SERVIENTREGA",
                  dsreferencia: `shipment:${randomUUID()}:package:99:v1`,
                },
              },
            }),
            { status: 200 },
          );
        },
      },
    );
    await expect(provider.findLabel(`shipment:${randomUUID()}:package:1:v1`)).rejects.toMatchObject(
      { code: "INVALID_RESPONSE" },
    );
    expect(operations).toEqual(["auth", "consultarGuia"]);
    expect(operations).not.toContain("generarGuia2");
  });

  it("rejects an Aveonline reconciliation guide with a missing dsreferencia", async () => {
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    const operations: string[] = [];
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async (_input, init) => {
          const operation = JSON.parse(String(init?.body ?? "{}")) as { tipo?: string };
          operations.push(operation.tipo ?? "unknown");
          if (operation.tipo === "auth") {
            return new Response(
              JSON.stringify({
                status: "ok",
                token,
                cuentas: [{ servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077 }] }],
              }),
              {
                status: 200,
              },
            );
          }
          return new Response(
            JSON.stringify({
              status: "ok",
              resultado: {
                guia: { codigo: "0", numguia: 21027846356, transportadora: "SERVIENTREGA" },
              },
            }),
            { status: 200 },
          );
        },
      },
    );
    await expect(provider.findLabel(`shipment:${randomUUID()}:package:1:v1`)).rejects.toMatchObject(
      { code: "INVALID_RESPONSE" },
    );
    expect(operations).toEqual(["auth", "consultarGuia"]);
    expect(operations).not.toContain("generarGuia2");
  });

  it("classifies uncertain Aveonline network outcomes instead of retrying blindly", async () => {
    const provider = new AveonlineShippingProvider(
      parseAveonlineCredentials(encodedCredentials(aveonline)),
      {
        fetchImpl: async () => {
          throw new TypeError("offline");
        },
      },
    );
    await expect(
      provider.createLabel({
        packageId: randomUUID(),
        requestKey: `shipment:${randomUUID()}:package:1:v1`,
        orderNumber: "MNT-2026-0001",
        origin: party,
        destination: party,
        declaredValueCents: 100n,
        weightGrams: 100,
        lengthMillimeters: 100,
        widthMillimeters: 100,
        heightMillimeters: 100,
        cashOnDeliveryCents: 0n,
        contents: [],
      }),
    ).rejects.toMatchObject({ code: "NETWORK_UNCERTAIN" });
  });

  it("blocks all outbound email when the test kill switch is active", async () => {
    const credentials = parseEmailCredentials(
      encodedCredentials({
        apiKey: "re_test_1234567890abcdef",
        fromEmail: "ventas@example.test",
        fromName: "Tienda de pruebas",
        replyTo: null,
        svixSecret: "whsec_c2VjcmV0LXdpdGgtMzItYnl0ZXM",
        unsubscribeSecret: Buffer.from("another-secure-secret-with-32-bytes").toString("base64"),
        apiUrl: "https://api.resend.com/emails",
      }),
    );
    const provider = new ResendEmailProvider(credentials, {
      fetchImpl: async () => {
        throw new Error("must not fetch");
      },
    });
    await expect(
      provider.send({
        idempotencyKey: "email:test:1",
        to: "buyer@example.test",
        subject: "Prueba",
        html: "<p>Prueba</p>",
        text: "Prueba",
        unsubscribeUrl: "https://example.test/baja",
      }),
    ).rejects.toBeInstanceOf(OutboundEmailDisabledError);
  });
});

describe("F3.4 DIAN UBL and SHA-384 documents", () => {
  it("builds balanced UBL with escaped content and exact tax percentages", () => {
    const input = fiscalInput();
    const xml = buildInvoiceUbl(input, false);
    expect(input.cufe).toMatch(/^[0-9a-f]{96}$/);
    expect(xml).toContain("<cbc:Percent>19.00</cbc:Percent>");
    expect(xml).toContain("Producto &lt;seguro&gt;");
    expect(xml).toContain('currencyID="COP">950.00</cbc:LineExtensionAmount>');
    expect(xml).toContain('currencyID="COP">1180.50</cbc:PayableAmount>');
    expect(xml).toContain(input.cufe);
    expect(xml).toContain("<cbc:ProfileExecutionID>2</cbc:ProfileExecutionID>");
    expect(xml).toContain(
      "<sts:InvoiceControl><cbc:InvoiceAuthorization>18760000001</cbc:InvoiceAuthorization>",
    );
    expect(xml).toContain(
      "<sts:AuthorizedInvoice><cbc:Prefix>FE</cbc:Prefix><cbc:From>1</cbc:From><cbc:To>1000</cbc:To>",
    );
    expect(xml.match(/<cbc:ChargeIndicator>false/g)).toHaveLength(1);
    expect(xml).toContain(
      '<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="COP">950.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="COP">950.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="COP">1130.50</cbc:TaxInclusiveAmount><cbc:ChargeTotalAmount currencyID="COP">50.00</cbc:ChargeTotalAmount><cbc:PayableAmount currencyID="COP">1180.50</cbc:PayableAmount></cac:LegalMonetaryTotal>',
    );
  });

  it("hashes the exact DIAN software PIN and environment material without extra buyer fields", () => {
    const input = fiscalInput();
    const material =
      "FE1" +
      "2026-11-21" +
      "15:00:00-05:00" +
      "950.00" +
      "01" +
      "180.50" +
      "04" +
      "0.00" +
      "03" +
      "0.00" +
      "1180.50" +
      issuer.documentNumber +
      party.documentNumber +
      "software-secret-pin" +
      "2";
    expect(input.cufe).toBe(createHash("sha384").update(material, "utf8").digest("hex"));
    expect(
      calculateCufe({
        fullNumber: input.fullNumber,
        issueDate: input.issueDate,
        subtotalCents: input.subtotalCents,
        discountCents: input.discountCents,
        taxCents: input.taxCents,
        totalCents: input.totalCents,
        issuerNit: issuer.documentNumber,
        buyerDocumentNumber: party.documentNumber,
        buyerDocumentType: "99",
        softwarePin: "software-secret-pin",
        production: true,
      }),
    ).toBe(
      createHash("sha384")
        .update(`${material.slice(0, -1)}1`, "utf8")
        .digest("hex"),
    );
  });

  it("rejects invoice numbers and issue dates outside the sealed resolution", () => {
    const input = fiscalInput();
    expect(() => buildInvoiceUbl({ ...input, fullNumber: "FE1001" }, false)).toThrow(
      /outside its DIAN resolution/,
    );
    expect(() =>
      buildInvoiceUbl(
        {
          ...input,
          resolution: { ...input.resolution, validTo: "2026-11-20" },
        },
        false,
      ),
    ).toThrow(/outside its DIAN resolution/);
  });

  it("rejects UBL when the buyer tax regime is missing", () => {
    const input = fiscalInput();
    const buyer = { ...input.buyer };
    delete buyer.taxRegime;
    expect(() => buildInvoiceUbl({ ...input, buyer }, false)).toThrow(/tax regime/);
  });

  it("builds a credit note linked to its invoice and validates broken arithmetic", () => {
    const invoice = fiscalInput();
    const cude = calculateCude({
      fullNumber: "NC1",
      issueDate,
      subtotalCents: 100_000n,
      discountCents: 5_000n,
      taxCents: 18_050n,
      totalCents: 113_050n,
      issuerNit: issuer.documentNumber,
      buyerDocumentNumber: party.documentNumber,
      buyerDocumentType: party.documentType,
      softwarePin: "software-secret-pin",
      production: false,
    });
    const xml = buildCreditNoteUbl(
      {
        ...invoice,
        fullNumber: "NC1",
        cude,
        invoiceFullNumber: invoice.fullNumber,
        invoiceCufe: invoice.cufe,
        invoiceIssueDate: issueDate,
        reasonCode: 1,
        shippingCents: 0n,
        totalCents: 113_050n,
      },
      false,
    );
    expect(xml).toContain("<cac:CreditNoteLine>");
    expect(xml).toContain("<cbc:CreditedQuantity");
    expect(xml).toContain(invoice.cufe);
    expect(xml).toContain(cude);
    expect(() =>
      buildInvoiceUbl({ ...invoice, totalCents: invoice.totalCents + 1n }, false),
    ).toThrow(/total/);
  });

  it("supports a shipping-only credit note without products or tax", () => {
    const invoice = fiscalInput();
    const cude = calculateCude({
      fullNumber: "NC-FLETE",
      issueDate,
      subtotalCents: 0n,
      discountCents: 0n,
      taxCents: 0n,
      totalCents: 5_000n,
      issuerNit: issuer.documentNumber,
      buyerDocumentNumber: party.documentNumber,
      buyerDocumentType: party.documentType,
      softwarePin: "software-secret-pin",
      production: false,
    });
    const xml = buildCreditNoteUbl(
      {
        fullNumber: "NC-FLETE",
        issueDate,
        cude,
        invoiceFullNumber: invoice.fullNumber,
        invoiceCufe: invoice.cufe,
        invoiceIssueDate: issueDate,
        reasonCode: 4,
        issuer,
        buyer: party,
        lines: [],
        subtotalCents: 0n,
        discountCents: 0n,
        taxCents: 0n,
        shippingCents: 5_000n,
        totalCents: 5_000n,
      },
      false,
    );
    expect(xml).toContain("<cbc:LineCountNumeric>1</cbc:LineCountNumeric>");
    expect(xml).toContain("<cbc:Description>Flete</cbc:Description>");
    expect(xml).toContain('currencyID="COP">50.00</cbc:PayableAmount>');
    expect(xml).toContain("<cbc:Percent>0.00</cbc:Percent>");
    expect(xml).not.toContain("<cbc:ChargeIndicator>true</cbc:ChargeIndicator>");
    expect(xml).toContain(
      '<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="COP">50.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="COP">50.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="COP">50.00</cbc:TaxInclusiveAmount>',
    );
  });

  it("validates the closed DIAN credential and resolution contract", () => {
    const credentials = {
      bearerToken: "a-secure-provider-token",
      providerUrl: "https://fiscal.example.test",
      issuerNit: "9010000001",
      issuerDv: "1",
      issuerLegalName: "Emisor de Prueba",
      issuerEmail: "fiscal@example.test",
      issuerAddress: "Carrera 7 # 71-21",
      issuerDepartmentCode: "11",
      issuerDepartmentName: "Bogotá, D.C.",
      issuerMunicipalityCode: "11001",
      issuerMunicipalityName: "Bogotá, D.C.",
      issuerPostalCode: "110231",
      issuerPhoneE164: "+573001234567",
      softwareId: "software-1234",
      softwarePin: "software-secret-pin",
      invoicePrefix: "FE",
      invoiceResolutionNumber: "18760000001",
      invoiceResolutionStart: 1,
      invoiceResolutionEnd: 1000,
      invoiceResolutionDate: "2026-01-01",
      invoiceResolutionValidFrom: "2026-01-01",
      invoiceResolutionValidTo: "2027-12-31",
      creditNotePrefix: "NC",
    };
    expect(
      parseDianCredentials(encodedCredentials(credentials), IntegrationEnvironment.STG)
        .invoiceResolutionEnd,
    ).toBe(1000);
    expect(() =>
      parseDianCredentials(
        encodedCredentials({ ...credentials, invoiceResolutionStart: 1001 }),
        IntegrationEnvironment.STG,
      ),
    ).toThrow();
  });

  it("accepts only signed provider XML bound to the transmitted root, number and CUFE", async () => {
    const credentials = parseDianCredentials(
      encodedCredentials({
        bearerToken: "a-secure-provider-token",
        providerUrl: "https://fiscal.example.test",
        issuerNit: "9010000001",
        issuerDv: "1",
        issuerLegalName: "Emisor de Prueba",
        issuerEmail: "fiscal@example.test",
        issuerAddress: "Carrera 7 # 71-21",
        issuerDepartmentCode: "11",
        issuerDepartmentName: "Bogotá, D.C.",
        issuerMunicipalityCode: "11001",
        issuerMunicipalityName: "Bogotá, D.C.",
        issuerPostalCode: "110231",
        issuerPhoneE164: "+573001234567",
        softwareId: "software-1234",
        softwarePin: "software-secret-pin",
        signatureTrustAnchorPem: dianSigner.certificate,
        invoicePrefix: "FE",
        invoiceResolutionNumber: "18760000001",
        invoiceResolutionStart: 1,
        invoiceResolutionEnd: 1000,
        invoiceResolutionDate: "2026-01-01",
        invoiceResolutionValidFrom: "2026-01-01",
        invoiceResolutionValidTo: "2027-12-31",
        creditNotePrefix: "NC",
      }),
      IntegrationEnvironment.STG,
    );
    const fiscal = fiscalInput();
    const validXml = signFiscalDocument({
      number: fiscal.fullNumber,
      scheme: "CUFE",
      schemeId: "2",
      hash: fiscal.cufe,
      extraChildren:
        '<cbc:ProfileExecutionID>2</cbc:ProfileExecutionID><cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID>9010000001</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingSupplierParty><cac:TaxTotal><cbc:TaxAmount currencyID="COP">180.50</cbc:TaxAmount></cac:TaxTotal><cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="COP">1180.50</cbc:PayableAmount></cac:LegalMonetaryTotal>',
      privateKey: dianSigner.privateKey,
      certificate: dianSigner.certificate,
    }).xml;
    let signedXml = validXml;
    const provider = new DianInvoiceProvider(credentials, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: "ACCEPTED",
            providerDocumentId: "provider-document-1",
            documentHash: fiscal.cufe,
            signedXml,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const transmission = {
      documentId: randomUUID(),
      idempotencyKey: `fiscal:${randomUUID()}`,
      documentType: "INVOICE" as const,
      documentNumber: fiscal.fullNumber,
      documentHash: fiscal.cufe,
      unsignedXml: buildInvoiceUbl(fiscal, false),
    };
    await expect(provider.transmit(transmission)).resolves.toEqual({
      providerDocumentId: "provider-document-1",
      signedXml: validXml,
    });
    for (const invalid of [
      validXml.replace(`<cbc:ID>${fiscal.fullNumber}</cbc:ID>`, "<cbc:ID>FE-OTRA</cbc:ID>"),
      validXml.replace(fiscal.cufe, "0".repeat(96)),
      validXml.replaceAll("ds:Signature", "ds:NotSignature"),
      validXml.replace("<Invoice ", "<CreditNote ").replace("</Invoice>", "</CreditNote>"),
      validXml.replace(
        "</ds:Signature>",
        "<ds:Object><cbc:ID>smuggled</cbc:ID></ds:Object></ds:Signature>",
      ),
      validXml.replace("http://www.w3.org/2001/04/xmldsig-more#rsa-sha256", "toString"),
      validXml.replace(">1180.50</cbc:PayableAmount>", ">1.00</cbc:PayableAmount>"),
    ]) {
      signedXml = invalid;
      await expect(provider.transmit(transmission)).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
      });
    }
  });

  it("enforces fail-closed publicHttpsUrl, entity-encoded HTML rejection, and Aveonline auth errors on lookup", async () => {
    expect(() => publicHttpsUrl("http://127.0.0.1:4010/hook", "url")).toThrow(TypeError);
    expect(publicHttpsUrl("http://127.0.0.1:4010/hook", "url", { allowLoopback: true })).toBe(
      "http://127.0.0.1:4010/hook",
    );
    for (const blocked of [
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/internal",
      "https://localhost./admin",
      "https://intranet/api",
      "https://[64:ff9b::1]/api",
      "https://[fe80::1]/api",
    ]) {
      expect(() => publicHttpsUrl(blocked, "url", { allowLoopback: true }), blocked).toThrow(
        TypeError,
      );
    }

    expect(() =>
      validateEmailTemplate({
        ...defaultEmailTemplate("order.paid"),
        htmlBody:
          '<p>{{orderNumber}} {{storeName}} <a href="&#x6a;avascript:alert(1)">{{receiptUrl}}</a> <a href="{{unsubscribeUrl}}">baja</a></p>',
      }),
    ).toThrow(/unsafe/i);
    expect(() =>
      validateEmailTemplate({
        ...defaultEmailTemplate("order.paid"),
        htmlBody:
          '<p>{{orderNumber}} {{storeName}} <a href="data:image/svg+xml,<svg/>">{{receiptUrl}}</a> <a href="{{unsubscribeUrl}}">baja</a></p>',
      }),
    ).toThrow(/unsafe/i);

    const creditXml = buildCreditNoteUbl(
      {
        fullNumber: "NC1",
        issueDate: new Date("2026-11-21T20:00:00.000Z"),
        cude: calculateCude({
          fullNumber: "NC1",
          issueDate: new Date("2026-11-21T20:00:00.000Z"),
          subtotalCents: 5_000n,
          discountCents: 0n,
          lineExtensionCents: 0n,
          taxCents: 0n,
          totalCents: 5_000n,
          issuerNit: "9010000001",
          buyerDocumentNumber: "1020304050",
          buyerDocumentType: "13",
          softwarePin: "12345",
          production: false,
        }),
        invoiceFullNumber: "FE1",
        invoiceCufe: fiscalInput().cufe,
        invoiceIssueDate: new Date("2026-11-21T20:00:00.000Z"),
        reasonCode: 1,
        issuer: fiscalInput().issuer,
        buyer: fiscalInput().buyer,
        lines: [],
        subtotalCents: 0n,
        discountCents: 0n,
        taxCents: 0n,
        shippingCents: 5_000n,
        totalCents: 5_000n,
      },
      false,
    );
    expect(creditXml).toContain("<cbc:ReferenceID>FE1</cbc:ReferenceID>");
    expect(creditXml).not.toContain("<cac:ReferenceID>");

    const aveCreds = parseAveonlineCredentials(
      encodedCredentials(aveonline),
      IntegrationEnvironment.PRD,
    );
    const expiration = Math.floor(Date.now() / 1000) + 3600;
    const jwt = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp: expiration })).toString("base64url")}.signature-with-enough-length`;
    let call = 0;
    const aveProvider = new AveonlineShippingProvider(aveCreds, {
      fetchImpl: async () => {
        call += 1;
        if (call === 1) {
          return new Response(
            JSON.stringify({
              status: "ok",
              token: jwt,
              cuentas: [{ servicio: "AVEONLINE COURIER", usuarios: [{ id: 6077 }] }],
            }),
            {
              status: 200,
            },
          );
        }
        return new Response(
          JSON.stringify({ status: "error", message: "El token no existe o expiró" }),
          { status: 200 },
        );
      },
    });
    await expect(aveProvider.findLabel("req-key-1")).rejects.toMatchObject({
      code: "NETWORK_UNCERTAIN",
    });
  });
});
