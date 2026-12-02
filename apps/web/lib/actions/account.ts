"use server";

import {
  AccountError,
  CartService,
  CartStateError,
  CartStockError,
  CartValidationError,
  CatalogEngagementError,
  type CustomerDocumentType,
} from "@mundonettech/db";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { accountService } from "@/lib/account";
import { cartForMutation, setCartQuantityHintCookie } from "@/lib/cart";
import { getDatabase } from "@/lib/db";
import { catalogEngagementService } from "@/lib/engagement";
import {
  actionError,
  actionSuccess,
  closedFormObject,
  formSnapshot,
  type ActionState,
} from "@/lib/action-state";
import { normalizePhoneE164, phoneInputPattern } from "@/lib/form-validation";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { clearActivityCookies, clearCustomerCartCookie } from "@/lib/security/activity-cookies";
import { requireCustomerPage } from "@/lib/security/customer-auth";
import { clearCustomerAuthRequest } from "@/lib/security/customer-auth-request";
import { clearGuestOrderSession } from "@/lib/security/guest-order-access";
import { clearReferralCode } from "@/lib/security/referral";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const profileFields = [
  "expectedUpdatedAt",
  "givenName",
  "familyName",
  "phoneE164",
  "documentType",
  "documentNumber",
  "marketingEmail",
  "advertising",
] as const;
const addressFields = [
  "addressId",
  "expectedUpdatedAt",
  "label",
  "recipientName",
  "phoneE164",
  "departmentCode",
  "municipalityCode",
  "addressLine1",
  "addressLine2",
  "neighborhood",
  "postalCode",
  "deliveryNotes",
  "isDefault",
] as const;

const phoneValidationMessage =
  "Ingresa un teléfono válido en Colombia (10 dígitos) o formato internacional (+57…).";

const requiredPhoneSchema = z
  .string()
  .trim()
  .min(8, phoneValidationMessage)
  .max(24, phoneValidationMessage)
  .regex(phoneInputPattern, phoneValidationMessage)
  .transform((value, ctx) => {
    try {
      return normalizePhoneE164(value);
    } catch {
      ctx.addIssue({ code: "custom", message: phoneValidationMessage });
      return z.NEVER;
    }
  });

const optionalPhoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === "") return "";
    const parsed = requiredPhoneSchema.safeParse(value);
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        message: parsed.error.issues[0]?.message ?? phoneValidationMessage,
      });
      return z.NEVER;
    }
    return parsed.data;
  });

type ProfileDocumentType = "CC" | "NIT" | "CE" | "TI" | "PP";
const profileDocumentTypeCodes = {
  CC: "13",
  NIT: "31",
  CE: "22",
  TI: "12",
  PP: "41",
} as const satisfies Record<ProfileDocumentType, CustomerDocumentType>;

const nitWeights = [71, 67, 59, 53, 47, 43, 41, 37, 29, 23, 19, 17, 13, 7, 3] as const;

function profileNitVerificationDigit(base: string): string | null {
  if (!/^\d{6,10}$/.test(base)) return null;
  const weights = nitWeights.slice(-base.length);
  let sum = 0;
  for (const [index, digit] of Array.from(base).entries()) {
    const weight = weights[index];
    if (weight === undefined) return null;
    sum += Number(digit) * weight;
  }
  const remainder = sum % 11;
  return String(remainder > 1 ? 11 - remainder : remainder);
}

const profileSchema = z
  .object({
    expectedUpdatedAt: z.string().max(64),
    givenName: z.string().trim().max(100, "Máximo 100 caracteres."),
    familyName: z.string().trim().max(100, "Máximo 100 caracteres."),
    phoneE164: optionalPhoneSchema,
    documentType: z.enum(["", "CC", "NIT", "CE", "TI", "PP"], {
      error: "Selecciona un tipo de documento válido.",
    }),
    documentNumber: z.string().trim().max(30, "Máximo 30 caracteres."),
    marketingEmail: z.boolean(),
    advertising: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (!value.documentType && !value.documentNumber) return;
    if (!value.documentType) {
      ctx.addIssue({
        code: "custom",
        path: ["documentType"],
        message: "Selecciona el tipo de documento.",
      });
    }
    if (!value.documentNumber) {
      ctx.addIssue({
        code: "custom",
        path: ["documentNumber"],
        message: "Ingresa el número de documento o deja ambos campos vacíos.",
      });
    }
    if (!value.documentType || !value.documentNumber) return;
    if (value.documentType === "CC" || value.documentType === "TI") {
      if (!/^\d{6,10}$/.test(value.documentNumber)) {
        ctx.addIssue({
          code: "custom",
          path: ["documentNumber"],
          message: "Ingresa entre 6 y 10 dígitos, sin espacios ni símbolos.",
        });
      }
      return;
    }
    if (value.documentType === "CE" || value.documentType === "PP") {
      if (!/^[A-Z0-9]{3,30}$/.test(value.documentNumber)) {
        ctx.addIssue({
          code: "custom",
          path: ["documentNumber"],
          message: "Usa de 3 a 30 letras o números, sin espacios ni símbolos.",
        });
      }
      return;
    }
    const match = /^(\d{6,10})-(\d)$/.exec(value.documentNumber);
    if (!match?.[1] || !match[2]) {
      ctx.addIssue({
        code: "custom",
        path: ["documentNumber"],
        message: "Ingresa un NIT de 6 a 10 dígitos y su dígito de verificación.",
      });
      return;
    }
    const expectedDigit = profileNitVerificationDigit(match[1]);
    if (expectedDigit !== match[2]) {
      ctx.addIssue({
        code: "custom",
        path: ["documentNumber"],
        message: `El dígito de verificación esperado es ${expectedDigit}.`,
      });
    }
  });

const addressSchema = z.object({
  addressId: z.union([z.literal(""), z.string().uuid()]),
  expectedUpdatedAt: z.string().max(64),
  label: z
    .string()
    .trim()
    .min(2, "Ingresa un nombre de al menos 2 caracteres.")
    .max(80, "Máximo 80 caracteres."),
  recipientName: z
    .string()
    .trim()
    .min(2, "Ingresa el nombre de quien recibe.")
    .max(200, "Máximo 200 caracteres."),
  phoneE164: requiredPhoneSchema,
  departmentCode: z.string().regex(/^[0-9]{2}$/, "Selecciona un departamento válido."),
  municipalityCode: z.string().regex(/^[0-9]{5}$/, "Selecciona un municipio válido."),
  addressLine1: z
    .string()
    .trim()
    .min(3, "Ingresa una dirección de al menos 3 caracteres.")
    .max(200, "Máximo 200 caracteres."),
  addressLine2: z.string().trim().max(200, "Máximo 200 caracteres."),
  neighborhood: z.string().trim().max(120, "Máximo 120 caracteres."),
  postalCode: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || /^[0-9]{6}$/.test(value),
      "El código postal debe tener exactamente 6 dígitos.",
    ),
  deliveryNotes: z.string().trim().max(500, "Máximo 500 caracteres."),
  isDefault: z.boolean(),
});

function revalidateAccount(): void {
  revalidatePath("/mi-cuenta");
  revalidatePath("/mi-cuenta/beneficios");
  revalidatePath("/mi-cuenta/direcciones");
  revalidatePath("/mi-cuenta/favoritos");
  revalidatePath("/mi-cuenta/pedidos");
  revalidatePath("/mi-cuenta/privacidad");
}

function isNextRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT")
  );
}

function failure(error: unknown, values: Record<string, string>): ActionState {
  if (isNextRedirect(error)) throw error;
  if (error instanceof z.ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = typeof issue.path[0] === "string" ? issue.path[0] : "";
      if (key) {
        fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
      }
    }
    const base = actionError(
      "Revisa los campos: hay datos incompletos o con formato inválido.",
      values,
    );
    return Object.keys(fieldErrors).length > 0 ? { ...base, fieldErrors } : base;
  }
  if (error instanceof AccountError) {
    const messages = {
      NOT_FOUND: "El registro ya no está disponible. Recarga la página.",
      CONFLICT:
        "El estado cambió o hay obligaciones o saldos pendientes por resolver. Recarga y revisa antes de continuar.",
      VALIDATION: "Revisa los datos ingresados y la confirmación solicitada.",
    } as const;
    return actionError(messages[error.code], values);
  }
  return actionError(
    "No pudimos completar la operación. Inténtalo de nuevo sin reenviar el formulario.",
    values,
  );
}

export async function updateProfileAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, profileFields);
  try {
    const { profile } = await requireCustomerPage();
    const raw = closedFormObject(formData, profileFields);
    if (!raw) throw new z.ZodError([]);
    const rawDocumentType = raw.documentType ?? "";
    const rawDocumentNumber = (raw.documentNumber ?? "").trim();
    const input = profileSchema.parse({
      expectedUpdatedAt: raw.expectedUpdatedAt ?? "",
      givenName: raw.givenName ?? "",
      familyName: raw.familyName ?? "",
      phoneE164: raw.phoneE164 ?? "",
      documentType: rawDocumentType,
      documentNumber:
        rawDocumentType === "CE" || rawDocumentType === "PP"
          ? rawDocumentNumber.toUpperCase()
          : rawDocumentNumber,
      marketingEmail: raw.marketingEmail === "on",
      advertising: raw.advertising === "on",
    });
    const expectedUpdatedAt = new Date(input.expectedUpdatedAt);
    if (Number.isNaN(expectedUpdatedAt.getTime())) throw new z.ZodError([]);
    const context = await getRequestSecurityContext();
    const updated = await accountService().updateProfile(
      profile.id,
      {
        givenName: input.givenName || null,
        familyName: input.familyName || null,
        phoneE164: input.phoneE164 || null,
        documentType:
          input.documentType === "" ? null : profileDocumentTypeCodes[input.documentType],
        documentNumber: input.documentNumber || null,
        marketingEmail: input.marketingEmail,
        advertising: input.advertising,
      },
      expectedUpdatedAt,
      context,
    );
    revalidateAccount();
    return actionSuccess("Perfil y preferencias de tratamiento actualizados.", {
      expectedUpdatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AccountError && error.code === "CONFLICT") {
      return actionError(
        "Tu perfil cambió en otra sesión. Recarga la página y revisa los datos antes de guardar.",
        values,
      );
    }
    return failure(error, values);
  }
}

export async function saveAddressAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, addressFields);
  try {
    const { profile } = await requireCustomerPage();
    const raw = closedFormObject(formData, addressFields);
    if (!raw) throw new z.ZodError([]);
    const input = addressSchema.parse({
      addressId: raw.addressId ?? "",
      expectedUpdatedAt: raw.expectedUpdatedAt ?? "",
      label: raw.label ?? "",
      recipientName: raw.recipientName ?? "",
      phoneE164: raw.phoneE164 ?? "",
      departmentCode: raw.departmentCode ?? "",
      municipalityCode: raw.municipalityCode ?? "",
      addressLine1: raw.addressLine1 ?? "",
      addressLine2: raw.addressLine2 ?? "",
      neighborhood: raw.neighborhood ?? "",
      postalCode: raw.postalCode ?? "",
      deliveryNotes: raw.deliveryNotes ?? "",
      isDefault: raw.isDefault === "on",
    });
    const address = {
      label: input.label,
      recipientName: input.recipientName,
      phoneE164: input.phoneE164,
      departmentCode: input.departmentCode,
      municipalityCode: input.municipalityCode,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2 || null,
      neighborhood: input.neighborhood || null,
      postalCode: input.postalCode || null,
      deliveryNotes: input.deliveryNotes || null,
      isDefault: input.isDefault,
    };
    if (input.addressId) {
      const expectedUpdatedAt = new Date(input.expectedUpdatedAt);
      if (Number.isNaN(expectedUpdatedAt.getTime())) throw new z.ZodError([]);
      await accountService().updateAddress(profile.id, input.addressId, address, expectedUpdatedAt);
    } else {
      await accountService().createAddress(profile.id, address);
    }
    revalidateAccount();
    return actionSuccess(
      input.addressId ? "Dirección actualizada." : "Dirección creada y validada con DANE.",
    );
  } catch (error) {
    return failure(error, values);
  }
}

export async function deleteAddressAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, ["addressId"]);
  try {
    const { profile } = await requireCustomerPage();
    const raw = closedFormObject(formData, ["addressId"]);
    const addressId = z
      .string()
      .uuid()
      .parse(raw?.addressId ?? "");
    await accountService().deleteAddress(profile.id, addressId);
    revalidateAccount();
    return actionSuccess("Dirección eliminada de forma permanente.");
  } catch (error) {
    return failure(error, values);
  }
}

export async function removeWishlistItemAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, ["variantId"]);
  try {
    const { profile } = await requireCustomerPage();
    const raw = closedFormObject(formData, ["variantId"]);
    const variantId = z
      .string()
      .uuid()
      .parse(raw?.variantId ?? "");
    await catalogEngagementService().toggleWishlistItem(profile.id, variantId, "remove");
    revalidateAccount();
    return actionSuccess("Producto eliminado de tus favoritos.");
  } catch (error) {
    if (error instanceof CatalogEngagementError) {
      return actionError("No pudimos actualizar tus favoritos. Inténtalo de nuevo.", values);
    }
    return failure(error, values);
  }
}

export async function reorderOrderAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, ["orderId"]);
  try {
    const { profile } = await requireCustomerPage();
    const raw = closedFormObject(formData, ["orderId"]);
    if (!raw) throw new z.ZodError([]);
    const orderId = z
      .string()
      .uuid()
      .parse(raw.orderId ?? "");
    const reorder = await accountService().getOrderReorderItems(profile.id, orderId);
    if (reorder.items.length === 0) {
      return actionError("Este pedido no tiene productos disponibles para volver a pedir.", values);
    }
    const hasSellableCandidate = reorder.items.some((item) => item.active && item.available > 0);
    if (!hasSellableCandidate) {
      const hasOnlyArchived = reorder.items.every((item) => !item.active);
      return actionError(
        hasOnlyArchived
          ? "Los productos de este pedido ya no están disponibles en el catálogo."
          : "Los productos de este pedido no tienen inventario disponible en este momento.",
        values,
      );
    }

    const cartRef = await cartForMutation();
    const carts = new CartService(getDatabase());
    let batchResult;
    try {
      batchResult = await carts.addVariantsBatch(
        cartRef,
        reorder.items.map((item) => ({
          variantId: item.variantId,
          requestedQuantity: item.requestedQuantity,
          label: item.titleSnapshot,
        })),
      );
    } catch (error) {
      if (error instanceof CartStateError && error.message.includes("B2B")) {
        return actionError(
          "Tienes una propuesta empresarial (B2B) activa en tu carrito. Finalízala o cancélala antes de volver a pedir este pedido.",
          values,
        );
      }
      if (
        error instanceof CartStockError ||
        error instanceof CartValidationError ||
        error instanceof CartStateError
      ) {
        return actionError(
          "No pudimos agregar los productos al carrito por su estado actual. Revisa tu carrito e inténtalo de nuevo.",
          values,
        );
      }
      throw error;
    }

    const {
      snapshot,
      addedUnits,
      addedLines,
      adjusted,
      archived,
      outOfStock,
      maxed,
      lineLimitExceeded,
    } = batchResult;
    if (addedUnits === 0) {
      const reason =
        maxed.length > 0 &&
        archived.length === 0 &&
        outOfStock.length === 0 &&
        lineLimitExceeded.length === 0
          ? "Ya tienes en tu carrito el máximo disponible de los productos de este pedido."
          : lineLimitExceeded.length > 0 && archived.length === 0 && outOfStock.length === 0
            ? "Tu carrito alcanzó el máximo de líneas permitidas. Vacía o reduce referencias antes de volver a pedir."
            : archived.length > 0 && outOfStock.length === 0 && maxed.length === 0
              ? "Los productos de este pedido ya no están disponibles en el catálogo."
              : "Los productos de este pedido ya no tienen inventario disponible en este momento.";
      return actionError(reason, values);
    }

    const latestCount = snapshot.items.reduce((sum, line) => sum + line.quantity, 0);
    await setCartQuantityHintCookie(latestCount);
    revalidatePath("/carrito");

    const notes: string[] = [];
    if (adjusted.length > 0) {
      notes.push(`ajustamos por inventario: ${adjusted.join(", ")}`);
    }
    if (outOfStock.length > 0) {
      notes.push(`omitimos sin stock: ${outOfStock.join(", ")}`);
    }
    if (archived.length > 0) {
      notes.push(`ya no disponibles en catálogo: ${archived.join(", ")}`);
    }
    if (maxed.length > 0) {
      notes.push(`ya al tope en tu carrito: ${maxed.join(", ")}`);
    }
    if (lineLimitExceeded.length > 0) {
      notes.push(`omitimos por límite de líneas: ${lineLimitExceeded.join(", ")}`);
    }
    if (reorder.hadBundles) {
      notes.push("los productos de paquetes anteriores se agregaron como referencias individuales");
    }
    const baseMessage = `Agregamos ${addedUnits} ${addedUnits === 1 ? "unidad" : "unidades"} (${addedLines} ${addedLines === 1 ? "referencia" : "referencias"}) del pedido ${reorder.orderNumber} a tu carrito.`;
    const message = notes.length > 0 ? `${baseMessage} Nota: ${notes.join("; ")}.` : baseMessage;
    return actionSuccess(message, {
      addedUnits: String(addedUnits),
      cartItemCount: String(latestCount),
    });
  } catch (error) {
    return failure(error, values);
  }
}

export async function anonymizeAccountAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, ["confirmation"]);
  let authUserId: string | null = null;
  let affectedReviewProductSlugs: string[];
  try {
    const { user, profile } = await requireCustomerPage();
    authUserId = user?.id ?? null;
    const raw = closedFormObject(formData, ["confirmation"]);
    if (!raw) throw new z.ZodError([]);
    const confirmation = z
      .object({
        confirmation: z.literal("ELIMINAR MI CUENTA", {
          error: "Escribe exactamente ELIMINAR MI CUENTA en mayúsculas.",
        }),
      })
      .parse({ confirmation: raw.confirmation ?? "" }).confirmation;
    const context = await getRequestSecurityContext();
    const result = await accountService().anonymize(profile.id, confirmation, context);
    affectedReviewProductSlugs = result.affectedReviewProductSlugs;
  } catch (error) {
    return failure(error, values);
  }
  updateTag("reviews");
  updateTag("storefront:reviews");
  updateTag("storefront:home");
  for (const slug of affectedReviewProductSlugs) {
    updateTag(`reviews:${slug}`);
    revalidatePath(`/producto/${slug}`);
  }
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut({ scope: "global" });
  } catch {
    // DB anonymization already committed; DomainOutbox guarantees Supabase Auth erasure.
  } finally {
    if (authUserId) {
      try {
        await createSupabaseAdminClient().auth.admin.deleteUser(authUserId);
      } catch {
        // DomainOutbox customer.auth-erasure.requested.v1 retries deletion asynchronously.
      }
    }
    await clearActivityCookies();
    await clearCustomerCartCookie();
    await clearGuestOrderSession();
    await clearReferralCode();
    await clearCustomerAuthRequest();
  }
  redirect("/ingresar?reason=anonymized");
}
