"use server";

import { createHash } from "node:crypto";

import {
  CartNotFoundError,
  CartService,
  CartStateError,
  CartStockError,
  consumeOperationRateLimit,
  OperationRateLimitError,
} from "@mundonettech/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { actionError, actionSuccess, closedFormObject, type ActionState } from "@/lib/action-state";
import {
  cartForMutation,
  claimAssistedCart,
  existingCartReference,
  setCartQuantityHintCookie,
} from "@/lib/cart";
import { cartMutationMessage } from "@/lib/cart-errors";
import { getDatabase } from "@/lib/db";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const quantitySchema = z
  .string()
  .regex(/^[0-9]{1,7}$/)
  .transform(Number)
  .pipe(z.number().int().min(0).max(1_000_000));
const uuidSchema = z.string().uuid();
const couponCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/);

function service(): CartService {
  return new CartService(getDatabase());
}

function boundedValues(entries: Record<string, string>, maxLen = 64): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries).map(([key, value]) => [key, value.slice(0, maxLen)]),
  );
}

async function consumeCartBudget(
  reference: { readonly accessTokenHash: Uint8Array<ArrayBuffer> } | null,
  creating: boolean,
): Promise<void> {
  const security = await getRequestSecurityContext();
  const db = getDatabase();
  await consumeOperationRateLimit(db, {
    operation: "cart.mutation.ip",
    subject: { type: "IP" },
    ipHash: security.ipHash,
    limit: 60,
    windowSeconds: 60,
  });
  if (creating) {
    await consumeOperationRateLimit(db, {
      operation: "cart.create.ip",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: 12,
      windowSeconds: 900,
    });
  } else if (reference) {
    await consumeOperationRateLimit(db, {
      operation: "cart.mutation.subject",
      subject: {
        type: "SUBJECT",
        subjectHash: createHash("sha256").update(reference.accessTokenHash).digest(),
      },
      ipHash: security.ipHash,
      limit: 60,
      windowSeconds: 60,
    });
  }
}

async function perform(
  values: Record<string, string>,
  operation: () => Promise<
    { readonly items: ReadonlyArray<{ readonly quantity: number }> } | unknown
  >,
  success: string,
  options: { readonly allowCreate?: boolean } = {},
): Promise<ActionState> {
  try {
    const reference = await existingCartReference();
    await consumeCartBudget(reference, options.allowCreate === true && reference === null);
    const result = await operation();
    if (
      typeof result === "object" &&
      result !== null &&
      "items" in result &&
      Array.isArray(result.items)
    ) {
      const count = result.items.reduce(
        (sum: number, item: { readonly quantity?: unknown }) =>
          sum + (typeof item.quantity === "number" ? item.quantity : 0),
        0,
      );
      await setCartQuantityHintCookie(count);
    }
    revalidatePath("/carrito");
    return actionSuccess(success);
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return {
        ...actionError(
          `Realizaste varias operaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
          boundedValues(values),
        ),
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    if (
      error instanceof CartStockError ||
      error instanceof CartStateError ||
      error instanceof CartNotFoundError
    ) {
      revalidatePath("/carrito");
    }
    return actionError(cartMutationMessage(error, "customer"), boundedValues(values));
  }
}

export async function addCartVariantAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["variantId", "quantity"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const values = boundedValues({
    variantId: raw.variantId ?? "",
    quantity: raw.quantity ?? "1",
  });
  const parsed = z.object({ variantId: uuidSchema, quantity: quantitySchema }).safeParse({
    variantId: raw.variantId ?? "",
    quantity: raw.quantity || "1",
  });
  if (!parsed.success || parsed.data.quantity < 1)
    return actionError("Selecciona una variante y una cantidad válida.", values);
  return perform(
    values,
    async () => {
      const reference = await cartForMutation();
      return service().addVariant(reference, parsed.data.variantId, parsed.data.quantity);
    },
    "Producto añadido a tu carrito con precio y disponibilidad vigentes.",
    { allowCreate: true },
  );
}

export async function addCartBundleAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["bundleId", "quantity"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const values = boundedValues({
    bundleId: raw.bundleId ?? "",
    quantity: raw.quantity ?? "1",
  });
  const parsed = z.object({ bundleId: uuidSchema, quantity: quantitySchema }).safeParse({
    bundleId: raw.bundleId ?? "",
    quantity: raw.quantity || "1",
  });
  if (!parsed.success || parsed.data.quantity < 1)
    return actionError("Selecciona un paquete y una cantidad válida.", values);
  return perform(
    values,
    async () => {
      const reference = await cartForMutation();
      return service().addBundle(reference, parsed.data.bundleId, parsed.data.quantity);
    },
    "Paquete añadido con todos sus componentes y precio vigente.",
    { allowCreate: true },
  );
}

async function requiredCartReference() {
  const reference = await existingCartReference();
  if (!reference) throw new CartNotFoundError("Active cart not found.");
  return reference;
}

export async function updateCartQuantityAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["itemId", "bundleId", "quantity"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const values = boundedValues({
    itemId: raw.itemId ?? "",
    bundleId: raw.bundleId ?? "",
    quantity: raw.quantity ?? "",
  });
  const parsed = z
    .object({
      itemId: uuidSchema,
      bundleId: z.union([uuidSchema, z.literal("")]),
      quantity: quantitySchema,
    })
    .safeParse({
      itemId: raw.itemId ?? "",
      bundleId: raw.bundleId ?? "",
      quantity: raw.quantity ?? "",
    });
  if (!parsed.success) return actionError("Ingresa una cantidad entera válida.", values);
  return perform(
    values,
    async () => {
      const reference = await requiredCartReference();
      if (parsed.data.bundleId) {
        return service().setBundleQuantity(reference, parsed.data.bundleId, parsed.data.quantity);
      }
      return service().setVariantQuantity(reference, parsed.data.itemId, parsed.data.quantity);
    },
    "Cantidad actualizada y totales recalculados.",
  );
}

export async function removeCartItemAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["itemId"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const values = boundedValues({ itemId: raw.itemId ?? "" });
  const parsed = uuidSchema.safeParse(raw.itemId ?? "");
  if (!parsed.success) return actionError("La línea del carrito no es válida.", values);
  return perform(
    values,
    async () => service().removeItem(await requiredCartReference(), parsed.data),
    "Producto o paquete eliminado.",
  );
}

export async function clearCartAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, []);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  return perform(
    {},
    async () => service().clear(await requiredCartReference()),
    "Carrito vaciado y cupón liberado.",
  );
}

export async function applyCartCouponAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["code"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const code = (raw.code ?? "").trim();
  const values = boundedValues({ code }, 64);
  const parsed = couponCodeSchema.safeParse(code);
  if (!parsed.success) {
    return actionError(
      "Ingresa un código de cupón válido (entre 2 y 64 letras, números o guiones).",
      values,
    );
  }
  return perform(
    values,
    async () => service().applyCoupon(await requiredCartReference(), parsed.data),
    "Cupón aplicado y descuento actualizado en tu resumen.",
  );
}

export async function removeCartCouponAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, []);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  return perform(
    {},
    async () => service().removeCoupon(await requiredCartReference()),
    "Cupón retirado de tu carrito.",
  );
}

export async function claimAssistedCartAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const raw = closedFormObject(formData, ["token", "origin"]);
  if (!raw) return actionError("La solicitud contiene campos no permitidos.");
  const values = raw.origin !== undefined ? boundedValues({ origin: raw.origin }, 64) : {};
  const token = raw.token ?? "";
  try {
    await consumeCartBudget(null, true);
    await claimAssistedCart(token);
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return {
        ...actionError(
          `Realizaste varias operaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
          values,
        ),
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    return actionError(cartMutationMessage(error, "customer"), values);
  }
  redirect("/carrito?venta-asistida=aceptada");
}
