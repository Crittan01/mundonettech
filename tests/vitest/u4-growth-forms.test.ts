import { randomUUID } from "node:crypto";

import type { LifecycleStepInput } from "../../packages/core/dist/index.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("../../apps/web/node_modules/next/navigation.js", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/admin/ui", () => ({ AdminConfirmDialog: () => null }));
vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/field-help-hint",
  async () => import("../../apps/web/components/forms/field-help-hint"),
);
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/numeric-utils",
  async () => import("../../apps/web/components/forms/numeric-utils"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock(
  "@/components/admin/growth-form-controls",
  async () => import("../../apps/web/components/admin/growth-form-controls"),
);
vi.mock(
  "@/components/admin/growth-token-inserter",
  async () => import("../../apps/web/components/admin/growth-token-inserter"),
);
vi.mock(
  "@/components/admin/growth-validation",
  async () => import("../../apps/web/components/admin/growth-validation"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-lifecycle", () => ({
  createJourneyAction: vi.fn(),
  createSegmentAction: vi.fn(),
  refreshSegmentAction: vi.fn(),
  transitionJourneyAction: vi.fn(),
  transitionSegmentAction: vi.fn(),
  updateJourneyAction: vi.fn(),
  updateSegmentAction: vi.fn(),
}));
vi.mock("@/lib/actions/admin-newsletter", () => ({
  unsubscribeNewsletterSubscriberAction: vi.fn(),
}));

import { AdminCharacterCount } from "../../apps/web/components/admin/admin-character-count";
import {
  JourneyEditorForm,
  JourneyStateButtons,
} from "../../apps/web/components/admin/lifecycle-forms";
import {
  NewsletterSubscriberFilters,
  newsletterFilterHref,
} from "../../apps/web/components/admin/newsletter-admin-forms";
import {
  SegmentEditorForm,
  SegmentStateButtons,
} from "../../apps/web/components/admin/segment-forms";

const activeSegment = { id: randomUUID(), name: "Clientes U4", status: "ACTIVE" };

function validStep(overrides: Partial<LifecycleStepInput> = {}): LifecycleStepInput {
  return {
    position: 0,
    offsetMinutes: 0,
    subject: "Bienvenida a {{storeName}}",
    htmlBody:
      '<p>Hola {{customerFirstName}}</p><a href="{{accountUrl}}">Cuenta</a><a href="{{unsubscribeUrl}}">Baja</a>',
    textBody: "Cuenta: {{accountUrl}}. Baja: {{unsubscribeUrl}}",
    variables: ["accountUrl", "customerFirstName", "storeName", "unsubscribeUrl"],
    ...overrides,
  };
}

function renderJourney(steps: LifecycleStepInput[] = [validStep()]): string {
  const journeyId = randomUUID();
  return renderToStaticMarkup(
    createElement(JourneyEditorForm, {
      journey: {
        id: journeyId,
        name: "Recorrido U4",
        description: "Validación de pasos",
        segmentId: activeSegment.id,
        version: 3,
        steps,
      },
      segments: [activeSegment],
    }),
  );
}

describe("U4 Crecimiento — render de formularios inteligentes", () => {
  it("renderiza segmentos con COP exacto, enteros estrictos, ayudas y sin unidades internas", () => {
    const html = renderToStaticMarkup(createElement(SegmentEditorForm));

    expect(html).toContain('name="minNetLtvCents" value=""');
    expect(html).toContain('name="maxNetLtvCents" value=""');
    expect(html).toContain('name="minFrequency" value=""');
    expect(html).toContain("Impacta en:");
    expect(html).toContain("consentimiento vigente");
    expect(html).not.toContain('name="minNetLtvCop"');
    expect(html).not.toContain('type="number"');
    expect(html).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
  });

  it("conserva valores de edición y expone errores cruzados accesibles", () => {
    const segmentId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(SegmentEditorForm, {
        segment: {
          id: segmentId,
          name: "Segmento inválido U4",
          description: "Revisión de rangos",
          version: 4,
          definition: {
            minFrequency: 10,
            maxFrequency: 5,
            minNetLtvCents: "20000",
            maxNetLtvCents: "12345",
            lastPurchaseWithinDays: 30,
            lastPurchaseOlderThanDays: 30,
            rfmClass: null,
          },
        },
      }),
    );

    expect(html).toContain(`name="segmentId" value="${segmentId}"`);
    expect(html).toContain('name="expectedVersion" value="4"');
    expect(html).toContain('name="minNetLtvCents" value="20000"');
    expect(html).toContain('name="maxNetLtvCents" value="12345"');
    expect(html).toContain("La frecuencia máxima debe ser igual o mayor");
    expect(html).toContain("El LTV máximo debe ser igual o mayor");
    expect(html).toContain("La ventana debe incluir al menos un día");
    expect(html).toContain("200");
    expect(html).toContain("123,45");
    expect(html).toContain('aria-invalid="true"');
  });

  it("monta los asistentes de tokens y serializa pasos sin campos de borrador para la acción", () => {
    const html = renderJourney();

    expect(html).toContain('name="stepsJson"');
    expect(html).toContain("offsetMinutes");
    expect(html).toContain("Insertar token en asunto");
    expect(html).toContain("Insertar token en HTML");
    expect(html).toContain("Insertar token en texto");
    expect(html).toContain('aria-label="Insertar Nombre de la tienda en asunto"');
    expect(html).toContain('aria-label="Insertar Baja de comunicaciones en HTML"');
    expect(html).toContain('name="offsetMinutesDraft" value="0"');
    expect(html).toContain("Espera desde la inscripción");
    expect(html).toContain("Al activar, definición y pasos quedan sellados");
    expect(html).not.toContain('type="number"');
    expect(html).not.toMatch(/centavos|\bbps\b|puntos básicos/i);
  });

  it("muestra errores inline y deja stepsJson vacío ante contenido inseguro", () => {
    const html = renderJourney([
      validStep({
        subject: "{{unknownToken}}",
        htmlBody: "<script>alert(1)</script>",
        textBody: "Sin baja",
      }),
    ]);

    expect(html).toContain("no está admitido");
    expect(html).toContain("contenido activo");
    expect(html).toContain('name="stepsJson" value=""');
    const missingUnsubscribe = renderJourney([
      validStep({ htmlBody: "<p>Sin baja</p>", textBody: "Sin baja" }),
    ]);
    expect(missingUnsubscribe).toContain("Incluye el token");
    expect(html).toContain('aria-invalid="true"');
  });

  it("marca una espera duplicada en el segundo paso y mantiene posiciones estables", () => {
    const html = renderJourney([validStep(), validStep({ position: 1, offsetMinutes: 0 })]);

    expect(html).toContain("La espera debe ser mayor que la del paso anterior");
    expect(html).toContain('name="stepsJson" value=""');
    expect(html).toContain("Paso 2");
    expect(html).toContain("Eliminar paso");
  });

  it("renderiza filtros de newsletter con contador y URLs cerradas y normalizadas", () => {
    const html = renderToStaticMarkup(
      createElement(NewsletterSubscriberFilters, { query: "", status: "ALL" }),
    );

    expect(html).toContain("Buscar suscriptores");
    expect(html).toContain("0/120");
    expect(html).toContain('<span class="sr-only"> caracteres</span>');
    expect(html).toContain("Estado de suscripción");
    expect(html).toContain("correos enmascarados");
    expect(newsletterFilterHref("  cliente@example.test  ", "ALL")).toBe(
      "/admin/newsletter?q=cliente%40example.test",
    );
    expect(newsletterFilterHref("", "SUBSCRIBED")).toBe("/admin/newsletter?estado=SUBSCRIBED");
    expect(newsletterFilterHref("", "ALL")).toBe("/admin/newsletter");
  });

  it("usa method=post en formularios de mutación y mantiene región viva en el insertador de tokens", () => {
    const segmentEditorHtml = renderToStaticMarkup(createElement(SegmentEditorForm));
    const segmentStateHtml = renderToStaticMarkup(
      createElement(SegmentStateButtons, {
        segment: { id: randomUUID(), version: 1, status: "ACTIVE" },
      }),
    );
    const journeyEditorHtml = renderJourney();
    const journeyStateHtml = renderToStaticMarkup(
      createElement(JourneyStateButtons, {
        journey: { id: randomUUID(), version: 1, status: "DRAFT" },
      }),
    );

    expect(segmentEditorHtml).toContain('method="post"');
    expect(segmentStateHtml).toContain('method="post"');
    expect(journeyEditorHtml).toContain('method="post"');
    expect(journeyStateHtml).toContain('method="post"');
    expect(journeyEditorHtml).toContain('role="status" aria-live="polite"');
  });

  it("no pisa mensajes locales de DurationInput cuando la espera aún está vacía antes de enviar", () => {
    const html = renderJourney([validStep({ offsetMinutes: -1 })]);

    expect(html).not.toContain("La espera debe estar entre 0 minutos y 365 días.");
    expect(html).not.toContain("La espera debe ser mayor que la del paso anterior.");
  });

  it("renderiza AdminCharacterCount con texto accesible y estilo destructivo al superar el límite", () => {
    const withinLimit = renderToStaticMarkup(
      createElement(AdminCharacterCount, {
        id: "counter-ok",
        current: 12,
        maximum: 120,
        className: "shrink-0",
      }),
    );
    const overLimit = renderToStaticMarkup(
      createElement(AdminCharacterCount, {
        id: "counter-over",
        length: 121,
        maximum: 120,
      }),
    );

    expect(withinLimit).toContain("12/120");
    expect(withinLimit).toContain('<span class="sr-only"> caracteres</span>');
    expect(withinLimit).toContain("text-muted-foreground");
    expect(withinLimit).toContain("shrink-0");
    expect(overLimit).toContain("121/120");
    expect(overLimit).toContain("text-destructive");
    expect(overLimit).toContain("font-medium");
  });
});
