import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("../../apps/web/node_modules/next/navigation.js", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/auth/form-message", () => ({
  FormMessage: () => null,
  FieldErrors: ({ id, messages }: { id: string; messages: readonly string[] | undefined }) =>
    messages?.length
      ? createElement(
          "ul",
          { id },
          messages.map((message) => createElement("li", { key: message }, message)),
        )
      : null,
}));
vi.mock("@/components/auth/turnstile-field", () => ({ TurnstileField: () => null }));
vi.mock("@/components/layout/payment-method-badges", () => ({
  PaymentMethodBadges: () => null,
}));
vi.mock("@/lib/actions/checkout", () => ({
  confirmCheckoutAction: vi.fn(),
  quoteLocalDeliveryAction: vi.fn(),
  quoteCheckoutShippingAction: vi.fn(),
}));
vi.mock("@/lib/actions/payments", () => ({
  resumeWompiPaymentAction: vi.fn(),
  startReceiptPaymentAction: vi.fn(),
  syncWompiReferenceAction: vi.fn(),
  verifyWompiPaymentAction: vi.fn(),
}));
vi.mock("@/lib/action-state", () => ({
  initialActionState: { status: "idle", message: "" },
}));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));

import {
  CheckoutForm,
  checkoutDocumentTypeCode,
  checkoutDocumentTypeFromCode,
  checkoutPostalCodeWithInsertedText,
  coordinateWithInsertedText,
  sanitizeCheckoutPostalCodeInput,
  sanitizeCoordinateInput,
  serializeCheckoutFormData,
  validateCheckoutContact,
  validateCheckoutContactStep,
  validateCheckoutDelivery,
  validateCheckoutConfirmation,
  type CheckoutContactValidationInput,
} from "../../apps/web/components/orders/checkout-form";
import {
  normalizeWompiTransactionId,
  ReceiptPaymentPanel,
  validateWompiTransactionId,
} from "../../apps/web/components/orders/receipt-payment-panel";
import { searchDaneOptions } from "../../apps/web/components/forms/dane-utils";
import type { DaneOption } from "../../apps/web/components/forms/types";
import type { StorefrontCheckoutPreview } from "../../apps/web/lib/checkout";

const submissionId = "55555555-5555-4555-8555-555555555555";
const reviewFingerprint = "a".repeat(64);

function checkoutPreview(): StorefrontCheckoutPreview {
  return {
    cart: {
      id: "11111111-1111-4111-8111-111111111111",
      kind: "STOREFRONT",
      status: "ACTIVE",
      customerId: null,
      items: [
        {
          id: "line-1",
          variantId: "variant-1",
          productId: "product-1",
          productName: "Portátil MundoNetTech",
          productSlug: "portatil",
          sku: "SKU-U5-1",
          quantity: 1,
          available: 4,
          unitPriceCents: "10000000",
          wholesaleDiscountCents: "0",
          bundleDiscountCents: "0",
          couponDiscountCents: "0",
          lineTotalCents: "10000000",
          wholesaleTierId: null,
          bundle: null,
        },
      ],
      coupon: null,
      subtotalCents: "10000000",
      wholesaleDiscountCents: "0",
      bundleDiscountCents: "0",
      couponDiscountCents: "0",
      totalCents: "10000000",
      itemCount: 1,
      totalUnits: 1,
      issues: [],
      canContinue: true,
      expiresAt: "2026-12-02T00:00:00.000Z",
      assistedExpiresAt: null,
      revalidatedAt: "2026-12-01T00:00:00.000Z",
    },
    customer: null,
    taxRegime: "NO_RESPONSABLE_IVA",
    uvtValueCents: "5237400",
    uvtYear: 2026,
    deliveryPromiseDays: 5,
    reservationMinutes: 60,
    taxLines: [],
    merchandiseTotalCents: "10000000",
    homeDelivery: {
      shippingCents: "1500000",
      totalCents: "11500000",
      reviewFingerprint,
    },
    clickAndCollectEnabled: true,
    localDeliveryEnabled: true,
    pickupLocations: [],
    departments: [
      { code: "11", name: "Bogotá, D.C." },
      { code: "63", name: "Quindío" },
      { code: "05", name: "Antioquia" },
    ],
    municipalities: [
      {
        code: "11001",
        name: "Bogotá, D.C.",
        departmentCode: "11",
        locationType: "MUNICIPALITY",
      },
      {
        code: "63001",
        name: "Armenia",
        departmentCode: "63",
        locationType: "MUNICIPALITY",
      },
      {
        code: "05001",
        name: "Medellín",
        departmentCode: "05",
        locationType: "MUNICIPALITY",
      },
      {
        code: "05059",
        name: "Armenia",
        departmentCode: "05",
        locationType: "MUNICIPALITY",
      },
    ],
    savedAddresses: [],
    paymentMethods: {
      wompiAccounts: [],
      codEnabled: true,
      bankTransferEnabled: true,
      storeCreditAvailableCents: null,
    },
    storefrontPaymentMethods: {
      wompi: true,
      visa: true,
      mastercard: true,
      pse: true,
      nequi: true,
      bancolombia: true,
      daviplata: true,
    },
    daneCoverageText: "Cobertura nacional",
  };
}

const validContact: CheckoutContactValidationInput = {
  email: "comprador@example.co",
  givenName: "Laura",
  familyName: "Rodríguez",
  recipientName: "Laura Rodríguez",
  phoneE164: "+573143066212",
  buyerDocumentType: "13",
  buyerDocumentNumber: "1032456789",
  buyerTaxRegime: "",
  storeTaxRegime: "NO_RESPONSABLE_IVA",
  method: "HOME_DELIVERY",
  departmentCode: "11",
  municipalityCode: "11001",
  municipalityDepartmentCode: "11",
  localityCode: "chapinero",
  addressLine1: "Carrera 7 # 71-21",
  postalCode: "110231",
};

describe("U5 checkout: render e integración de controles", () => {
  it("renderiza los cuatro controles inteligentes, dos comboboxes y conserva los campos de idempotencia", () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutForm, {
        preview: checkoutPreview(),
        submissionId,
        turnstileSiteKey: "test-site-key",
        turnstileNonce: "test-nonce",
      }),
    );

    expect(html.match(/role="combobox"/g)).toHaveLength(2);
    expect(html).toContain('id="checkout-department"');
    expect(html).toContain('id="checkout-municipality"');
    expect(html).toContain('name="departmentCode"');
    expect(html).toContain('name="municipalityCode"');
    expect(html).toContain('name="localityCode"');
    expect(html).toContain('name="email"');
    expect(html).toContain('type="email"');
    expect(html).toContain("+57");
    expect(html).toContain('name="phoneE164"');
    expect(html).toContain('name="buyerDocumentType"');
    expect(html).toContain('name="buyerDocumentNumber"');
    expect(html).toContain('value="CC"');
    expect(html).toContain('value="NIT"');
    expect(html).toContain('value="CE"');
    expect(html).toContain('value="TI"');
    expect(html).toContain('value="PP"');
    expect(html).toContain(`name="submissionId" value="${submissionId}"`);
    expect(html).toContain(`name="reviewFingerprint" value="${reviewFingerprint}"`);
    expect(html).toContain('name="localDeliveryZoneId"');
    expect(html).toContain('name="termsAccepted"');
    expect(html).toContain('name="dataProcessingAccepted"');
    expect(html).toContain("completamos automáticamente el departamento");
    expect(html).not.toContain("centavos");
    expect(html).not.toContain(">bps<");
  });

  it("restaura una dirección guardada con códigos DANE y teléfono E.164 sin perder el correo de cuenta", () => {
    const preview = checkoutPreview();
    const authenticatedPreview: StorefrontCheckoutPreview = {
      ...preview,
      customer: {
        id: "22222222-2222-4222-8222-222222222222",
        email: "CUENTA@EXAMPLE.CO",
        givenName: "Camila",
        familyName: "Núñez",
        phoneE164: "+573143066212",
        documentType: null,
        documentNumber: null,
        authenticated: true,
      },
      savedAddresses: [
        {
          id: "address-1",
          label: "Casa",
          recipientName: "Camila Núñez",
          phoneE164: "+573143066212",
          departmentCode: "11",
          municipalityCode: "11001",
          localityCode: "chapinero",
          addressLine1: "Carrera 11 # 82-01",
          addressLine2: null,
          neighborhood: "Chicó",
          postalCode: "110231",
          deliveryNotes: null,
          isDefault: true,
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(CheckoutForm, {
        preview: authenticatedPreview,
        submissionId,
        turnstileSiteKey: "test-site-key",
        turnstileNonce: "test-nonce",
      }),
    );

    expect(html).toContain('name="departmentCode" value="11"');
    expect(html).toContain('name="municipalityCode" value="11001"');
    expect(html).toContain('name="localityCode"');
    expect(html).toContain('name="phoneE164" value="+573143066212"');
    expect(html).toContain('value="Bogotá, D.C."');
    expect(html).toContain('value="Carrera 11 # 82-01"');
    expect(html).toContain('readOnly=""');
    expect(html).toContain('aria-readonly="true"');
    expect(html).toContain("Compra vinculada a tu cuenta activa");
  });

  it("expone ayudas y relaciones accesibles sin errores ansiosos en el render inicial", () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutForm, {
        preview: checkoutPreview(),
        submissionId,
        turnstileSiteKey: "test-site-key",
        turnstileNonce: "test-nonce",
      }),
    );

    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-describedby="checkout-department-hint"');
    expect(html).toContain('aria-describedby="checkout-municipality-hint"');
    expect(html).toContain('aria-label="Tipo de documento"');
    expect(html).toContain('placeholder="Selecciona un departamento…"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
  });
});

describe("U5 checkout: búsqueda DANE dependiente", () => {
  const options: readonly DaneOption[] = [
    { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
    { code: "63001", name: "Armenia", departmentCode: "63", departmentName: "Quindío" },
    { code: "05001", name: "Medellín", departmentCode: "05", departmentName: "Antioquia" },
    { code: "05059", name: "Armenia", departmentCode: "05", departmentName: "Antioquia" },
  ];

  it("busca sin acentos y limita los municipios al departamento elegido", () => {
    expect(searchDaneOptions(options, "quindio").options.map((option) => option.code)).toEqual([
      "63001",
    ]);
    expect(searchDaneOptions(options, "medellin", "05").options[0]?.code).toBe("05001");
    expect(searchDaneOptions(options, "armenia", "63").options[0]?.code).toBe("63001");
    expect(searchDaneOptions(options, "armenia", "05").options[0]?.code).toBe("05059");
    expect(searchDaneOptions(options, "", "63").totalMatching).toBe(1);
  });

  it("no devuelve opciones de otro departamento ni inventa coincidencias", () => {
    expect(searchDaneOptions(options, "bogota", "05").options).toEqual([]);
    expect(searchDaneOptions(options, "municipio inexistente", "11").options).toEqual([]);
  });
});

describe("U5 checkout: bloqueo de avance campo a campo", () => {
  it("admite un paso de contacto y domicilio completo", () => {
    expect(validateCheckoutContact(validContact)).toEqual({});
  });

  it("devuelve todos los errores obligatorios para impedir un avance con el formulario vacío", () => {
    const errors = validateCheckoutContact({
      ...validContact,
      email: "",
      givenName: "L",
      familyName: "",
      recipientName: "",
      phoneE164: "",
      buyerDocumentNumber: "",
      departmentCode: "",
      municipalityCode: "",
      municipalityDepartmentCode: undefined,
      addressLine1: "",
      postalCode: "12A",
    });

    expect(Object.keys(errors)).toEqual([
      "email",
      "givenName",
      "familyName",
      "recipientName",
      "phoneE164",
      "buyerDocumentNumber",
      "departmentCode",
      "municipalityCode",
      "addressLine1",
      "postalCode",
    ]);
    expect(errors.email).toContain("correo");
    expect(errors.phoneE164).toContain("teléfono");
    expect(errors.postalCode).toContain("6 dígitos");
  });

  it.each(["correo-sin-dominio", "ana@", "a@@example.com", "a..b@example.com", "a@example.c"])(
    "bloquea el correo inválido %s",
    (email) => {
      expect(validateCheckoutContact({ ...validContact, email }).email).toContain(
        "correo completo",
      );
    },
  );

  it.each(["314306621", "2143066212", "+13143066212"])(
    "bloquea el teléfono no colombiano o incompleto %s",
    (phoneE164) => {
      expect(validateCheckoutContact({ ...validContact, phoneE164 }).phoneE164).toBeTypeOf(
        "string",
      );
    },
  );

  it("bloquea un municipio que no pertenece al departamento seleccionado y exige localidad en Bogotá", () => {
    const errors = validateCheckoutContact({
      ...validContact,
      departmentCode: "05",
      municipalityCode: "11001",
      municipalityDepartmentCode: "11",
    });
    expect(errors.municipalityCode).toBe("Selecciona una ciudad del departamento elegido.");

    const missingLocality = validateCheckoutContact({
      ...validContact,
      localityCode: "",
    });
    expect(missingLocality.localityCode).toContain("localidad");

    const invalidLocality = validateCheckoutContact({
      ...validContact,
      localityCode: "localidad-inventada",
    });
    expect(invalidLocality.localityCode).toContain("localidad");
  });

  it("permite recogida sin documento ni dirección cuando el régimen no los exige", () => {
    expect(
      validateCheckoutContact({
        ...validContact,
        method: "CLICK_COLLECT",
        buyerDocumentNumber: "",
        departmentCode: "",
        municipalityCode: "",
        municipalityDepartmentCode: undefined,
        addressLine1: "",
        postalCode: "",
      }),
    ).toEqual({});
  });

  it("permite llegar a la selección de recogida sin datos de domicilio, pero los revalida si sigue el envío", () => {
    const pendingPickup = {
      ...validContact,
      buyerDocumentNumber: "",
      departmentCode: "",
      municipalityCode: "",
      municipalityDepartmentCode: undefined,
      addressLine1: "",
      postalCode: "",
    };
    expect(validateCheckoutContactStep(pendingPickup, true)).toEqual({});
    expect(validateCheckoutContactStep(pendingPickup, false)).toMatchObject({
      buyerDocumentNumber: expect.any(String),
      departmentCode: expect.any(String),
      municipalityCode: expect.any(String),
      addressLine1: expect.any(String),
    });
    expect(validateCheckoutContact(pendingPickup)).toHaveProperty("addressLine1");
    expect(
      validateCheckoutContactStep(
        {
          ...pendingPickup,
          storeTaxRegime: "RESPONSABLE_IVA",
          buyerTaxRegime: "RESPONSABLE_IVA",
        },
        true,
      ),
    ).toHaveProperty("buyerDocumentNumber");
  });

  it("exige régimen y documento en una venta responsable de IVA", () => {
    const errors = validateCheckoutContact({
      ...validContact,
      method: "CLICK_COLLECT",
      storeTaxRegime: "RESPONSABLE_IVA",
      buyerDocumentNumber: "",
      departmentCode: "",
      municipalityCode: "",
      municipalityDepartmentCode: undefined,
      addressLine1: "",
      postalCode: "",
    });
    expect(errors.buyerDocumentNumber).toBeTypeOf("string");
    expect(errors.buyerTaxRegime).toContain("régimen de IVA");
  });
});

describe("U5 checkout: documentos y DV DIAN", () => {
  it("acepta CC, CE y TI con las reglas dinámicas del tipo", () => {
    for (const [buyerDocumentType, buyerDocumentNumber] of [
      ["13", "123456"],
      ["22", "CE123ABC"],
      ["12", "1234567890"],
    ] as const) {
      expect(
        validateCheckoutContact({ ...validContact, buyerDocumentType, buyerDocumentNumber }),
      ).toEqual({});
    }
  });

  it("acepta un NIT válido y bloquea DV incorrecto, ausente o base corta", () => {
    expect(
      validateCheckoutContact({
        ...validContact,
        buyerDocumentType: "31",
        buyerDocumentNumber: "800197268-4",
      }),
    ).toEqual({});
    for (const buyerDocumentNumber of ["800197268-0", "800197268", "12345-6"]) {
      expect(
        validateCheckoutContact({
          ...validContact,
          buyerDocumentType: "31",
          buyerDocumentNumber,
        }).buyerDocumentNumber,
      ).toBeTypeOf("string");
    }
    expect(
      validateCheckoutContact({
        ...validContact,
        buyerDocumentType: "31",
        buyerDocumentNumber: "800197268-0",
      }).buyerDocumentNumber,
    ).toBe("El dígito de verificación esperado es 4.");
  });

  it.each([
    ["CC", "13"],
    ["NIT", "31"],
    ["CE", "22"],
    ["TI", "12"],
  ])("convierte %s al código DIAN %s en ambos sentidos", (type, code) => {
    expect(checkoutDocumentTypeCode(type)).toBe(code);
    expect(checkoutDocumentTypeFromCode(code)).toBe(type);
  });
});

describe("U5 checkout: serialización compatible con Server Actions", () => {
  it("mantiene todos los nombres y valores, convirtiendo únicamente la sigla visual del documento", () => {
    const source = new FormData();
    const fields = {
      submissionId,
      reviewFingerprint,
      fulfillmentMethod: "HOME_DELIVERY",
      paymentMethod: "COD",
      email: "comprador@example.co",
      phoneE164: "+573143066212",
      buyerDocumentType: "NIT",
      buyerDocumentNumber: "800197268-4",
      departmentCode: "11",
      municipalityCode: "11001",
      addressLine1: "Carrera 7 # 71-21",
      termsAccepted: "true",
      dataProcessingAccepted: "true",
      advertisingAccepted: "on",
    };
    for (const [key, value] of Object.entries(fields)) source.set(key, value);

    const serialized = serializeCheckoutFormData(source);
    for (const [key, value] of Object.entries(fields)) {
      expect(serialized.get(key)).toBe(key === "buyerDocumentType" ? "31" : value);
    }
    expect(source.get("buyerDocumentType")).toBe("NIT");
    expect(Array.from(serialized.keys()).sort()).toEqual(Object.keys(fields).sort());
  });

  it("no altera códigos DIAN ya serializados ni acepta cambiar otros valores", () => {
    const source = new FormData();
    source.set("buyerDocumentType", "31");
    source.set("municipalityCode", "05001");
    const serialized = serializeCheckoutFormData(source);
    expect(serialized.get("buyerDocumentType")).toBe("31");
    expect(serialized.get("municipalityCode")).toBe("05001");
  });
});

describe("U5 checkout: entrega y cotización bloquean el segundo avance", () => {
  it("permite domicilio estándar y recogida con sede disponible", () => {
    expect(
      validateCheckoutDelivery({
        method: "HOME_DELIVERY",
        hasAvailablePickupLocation: false,
        hasCurrentLocalQuote: false,
        deliveryLatitude: "",
        deliveryLongitude: "",
      }),
    ).toEqual({});
    expect(
      validateCheckoutDelivery({
        method: "CLICK_COLLECT",
        hasAvailablePickupLocation: true,
        hasCurrentLocalQuote: false,
        deliveryLatitude: "",
        deliveryLongitude: "",
      }),
    ).toEqual({});
  });

  it("bloquea recogida sin sede y entrega local sin coordenadas válidas", () => {
    expect(
      validateCheckoutDelivery({
        method: "CLICK_COLLECT",
        hasAvailablePickupLocation: false,
        hasCurrentLocalQuote: false,
        deliveryLatitude: "",
        deliveryLongitude: "",
      }).clickCollectLocationId,
    ).toContain("sede");
    const errors = validateCheckoutDelivery({
      method: "LOCAL_DELIVERY",
      hasAvailablePickupLocation: false,
      hasCurrentLocalQuote: false,
      deliveryLatitude: "91",
      deliveryLongitude: "texto",
    });
    expect(errors.deliveryLatitude).toContain("latitud");
    expect(errors.deliveryLongitude).toContain("longitud");
    expect(errors.localDeliveryZoneId).toBeUndefined();
  });

  it("exige cotización vigente solo después de validar coordenadas", () => {
    const input = {
      method: "LOCAL_DELIVERY" as const,
      hasAvailablePickupLocation: false,
      hasCurrentLocalQuote: false,
      deliveryLatitude: "4.711000",
      deliveryLongitude: "-74.072100",
    };
    expect(validateCheckoutDelivery(input).localDeliveryZoneId).toContain("Cotiza");
    expect(validateCheckoutDelivery({ ...input, requireCurrentQuote: false })).toEqual({});
    expect(validateCheckoutDelivery({ ...input, hasCurrentLocalQuote: true })).toEqual({});
  });
});

describe("U5 checkout: confirmación final", () => {
  it("bloquea por separado términos y tratamiento de datos", () => {
    expect(validateCheckoutConfirmation(false, false)).toEqual({
      termsAccepted: "Debes aceptar los términos y condiciones para confirmar tu pedido.",
      dataProcessingAccepted: "Debes autorizar el tratamiento de datos personales para continuar.",
    });
    expect(validateCheckoutConfirmation(true, false)).toEqual({
      dataProcessingAccepted: "Debes autorizar el tratamiento de datos personales para continuar.",
    });
    expect(validateCheckoutConfirmation(true, true)).toEqual({});
  });
});

describe("U5 recibo: pagos conservados y verificación accesible", () => {
  const attempt = {
    id: "attempt-1",
    orderId: "order-1",
    provider: "WOMPI" as const,
    status: "PENDING" as const,
    reference: "WOMPI-U5-REFERENCIA-LARGA",
    amountCents: "10000000",
    currency: "COP" as const,
    expiresAt: null,
    replayed: false,
    checkoutUrl: null,
  };

  it("normaliza y valida el ID Wompi antes de llamar al servidor", () => {
    expect(normalizeWompiTransactionId(" abc-123_XYZ! ")).toBe("abc-123_XYZ");
    expect(normalizeWompiTransactionId("a".repeat(140))).toHaveLength(128);
    expect(validateWompiTransactionId("abc-123_XYZ")).toBeUndefined();
    for (const value of ["", "ab", "a".repeat(129), "abc.def"]) {
      expect(validateWompiTransactionId(value)).toContain("ID de Wompi");
    }
  });

  it("renderiza COD, idempotencia y verificación Wompi con validación inline preparada", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptPaymentPanel, {
        token: "t".repeat(43),
        operationId: "operation-1",
        orderNumber: "MNT-2026-0001",
        attempts: [attempt],
        wompiAccounts: [],
        codEnabled: true,
        bankTransferInstructions: null,
        storeCreditAvailableCents: null,
        allowNewPayment: true,
        uncommittedCents: "10000000",
        resumableWompiAttemptId: null,
        externalId: "wompi_external_123",
        paymentStatus: "UNPAID",
      }),
    );

    expect(html).toContain('name="operationId" value="operation-1"');
    expect(html).toContain('value="COD"');
    expect(html).toContain('name="externalId"');
    expect(html).toContain('value="wompi_external_123"');
    expect(html).toContain('pattern="[A-Za-z0-9_\\-]{3,128}"');
    expect(html).toContain('aria-describedby="wompi-transaction-id-help"');
    expect(html).toContain("Un intento pendiente o fallido nunca equivale a un cobro");
    expect(html).toContain("break-all");
  });

  it("mantiene legibles las instrucciones bancarias largas sin desbordar el panel", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptPaymentPanel, {
        token: "t".repeat(43),
        operationId: "operation-1",
        orderNumber: "MNT-2026-0001",
        attempts: [{ ...attempt, provider: "BANK_TRANSFER", reference: "BANK-U5" }],
        wompiAccounts: [],
        codEnabled: false,
        bankTransferInstructions:
          "Cuenta 1234567890123456789012345678901234567890 · referencia obligatoria",
        storeCreditAvailableCents: null,
        allowNewPayment: false,
        uncommittedCents: "10000000",
        resumableWompiAttemptId: null,
        externalId: "",
        paymentStatus: "UNPAID",
      }),
    );

    expect(html).toContain("Instrucciones para transferir");
    expect(html).toContain("wrap-anywhere");
    expect(html).toContain("MNT-2026-0001");
  });

  it("renderiza el lanzador oficial del Widget Wompi y su enlace alternativo de página completa", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptPaymentPanel, {
        token: "t".repeat(43),
        operationId: "operation-1",
        orderNumber: "MNT-2026-0001",
        attempts: [{ ...attempt, status: "REQUIRES_ACTION" }],
        wompiAccounts: [{ id: "cred-1", accountName: "Cuenta Wompi 1" }],
        codEnabled: true,
        bankTransferInstructions: null,
        storeCreditAvailableCents: null,
        allowNewPayment: false,
        uncommittedCents: "0",
        resumableWompiAttemptId: "attempt-1",
        wompiWidgetPayload: {
          publicKey: "pub_test_12345678901234567890",
          currency: "COP",
          amountInCents: 10000000,
          reference: "WOMPI-U5-REFERENCIA-LARGA",
          signatureIntegrity: "a".repeat(64),
          expirationTime: "2026-12-10T12:00:00.000Z",
          redirectUrl: null,
          hostedCheckoutUrl: "https://checkout.wompi.co/p/?reference=WOMPI-U5-REFERENCIA-LARGA",
          customerData: {
            email: "comprador@example.co",
            fullName: "Laura Rodríguez",
            phoneNumberPrefix: "+57",
            phoneNumber: "3143066212",
          },
        },
        autoOpenWompi: false,
        externalId: "",
        paymentStatus: "UNPAID",
      }),
    );

    expect(html).toContain('data-testid="wompi-widget-launcher"');
    expect(html).toContain("Pagar ahora con Wompi");
    expect(html).toContain('data-testid="wompi-hosted-fallback"');
    expect(html).toContain("https://checkout.wompi.co/p/?reference=WOMPI-U5-REFERENCIA-LARGA");
  });

  it("sanea coordenadas sin letras ni múltiples puntos y precarga documento del perfil en Checkout", () => {
    expect(sanitizeCoordinateInput("abc-74,072.100")).toBe("-74.072100");
    expect(sanitizeCoordinateInput("4.711000--")).toBe("4.711000");
    expect(checkoutDocumentTypeCode("PP")).toBe("41");
    expect(checkoutDocumentTypeFromCode("41")).toBe("PP");

    const basePreview = checkoutPreview();
    const previewWithDoc: StorefrontCheckoutPreview = {
      ...basePreview,
      customer: {
        id: "cust-1",
        email: "cliente@example.test",
        givenName: "Laura",
        familyName: "Gómez",
        phoneE164: "+573143066212",
        documentType: "41",
        documentNumber: "AB123456",
        authenticated: true,
      },
    };
    const html = renderToStaticMarkup(
      createElement(CheckoutForm, {
        preview: previewWithDoc,
        submissionId,
        turnstileSiteKey: "test-site-key",
        turnstileNonce: "test-nonce",
      }),
    );
    expect(html).toContain('name="buyerDocumentNumber" value="AB123456"');
    expect(html).toContain("PP — Pasaporte");
  });
});

describe("U5 checkout: defensa de código postal y coordenadas", () => {
  function textInput(
    value: string,
    selectionStart = value.length,
    selectionEnd = selectionStart,
  ): HTMLInputElement {
    return { value, selectionStart, selectionEnd } as HTMLInputElement;
  }

  it("renderiza el postal como texto numérico y sanea cualquier cambio residual", () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutForm, {
        preview: checkoutPreview(),
        submissionId,
        turnstileSiteKey: "test-site-key",
        turnstileNonce: "test-nonce",
      }),
    );
    const postalCode = html.match(/<input[^>]*id="checkout-postal-code"[^>]*>/)?.[0];

    expect(postalCode).toContain('type="text"');
    expect(postalCode).toContain('inputMode="numeric"');
    expect(postalCode).toContain('maxLength="6"');
    expect(sanitizeCheckoutPostalCodeInput(" 110.231 ")).toBe("110231");
    expect(sanitizeCheckoutPostalCodeInput("11A-02B31")).toBe("110231");
    expect(sanitizeCheckoutPostalCodeInput("123456789")).toBe("123456");
  });

  it("acepta inserciones postales válidas al pegar o arrastrar, incluso con selección", () => {
    expect(checkoutPostalCodeWithInsertedText(textInput(""), " 110231 ")).toBe("110231");
    expect(checkoutPostalCodeWithInsertedText(textInput("999999", 0, 6), "110231")).toBe("110231");
    expect(checkoutPostalCodeWithInsertedText(textInput("110"), "231")).toBe("110231");
  });

  it.each(["1102A1", "1102.31", "-110231", "１１０２３１", ""])(
    "rechaza una inserción postal inválida: %s",
    (inserted) => {
      expect(checkoutPostalCodeWithInsertedText(textInput(""), inserted)).toBeNull();
    },
  );

  it("rechaza inserciones postales que exceden seis dígitos", () => {
    expect(checkoutPostalCodeWithInsertedText(textInput(""), "1102310")).toBeNull();
    expect(checkoutPostalCodeWithInsertedText(textInput("110231"), "0")).toBeNull();
  });

  it("acepta coordenadas decimales con coma o punto y conserva el signo inicial", () => {
    expect(coordinateWithInsertedText(textInput(""), " 4,711000 ")).toBe("4.711000");
    expect(coordinateWithInsertedText(textInput(""), "-74.072100")).toBe("-74.072100");
    expect(coordinateWithInsertedText(textInput("4.71"), "1000")).toBe("4.711000");
  });

  it.each(["abc-74,072.100", "4e5", "4.711.000", "--74.0721", "74-0721", "１.５"])(
    "rechaza coordenadas insertadas con sintaxis inválida: %s",
    (inserted) => {
      expect(coordinateWithInsertedText(textInput(""), inserted)).toBeNull();
    },
  );

  it("rechaza coordenadas que superan el límite visible y mantiene el saneamiento de respaldo", () => {
    expect(coordinateWithInsertedText(textInput(""), `1.${"1".repeat(24)}`)).toBeNull();
    expect(sanitizeCoordinateInput("abc-74,072.100")).toBe("-74.072100");
    expect(sanitizeCoordinateInput("4.711000--")).toBe("4.711000");
  });
});
