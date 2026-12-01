export const couponValidityErrorMessage =
  "La fecha y hora de fin deben ser posteriores a la fecha y hora de inicio.";

const localDateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function couponValidityError(startsAt: string, endsAt: string): string | null {
  if (!startsAt || !endsAt) return null;
  if (!localDateTimePattern.test(startsAt) || !localDateTimePattern.test(endsAt)) return null;
  return endsAt > startsAt ? null : couponValidityErrorMessage;
}
