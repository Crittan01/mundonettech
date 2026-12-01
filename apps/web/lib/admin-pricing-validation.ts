export const couponValidityErrorMessage =
  "La fecha y hora de fin deben ser posteriores a la fecha y hora de inicio.";

const localDateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function couponValidityError(startsAt: string, endsAt: string): string | null {
  if (!startsAt || !endsAt) return null;
  if (!localDateTimePattern.test(startsAt) || !localDateTimePattern.test(endsAt)) return null;
  return endsAt > startsAt ? null : couponValidityErrorMessage;
}

export function bundleDiscountError(priceCents: string, discountCents: string): string | undefined {
  const discount = discountCents.trim();
  if (!discount || !/^[0-9]+$/.test(discount)) return undefined;
  const discountValue = BigInt(discount);
  if (discountValue === 0n) return undefined;
  const price = priceCents.trim();
  if (!price) {
    return "Para aplicar un descuento debes definir un precio base del paquete.";
  }
  if (!/^[0-9]+$/.test(price)) return undefined;
  if (discountValue > BigInt(price)) {
    return "El descuento no puede superar el precio base del paquete.";
  }
  return undefined;
}
