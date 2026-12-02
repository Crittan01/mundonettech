import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ColombianDocumentInput,
  ColombianNitInput,
  ColombianPhoneInput,
  DaneCombobox,
  ValidatedEmailInput,
  type ColombianDocumentType,
  type DaneOption,
} from "../../apps/web/components/forms/index";
import { searchDaneOptions, serializeDaneValue } from "../../apps/web/components/forms/dane-utils";
import {
  normalizeEmail,
  serializeColombianPhone,
  validateColombianPhone,
  validateDocumentNumber,
  validateEmail,
  validateNit,
} from "../../apps/web/components/forms/identity-utils";

vi.mock(
  "@/components/auth/form-message",
  async () => import("../../apps/web/components/auth/form-message"),
);
vi.mock(
  "@/components/auth/turnstile-field",
  async () => import("../../apps/web/components/auth/turnstile-field"),
);
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/admin-mfa-reauth-event", () => ({ requestAdminMfaReauth: vi.fn() }));
vi.mock("@/lib/actions/b2b-public", () => ({
  acceptB2bProposalAction: vi.fn(),
  captureB2bOpportunityAction: vi.fn(),
}));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import { B2bLeadForm, b2bLeadTextError } from "../../apps/web/components/b2b/lead-form";
import {
  ProposalAcceptanceForm,
  proposalAcceptanceTextError,
  proposalPostalCodeWithInsertedText,
  sanitizeProposalPostalCodeInput,
  serializeProposalAcceptanceFormData,
} from "../../apps/web/components/b2b/proposal-acceptance-form";

const u5B2bDaneOptions: readonly DaneOption[] = [
  { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
  { code: "25754", name: "Soacha", departmentCode: "25", departmentName: "Cundinamarca" },
  { code: "63001", name: "Armenia", departmentCode: "63", departmentName: "Quindío" },
];

const u5B2bProposalProps = {
  proposalId: "11111111-1111-4111-8111-111111111111",
  token: "A".repeat(43),
  reviewFingerprint: "a".repeat(64),
  submissionId: "22222222-2222-4222-8222-222222222222",
  departments: [
    { code: "11", name: "Bogotá, D.C." },
    { code: "25", name: "Cundinamarca" },
  ],
  municipalities: [
    { code: "11001", name: "Bogotá, D.C.", departmentCode: "11" },
    { code: "25754", name: "Soacha", departmentCode: "25" },
  ],
} as const;

function u5B2bNames(html: string): string[] {
  return Array.from(html.matchAll(/\bname="([^"]+)"/g), (match) => match[1]!);
}

describe("U5 B2B — identidad colombiana y validación inline", () => {
  it("valida NIT/DV DIAN y documentos del firmante con casos positivos y negativos", () => {
    expect(validateNit("800197268-4")).toBeUndefined();
    expect(validateNit("800197268-0")).toBe("El dígito de verificación esperado es 4.");
    expect(validateDocumentNumber("CC", "1234567890")).toBeUndefined();
    expect(validateDocumentNumber("CC", "12345")).toContain("entre 6 y 10 dígitos");
    expect(validateDocumentNumber("NIT", "800197268-4")).toBeUndefined();
    expect(validateDocumentNumber("NIT", "800197268-1")).toContain("esperado es 4");
    expect(validateDocumentNumber("CE", "CE123ABC")).toBeUndefined();
    expect(validateDocumentNumber("PP", "AB123456")).toBeUndefined();
  });

  it("normaliza teléfono y correo y rechaza formatos incompletos", () => {
    expect(serializeColombianPhone("314 306 6212")).toBe("+573143066212");
    expect(validateColombianPhone("601 234 5678")).toBeUndefined();
    expect(validateColombianPhone("2143066212")).toContain("móvil");
    expect(serializeColombianPhone("31430662")).toBe("");
    expect(normalizeEmail(" Compras@Example.CO ")).toBe("compras@example.co");
    expect(validateEmail("compras@example.co")).toBeUndefined();
    expect(validateEmail("compras..empresa@example.co")).toContain("correo completo");
    expect(validateEmail("compras@example")).toContain("correo completo");
  });

  it("renderiza errores junto a NIT, documento, teléfono y correo con ARIA", () => {
    const controls = [
      createElement(ColombianNitInput, {
        id: "u5-nit",
        name: "taxId",
        label: "NIT",
        defaultValue: "800197268-0",
        required: true,
      }),
      createElement(ColombianDocumentInput, {
        id: "u5-document",
        name: "signerDocumentNumber",
        typeName: "signerDocumentType",
        label: "Documento",
        defaultValue: "12345",
        defaultType: "CC",
        required: true,
      }),
      createElement(ColombianPhoneInput, {
        id: "u5-phone",
        name: "phoneE164",
        label: "Teléfono",
        defaultValue: "2143066212",
        required: true,
      }),
      createElement(ValidatedEmailInput, {
        id: "u5-email",
        name: "email",
        label: "Correo",
        defaultValue: "compras@example",
        required: true,
      }),
    ];

    for (const [index, control] of controls.entries()) {
      const html = renderToStaticMarkup(control);
      const id = ["u5-nit", "u5-document", "u5-phone", "u5-email"][index]!;
      expect(html).toContain(`id="${id}-error" role="alert"`);
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain(`${id}-error`);
    }
  });

  it("valida longitudes de captura, firma, dirección y código postal", () => {
    expect(b2bLeadTextError("legalName", "  ")).toBe("Ingresa la razón social.");
    expect(b2bLeadTextError("legalName", "A")).toContain("entre 2 y 200");
    expect(b2bLeadTextError("commercialName", "")).toBeUndefined();
    expect(b2bLeadTextError("requirements", "corta")).toContain("entre 10 y 5000");
    expect(b2bLeadTextError("requirements", "Necesito veinte equipos")).toBeUndefined();
    expect(proposalAcceptanceTextError("recipientName", "")).toContain("quien recibe");
    expect(proposalAcceptanceTextError("signerName", "A")).toContain("entre 2 y 200");
    expect(proposalAcceptanceTextError("addressLine1", "Calle 1")).toBeUndefined();
    expect(proposalAcceptanceTextError("addressLine2", "")).toBeUndefined();
    expect(proposalAcceptanceTextError("postalCode", "110111")).toBeUndefined();
    expect(proposalAcceptanceTextError("postalCode", "123")).toContain("6 dígitos");
  });
});

describe("U5 B2B — DANE y serialización cerrada", () => {
  it("busca DANE sin acentos, restringe por departamento y rechaza texto no seleccionado", () => {
    expect(searchDaneOptions(u5B2bDaneOptions, "bogota").options[0]?.code).toBe("11001");
    expect(searchDaneOptions(u5B2bDaneOptions, "armenia", "63").options[0]?.code).toBe("63001");
    expect(serializeDaneValue(u5B2bDaneOptions[0] ?? null)).toBe("11001");
    expect(serializeDaneValue(null)).toBe("");
  });

  it("renderiza el error DANE junto al combobox y no serializa una opción desconocida", () => {
    const html = renderToStaticMarkup(
      createElement(DaneCombobox, {
        id: "u5-dane",
        name: "municipalityCode",
        label: "Municipio",
        options: u5B2bDaneOptions,
        defaultValue: "Municipio inventado",
        required: true,
      }),
    );

    expect(html).toContain("No encontramos en el catálogo DANE: Municipio inventado");
    expect(html).toContain('id="u5-dane-error" role="alert"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-describedby="u5-dane-error"');
    expect(html).toContain('name="municipalityCode" value=""');
  });

  it.each([
    ["CC", "13"],
    ["NIT", "31"],
    ["CE", "22"],
    ["TI", "12"],
    ["PP", "41"],
  ] as const)("convierte el tipo del kit %s al código DIAN %s", (kitType, dianType) => {
    const formData = new FormData();
    formData.set("signerDocumentType", kitType);
    formData.set("signerDocumentNumber", kitType === "NIT" ? "800197268-4" : "1234567890");
    formData.set("proposalId", u5B2bProposalProps.proposalId);

    const serialized = serializeProposalAcceptanceFormData(formData);
    expect(serialized.get("signerDocumentType")).toBe(dianType);
    expect(serialized.get("signerDocumentNumber")).toBe(
      kitType === "NIT" ? "800197268-4" : "1234567890",
    );
    expect(serialized.get("proposalId")).toBe(u5B2bProposalProps.proposalId);
    expect(Array.from(serialized.keys())).toEqual([
      "signerDocumentType",
      "signerDocumentNumber",
      "proposalId",
    ]);
  });

  it("rechaza fail-closed un tipo de firmante ausente o desconocido", () => {
    const missing = new FormData();
    expect(() => serializeProposalAcceptanceFormData(missing)).toThrow(TypeError);
    const unknown = new FormData();
    unknown.set("signerDocumentType", "91");
    expect(() => serializeProposalAcceptanceFormData(unknown)).toThrow(TypeError);
    const types: readonly ColombianDocumentType[] = ["CC", "NIT", "CE", "TI", "PP"];
    expect(types).toHaveLength(5);
  });
});

describe("U5 B2B — render de captura y aceptación", () => {
  it("conserva Turnstile, consentimiento, honeypot y campos exactos de captura", () => {
    const html = renderToStaticMarkup(
      createElement(B2bLeadForm, { siteKey: "site-key", nonce: "nonce-seguro" }),
    );
    const names = u5B2bNames(html);
    const allowedNames = new Set([
      "website",
      "legalName",
      "commercialName",
      "taxId",
      "givenName",
      "familyName",
      "email",
      "phoneE164",
      "requirements",
      "dataProcessingAccepted",
      "turnstileToken",
    ]);

    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(allowedNames.has(name), name).toBe(true);
    expect(html).toContain('name="turnstileToken"');
    expect(html).toContain("Verificación de seguridad");
    expect(html).toContain('name="dataProcessingAccepted"');
    expect(html).toContain("política de tratamiento de datos");
    expect(html).toContain('name="website"');
    expect(html).toContain('name="taxId" value=""');
    expect(html).toContain("NIT con dígito de verificación");
    expect(html).toContain("+57");
    expect(html).toContain('name="phoneE164" value=""');
    expect(html).toContain("0/5000");
    expect(html).toContain('aria-describedby="b2b-requirements-help b2b-requirements-count"');
    expect(html).not.toContain("Teléfono E.164");
    expect(html).not.toMatch(/centavos|\bbps\b/i);
  });

  it("usa documento inteligente y DANE sin perder identificadores ni aceptaciones transaccionales", () => {
    const html = renderToStaticMarkup(createElement(ProposalAcceptanceForm, u5B2bProposalProps));
    const names = u5B2bNames(html);
    const allowedNames = new Set([
      "proposalId",
      "token",
      "reviewFingerprint",
      "submissionId",
      "recipientName",
      "signerName",
      "signerDocumentType",
      "signerDocumentNumber",
      "buyerDocumentType",
      "buyerTaxRegime",
      "departmentCode",
      "municipalityCode",
      "addressLine1",
      "addressLine2",
      "neighborhood",
      "postalCode",
      "deliveryNotes",
      "termsAccepted",
      "dataProcessingAccepted",
      "signatureAccepted",
    ]);

    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(allowedNames.has(name), name).toBe(true);
    expect(html).toContain(`name="proposalId" value="${u5B2bProposalProps.proposalId}"`);
    expect(html).toContain(`name="token" value="${u5B2bProposalProps.token}"`);
    expect(html).toContain(
      `name="reviewFingerprint" value="${u5B2bProposalProps.reviewFingerprint}"`,
    );
    expect(html).toContain(`name="submissionId" value="${u5B2bProposalProps.submissionId}"`);
    expect(html).toContain('id="proposal-document-number-type"');
    expect(html).toContain('name="signerDocumentType"');
    expect(html).toContain("Documento del firmante");
    expect(html).toContain("dígito de verificación DIAN");
    expect(html).toContain('role="combobox"');
    expect(html).toContain('name="municipalityCode" value=""');
    expect(html).toContain("Busca sin acentos por municipio");
    expect(html).toContain('name="termsAccepted"');
    expect(html).toContain('name="dataProcessingAccepted"');
    expect(html).toContain('name="signatureAccepted"');
    expect(html).toContain("0/500");
    expect(html).toContain("Selecciona departamento y municipio");
    expect(html).not.toMatch(/centavos|\bbps\b/i);
  });
});

describe("U5 B2B — defensa del código postal de aceptación", () => {
  function textInput(
    value: string,
    selectionStart = value.length,
    selectionEnd = selectionStart,
  ): HTMLInputElement {
    return { value, selectionStart, selectionEnd } as HTMLInputElement;
  }

  it("usa texto con teclado numérico y sanea cambios sin alterar el contrato del formulario", () => {
    const html = renderToStaticMarkup(createElement(ProposalAcceptanceForm, u5B2bProposalProps));
    const postalCode = html.match(/<input[^>]*id="proposal-postal"[^>]*>/)?.[0];

    expect(postalCode).toContain('type="text"');
    expect(postalCode).toContain('inputMode="numeric"');
    expect(postalCode).toContain('pattern="[0-9]{6}"');
    expect(postalCode).toContain('maxLength="6"');
    expect(sanitizeProposalPostalCodeInput(" 110.231 ")).toBe("110231");
    expect(sanitizeProposalPostalCodeInput("11A-02B31")).toBe("110231");
    expect(sanitizeProposalPostalCodeInput("123456789")).toBe("123456");
  });

  it("acepta seis dígitos al pegar o arrastrar y respeta el reemplazo de una selección", () => {
    expect(proposalPostalCodeWithInsertedText(textInput(""), " 110231 ")).toBe("110231");
    expect(proposalPostalCodeWithInsertedText(textInput("999999", 0, 6), "110231")).toBe("110231");
    expect(proposalPostalCodeWithInsertedText(textInput("110"), "231")).toBe("110231");
  });

  it.each(["1102A1", "1102.31", "-110231", "１１０２３１", ""])(
    "rechaza inserciones postales no ASCII o incompletas: %s",
    (inserted) => {
      expect(proposalPostalCodeWithInsertedText(textInput(""), inserted)).toBeNull();
    },
  );

  it("rechaza texto que superaría los seis dígitos en lugar de alterar otro valor", () => {
    expect(proposalPostalCodeWithInsertedText(textInput(""), "1102310")).toBeNull();
    expect(proposalPostalCodeWithInsertedText(textInput("110231"), "0")).toBeNull();
  });
});
