import type { LifecycleStepInput } from "../../packages/core/dist/index.js";
import { describe, expect, it } from "vitest";

import {
  growthTemplateTokenCatalog,
  growthTemplateTokenError,
  growthTemplateVariables,
  insertGrowthTemplateToken,
} from "../../apps/web/components/admin/growth-template-tokens";
import {
  formatGrowthDurationMinutes,
  growthDescriptionError,
  growthLifecycleDurationExternalError,
  growthLifecycleStepErrors,
  growthNameError,
  growthNewsletterQueryError,
  growthSegmentRangeErrors,
  hasGrowthLifecycleStepErrors,
  serializeGrowthLifecycleSteps,
  type GrowthSegmentRangeValues,
} from "../../apps/web/components/admin/growth-validation";

const validRanges: GrowthSegmentRangeValues = {
  minFrequency: "1",
  maxFrequency: "10",
  minNetLtvCents: "12345",
  maxNetLtvCents: "20000",
  lastPurchaseWithinDays: "30",
  lastPurchaseOlderThanDays: "15",
};

function validStep(overrides: Partial<LifecycleStepInput> = {}): LifecycleStepInput {
  return {
    position: 0,
    offsetMinutes: 0,
    subject: "Hola {{customerFirstName}}",
    htmlBody:
      '<p>Hola {{customerFirstName}}, visita {{storeName}}.</p><a href="{{accountUrl}}">Cuenta</a><a href="{{unsubscribeUrl}}">Baja</a>',
    textBody: "Hola {{customerFirstName}}. Cuenta: {{accountUrl}}. Baja: {{unsubscribeUrl}}",
    variables: ["accountUrl", "customerFirstName", "storeName", "unsubscribeUrl"],
    ...overrides,
  };
}

describe("U4 Crecimiento — catálogo e inserción de tokens", () => {
  it("expone exactamente los cuatro tokens canónicos con guía para los tres contextos", () => {
    expect(growthTemplateTokenCatalog.map((token) => token.name).sort()).toEqual([
      "accountUrl",
      "customerFirstName",
      "storeName",
      "unsubscribeUrl",
    ]);
    for (const token of growthTemplateTokenCatalog) {
      expect(token.guidance.subject.length).toBeGreaterThan(10);
      expect(token.guidance.html.length).toBeGreaterThan(10);
      expect(token.guidance.text.length).toBeGreaterThan(10);
    }
  });

  it("inserta en el cursor y devuelve la posición de foco posterior al token", () => {
    expect(
      insertGrowthTemplateToken({
        value: "Hola tienda",
        selectionStart: 5,
        selectionEnd: 5,
        token: "customerFirstName",
      }),
    ).toEqual({ value: "Hola {{customerFirstName}}tienda", caretPosition: 26 });
  });

  it("reemplaza la selección completa y admite selección invertida o límites del navegador", () => {
    expect(
      insertGrowthTemplateToken({
        value: "Hola tienda",
        selectionStart: 11,
        selectionEnd: 5,
        token: "storeName",
      }).value,
    ).toBe("Hola {{storeName}}");
    expect(
      insertGrowthTemplateToken({
        value: "abc",
        selectionStart: 99,
        selectionEnd: 99,
        token: "accountUrl",
      }),
    ).toEqual({ value: "abc{{accountUrl}}", caretPosition: 17 });
  });

  it.each(["unknownToken", "{{storeName}}", "store.name"])(
    "rechaza un token fuera del catálogo: %s",
    (token) => {
      expect(() =>
        insertGrowthTemplateToken({ value: "", selectionStart: 0, selectionEnd: 0, token }),
      ).toThrow(RangeError);
    },
  );

  it.each([
    [-1, 0],
    [0, -1],
    [1.5, 1.5],
  ])("rechaza selecciones no enteras o negativas: %j", (selectionStart, selectionEnd) => {
    expect(() =>
      insertGrowthTemplateToken({
        value: "abc",
        selectionStart,
        selectionEnd,
        token: "storeName",
      }),
    ).toThrow(RangeError);
  });

  it("distingue tokens válidos, desconocidos y mal formados", () => {
    expect(growthTemplateTokenError("Hola {{storeName}}")).toBeUndefined();
    expect(growthTemplateTokenError("{{unknownToken}}")).toContain("no está admitido");
    expect(growthTemplateTokenError("{{storeName}")).toContain("mal formado");
    expect(growthTemplateTokenError("{{store-name}}")).toContain("mal formado");
  });

  it("deriva variables únicas y ordenadas desde asunto, HTML y texto", () => {
    expect(
      growthTemplateVariables(validStep({ subject: "{{storeName}} y {{storeName}}" })),
    ).toEqual(["accountUrl", "customerFirstName", "storeName", "unsubscribeUrl"]);
  });
});

describe("U4 Crecimiento — validación de segmentos y newsletter", () => {
  it("acepta nombres y descripciones compatibles con el servidor", () => {
    expect(growthNameError("Clientes destacados")).toBeUndefined();
    expect(growthDescriptionError("Comunicación de reactivación consentida.")).toBeUndefined();
    expect(growthDescriptionError("")).toBeUndefined();
  });

  it.each(["", "A", " A ", "A\nB", `A\u0000B`, ` ${"A".repeat(121)} `])(
    "rechaza nombres inválidos: %j",
    (value) => {
      expect(growthNameError(value)).toBeTruthy();
    },
  );

  it("rechaza controles en descripción y búsqueda sin impedir filtros normales", () => {
    expect(growthDescriptionError("Finalidad\u0000oculta")).toBeTruthy();
    expect(growthNewsletterQueryError("cliente@example.test")).toBeUndefined();
    expect(growthNewsletterQueryError("newsletter footer")).toBeUndefined();
    expect(growthNewsletterQueryError("A".repeat(120))).toBeUndefined();
    expect(growthNewsletterQueryError("A".repeat(121))).toContain("120");
    expect(growthNewsletterQueryError("dos\nlíneas")).toContain("sin saltos de línea");
  });

  it("acepta rangos abiertos y valores exactos sin convertir dinero a float", () => {
    expect(growthSegmentRangeErrors(validRanges)).toEqual({});
    expect(
      growthSegmentRangeErrors({
        minFrequency: "",
        maxFrequency: "",
        minNetLtvCents: "",
        maxNetLtvCents: "",
        lastPurchaseWithinDays: "",
        lastPurchaseOlderThanDays: "",
      }),
    ).toEqual({});
  });

  it("bloquea frecuencia y LTV invertidos, incluso por encima del entero seguro de Number", () => {
    expect(
      growthSegmentRangeErrors({ ...validRanges, minFrequency: "11", maxFrequency: "10" })
        .maxFrequency,
    ).toContain("frecuencia máxima");
    expect(
      growthSegmentRangeErrors({
        ...validRanges,
        minNetLtvCents: "9007199254740993",
        maxNetLtvCents: "9007199254740992",
      }).maxNetLtvCents,
    ).toContain("LTV máximo");
  });

  it("exige una ventana de recencia con al menos un día", () => {
    expect(
      growthSegmentRangeErrors({
        ...validRanges,
        lastPurchaseWithinDays: "30",
        lastPurchaseOlderThanDays: "30",
      }).lastPurchaseOlderThanDays,
    ).toContain("al menos un día");
    expect(
      growthSegmentRangeErrors({
        ...validRanges,
        lastPurchaseWithinDays: "30",
        lastPurchaseOlderThanDays: "31",
      }).lastPurchaseOlderThanDays,
    ).toBeTruthy();
  });
});

describe("U4 Crecimiento — pasos Lifecycle", () => {
  it("acepta un paso canónico y conserva la serialización normalizada del dominio", () => {
    const step = validStep();
    expect(hasGrowthLifecycleStepErrors(growthLifecycleStepErrors(step))).toBe(false);
    const serialized = serializeGrowthLifecycleSteps([step]);
    expect(serialized).not.toBe("");
    const parsed = JSON.parse(serialized) as LifecycleStepInput[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      position: 0,
      offsetMinutes: 0,
      variables: ["accountUrl", "customerFirstName", "storeName", "unsubscribeUrl"],
    });
  });

  it("recalcula variables después de editar tokens en lugar de conservar metadatos obsoletos", () => {
    const edited = validStep({
      subject: "Aviso de privacidad",
      htmlBody: '<p><a href="{{unsubscribeUrl}}">Baja</a></p>',
      textBody: "Baja: {{unsubscribeUrl}}",
    });
    const serialized = serializeGrowthLifecycleSteps([edited]);
    expect(serialized).not.toBe("");
    const parsed = JSON.parse(serialized) as LifecycleStepInput[];
    expect(parsed[0]?.variables).toEqual(["unsubscribeUrl"]);
  });

  it("reindexa posiciones obsoletas después de eliminar un paso", () => {
    const serialized = serializeGrowthLifecycleSteps([validStep({ position: 7 })]);
    expect(serialized).not.toBe("");
    const parsed = JSON.parse(serialized) as LifecycleStepInput[];
    expect(parsed[0]?.position).toBe(0);
  });

  it("rechaza esperas no enteras, fuera de rango o no crecientes", () => {
    expect(growthLifecycleStepErrors(validStep({ offsetMinutes: 1.5 })).offsetMinutes).toBeTruthy();
    expect(growthLifecycleStepErrors(validStep({ offsetMinutes: -1 })).offsetMinutes).toBeTruthy();
    expect(
      growthLifecycleStepErrors(validStep({ offsetMinutes: 525_601 })).offsetMinutes,
    ).toBeTruthy();
    expect(growthLifecycleStepErrors(validStep({ offsetMinutes: 60 }), 60).offsetMinutes).toContain(
      "mayor",
    );
    expect(growthLifecycleStepErrors(validStep({ offsetMinutes: 30 }), 60).offsetMinutes).toContain(
      "mayor",
    );
  });

  it("detecta HTML activo, tokens desconocidos y baja ausente antes de enviar", () => {
    const step = validStep({
      subject: "{{unknownToken}}",
      htmlBody: "<script>alert(1)</script>",
      textBody: "Contenido sin mecanismo de baja",
    });
    const errors = growthLifecycleStepErrors(step);
    expect(errors.subject).toContain("no está admitido");
    expect(errors.htmlBody).toContain("contenido activo");
    expect(errors.unsubscribe).toContain("unsubscribeUrl");
    expect(serializeGrowthLifecycleSteps([step])).toBe("");
  });

  it("bloquea tokens mal formados, espacios sobrantes y pasos no consecutivos al serializar", () => {
    expect(growthLifecycleStepErrors(validStep({ subject: " {{storeName}}" })).subject).toContain(
      "espacios",
    );
    expect(growthLifecycleStepErrors(validStep({ textBody: "{{accountUrl}" })).textBody).toContain(
      "mal formado",
    );
    expect(
      serializeGrowthLifecycleSteps([validStep(), validStep({ position: 1, offsetMinutes: 0 })]),
    ).toBe("");
  });

  it("formatea duraciones de pasos en lenguaje humano sin minutos crudos", () => {
    expect(formatGrowthDurationMinutes(0)).toBe("Inmediato");
    expect(formatGrowthDurationMinutes(-5)).toBe("Inmediato");
    expect(formatGrowthDurationMinutes(1)).toBe("1 minuto");
    expect(formatGrowthDurationMinutes(45)).toBe("45 minutos");
    expect(formatGrowthDurationMinutes(60)).toBe("1 hora");
    expect(formatGrowthDurationMinutes(120)).toBe("2 horas");
    expect(formatGrowthDurationMinutes(90)).toBe("1 hora y 30 minutos");
    expect(formatGrowthDurationMinutes(1440)).toBe("1 día");
    expect(formatGrowthDurationMinutes(43_200)).toBe("30 días");
    expect(formatGrowthDurationMinutes(1800)).toBe("1 día y 6 horas");
    expect(formatGrowthDurationMinutes(1590)).toBe("1 día, 2 horas y 30 minutos");
  });

  it("limita el error externo de DurationInput al orden entre pasos y fallback al enviar", () => {
    expect(growthLifecycleDurationExternalError(-1, undefined, false)).toBeUndefined();
    expect(growthLifecycleDurationExternalError(-1, 60, false)).toBeUndefined();
    expect(growthLifecycleDurationExternalError(-1, 60, true)).toContain("0 minutos y 365 días");
    expect(growthLifecycleDurationExternalError(60, 60, false)).toContain("mayor");
    expect(growthLifecycleDurationExternalError(30, 60, false)).toContain("mayor");
    expect(growthLifecycleDurationExternalError(0, 0, false)).toContain("mayor");
    expect(growthLifecycleDurationExternalError(1440, 60, false)).toBeUndefined();
    expect(growthLifecycleDurationExternalError(0, undefined, false)).toBeUndefined();
  });
});
