import { describe, expect, it } from "vitest";

import {
  resolveDaneDefaults,
  searchDaneOptions,
  serializeDaneValue,
} from "../../apps/web/components/forms/dane-utils.js";
import {
  normalizeEmail,
  serializeColombianPhone,
} from "../../apps/web/components/forms/identity-utils.js";
import { parseCopCurrency } from "../../apps/web/components/forms/numeric-utils.js";
import type { DaneOption } from "../../apps/web/components/forms/types.js";
import {
  assertClosedForm,
  bogotaDateTimeToDate,
  bundleSlugFieldError,
  contactChannelsError,
  couponCodeFieldError,
  crmDocumentFieldError,
  dateRangeError,
  localDateTimeError,
  optionalNitError,
  parseSerializedCopCents,
  priceListCodeError,
  proposalExpiryError,
  sanitizeCrmDocumentInput,
  skuFieldError,
  textFieldError,
} from "../../apps/web/lib/crm-b2b-validation.js";

const daneOptions: readonly DaneOption[] = [
  { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
  { code: "25754", name: "Soacha", departmentCode: "25", departmentName: "Cundinamarca" },
  { code: "63001", name: "Armenia", departmentCode: "63", departmentName: "Quindío" },
  { code: "05059", name: "Armenia", departmentCode: "05", departmentName: "Antioquia" },
];

describe("U4 exact COP serialization", () => {
  it.each([
    { human: "0", cents: 0n },
    { human: "0,01", cents: 1n },
    { human: "1", cents: 100n },
    { human: "12.345,67", cents: 1_234_567n },
    { human: "90071992547409,91", cents: 9_007_199_254_740_991n },
  ])("convierte $human sin aritmética flotante", ({ human, cents }) => {
    const parsed = parseCopCurrency(human);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.cents).toBe(cents);
    expect(parsed.serializedValue).toBe(cents.toString());
    expect(parseSerializedCopCents(parsed.serializedValue)).toBe(cents);
  });

  it("acepta los límites INT8 y rechaza overflow, signos, decimales internos y notación científica", () => {
    expect(parseSerializedCopCents("9223372036854775807")).toBe(9_223_372_036_854_775_807n);
    for (const value of [
      "9223372036854775808",
      "999999999999999999999",
      "-1",
      "1.5",
      "1,5",
      "1e3",
      "NaN",
      "",
    ]) {
      expect(parseSerializedCopCents(value), value).toBeNull();
    }
  });
});

describe("U4 Colombian identity validation", () => {
  it("valida el DV DIAN y devuelve el dígito esperado en la ruta de error", () => {
    expect(optionalNitError("")).toBeUndefined();
    expect(optionalNitError("800197268-4")).toBeUndefined();
    expect(optionalNitError("890903938-8")).toBeUndefined();
    expect(optionalNitError("800197268-0")).toContain("esperado es 4");
    expect(optionalNitError("12345A-1")).toContain("6 a 10 dígitos");
  });

  it("exige al menos un canal y admite correo o teléfono colombiano válidos", () => {
    expect(contactChannelsError("Persona@Example.CO", "")).toBeUndefined();
    expect(contactChannelsError("", "+573143066212")).toBeUndefined();
    expect(contactChannelsError("", "+576012345678")).toBeUndefined();
    expect(normalizeEmail(" Persona@Example.CO ")).toBe("persona@example.co");
    expect(serializeColombianPhone("314 306 6212")).toBe("+573143066212");
  });

  it("rechaza canales ausentes, correos incompletos y teléfonos fuera del formato colombiano", () => {
    expect(contactChannelsError("", "")).toContain("correo o el teléfono");
    expect(contactChannelsError("persona@dominio", "")).toContain("correo completo");
    expect(contactChannelsError("persona..uno@example.co", "")).toContain("correo completo");
    expect(contactChannelsError("", "+14155552671")).toContain("móvil");
    expect(contactChannelsError("", "+57314306")).toContain("10 dígitos");
  });
});

describe("U4 DANE search and resolution", () => {
  it("busca sin acentos, filtra por departamento y serializa el código oficial", () => {
    expect(searchDaneOptions(daneOptions, "bogota").options.map((option) => option.code)).toEqual([
      "11001",
    ]);
    expect(
      searchDaneOptions(daneOptions, "armenia", "63").options.map((option) => option.code),
    ).toEqual(["63001"]);
    const resolved = resolveDaneDefaults(daneOptions, { defaultValue: "Soacha" });
    expect(resolved.invalidValues).toEqual([]);
    expect(serializeDaneValue(resolved.selected[0] ?? null)).toBe("25754");
  });

  it("reporta valores desconocidos o ambiguos en lugar de persistir texto libre", () => {
    const unknown = resolveDaneDefaults(daneOptions, { defaultValue: "Municipio inventado" });
    expect(unknown.selected).toEqual([]);
    expect(unknown.invalidValues).toEqual(["Municipio inventado"]);
    const ambiguous = resolveDaneDefaults(daneOptions, { defaultValue: "Armenia" });
    expect(ambiguous.selected).toEqual([]);
    expect(ambiguous.invalidValues).toEqual(["Armenia"]);
    const qualified = resolveDaneDefaults(daneOptions, { defaultValue: "Armenia, Quindío" });
    expect(qualified.selected[0]?.code).toBe("63001");
  });
});

describe("U4 guided text formats", () => {
  it("valida códigos, SKU, paquetes y cupones con las mismas fronteras del dominio", () => {
    expect(priceListCodeError(" empresas_andina-2026 ")).toBeUndefined();
    expect(priceListCodeError("1-invalid")).toContain("inicia con una letra");
    expect(skuFieldError("sony-wh1000xm5-black")).toBeUndefined();
    expect(skuFieldError("SKU CON ESPACIOS")).toContain("sin espacios");
    expect(bundleSlugFieldError("paquete-gamer-pro")).toBeUndefined();
    expect(bundleSlugFieldError("Paquete--Gamer")).toContain("minúsculas");
    expect(couponCodeFieldError(" empresa-2026 ")).toBeUndefined();
    expect(couponCodeFieldError("x")).toContain("2 a 64");
  });

  it("rechaza texto vacío, corto, excesivo o con caracteres de control", () => {
    expect(textFieldError("", { label: "el título", required: true, maxLength: 20 })).toContain(
      "Ingresa",
    );
    expect(
      textFieldError(" x ", { label: "el título", required: true, minLength: 2, maxLength: 20 }),
    ).toContain("entre 2 y 20");
    expect(textFieldError("abc\u0000", { label: "la nota", maxLength: 20 })).toContain(
      "no permitidos",
    );
    expect(
      textFieldError("  Texto válido  ", { label: "el título", maxLength: 20 }),
    ).toBeUndefined();
  });
});

describe("U4 Bogota dates and proposal expiration", () => {
  const now = new Date("2026-12-01T12:00:00-05:00");

  it("valida fechas de calendario y rangos de vigencia", () => {
    expect(localDateTimeError("2026-02-29T10:00", "la fecha")).toContain("válidas");
    expect(localDateTimeError("2027-02-28T10:00", "la fecha")).toBeUndefined();
    expect(localDateTimeError("", "la fecha", false)).toBeUndefined();
    expect(dateRangeError("2027-01-02T10:00", "2027-01-02T10:00")).toContain("posteriores");
    expect(dateRangeError("2027-01-02T10:00", "2027-01-03T10:00")).toBeUndefined();
    expect(dateRangeError("", "")).toBeUndefined();
  });

  it("aplica los límites de más de una hora y máximo treinta días", () => {
    expect(proposalExpiryError("2026-12-01T13:00", now)).toContain("más de una hora");
    expect(proposalExpiryError("2026-12-01T13:01", now)).toBeUndefined();
    expect(proposalExpiryError("2026-12-31T12:00", now)).toBeUndefined();
    expect(proposalExpiryError("2026-12-31T12:01", now)).toContain("30 días");
    expect(proposalExpiryError("2026-11-30T12:00", now)).toContain("más de una hora");
  });

  it("interpreta la hora local como America/Bogota sin depender de la zona del proceso", () => {
    expect(bogotaDateTimeToDate("2026-12-01T13:01")?.toISOString()).toBe(
      "2026-12-01T18:01:00.000Z",
    );
    expect(bogotaDateTimeToDate("2026-02-29T10:00")).toBeNull();
  });
});

describe("U4 CRM verification document validation", () => {
  it("valida el contrato exacto de documento CRM y normaliza entradas permitidas", () => {
    expect(crmDocumentFieldError("cc-1020.3040")).toBeUndefined();
    expect(crmDocumentFieldError("12345")).toBeUndefined();
    expect(crmDocumentFieldError("A".repeat(30))).toBeUndefined();
    expect(crmDocumentFieldError("", false)).toBeUndefined();
    expect(sanitizeCrmDocumentInput(" cc 1020-30@40.5 ")).toBe("CC1020-3040.5");
    expect(sanitizeCrmDocumentInput("a".repeat(40))).toHaveLength(30);
  });

  it("rechaza documentos vacíos obligatorios, cortos, largos o con espacios y símbolos", () => {
    expect(crmDocumentFieldError("", true)).toContain("Ingresa");
    expect(crmDocumentFieldError("   ", true)).toContain("Ingresa");
    expect(crmDocumentFieldError("1234", true)).toContain("5 a 30");
    expect(crmDocumentFieldError("A".repeat(31), true)).toContain("5 a 30");
    expect(crmDocumentFieldError("CC 102030", true)).toContain("sin espacios");
    expect(crmDocumentFieldError("CC@102030", true)).toContain("5 a 30");
  });
});

describe("U4 assertClosedForm fail-closed contract", () => {
  it("acepta claves permitidas, metadatos $ACTION_* y campos repetibles autorizados", () => {
    const form = new FormData();
    form.set("opportunityId", "11111111-1111-4111-8111-111111111111");
    form.set("expectedVersion", "0");
    form.append("sku", "SKU-001");
    form.append("sku", "SKU-002");
    form.append("quantity", "1");
    form.append("quantity", "2");
    form.append("unitPrice", "10000");
    form.append("unitPrice", "");
    form.set("$ACTION_KEY", "react-action");
    form.set("$ACTION_REF_1", "");

    expect(() =>
      assertClosedForm(
        form,
        ["opportunityId", "expectedVersion", "sku", "quantity", "unitPrice"],
        ["sku", "quantity", "unitPrice"],
      ),
    ).not.toThrow();
  });

  it("rechaza campos desconocidos, duplicados no repetibles, archivos y claves de prototipo", () => {
    const unknown = new FormData();
    unknown.set("cartId", "11111111-1111-4111-8111-111111111111");
    unknown.set("extra", "forbidden");
    expect(() => assertClosedForm(unknown, ["cartId"])).toThrow(TypeError);

    const duplicate = new FormData();
    duplicate.append("cartId", "11111111-1111-4111-8111-111111111111");
    duplicate.append("cartId", "22222222-2222-4222-8222-222222222222");
    expect(() => assertClosedForm(duplicate, ["cartId"])).toThrow(TypeError);

    const uploaded = new FormData();
    uploaded.set("cartId", new File(["payload"], "payload.txt"));
    expect(() => assertClosedForm(uploaded, ["cartId"])).toThrow(TypeError);

    const prototypeKey = new FormData();
    prototypeKey.set("constructor", "polluted");
    expect(() => assertClosedForm(prototypeKey, ["cartId"])).toThrow(TypeError);
  });
});
