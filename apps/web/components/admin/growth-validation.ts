import {
  hasUnsafeEmailHtml,
  normalizeLifecycleSteps,
  type LifecycleStepInput,
} from "@mundonettech/core";

import {
  growthTemplateBodyVariables,
  growthTemplateTokenError,
  growthTemplateVariables,
} from "./growth-template-tokens";

const maximumInt8 = 9_223_372_036_854_775_807n;
const singleLineControlPattern = /[\u0000-\u001f\u007f]/;
const textControlPattern = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export interface GrowthSegmentRangeValues {
  readonly minFrequency: string;
  readonly maxFrequency: string;
  readonly minNetLtvCents: string;
  readonly maxNetLtvCents: string;
  readonly lastPurchaseWithinDays: string;
  readonly lastPurchaseOlderThanDays: string;
}

export interface GrowthSegmentRangeErrors {
  readonly maxFrequency?: string;
  readonly maxNetLtvCents?: string;
  readonly lastPurchaseOlderThanDays?: string;
}

export interface GrowthLifecycleStepErrors {
  readonly offsetMinutes?: string;
  readonly subject?: string;
  readonly htmlBody?: string;
  readonly textBody?: string;
  readonly unsubscribe?: string;
}

function optionalInteger(
  value: string,
  minimum: number,
  maximum: number,
): number | null | undefined {
  if (!value) return null;
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : undefined;
}

function optionalCents(value: string): bigint | null | undefined {
  if (!value) return null;
  if (!/^(?:0|[1-9][0-9]{0,18})$/.test(value)) return undefined;
  const parsed = BigInt(value);
  return parsed <= maximumInt8 ? parsed : undefined;
}

export function growthNameError(value: string): string | undefined {
  if (singleLineControlPattern.test(value)) {
    return "Usa texto en una sola línea, sin caracteres de control.";
  }
  const length = value.trim().length;
  return length >= 2 && length <= 120
    ? undefined
    : "El nombre debe tener entre 2 y 120 caracteres.";
}

export function growthDescriptionError(value: string): string | undefined {
  if (textControlPattern.test(value)) return "La descripción contiene caracteres no permitidos.";
  return value.trim().length <= 500 ? undefined : "La descripción no puede superar 500 caracteres.";
}

export function growthSegmentRangeErrors(
  values: GrowthSegmentRangeValues,
): GrowthSegmentRangeErrors {
  const minFrequency = optionalInteger(values.minFrequency, 0, 2_147_483_647);
  const maxFrequency = optionalInteger(values.maxFrequency, 0, 2_147_483_647);
  const minLtv = optionalCents(values.minNetLtvCents);
  const maxLtv = optionalCents(values.maxNetLtvCents);
  const withinDays = optionalInteger(values.lastPurchaseWithinDays, 1, 36_500);
  const olderThanDays = optionalInteger(values.lastPurchaseOlderThanDays, 0, 36_500);
  return {
    ...(minFrequency !== null &&
    minFrequency !== undefined &&
    maxFrequency !== null &&
    maxFrequency !== undefined &&
    minFrequency > maxFrequency
      ? { maxFrequency: "La frecuencia máxima debe ser igual o mayor que la mínima." }
      : {}),
    ...(minLtv !== null &&
    minLtv !== undefined &&
    maxLtv !== null &&
    maxLtv !== undefined &&
    minLtv > maxLtv
      ? { maxNetLtvCents: "El LTV máximo debe ser igual o mayor que el mínimo." }
      : {}),
    ...(withinDays !== null &&
    withinDays !== undefined &&
    olderThanDays !== null &&
    olderThanDays !== undefined &&
    olderThanDays >= withinDays
      ? {
          lastPurchaseOlderThanDays:
            "La ventana debe incluir al menos un día: este valor debe ser menor que el límite de compra reciente.",
        }
      : {}),
  };
}

function requiredSingleLineError(value: string, maximum: number): string | undefined {
  if (!value.trim()) return "Este campo es obligatorio.";
  if (value.trim() !== value) return "Retira los espacios al inicio y al final.";
  if (value.length > maximum) return `No puede superar ${maximum} caracteres.`;
  return singleLineControlPattern.test(value)
    ? "Usa texto en una sola línea, sin caracteres de control."
    : undefined;
}

function requiredBodyError(value: string, maximum: number): string | undefined {
  if (!value.trim()) return "Este campo es obligatorio.";
  if (value.trim() !== value) return "Retira los espacios al inicio y al final.";
  if (value.length > maximum) return `No puede superar ${maximum} caracteres.`;
  return textControlPattern.test(value)
    ? "El contenido tiene caracteres no permitidos."
    : undefined;
}

export function growthLifecycleStepErrors(
  step: LifecycleStepInput,
  previousOffsetMinutes?: number,
): GrowthLifecycleStepErrors {
  const offsetMinutes = !Number.isInteger(step.offsetMinutes)
    ? "Ingresa una duración exacta en minutos."
    : step.offsetMinutes < 0 || step.offsetMinutes > 525_600
      ? "La espera debe estar entre 0 minutos y 365 días."
      : previousOffsetMinutes !== undefined && step.offsetMinutes <= previousOffsetMinutes
        ? "La espera debe ser mayor que la del paso anterior."
        : undefined;
  const subject =
    requiredSingleLineError(step.subject, 200) ?? growthTemplateTokenError(step.subject);
  const htmlBody =
    requiredBodyError(step.htmlBody, 50_000) ??
    (hasUnsafeEmailHtml(step.htmlBody)
      ? "El HTML contiene contenido activo o una URL insegura. Retíralo antes de guardar."
      : growthTemplateTokenError(step.htmlBody));
  const textBody =
    requiredBodyError(step.textBody, 20_000) ?? growthTemplateTokenError(step.textBody);
  const unsubscribe = growthTemplateBodyVariables(step).includes("unsubscribeUrl")
    ? undefined
    : "Incluye el token {{unsubscribeUrl}} en el HTML o en la versión de texto.";
  return {
    ...(offsetMinutes ? { offsetMinutes } : {}),
    ...(subject ? { subject } : {}),
    ...(htmlBody ? { htmlBody } : {}),
    ...(textBody ? { textBody } : {}),
    ...(unsubscribe ? { unsubscribe } : {}),
  };
}

export function hasGrowthLifecycleStepErrors(errors: GrowthLifecycleStepErrors): boolean {
  return Object.values(errors).some((error) => error !== undefined);
}

export function serializeGrowthLifecycleSteps(steps: readonly LifecycleStepInput[]): string {
  try {
    return JSON.stringify(
      normalizeLifecycleSteps(
        steps.map((step, position) => ({
          ...step,
          position,
          variables: growthTemplateVariables(step),
        })),
      ),
    );
  } catch {
    return "";
  }
}

export function growthLifecycleDurationExternalError(
  offsetMinutes: number,
  previousOffsetMinutes: number | undefined,
  attemptedSubmit: boolean,
): string | undefined {
  if (
    previousOffsetMinutes !== undefined &&
    Number.isInteger(offsetMinutes) &&
    offsetMinutes >= 0 &&
    offsetMinutes <= previousOffsetMinutes
  ) {
    return "La espera debe ser mayor que la del paso anterior.";
  }
  if (attemptedSubmit && offsetMinutes < 0) {
    return "La espera debe estar entre 0 minutos y 365 días.";
  }
  return undefined;
}

export function formatGrowthDurationMinutes(totalMinutes: number): string {
  if (!Number.isInteger(totalMinutes) || totalMinutes <= 0) {
    return "Inmediato";
  }
  const days = Math.floor(totalMinutes / 1440);
  const remainingAfterDays = totalMinutes % 1440;
  const hours = Math.floor(remainingAfterDays / 60);
  const minutes = remainingAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(days === 1 ? "1 día" : `${days} días`);
  if (hours > 0) parts.push(hours === 1 ? "1 hora" : `${hours} horas`);
  if (minutes > 0) parts.push(minutes === 1 ? "1 minuto" : `${minutes} minutos`);
  const [first, second, third] = parts;
  if (!first) return "Inmediato";
  if (!second) return first;
  if (!third) return `${first} y ${second}`;
  return `${first}, ${second} y ${third}`;
}

export function growthNewsletterQueryError(value: string): string | undefined {
  if (value.length > 120) return "La búsqueda no puede superar 120 caracteres.";
  return singleLineControlPattern.test(value)
    ? "Busca sin saltos de línea ni caracteres de control."
    : undefined;
}
