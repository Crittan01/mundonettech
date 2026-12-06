import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { buildCanonicalStoreTokens } from "../../packages/cms/dist/index.js";

vi.mock("@/components/admin/ui", () => ({ AdminConfirmDialog: () => null }));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/admin-presenters", () => ({
  emailTemplateLabels: { "order.confirmed": "Confirmación de pedido" },
}));
vi.mock("@/lib/actions/admin-communications", () => ({ saveEmailTemplateAction: vi.fn() }));
vi.mock("@/lib/actions/admin-redirects", () => ({
  archiveUrlRedirectAction: vi.fn(),
  createUrlRedirectAction: vi.fn(),
  setUrlRedirectActiveAction: vi.fn(),
  updateUrlRedirectAction: vi.fn(),
}));

import { CmsContentEditor } from "../../apps/web/components/admin/cms-content-editor";
import { EmailTemplateForm } from "../../apps/web/components/admin/email-template-form";
import { EditRedirectForm } from "../../apps/web/components/admin/redirect-forms";

const tokens = buildCanonicalStoreTokens({
  storeName: "Tienda U4",
  domain: "tienda-u4.example",
  siteUrl: "https://tienda-u4.example",
  currency: "COP",
  locale: "es-CO",
  timeZone: "America/Bogota",
  supportEmail: "soporte@tienda-u4.example",
  privacyEmail: "privacidad@tienda-u4.example",
  businessHours: "Horario hábil",
  warrantySummary: "Garantía legal.",
  deliveryPromiseText: "Entrega en dos días.",
  deliveryPromiseDays: 2,
  daneCoverageText: "Cobertura nacional.",
  privacyPolicyVersion: "2.1.0",
});

const emailTemplate = {
  subject: "Pedido {{orderNumber}} en {{storeName}}",
  htmlBody:
    '<p>Pedido {{orderNumber}} en {{storeName}} por {{totalCop}}.</p><p><a href="{{receiptUrl}}">Recibo</a></p><p><a href="{{unsubscribeUrl}}">Baja</a></p>',
  textBody:
    "Pedido {{orderNumber}} en {{storeName}} por {{totalCop}}. Recibo: {{receiptUrl}}. Baja: {{unsubscribeUrl}}",
  variables: ["orderNumber", "storeName", "totalCop", "receiptUrl", "unsubscribeUrl"],
} as const;

describe("U4 — render de editores asistidos", () => {
  it("renderiza tokens, bloques y preview CMS con el valor público interpolado", () => {
    const html = renderToStaticMarkup(
      createElement(CmsContentEditor, {
        idPrefix: "cms-u4",
        blockType: "RICH_TEXT",
        value: JSON.stringify({ heading: "Ayuda", body: "Bienvenido a {{store.name}}." }),
        tokens,
        onChange: () => undefined,
      }),
    );

    expect(html).toContain('id="cms-u4-content"');
    expect(html).toContain('name="content"');
    expect(html).toContain("Insertar tokens y bloques");
    expect(html).toContain('data-token="store.name"');
    expect(html).toContain("Bloques rápidos");
    expect(html).toContain("Bienvenido a Tienda U4.");
    expect(html).not.toContain("Bienvenido a <!-- -->{{store.name}}");
  });

  it("marca contenido inválido y evita presentar una preview como válida", () => {
    const html = renderToStaticMarkup(
      createElement(CmsContentEditor, {
        idPrefix: "cms-u4-error",
        blockType: "RICH_TEXT",
        value: JSON.stringify({ body: "{{desconocido}}" }),
        tokens,
        showErrors: true,
        onChange: () => undefined,
      }),
    );

    expect(html).toContain('data-invalid="true"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("token desconocido");
    expect(html).toContain("Corrige el contenido para generar una vista previa");
  });

  it("deriva variables ocultas y muestra una preview aislada con datos reales y marcadores", () => {
    const html = renderToStaticMarkup(
      createElement(EmailTemplateForm, {
        templates: { "order.confirmed": emailTemplate },
        idempotencyKey: randomUUID(),
        previewValues: { storeName: "Tienda U4" },
      }),
    );

    expect(html).toContain(
      'name="variables" value="orderNumber,receiptUrl,storeName,totalCop,unsubscribeUrl"',
    );
    expect(html).toContain("Insertar Número de pedido");
    expect(html).not.toContain("Insertar Nombre del cliente");
    expect(html).toContain('sandbox=""');
    expect(html).toContain("Tienda U4");
    expect(html).toContain("[Número de pedido]");
    expect(html).toContain("Variables declaradas automáticamente");
    expect(html).not.toContain("Variables usadas, separadas por coma");
  });

  it("renderiza la cadena completa origen → destino al editar una redirección", () => {
    const html = renderToStaticMarkup(
      createElement(EditRedirectForm, {
        redirect: {
          id: randomUUID(),
          fromPath: "/antigua",
          toPath: "/intermedia",
          statusCode: 308,
          active: true,
        },
        edges: [{ id: "middle", fromPath: "/intermedia", toPath: "/destino-final", active: true }],
      }),
    );

    expect(html).toContain("Vista previa de la redirección");
    expect(html).toContain("/antigua → /intermedia → /destino-final");
    expect(html).toContain("2 saltos hasta /destino-final");
    expect(html).toContain('name="fromPath"');
    expect(html).toContain('name="toPath"');
  });
});
