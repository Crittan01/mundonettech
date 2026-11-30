import { describe, expect, it } from "vitest";

import { legalConfig } from "../../config/dist/legal.config.js";
import {
  addColombianBusinessDays,
  bogotaDateOnly,
  buildLegalConfiguration,
  calculateBusinessDayDeadline,
  calculateRetractRefundDeadline,
  calculateRetractWindow,
  colombianHolidays,
  consumerPqrBusinessDays,
  easterSunday,
  evaluateRetractWindow,
  habeasDataClaimBusinessDays,
  habeasDataClaimExtensionBusinessDays,
  habeasDataQueryBusinessDays,
  habeasDataQueryExtensionBusinessDays,
  isColombianBusinessDay,
  LegalConfigurationError,
  paymentReversalNoticeBusinessDays,
  requiredLegalSlugs,
} from "../../packages/legal-co/dist/index.js";

describe("F2.3 — eight-versioned Colombian legal documents", () => {
  it("validates the complete brand configuration and returns all required documents", () => {
    const result = buildLegalConfiguration(legalConfig);
    expect(result.documents).toHaveLength(8);
    expect(result.documents.map((document) => document.slug)).toEqual(requiredLegalSlugs);
    expect(result.operator.countryCode).toBe("CO");
    for (const document of result.documents) {
      expect(document.sections.length).toBeGreaterThanOrEqual(6);
      expect(document.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(document.effectiveDate).toBe("2026-11-30");
      for (const section of document.sections) {
        expect(section.paragraphs.length).toBeGreaterThan(0);
      }
    }
    const terms = result.documents.find((document) => document.slug === "terminos-y-condiciones")!;
    expect(JSON.stringify(terms)).toContain("Código de Comercio");
    expect(JSON.stringify(terms)).toContain("{{regimen_tributario}}");
    expect(JSON.stringify(terms)).toContain("{{titular_legal}}");
    const cookies = result.documents.find((document) => document.slug === "cookies")!;
    expect(JSON.stringify(cookies)).toContain("FunnelMetrics");
    expect(JSON.stringify(cookies)).toContain("Configurar cookies");
    const retract = result.documents.find(
      (document) => document.slug === "retracto-y-devoluciones",
    )!;
    expect(JSON.stringify(retract)).toContain("quince días calendario");
    expect(JSON.stringify(retract)).toContain("cinco días hábiles");
    expect(JSON.stringify(retract)).toContain("Decreto 587 de 2016");
    const warranty = result.documents.find((document) => document.slug === "garantias")!;
    expect(JSON.stringify(warranty)).toContain("Decreto 735 de 2013");
    expect(JSON.stringify(warranty)).toContain("12 meses");
    const shipping = result.documents.find((document) => document.slug === "envios-y-entregas")!;
    expect(JSON.stringify(shipping)).toContain("Aveonline");
    expect(JSON.stringify(shipping)).toContain("Contraentrega");
    const privacy = result.documents.find(
      (document) => document.slug === "tratamiento-datos-personales",
    )!;
    expect(JSON.stringify(privacy)).toContain("diez días hábiles");
    expect(JSON.stringify(privacy)).toContain("quince días hábiles");
    expect(JSON.stringify(privacy)).toContain("Ley 2300 de 2023");
    expect(JSON.stringify(privacy)).toContain("7:00 a. m. a 7:00 p. m.");
    expect(JSON.stringify(privacy)).toContain("inteligencia artificial");
  });

  it("rejects missing documents, unknown fields, unsafe content and invalid identities", () => {
    expect(() =>
      buildLegalConfiguration({ operator: legalConfig.operator, documents: [] }),
    ).toThrow(LegalConfigurationError);
    expect(() => buildLegalConfiguration({ ...legalConfig, extra: true })).toThrow(/unknown field/);
    expect(() =>
      buildLegalConfiguration({
        ...legalConfig,
        operator: { ...legalConfig.operator, privacyEmail: "not-an-email" },
      }),
    ).toThrow(/privacyEmail/);
    expect(() =>
      buildLegalConfiguration({
        ...legalConfig,
        operator: { ...legalConfig.operator, siteUrl: "http://insecure.example.co" },
      }),
    ).toThrow(/HTTPS/);
    const unsafe = {
      ...legalConfig,
      documents: legalConfig.documents.map((document, documentIndex) =>
        documentIndex === 0
          ? {
              ...document,
              sections: document.sections.map((section, sectionIndex) =>
                sectionIndex === 0
                  ? { ...section, paragraphs: ["<script>alert(1)</script>"] }
                  : section,
              ),
            }
          : document,
      ),
    };
    expect(() => buildLegalConfiguration(unsafe)).toThrow(/safe plain text/);
    const duplicate = {
      ...legalConfig,
      documents: legalConfig.documents.map((document, documentIndex) =>
        documentIndex === 0
          ? {
              ...document,
              sections: document.sections.map((section, sectionIndex) =>
                sectionIndex === 1 ? { ...section, id: document.sections[0].id } : section,
              ),
            }
          : document,
      ),
    };
    expect(() => buildLegalConfiguration(duplicate)).toThrow(/duplicate anchors/);
    const invalidDate = {
      ...legalConfig,
      documents: legalConfig.documents.map((document, documentIndex) =>
        documentIndex === 0 ? { ...document, effectiveDate: "2026-02-30" } : document,
      ),
    };
    expect(() => buildLegalConfiguration(invalidDate)).toThrow(/real calendar date/);
    for (const badHref of [
      "/legal/pqrs con espacios",
      "/legal/%2e%2e/admin",
      "/legal#INVALID_ID",
    ]) {
      const badLinkConfig = {
        ...legalConfig,
        documents: legalConfig.documents.map((document, documentIndex) =>
          documentIndex === 0
            ? {
                ...document,
                sections: document.sections.map((section, sectionIndex) =>
                  sectionIndex === 0
                    ? { ...section, links: [{ label: "Enlace inválido", href: badHref }] }
                    : section,
                ),
              }
            : document,
        ),
      };
      expect(() => buildLegalConfiguration(badLinkConfig)).toThrow(LegalConfigurationError);
    }
  });
});

describe("F2.3 — official Colombian holidays and business-day SLA", () => {
  it("computes Gregorian Easter and all 18 legal holidays including movable dates", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const holidays2026 = colombianHolidays(2026);
    expect(holidays2026).toHaveLength(18);
    expect(holidays2026.map((holiday) => holiday.date)).toEqual([
      "2026-01-01",
      "2026-01-12",
      "2026-03-23",
      "2026-04-02",
      "2026-04-03",
      "2026-05-01",
      "2026-05-18",
      "2026-06-08",
      "2026-06-15",
      "2026-06-29",
      "2026-07-20",
      "2026-08-07",
      "2026-08-17",
      "2026-10-12",
      "2026-11-02",
      "2026-11-16",
      "2026-12-08",
      "2026-12-25",
    ]);
    const holidays2025 = colombianHolidays(2025);
    expect(holidays2025).toHaveLength(18);
    expect(new Set(holidays2025.map((holiday) => holiday.date)).size).toBe(17);
    expect(holidays2025.filter((holiday) => holiday.date === "2025-06-30")).toHaveLength(2);
  });

  it("excludes weekends and official holidays and carries counts across year boundaries", () => {
    expect(isColombianBusinessDay("2026-12-24")).toBe(true);
    expect(isColombianBusinessDay("2026-12-25")).toBe(false);
    expect(isColombianBusinessDay("2026-12-26")).toBe(false);
    expect(isColombianBusinessDay("2026-11-16")).toBe(false);
    expect(addColombianBusinessDays("2026-12-24", 5)).toBe("2027-01-04");
    expect(addColombianBusinessDays("2026-11-20", 5)).toBe("2026-11-27");
    expect(addColombianBusinessDays("2026-11-20", 0)).toBe("2026-11-20");
    expect(() => addColombianBusinessDays("2026-02-30", 1)).toThrow(/Invalid calendar date/);
    expect(() => addColombianBusinessDays("2026-01-01", -1)).toThrow(RangeError);
    expect(() => colombianHolidays(1800)).toThrow(RangeError);
  });

  it("evaluates retract in Bogotá with open, closed, weekend and pre-delivery boundaries", () => {
    const deliveredAt = "2026-11-20T10:00:00-05:00";
    expect(calculateRetractWindow(deliveredAt)).toEqual({
      deliveryDate: "2026-11-20",
      dueDate: "2026-11-27",
      businessDays: 5,
    });
    expect(evaluateRetractWindow(deliveredAt, "2026-11-27T23:59:59-05:00")).toMatchObject({
      status: "OPEN",
      isOpen: true,
    });
    expect(evaluateRetractWindow(deliveredAt, "2026-11-28T00:00:00-05:00")).toMatchObject({
      status: "CLOSED",
      isOpen: false,
    });
    expect(evaluateRetractWindow(deliveredAt, "2026-11-20T09:59:59-05:00")).toMatchObject({
      status: "BEFORE_DELIVERY",
      isOpen: false,
    });
    expect(calculateRetractWindow("2026-11-21").dueDate).toBe("2026-11-27");
    expect(bogotaDateOnly("2026-01-01T02:00:00Z")).toBe("2025-12-31");
    expect(bogotaDateOnly("2026-01-01")).toBe("2026-01-01");
    expect(() => bogotaDateOnly("2026-01-01T12:00:00")).toThrow(/timezone/);
    expect(calculateRetractRefundDeadline("2026-01-01T12:00:00-05:00").toISOString()).toBe(
      "2026-01-16T17:00:00.000Z",
    );
    expect(
      calculateBusinessDayDeadline("2026-11-20T16:30:00-05:00", paymentReversalNoticeBusinessDays),
    ).toEqual({
      receivedDate: "2026-11-20",
      dueDate: "2026-11-27",
      businessDays: 5,
    });
    expect(
      calculateBusinessDayDeadline("2026-11-01T10:00:00-05:00", habeasDataQueryBusinessDays),
    ).toEqual({
      receivedDate: "2026-11-01",
      dueDate: "2026-11-17",
      businessDays: 10,
    });
    expect(habeasDataQueryExtensionBusinessDays).toBe(5);
    expect(
      calculateBusinessDayDeadline("2026-11-01T10:00:00-05:00", habeasDataClaimBusinessDays),
    ).toEqual({
      receivedDate: "2026-11-01",
      dueDate: "2026-11-24",
      businessDays: 15,
    });
    expect(habeasDataClaimExtensionBusinessDays).toBe(8);
    expect(consumerPqrBusinessDays).toBe(15);
    expect(() => calculateBusinessDayDeadline("2026-11-01", 0)).toThrow(RangeError);
  });
});
