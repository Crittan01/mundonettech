import { describe, expect, it } from "vitest";

import {
  buildEmailPreview,
  emailQuickBlocks,
  emailTokenOptions,
  extractEmailVariables,
  validateEmailDraft,
  validateEmailFieldInsertion,
  type EmailDraftInput,
} from "../../apps/web/components/admin/email-template-utils";

const allowedVariables = [
  "orderNumber",
  "storeName",
  "totalCop",
  "receiptUrl",
  "unsubscribeUrl",
] as const;

function validDraft(): EmailDraftInput {
  return {
    subject: "Pedido {{orderNumber}} en {{storeName}}",
    htmlBody:
      '<p>Pedido <strong>{{orderNumber}}</strong> en {{storeName}} por {{totalCop}}.</p><p><a href="{{receiptUrl}}">Ver recibo</a></p><p><a href="{{unsubscribeUrl}}">Baja</a></p>',
    textBody:
      "Pedido {{orderNumber}} en {{storeName}} por {{totalCop}}. Recibo: {{receiptUrl}}. Baja: {{unsubscribeUrl}}",
  };
}

describe("U4 — contrato contextual de plantillas de correo", () => {
  it("deriva variables únicas y ordenadas desde asunto, HTML y texto", () => {
    expect(
      extractEmailVariables(
        "{{storeName}} {{orderNumber}}",
        "{{storeName}} {{totalCop}}",
        "{{unsubscribeUrl}} {{receiptUrl}}",
      ),
    ).toEqual(["orderNumber", "receiptUrl", "storeName", "totalCop", "unsubscribeUrl"]);
  });

  it("acepta una plantilla completa y serializa exactamente las variables usadas", () => {
    const result = validateEmailDraft(validDraft(), allowedVariables);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.variables).toEqual([...allowedVariables].sort());
  });

  it("rechaza variables ajenas a la comunicación seleccionada", () => {
    const draft = { ...validDraft(), subject: "Hola {{customerFirstName}}" };
    const result = validateEmailDraft(draft, allowedVariables);
    expect(result.valid).toBe(false);
    expect(result.errors.variables).toContain("customerFirstName");
    expect(result.errors.variables).toContain("no pertenecen");
  });

  it("exige el enlace de baja aunque el resto del contenido sea válido", () => {
    const draft = validDraft();
    const result = validateEmailDraft(
      {
        subject: draft.subject,
        htmlBody: "<p>{{storeName}} · {{orderNumber}} · {{totalCop}} · {{receiptUrl}}</p>",
        textBody: "{{storeName}} · {{orderNumber}} · {{totalCop}} · {{receiptUrl}}",
      },
      allowedVariables,
    );
    expect(result.valid).toBe(false);
    expect(result.errors.variables).toContain("unsubscribeUrl");
  });

  it.each([
    ["token incompleto en asunto", { ...validDraft(), subject: "{{orderNumber}" }, "subject"],
    ["token incompleto en HTML", { ...validDraft(), htmlBody: "{{storeName}" }, "htmlBody"],
    ["token incompleto en texto", { ...validDraft(), textBody: "{{orderNumber}" }, "textBody"],
    ["script", { ...validDraft(), htmlBody: "<script>alert(1)</script>" }, "htmlBody"],
    [
      "manejador de evento",
      { ...validDraft(), htmlBody: "<p onclick=" + '"alert(1)"' + ">Hola</p>" },
      "htmlBody",
    ],
    [
      "URL javascript",
      { ...validDraft(), htmlBody: '<a href="javascript:alert(1)">Abrir</a>' },
      "htmlBody",
    ],
    ["asunto sin recortar", { ...validDraft(), subject: " Pedido" }, "subject"],
  ])("rechaza contenido inválido: %s", (_label, draft, field) => {
    const result = validateEmailDraft(draft, allowedVariables);
    expect(result.valid).toBe(false);
    expect(result.errors[field as keyof typeof result.errors]).toBeTruthy();
  });

  it("reporta caracteres de control de textBody en errors.textBody y no en errors.htmlBody", () => {
    const draft = { ...validDraft(), textBody: `${validDraft().textBody}\u0007` };
    const result = validateEmailDraft(draft, allowedVariables);
    expect(result.valid).toBe(false);
    expect(result.errors.textBody).toContain("caracteres de control");
    expect(result.errors.htmlBody).toBeUndefined();
  });

  it("reporta caracteres de control de htmlBody en errors.htmlBody sin contaminar errors.textBody", () => {
    const draft = { ...validDraft(), htmlBody: `${validDraft().htmlBody}\u0007` };
    const result = validateEmailDraft(draft, allowedVariables);
    expect(result.valid).toBe(false);
    expect(result.errors.htmlBody).toContain("caracteres de control");
    expect(result.errors.textBody).toBeUndefined();
  });

  it("valida inserciones sin exigir unsubscribeUrl ni campos hermanos completos", () => {
    expect(
      validateEmailFieldInsertion(
        "subject",
        "Pedido {{orderNumber}} en {{storeName}}",
        allowedVariables,
      ),
    ).toBeUndefined();
    expect(
      validateEmailFieldInsertion("htmlBody", "<p>Hola {{storeName}}</p>", allowedVariables),
    ).toBeUndefined();
    expect(
      validateEmailFieldInsertion("textBody", "Resumen {{orderNumber}}", allowedVariables),
    ).toBeUndefined();

    expect(
      validateEmailFieldInsertion("subject", "Hola {{customerFirstName}}", allowedVariables),
    ).toContain("customerFirstName");
    expect(
      validateEmailFieldInsertion("htmlBody", "<script>alert(1)</script>", allowedVariables),
    ).toContain("scripts, formularios");
    expect(
      validateEmailFieldInsertion("textBody", "Texto con control\u0007", allowedVariables),
    ).toContain("caracteres de control");
  });

  it("limita tokens y bloques rápidos al contrato activo", () => {
    const tokenNames = emailTokenOptions(["storeName", "unsubscribeUrl"]).map(
      (option) => option.name,
    );
    expect(tokenNames).toEqual(["storeName", "unsubscribeUrl"]);
    const blocks = emailQuickBlocks(["storeName", "unsubscribeUrl"], "html");
    expect(blocks.map((block) => block.id)).toEqual(["store", "unsubscribe"]);
    expect(blocks.every((block) => !block.text.includes("orderNumber"))).toBe(true);
    expect(emailQuickBlocks(allowedVariables, "text").map((block) => block.id)).toContain("order");
  });
});

describe("U4 — preview segura y útil sin datos ficticios de clientes", () => {
  it("usa valores reales disponibles y etiquetas descriptivas para variables de envío", () => {
    const draft = validDraft();
    const preview = buildEmailPreview(
      draft,
      extractEmailVariables(draft.subject, draft.htmlBody, draft.textBody),
      { storeName: "Tienda U4" },
    );

    expect(preview.subject).toBe("Pedido [Número de pedido] en Tienda U4");
    expect(preview.htmlBody).toContain("Tienda U4");
    expect(preview.htmlBody).toContain("[Número de pedido]");
    expect(preview.htmlBody).toContain("[Total en pesos colombianos]");
    expect(preview.htmlBody).not.toContain("{{orderNumber}}");
    expect(preview.textBody).toContain("[Enlace de baja]");
  });

  it("escapa los valores reales al interpolar HTML", () => {
    const draft = validDraft();
    const preview = buildEmailPreview(draft, [...allowedVariables].sort(), {
      storeName: 'Tienda <Segura> & "Aliada"',
    });
    expect(preview.htmlBody).toContain("Tienda &lt;Segura&gt; &amp; &quot;Aliada&quot;");
    expect(preview.htmlBody).not.toContain("Tienda <Segura>");
  });

  it("no genera preview si el contrato de variables no coincide", () => {
    expect(() => buildEmailPreview(validDraft(), ["storeName"])).toThrow(
      "Preview variables must match",
    );
  });
});
