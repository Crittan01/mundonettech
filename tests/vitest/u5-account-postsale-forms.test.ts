import {
  createElement,
  type ChangeEvent,
  type ClipboardEvent,
  type ComponentProps,
  type DragEvent,
  type InputEvent,
  type KeyboardEvent,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const accountInputHarness = vi.hoisted(() => ({
  inputs: [] as ComponentProps<"input">[],
}));

vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock("@/components/ui/input", async () => {
  const [{ createElement: createReactElement }, actual] = await Promise.all([
    import("react"),
    vi.importActual<typeof import("@/components/ui/input")>("@/components/ui/input"),
  ]);
  return {
    Input: (props: ComponentProps<"input">) => {
      accountInputHarness.inputs.push(props);
      return createReactElement(actual.Input, props);
    },
  };
});

vi.mock("@/components/auth/form-message", () => ({
  FieldErrors: () => null,
  FormMessage: () => null,
}));
vi.mock("@/components/catalog/wishlist-button", () => ({ resetWishlistStore: vi.fn() }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/actions/account", () => ({
  anonymizeAccountAction: vi.fn(),
  deleteAddressAction: vi.fn(),
  saveAddressAction: vi.fn(),
  updateProfileAction: vi.fn(),
}));
vi.mock("@/lib/actions/growth", () => ({
  attributeReferralAction: vi.fn(),
  createReferralCodeAction: vi.fn(),
}));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/postsale", () => ({
  createReviewAction: vi.fn(),
  createSupportTicketAction: vi.fn(),
  replySupportTicketAction: vi.fn(),
  requestGuestCodeAction: vi.fn(),
  requestReturnAction: vi.fn(),
  requestWarrantyAction: vi.fn(),
  verifyGuestCodeAction: vi.fn(),
}));

import {
  ACCOUNT_CONFIRMATION,
  accountCharacterCountLabel,
  accountConfirmationError,
  accountDocumentPairError,
  accountPostalCodeError,
  accountTextError,
  AddressForm,
  AnonymizeAccountForm,
  type DaneDepartmentOption,
  ProfileForm,
} from "../../apps/web/components/account/account-forms";
import {
  AttributeReferralForm,
  normalizeReferralCodeInput,
  validateReferralCodeInput,
} from "../../apps/web/components/account/growth-forms";
import {
  buildReturnSelection,
  normalizeReturnQuantity,
  POST_SALE_TEXT_LIMITS,
  postSaleCharacterCountLabel,
  postSaleTextError,
  PostSaleValidatedTextArea,
  GuestOrderAccessForms,
  type ReturnDeliveryOption,
  type ReturnSelectionItem,
  returnSelectionError,
  ReturnRequestForm,
  ReviewForm,
  SupportReplyForm,
  SupportTicketForm,
  WarrantyClaimForm,
} from "../../apps/web/components/orders/postsale-forms";
import { searchDaneOptions, serializeDaneValue } from "../../apps/web/components/forms/dane-utils";
import {
  calculateNitVerificationDigit,
  completeNitWithVerificationDigit,
  formatColombianPhoneInput,
  normalizeDocumentNumber,
  normalizeTitleCase,
  serializeColombianPhone,
  validateColombianPhone,
  validateDocumentNumber,
  validateNit,
} from "../../apps/web/components/forms/identity-utils";

const orderId = "11111111-1111-4111-8111-111111111111";
const orderItemId = "22222222-2222-4222-8222-222222222222";
const shipmentItemId = "33333333-3333-4333-8333-333333333333";
const secondShipmentItemId = "44444444-4444-4444-8444-444444444444";
const variantId = "55555555-5555-4555-8555-555555555555";
const serialId = "66666666-6666-4666-8666-666666666666";
const secondSerialId = "77777777-7777-4777-8777-777777777777";
const ticketId = "88888888-8888-4888-8888-888888888888";
const channel = { channel: "account", orderId } as const;

const departments: readonly DaneDepartmentOption[] = [
  {
    code: "11",
    name: "Bogotá, D.C.",
    municipalities: [{ code: "11001", name: "Bogotá, D.C." }],
  },
  {
    code: "05",
    name: "Antioquia",
    municipalities: [
      { code: "05001", name: "Medellín" },
      { code: "05059", name: "Armenia" },
    ],
  },
];

const daneOptions = departments.flatMap((department) =>
  department.municipalities.map((municipality) => ({
    ...municipality,
    departmentCode: department.code,
    departmentName: department.name,
  })),
);

const deliveries: readonly ReturnDeliveryOption[] = [
  {
    shipmentItemId,
    orderItemId,
    title: "Portátil MNT 14",
    sku: "MNT-14",
    maximum: 2,
    trackSerial: true,
    replacements: [{ id: variantId, sku: "MNT-14-GRAY" }],
    serials: [
      { id: serialId, label: "SN-001" },
      { id: secondSerialId, label: "SN-002" },
    ],
  },
  {
    shipmentItemId: secondShipmentItemId,
    orderItemId,
    title: "Cable USB-C",
    sku: "USB-C-1",
    maximum: 3,
    trackSerial: false,
    replacements: [],
    serials: [],
  },
];

describe("U5 — normalización y validación de identidad colombiana", () => {
  it("normaliza nombres propios y documentos sin alterar siglas ni conectores", () => {
    expect(normalizeTitleCase("  ana MARÍA de la cruz ")).toBe("Ana María de la Cruz");
    expect(normalizeTitleCase("comercializadora s.a.s y usb-c")).toBe(
      "Comercializadora S.A.S. y USB-C",
    );
    expect(normalizeDocumentNumber("CC", " 12.345.678 ")).toBe("12345678");
    expect(normalizeDocumentNumber("CE", " ce-123 ab ")).toBe("CE123AB");
    expect(normalizeDocumentNumber("CC", "123")).toBe("123");
    expect(validateDocumentNumber("CC", "123", true)).toContain("6 y 10");
    expect(validateDocumentNumber("CE", "CE123AB", true)).toBeUndefined();
  });

  it("calcula y completa el DV DIAN, y rechaza un DV incorrecto", () => {
    expect(calculateNitVerificationDigit("800197268")).toBe("4");
    expect(completeNitWithVerificationDigit("800197268")).toBe("800197268-4");
    expect(validateNit("800197268-4")).toBeUndefined();
    expect(validateDocumentNumber("NIT", "800197268-4")).toBeUndefined();
    expect(validateNit("800197268-0")).toContain("esperado es 4");
    expect(calculateNitVerificationDigit("12345")).toBeNull();
  });

  it("formatea y serializa teléfonos móviles y fijos, y bloquea incompletos o ajenos", () => {
    expect(formatColombianPhoneInput("+57 314 306 6212")).toBe("314 306 6212");
    expect(serializeColombianPhone("314 306 6212")).toBe("+573143066212");
    expect(serializeColombianPhone("601 234 5678")).toBe("+576012345678");
    expect(validateColombianPhone("314 306 6212")).toBeUndefined();
    expect(validateColombianPhone("601 234 5678")).toBeUndefined();
    expect(validateColombianPhone("314 306")).toContain("10 dígitos");
    expect(validateColombianPhone("214 306 6212")).toContain("inicie en 3");
    expect(serializeColombianPhone("abc")).toBe("");
  });

  it("busca DANE sin acentos, limita por departamento y serializa el código oficial", () => {
    const bogota = daneOptions[0];
    expect(bogota).toBeDefined();
    expect(searchDaneOptions(daneOptions, "bogota", "11").options).toEqual([bogota]);
    expect(searchDaneOptions(daneOptions, "medellin", "05").options[0]?.code).toBe("05001");
    expect(searchDaneOptions(daneOptions, "medellin", "11").options).toEqual([]);
    expect(searchDaneOptions(daneOptions, "05059").options[0]?.name).toBe("Armenia");
    expect(serializeDaneValue(bogota ?? null)).toBe("11001");
    expect(serializeDaneValue(null)).toBe("");
  });
});

describe("U5 — validadores y contadores de Mi Cuenta", () => {
  it("valida mínimos y máximos sobre contenido recortado y admite opcionales vacíos", () => {
    expect(accountTextError("", 2, 80, "El nombre")).toContain("Completa");
    expect(accountTextError("   ", 2, 80, "El nombre")).toContain("Completa");
    expect(accountTextError(" x ", 2, 80, "El nombre")).toContain("al menos 2");
    expect(accountTextError(" xy ", 2, 80, "El nombre")).toBeUndefined();
    expect(accountTextError("x".repeat(81), 2, 80, "El nombre")).toContain("superar 80");
    expect(accountTextError("", 0, 200, "El complemento", true)).toBeUndefined();
  });

  it("restringe código postal y confirmación destructiva a sus valores exactos", () => {
    expect(accountPostalCodeError("")).toBeUndefined();
    expect(accountPostalCodeError("110231")).toBeUndefined();
    for (const invalid of ["11023", "1102310", "11023A", " 110231"]) {
      expect(accountPostalCodeError(invalid)).toContain("exactamente 6");
    }
    expect(ACCOUNT_CONFIRMATION).toHaveLength(18);
    expect(accountConfirmationError(ACCOUNT_CONFIRMATION)).toBeUndefined();
    expect(accountConfirmationError("eliminar mi cuenta")).toContain("mayúsculas");
    expect(accountConfirmationError(`${ACCOUNT_CONFIRMATION} `)).toContain("exactamente");
  });

  it("exige número al elegir tipo y valida el formato canónico CE/PP antes de enviar", () => {
    expect(accountDocumentPairError("", "", false)).toBeUndefined();
    expect(accountDocumentPairError("", "123456", false)).toContain("tipo de documento");
    expect(accountDocumentPairError("CC", "", true)).toContain("número de documento");
    expect(accountDocumentPairError("CE", "AB", false)).toContain("3 a 30");
    expect(accountDocumentPairError("CE", "AB-123", false)).toContain("sin espacios ni símbolos");
    expect(accountDocumentPairError("CE", "AB123", false)).toBeUndefined();
    expect(accountDocumentPairError("PP", "ab123", false)).toContain("3 a 30");
    expect(accountDocumentPairError("PP", "AB123", false)).toBeUndefined();
  });

  it("cuenta caracteres visibles y los límites de posventa coinciden con backend", () => {
    expect(accountCharacterCountLabel("á".repeat(18), 18)).toBe("18 de 18 caracteres");
    expect(postSaleCharacterCountLabel("12345", 5000)).toBe("5 de 5000 caracteres");
    expect(POST_SALE_TEXT_LIMITS).toEqual({
      returnReason: { minimum: 10, maximum: 2000 },
      warrantyIssue: { minimum: 10, maximum: 2000 },
      reviewName: { minimum: 2, maximum: 80 },
      reviewTitle: { minimum: 3, maximum: 120 },
      reviewBody: { minimum: 20, maximum: 2000 },
      supportSubject: { minimum: 5, maximum: 200 },
      supportMessage: { minimum: 2, maximum: 5000 },
      supportReply: { minimum: 2, maximum: 5000 },
    });
  });
});

describe("U5 — render y serialización de Mi Cuenta", () => {
  it("serializa perfil con TitleCaseInput, teléfono E.164, documento NIT y versión optimista", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileForm, {
        initial: {
          updatedAt: "2026-12-01T12:00:00.000Z",
          givenName: "Ana María",
          familyName: "De la Cruz",
          phoneE164: "+573143066212",
          documentType: "NIT",
          documentNumber: "800197268-4",
          marketingEmail: true,
          advertising: false,
        },
      }),
    );

    expect(html).toContain('name="expectedUpdatedAt" value="2026-12-01T12:00:00.000Z"');
    expect(html).toContain('id="givenName"');
    expect(html).toContain('name="givenName" value="Ana María"');
    expect(html).toContain('id="familyName"');
    expect(html).toContain('name="familyName" value="De la Cruz"');
    expect(html).toContain('value="314 306 6212"');
    expect(html).toContain('name="phoneE164" value="+573143066212"');
    expect(html).toContain('name="documentType"');
    expect(html).toContain('<option value="NIT" selected="">');
    expect(html).toContain('name="documentNumber" value="800197268-4"');
    expect(html).toContain('name="marketingEmail" checked=""');
    expect(html).toContain('name="advertising"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toMatch(/centavos|\bbps\b/i);
  });

  it("muestra teléfono inválido junto al campo y no serializa un E.164 falso", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileForm, {
        initial: {
          updatedAt: "2026-12-01T12:00:00.000Z",
          givenName: "",
          familyName: "",
          phoneE164: "+57314306",
          documentType: null,
          documentNumber: "",
          marketingEmail: false,
          advertising: false,
        },
      }),
    );

    expect(html).toContain('id="phoneE164-error" role="alert"');
    expect(html).toContain('id="phoneE164"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="phoneE164-hint phoneE164-error"');
    expect(html).toContain('name="phoneE164" value=""');
    expect(html).toContain('name="documentNumber" value=""');
    expect(html).toContain('<option value="" selected="">Sin documento</option>');
    expect(html).toContain("10 dígitos");
  });

  it("serializa dirección con DANE buscable, E.164 y todos los nombres cerrados existentes", () => {
    const html = renderToStaticMarkup(
      createElement(AddressForm, {
        departments,
        initial: {
          id: orderId,
          updatedAt: "2026-12-01T12:00:00.000Z",
          label: "Casa",
          recipientName: "Ana María",
          phoneE164: "+573143066212",
          departmentCode: "11",
          municipalityCode: "11001",
          addressLine1: "Calle 100 # 10-20",
          addressLine2: "Apto 301",
          neighborhood: "Chicó",
          postalCode: "110231",
          deliveryNotes: "Portería",
          isDefault: true,
        },
      }),
    );

    for (const serialized of [
      'name="addressId"',
      'name="expectedUpdatedAt"',
      'name="label"',
      'name="recipientName"',
      'name="phoneE164" value="+573143066212"',
      'name="departmentCode"',
      'name="municipalityCode" value="11001"',
      'name="addressLine1"',
      'name="addressLine2"',
      'name="neighborhood"',
      'name="postalCode"',
      'name="deliveryNotes"',
      'name="isDefault" checked=""',
      'role="combobox"',
      'aria-autocomplete="list"',
      'id="notes-11111111-1111-4111-8111-111111111111-count"',
      "8 de 500 caracteres",
    ]) {
      expect(html).toContain(serialized);
    }
    expect(html).not.toContain('name="items"');
    expect(html).not.toMatch(/centavos|\bbps\b/i);
  });

  it("conserva los valores inválidos y vincula sus errores inline en direcciones", () => {
    const html = renderToStaticMarkup(
      createElement(AddressForm, {
        departments,
        initial: {
          label: "x",
          recipientName: " ",
          addressLine1: " x ",
          postalCode: "123",
          deliveryNotes: "Portería",
        },
      }),
    );

    expect(html).toContain('id="label-new-error" role="alert"');
    expect(html).toContain('id="line1-new-error" role="alert"');
    expect(html).toContain('id="postal-new-error" role="alert"');
    expect(html).toContain('id="label-new"');
    expect(html).toContain('value="x"');
    expect(html).toContain('value="123"');
    expect(html).toContain("8 de 500 caracteres");
    expect(html).toContain('aria-invalid="true"');
  });

  it("protege anonimización con contador y sin error prematuro", () => {
    const html = renderToStaticMarkup(createElement(AnonymizeAccountForm));
    expect(html).toContain('name="confirmation"');
    expect(html).toContain('maxLength="18"');
    expect(html).toContain("0 de 18 caracteres");
    expect(html).toContain("anonymize-confirmation-count");
    expect(html).toContain("Anonimizar mi cuenta definitivamente");
    expect(html).not.toContain('role="alert"');
  });
});

describe("U5 — selección y serialización de devoluciones", () => {
  it("normaliza cantidades inválidas, negativas, decimales y superiores al disponible", () => {
    expect(normalizeReturnQuantity(Number.NaN, 3)).toBe(0);
    expect(normalizeReturnQuantity(Number.POSITIVE_INFINITY, 3)).toBe(0);
    expect(normalizeReturnQuantity(1.5, 3)).toBe(0);
    expect(normalizeReturnQuantity(-2, 3)).toBe(0);
    expect(normalizeReturnQuantity(2, 3)).toBe(2);
    expect(normalizeReturnQuantity(9, 3)).toBe(3);
  });

  it("omite cantidades cero y agrega reemplazo predeterminado solo para cambios", () => {
    const refund = buildReturnSelection(
      deliveries,
      "REFUND",
      { [shipmentItemId]: 2, [secondShipmentItemId]: 0 },
      {},
      { [shipmentItemId]: [serialId, secondSerialId] },
    );
    expect(refund).toEqual([
      {
        shipmentItemId,
        quantity: 2,
        serializedUnitIds: [serialId, secondSerialId],
      },
    ]);
    expect(refund[0]).not.toHaveProperty("replacementVariantId");
    expect(returnSelectionError(deliveries, "REFUND", refund)).toBeUndefined();

    const exchange = buildReturnSelection(
      deliveries,
      "EXCHANGE",
      { [shipmentItemId]: 1, [secondShipmentItemId]: 2 },
      {},
      { [shipmentItemId]: [serialId] },
    );
    expect(exchange).toEqual([
      {
        shipmentItemId,
        quantity: 1,
        replacementVariantId: variantId,
        serializedUnitIds: [serialId],
      },
    ]);
    expect(JSON.parse(JSON.stringify(exchange))).toEqual(exchange);
    expect(returnSelectionError(deliveries, "EXCHANGE", exchange)).toBeUndefined();
  });

  it("rechaza vacíos, entregas desconocidas, cantidades fuera de rango, seriales y reemplazos faltantes", () => {
    expect(returnSelectionError(deliveries, "REFUND", [])).toContain("cantidad mayor a cero");
    expect(
      returnSelectionError(deliveries, "REFUND", [
        { shipmentItemId: "desconocido", quantity: 1, serializedUnitIds: [] },
      ]),
    ).toContain("ya no está disponible");
    expect(
      returnSelectionError(deliveries, "REFUND", [
        { shipmentItemId, quantity: 3, serializedUnitIds: [] },
      ]),
    ).toContain("entre 1 y 2");
    expect(
      returnSelectionError(deliveries, "REFUND", [
        { shipmentItemId, quantity: 2, serializedUnitIds: [serialId] },
      ]),
    ).toContain("exactamente 2 seriales");
    expect(
      returnSelectionError(deliveries, "EXCHANGE", [
        { shipmentItemId: secondShipmentItemId, quantity: 1, serializedUnitIds: [] },
      ]),
    ).toContain("variante de reemplazo");

    const validWithoutSerial: ReturnSelectionItem = {
      shipmentItemId: secondShipmentItemId,
      quantity: 1,
      serializedUnitIds: [],
    };
    expect(returnSelectionError(deliveries, "REFUND", [validWithoutSerial])).toBeUndefined();
  });

  it("mantiene FormData de devolución con items JSON, idempotencia y canal sin campos nuevos", () => {
    const html = renderToStaticMarkup(
      createElement(ReturnRequestForm, { channel, deliveries, idempotencyKey: "return-key-1" }),
    );
    expect(html).toContain('name="channel" value="account"');
    expect(html).toContain(`name="orderId" value="${orderId}"`);
    expect(html).toContain('name="idempotencyKey" value="return-key-1"');
    expect(html).toContain('name="items" value="[]"');
    expect(html).toContain('name="kind"');
    expect(html).toContain('name="reason"');
    expect(html).toContain("0 de 2000 caracteres");
    expect(html).toContain("Selecciona una cantidad mayor a cero");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/centavos|\bbps\b/i);
  });
});

describe("U5 — errores inline, límites y estado de posventa", () => {
  it("valida por longitud recortada y cuenta el texto completo", () => {
    expect(postSaleTextError("", 10, 2000, "El motivo")).toContain("al menos 10");
    expect(postSaleTextError("          ", 10, 2000, "El motivo")).toContain("al menos 10");
    expect(postSaleTextError("  1234567890  ", 10, 2000, "El motivo")).toBeUndefined();
    expect(postSaleTextError("x".repeat(2001), 10, 2000, "El motivo")).toContain("superar 2000");
    expect(postSaleCharacterCountLabel("  1234567890  ", 2000)).toBe("14 de 2000 caracteres");
  });

  it("renderiza error pegado al textarea, ayuda y contador sin perder el contenido", () => {
    const value = "  corta  ";
    const error = postSaleTextError(value, 10, 2000, "La descripción");
    const html = renderToStaticMarkup(
      createElement(PostSaleValidatedTextArea, {
        id: "issue",
        name: "issueDescription",
        label: "Falla",
        value,
        minimum: 10,
        maximum: 2000,
        hint: "Describe la falla.",
        touched: true,
        disabled: false,
        error,
        onChange: vi.fn(),
        onBlur: vi.fn(),
      }),
    );

    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="issue-hint issue-error issue-count"');
    expect(html).toContain('id="issue-error" role="alert"');
    expect(html).toContain("al menos 10");
    expect(html).toContain("9 de 2000 caracteres");
    expect(html).toContain(">  corta  </textarea>");
  });

  it("prioriza error del servidor y conserva texto y contador después del rechazo", () => {
    const value = "La unidad enciende, pero no reconoce el cargador.";
    const html = renderToStaticMarkup(
      createElement(PostSaleValidatedTextArea, {
        id: "issue-server",
        name: "issueDescription",
        label: "Falla",
        value,
        minimum: 10,
        maximum: 2000,
        hint: "Describe la falla.",
        touched: true,
        disabled: false,
        error: undefined,
        serverError: "El estado cambió. Recarga y revisa antes de continuar.",
        onChange: vi.fn(),
        onBlur: vi.fn(),
      }),
    );

    expect(html).toContain("El estado cambió. Recarga y revisa antes de continuar.");
    expect(html).toContain(`>${value}</textarea>`);
    expect(html).toContain(`${value.length} de 2000 caracteres`);
    expect(html).toContain('id="issue-server-error" role="alert"');
  });

  it("no muestra errores prematuros en campos vacíos sin tocar", () => {
    const html = renderToStaticMarkup(
      createElement(PostSaleValidatedTextArea, {
        id: "untouched",
        name: "message",
        label: "Solicitud",
        value: "",
        minimum: 2,
        maximum: 5000,
        hint: "Describe tu solicitud.",
        touched: false,
        disabled: false,
        error: "La solicitud debe tener al menos 2 caracteres.",
        onChange: vi.fn(),
        onBlur: vi.fn(),
      }),
    );
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("0 de 5000 caracteres");
  });

  it("mantiene serialización y contadores en garantía, reseña, PQR y respuesta optimista", () => {
    const warrantyHtml = renderToStaticMarkup(
      createElement(WarrantyClaimForm, {
        channel,
        units: [{ id: serialId, label: "SN-001 · IMEI 123" }],
        idempotencyKey: "warranty-key-1",
      }),
    );
    expect(warrantyHtml).toContain(`name="serializedUnitId"`);
    expect(warrantyHtml).toContain('name="remedy"');
    expect(warrantyHtml).toContain('name="issueDescription"');
    expect(warrantyHtml).toContain('name="idempotencyKey" value="warranty-key-1"');
    expect(warrantyHtml).toContain("0 de 2000 caracteres");

    const reviewHtml = renderToStaticMarkup(
      createElement(ReviewForm, { channel, orderItemId, idempotencyKey: "review-key-1" }),
    );
    expect(reviewHtml).toContain(`name="orderItemId" value="${orderItemId}"`);
    expect(reviewHtml).toContain('name="rating"');
    expect(reviewHtml).toContain('name="authorDisplayName"');
    expect(reviewHtml).toContain('name="title"');
    expect(reviewHtml).toContain('name="body"');
    expect(reviewHtml).toContain("0 de 80 caracteres");
    expect(reviewHtml).toContain("0 de 120 caracteres");
    expect(reviewHtml).toContain("0 de 2000 caracteres");

    const supportHtml = renderToStaticMarkup(
      createElement(SupportTicketForm, { channel, idempotencyKey: "support-key-1" }),
    );
    expect(supportHtml).toContain('name="kind"');
    expect(supportHtml).toContain('name="subject"');
    expect(supportHtml).toContain('name="message"');
    expect(supportHtml).toContain("0 de 200 caracteres");
    expect(supportHtml).toContain("0 de 5000 caracteres");
    expect(supportHtml).toContain("Recibirás un número de radicado como constancia.");

    const replyHtml = renderToStaticMarkup(
      createElement(SupportReplyForm, {
        channel,
        ticketId,
        expectedVersion: 7,
        idempotencyKey: "reply-key-7",
      }),
    );
    expect(replyHtml).toContain(`name="ticketId" value="${ticketId}"`);
    expect(replyHtml).toContain('name="expectedVersion" value="7"');
    expect(replyHtml).toContain('name="idempotencyKey" value="reply-key-7"');
    expect(replyHtml).toContain('name="body"');
    expect(replyHtml).toContain("0 de 5000 caracteres");

    for (const html of [warrantyHtml, reviewHtml, supportHtml, replyHtml]) {
      expect(html).not.toContain('role="alert"');
      expect(html).not.toMatch(/centavos|\bbps\b/i);
    }
  });

  it("conserva token y desafío de invitado y renderiza OTP de seis casillas sin exponer código", () => {
    const token = "a".repeat(43);
    const html = renderToStaticMarkup(
      createElement(GuestOrderAccessForms, { token, idempotencyKey: "guest-key-1" }),
    );
    expect(html).toContain(`name="token" value="${token}"`);
    expect(html).toContain('name="idempotencyKey" value="guest-key-1"');
    expect(html).toContain('name="challengeId" value=""');
    expect(html).toContain('type="hidden" disabled="" readOnly="" name="code" value=""');
    expect(html).toContain('aria-label="Dígito 1 de 6"');
    expect(html).toContain('aria-label="Dígito 6 de 6"');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain("Solicita primero el código en el paso 1");
  });

  it("ofrece opción Sin documento en ProfileForm, usa StrictIntegerInput en ReturnRequestForm y valida referidos", () => {
    const profileHtml = renderToStaticMarkup(
      createElement(ProfileForm, {
        initial: {
          updatedAt: "2026-12-01T00:00:00.000Z",
          givenName: "Laura",
          familyName: "Gómez",
          phoneE164: "",
          documentType: null,
          documentNumber: "",
          marketingEmail: false,
          advertising: false,
        },
      }),
    );
    expect(profileHtml).toContain("Sin documento");

    const returnHtml = renderToStaticMarkup(
      createElement(ReturnRequestForm, {
        channel,
        deliveries: [
          {
            shipmentItemId: "ship-item-1",
            orderItemId,
            title: "Teclado Mecánico",
            sku: "TEC-01",
            maximum: 2,
            trackSerial: false,
            serials: [],
            replacements: [],
          },
        ],
        idempotencyKey: "ret-1",
      }),
    );
    expect(returnHtml).not.toContain('type="number"');
    expect(returnHtml).toContain('inputMode="numeric"');

    expect(normalizeReferralCodeInput(" abcd-2345 01io efgh ")).toBe("ABCD2345EFGH");
    expect(validateReferralCodeInput("ABCD2345EFGH")).toBeUndefined();
    expect(validateReferralCodeInput("SHORT")).toContain("12 caracteres");
    const referralHtml = renderToStaticMarkup(
      createElement(AttributeReferralForm, { initialCode: "" }),
    );
    expect(referralHtml).toContain("0 de 12 caracteres");
    expect(referralHtml).toContain("referral-code-count");
    expect(referralHtml).toContain("noValidate");
  });
});

describe("U5 — defensas de eventos en direcciones de Mi Cuenta", () => {
  function fakeInput(value = ""): HTMLInputElement {
    return {
      value,
      selectionStart: value.length,
      selectionEnd: value.length,
    } as unknown as HTMLInputElement;
  }

  function keyEvent(key: string): KeyboardEvent<HTMLInputElement> {
    return {
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent<HTMLInputElement>;
  }

  function beforeInputEvent(data: string | null): InputEvent<HTMLInputElement> {
    return {
      nativeEvent: { data },
      preventDefault: vi.fn(),
    } as unknown as InputEvent<HTMLInputElement>;
  }

  function pasteEvent(input: HTMLInputElement, text: string): ClipboardEvent<HTMLInputElement> {
    return {
      currentTarget: input,
      clipboardData: { getData: () => text },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent<HTMLInputElement>;
  }

  function dropEvent(input: HTMLInputElement, text: string): DragEvent<HTMLInputElement> {
    return {
      currentTarget: input,
      dataTransfer: { getData: () => text },
      preventDefault: vi.fn(),
    } as unknown as DragEvent<HTMLInputElement>;
  }

  function renderAddressInputs() {
    accountInputHarness.inputs.length = 0;
    const html = renderToStaticMarkup(createElement(AddressForm, { departments }));
    const postal = accountInputHarness.inputs.find((input) => input.id === "postal-new");
    const label = accountInputHarness.inputs.find((input) => input.id === "label-new");
    if (!postal || !label) throw new Error("Expected postal and label inputs.");
    return { html, postal, label };
  }

  it("sanea y limita el código postal en change, paste y drop, y rechaza teclas inválidas", () => {
    const { html, postal } = renderAddressInputs();
    expect(postal.type).toBe("text");
    expect(postal.inputMode).toBe("numeric");
    expect(postal.name).toBe("postalCode");
    expect(postal.maxLength).toBe(6);
    expect(postal["aria-describedby"]).toBe("postal-new-hint");
    expect(html).toContain('name="postalCode"');

    const changedInput = fakeInput("11a02-3199");
    postal.onChange?.({
      target: changedInput,
      currentTarget: changedInput,
    } as unknown as ChangeEvent<HTMLInputElement>);
    expect(changedInput.value).toBe("110231");
    const invalidChange = fakeInput("abc");
    postal.onChange?.({
      target: invalidChange,
      currentTarget: invalidChange,
    } as unknown as ChangeEvent<HTMLInputElement>);
    expect(invalidChange.value).toBe("");

    const validKey = keyEvent("1");
    postal.onKeyDown?.(validKey);
    expect(validKey.preventDefault).not.toHaveBeenCalled();
    for (const key of ["a", "１"]) {
      const event = keyEvent(key);
      postal.onKeyDown?.(event);
      expect(event.preventDefault).toHaveBeenCalledTimes(1);
    }
    const validBeforeInput = beforeInputEvent("110231");
    postal.onBeforeInput?.(validBeforeInput);
    expect(validBeforeInput.preventDefault).not.toHaveBeenCalled();
    const invalidBeforeInput = beforeInputEvent("110a");
    postal.onBeforeInput?.(invalidBeforeInput);
    expect(invalidBeforeInput.preventDefault).toHaveBeenCalledTimes(1);
    const deletion = beforeInputEvent(null);
    postal.onBeforeInput?.(deletion);
    expect(deletion.preventDefault).not.toHaveBeenCalled();

    const pasteInput = fakeInput("110");
    const pasted = pasteEvent(pasteInput, "23a1");
    postal.onPaste?.(pasted);
    expect(pasted.preventDefault).toHaveBeenCalledTimes(1);
    expect(pasteInput.value).toBe("110231");
    const dropInput = fakeInput("");
    const dropped = dropEvent(dropInput, "11a02-31");
    postal.onDrop?.(dropped);
    expect(dropped.preventDefault).toHaveBeenCalledTimes(1);
    expect(dropInput.value).toBe("110231");
    const invalidDropInput = fakeInput("110");
    const invalidDrop = dropEvent(invalidDropInput, "abc");
    postal.onDrop?.(invalidDrop);
    expect(invalidDrop.preventDefault).toHaveBeenCalledTimes(1);
    expect(invalidDropInput.value).toBe("110");
    const selectedPasteInput = {
      value: "110231",
      selectionStart: 0,
      selectionEnd: 6,
    } as unknown as HTMLInputElement;
    const selectedInvalidPaste = pasteEvent(selectedPasteInput, "abc");
    postal.onPaste?.(selectedInvalidPaste);
    expect(selectedInvalidPaste.preventDefault).toHaveBeenCalledTimes(1);
    expect(selectedPasteInput.value).toBe("110231");
  });

  it("no intercepta ni sanea campos ValidatedTextInput sin inputMode numérico", () => {
    const { label } = renderAddressInputs();
    expect(label.type).toBe("text");
    expect(label.inputMode).toBeUndefined();

    const changedInput = fakeInput("Casa 2");
    label.onChange?.({
      target: changedInput,
      currentTarget: changedInput,
    } as unknown as ChangeEvent<HTMLInputElement>);
    expect(changedInput.value).toBe("Casa 2");
    for (const key of ["a", "á", "1"]) {
      const event = keyEvent(key);
      label.onKeyDown?.(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    const beforeInput = beforeInputEvent("Casa");
    label.onBeforeInput?.(beforeInput);
    expect(beforeInput.preventDefault).not.toHaveBeenCalled();
    const pastedInput = fakeInput("Casa");
    const pasted = pasteEvent(pastedInput, " familiar");
    label.onPaste?.(pasted);
    expect(pasted.preventDefault).not.toHaveBeenCalled();
    expect(pastedInput.value).toBe("Casa");
    const droppedInput = fakeInput("Casa");
    const dropped = dropEvent(droppedInput, " familiar");
    label.onDrop?.(dropped);
    expect(dropped.preventDefault).not.toHaveBeenCalled();
    expect(droppedInput.value).toBe("Casa");
  });
});
