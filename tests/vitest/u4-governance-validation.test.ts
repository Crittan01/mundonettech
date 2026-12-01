import { describe, expect, it } from "vitest";

import {
  bogotaFilterDate,
  hasFilterErrors,
  isValidCalendarDate,
  validateAuditFilters,
  validateSecurityEventFilters,
  validateUserFilters,
} from "../../apps/web/components/admin/governance-validation";
import {
  validateOperationalCredentialValues,
  validateWompiCredentialValues,
} from "../../apps/web/components/admin/integration-credential-validation";
import {
  integrationProviderGuides,
  operationalProviders,
} from "../../apps/web/components/admin/integration-provider-guides";

const validAudit = {
  actor: "Admin Gobierno",
  action: "ADMIN_USER_UPDATED",
  targetType: "AdminUser",
  selfDealing: "false",
  from: "2026-01-01",
  to: "2026-12-31",
};

const validWompiTest = {
  accountName: "Cobros pruebas U4",
  publicKey: "pub_test_abcdefghijklmnopqrstuvwxyz",
  privateKey: "prv_test_abcdefghijklmnopqrstuvwxyz",
  integritySecret: "test_integrity_abcdefghijklmnopqrstuvwxyz",
  eventsSecret: "test_events_abcdefghijklmnopqrstuvwxyz",
};

describe("U4 — validación de filtros de Gobierno", () => {
  it("acepta filtros completos de auditoría, rangos vacíos y espacios extremos recortados", () => {
    expect(hasFilterErrors(validateAuditFilters(validAudit))).toBe(false);
    expect(
      hasFilterErrors(
        validateAuditFilters({
          actor: "",
          action: "",
          targetType: "",
          selfDealing: "",
          from: "",
          to: "",
        }),
      ),
    ).toBe(false);
    expect(
      hasFilterErrors(
        validateAuditFilters({
          actor: "  Admin Gobierno  ",
          action: "  ADMIN_USER_UPDATED  ",
          targetType: "  AdminUser  ",
          selfDealing: "false",
          from: "2026-01-01",
          to: "2026-12-31",
        }),
      ),
    ).toBe(false);
    expect(
      hasFilterErrors(
        validateAuditFilters({
          ...validAudit,
          actor: `  ${"a".repeat(100)}  `,
        }),
      ),
    ).toBe(false);
  });

  it("rechaza códigos, autogestión y fechas inválidas junto a su campo", () => {
    const errors = validateAuditFilters({
      ...validAudit,
      actor: "a".repeat(101),
      action: "ADMIN-USER",
      targetType: "Admin User",
      selfDealing: "yes",
      from: "2026-02-29",
      to: "2026-02-30",
    });

    expect(errors).toMatchObject({
      actor: expect.stringContaining("100"),
      action: expect.stringContaining("mayúsculas"),
      targetType: expect.stringContaining("letras"),
      selfDealing: expect.stringContaining("autogestión"),
      from: expect.stringContaining("fecha inicial"),
    });
    expect(errors.to).toContain("fecha final");
  });

  it("valida años bisiestos y detecta un rango invertido solo con fechas válidas", () => {
    expect(isValidCalendarDate("2028-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-13-01")).toBe(false);
    expect(isValidCalendarDate("01/01/2026")).toBe(false);
    expect(
      validateAuditFilters({ ...validAudit, from: "2026-12-02", to: "2026-12-01" }).to,
    ).toContain("no puede ser posterior");
  });

  it("convierte el día de calendario a los límites exactos de America/Bogota", () => {
    expect(bogotaFilterDate("2026-03-01")?.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(bogotaFilterDate("2026-03-01", true)?.toISOString()).toBe("2026-03-02T04:59:59.999Z");
    expect(bogotaFilterDate("2026-02-30")).toBeUndefined();
  });

  it("acepta roles y estados cerrados válidos, recorta búsqueda y rechaza consultas manipuladas", () => {
    const roles = ["SUPERADMIN", "CMS_EDITOR"];
    expect(
      hasFilterErrors(
        validateUserFilters({ q: "Laura", role: "CMS_EDITOR", status: "ACTIVE" }, roles),
      ),
    ).toBe(false);
    expect(
      hasFilterErrors(
        validateUserFilters(
          { q: `  ${"x".repeat(100)}  `, role: "CMS_EDITOR", status: "ACTIVE" },
          roles,
        ),
      ),
    ).toBe(false);
    expect(
      validateUserFilters({ q: `  ${"x".repeat(101)}  `, role: "ROOT", status: "DELETED" }, roles),
    ).toMatchObject({
      q: expect.stringContaining("100"),
      role: expect.stringContaining("rol válido"),
      status: expect.stringContaining("estado válido"),
    });
  });

  it("limita eventos de seguridad al catálogo y valida el rango", () => {
    const types = ["ADMIN_LOGIN_SUCCEEDED", "ADMIN_MFA_VERIFIED"];
    expect(
      hasFilterErrors(
        validateSecurityEventFilters(
          { eventType: "ADMIN_MFA_VERIFIED", from: "2026-01-01", to: "2026-01-31" },
          types,
        ),
      ),
    ).toBe(false);
    expect(
      validateSecurityEventFilters(
        { eventType: "CUSTOMER_LOGIN", from: "2026-02-01", to: "2026-01-01" },
        types,
      ),
    ).toMatchObject({
      eventType: expect.stringContaining("evento válido"),
      to: expect.stringContaining("no puede ser posterior"),
    });
  });
});

describe("U4 — guías y validación de credenciales", () => {
  it("ofrece una guía completa y específica para cada proveedor administrado", () => {
    for (const provider of [...operationalProviders, "wompi", "mercado-libre"] as const) {
      const guide = integrationProviderGuides[provider];
      expect(guide.title.length).toBeGreaterThan(5);
      expect(guide.credentials.length).toBeGreaterThan(1);
      expect(guide.source).toContain(" ");
      expect(guide.environment).toContain(" ");
      expect(guide.impact).toContain(" ");
      expect(guide.warnings.length).toBeGreaterThan(1);
      expect(guide.sourceUrl).toMatch(/^https:\/\//);
    }
    expect(integrationProviderGuides.dian.source).toContain("DANE");
    expect(integrationProviderGuides.meta.warnings.join(" ")).toContain("Guardar o rotar");
    expect(integrationProviderGuides["mercado-libre"].source).toContain("no pegues");
  });

  it("acepta llaves Wompi coherentes con LOCAL y PRD", () => {
    expect(validateWompiCredentialValues(validWompiTest, "LOCAL")).toEqual({});
    expect(validateWompiCredentialValues(validWompiTest, "STG")).toEqual({});
    const production = Object.fromEntries(
      Object.entries(validWompiTest).map(([key, value]) => [key, value.replaceAll("test", "prod")]),
    );
    expect(validateWompiCredentialValues(production, "PRD")).toEqual({});
  });

  it("bloquea modo o formato Wompi incorrecto sin reflejar secretos en errores", () => {
    const wrongMode = Object.fromEntries(
      Object.entries(validWompiTest).map(([key, value]) => [key, value.replaceAll("test", "prod")]),
    );
    const errors = validateWompiCredentialValues(wrongMode, "LOCAL");
    expect(Object.keys(errors)).toEqual(
      expect.arrayContaining(["publicKey", "privateKey", "integritySecret", "eventsSecret"]),
    );
    const messages = Object.values(errors).join(" ");
    for (const value of Object.values(wrongMode)) expect(messages).not.toContain(value);

    const invalid = validateWompiCredentialValues(
      { ...validWompiTest, accountName: "\u0000", publicKey: "invalid" },
      "LOCAL",
    );
    expect(invalid.accountName).toBeTruthy();
    expect(invalid.publicKey).toBeTruthy();
  });

  it("valida marcadores, URL cerrada y código Meta prohibido", () => {
    expect(
      validateOperationalCredentialValues(
        "aveonline",
        { lookupUrl: "https://app.aveonline.co/lookup" },
        "LOCAL",
      ).lookupUrl,
    ).toContain("{requestKey}");
    expect(
      validateOperationalCredentialValues(
        "gemini",
        { apiUrl: "https://example.com/models" },
        "LOCAL",
      ).apiUrl,
    ).toContain("base oficial");
    expect(
      validateOperationalCredentialValues("meta", { testEventCode: "TEST123" }, "PRD")
        .testEventCode,
    ).toContain("prohibido");
    expect(
      validateOperationalCredentialValues(
        "aveonline",
        { lookupUrl: "https://app.aveonline.co/lookup/{requestKey}" },
        "LOCAL",
      ),
    ).toEqual({});
  });

  it("valida rango, DV Módulo 11 y vigencias DIAN y rechaza accountName solo con espacios", () => {
    const bearerToken = "u4-secret-that-must-not-be-reflected";
    const errors = validateOperationalCredentialValues(
      "dian",
      {
        accountName: "   ",
        bearerToken,
        issuerNit: "800197268",
        issuerDv: "5",
        issuerEmail: "correo-invalido",
        invoiceResolutionStart: "100",
        invoiceResolutionEnd: "99",
        invoiceResolutionDate: "2026-01-01",
        invoiceResolutionValidFrom: "2026-02-01",
        invoiceResolutionValidTo: "2026-01-31",
      },
      "LOCAL",
      true,
    );
    expect(errors).toMatchObject({
      accountName: expect.stringContaining("1 a 120"),
      issuerDv: expect.stringContaining("4"),
      issuerEmail: expect.stringContaining("correo completo"),
      invoiceResolutionEnd: expect.stringContaining("no puede ser menor"),
      invoiceResolutionValidTo: expect.stringContaining("vigencia"),
    });
    expect(Object.values(errors).join(" ")).not.toContain(bearerToken);
    expect(
      validateOperationalCredentialValues(
        "dian",
        {
          accountName: "DIAN Emisor Principal",
          issuerNit: "800197268",
          issuerDv: "4",
          issuerEmail: "fiscal@example.test",
          invoiceResolutionStart: "1",
          invoiceResolutionEnd: "1000",
          invoiceResolutionDate: "2026-01-01",
          invoiceResolutionValidFrom: "2026-01-01",
          invoiceResolutionValidTo: "2027-12-31",
        },
        "LOCAL",
        true,
      ),
    ).toEqual({});
    expect(
      validateOperationalCredentialValues(
        "aveonline",
        {
          accountName: "   ",
          lookupUrl: "https://app.aveonline.co/lookup/{requestKey}",
        },
        "LOCAL",
      ).accountName,
    ).toContain("1 a 120");
    expect(validateOperationalCredentialValues("meta", {}, "LOCAL", true).accountName).toContain(
      "1 a 120",
    );
  });
});
