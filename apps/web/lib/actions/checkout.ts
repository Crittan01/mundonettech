"use server";

import { createHash, timingSafeEqual } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import {
  OWN_CARRIER_CODE,
  STANDARD_CARRIER_CODE,
  buildOwnCarrierQuote,
  calculateColombianNitVerificationDigit,
  filterCarrierQuotesByConfig,
  formatCarrierDisplayName,
  getCityZone,
  getCityZoneCatalog,
  normalizePersonName,
  parseCoordinateE6 as coordinateE6,
  parseShippingOperationalConfig,
  validatePersonName,
} from "@mundonettech/core";
import {
  consumeOperationRateLimit,
  OperationRateLimitError,
  PaymentProvider,
  type CheckoutFulfillmentInput,
  type LocalDeliveryQuoteSnapshot,
} from "@mundonettech/db";
import {
  computePackedPackage,
  PaymentValidationError,
  ShippingConflictError,
  ShippingProviderError,
} from "@mundonettech/integrations";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { actionError, closedFormObject, formSnapshot, type ActionState } from "@/lib/action-state";
import { clearCartAccessToken, existingCartReference, optionalCustomerId } from "@/lib/cart";
import { orderService, readCheckoutCartReference, receiptTokenForSubmission } from "@/lib/checkout";
import { checkoutMutationMessage } from "@/lib/checkout-errors";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { normalizePhoneE164, phoneInputPattern } from "@/lib/form-validation";
import {
  blockedIdentityService,
  getBankTransferInstructions,
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  getPublicSiteUrl,
  paymentService,
  shippingService,
  storeCreditService,
} from "@/lib/integrations";
import { getConfiguredLegalDocument as legalDocument } from "@/lib/legal";
import {
  documentIdentityHash,
  emailIdentityHash,
  phoneIdentityHash,
} from "@/lib/payment-identities";
import { getRequestSecurityContext, recordSecurityEvent } from "@/lib/security/request-context";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import {
  signShippingOffersToken,
  verifyShippingOffersToken,
  type SerializedShippingOffer,
} from "@/lib/shipping-offers";

const phoneValidationMessage =
  "Ingresa un teléfono válido en Colombia (10 dígitos) o formato internacional (+57…).";

const checkoutFields = [
  "submissionId",
  "turnstileToken",
  "reviewFingerprint",
  "fulfillmentMethod",
  "paymentMethod",
  "wompiCredentialId",
  "email",
  "givenName",
  "familyName",
  "recipientName",
  "phoneE164",
  "buyerDocumentType",
  "buyerDocumentNumber",
  "buyerTaxRegime",
  "departmentCode",
  "municipalityCode",
  "localityCode",
  "addressLine1",
  "addressLine2",
  "neighborhood",
  "postalCode",
  "clickCollectLocationId",
  "localDeliveryZoneId",
  "deliveryLatitude",
  "deliveryLongitude",
  "deliveryNotes",
  "shippingOffersToken",
  "selectedShippingQuoteId",
  "termsAccepted",
  "dataProcessingAccepted",
  "advertisingAccepted",
] as const;

const quoteLocalDeliveryFields = [
  "municipalityCode",
  "deliveryLatitude",
  "deliveryLongitude",
] as const;

const quoteShippingFields = ["departmentCode", "municipalityCode", "localityCode"] as const;

const submissionSchema = z
  .object({
    submissionId: z.string().uuid("El identificador del formulario no es válido."),
    turnstileToken: z.string().trim().max(8192, "El desafío de seguridad no es válido."),
    reviewFingerprint: z
      .string()
      .regex(
        /^[0-9a-f]{64}$/,
        "La verificación del resumen venció. Revisa los totales e inténtalo de nuevo.",
      ),
    fulfillmentMethod: z.enum(["HOME_DELIVERY", "LOCAL_DELIVERY", "CLICK_COLLECT"], {
      error: "Selecciona una modalidad de envío válida.",
    }),
    paymentMethod: z.enum(["WOMPI", "COD", "BANK_TRANSFER", "STORE_CREDIT"], {
      error: "Selecciona un método de pago válido.",
    }),
    wompiCredentialId: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || z.string().uuid().safeParse(value).success,
        "Selecciona una cuenta Wompi válida.",
      ),
    email: z
      .string()
      .trim()
      .email("Ingresa un correo electrónico válido.")
      .max(320, "El correo no puede superar 320 caracteres."),
    givenName: z
      .string()
      .trim()
      .min(2, "Ingresa tu nombre (mínimo 2 caracteres).")
      .max(100, "El nombre no puede superar 100 caracteres.")
      .superRefine((value, ctx) => {
        const message = validatePersonName(value, { label: "tu nombre", maxWords: 3 });
        if (message) ctx.addIssue({ code: "custom", message });
      })
      .transform(normalizePersonName),
    familyName: z
      .string()
      .trim()
      .min(2, "Ingresa tu apellido (mínimo 2 caracteres).")
      .max(100, "El apellido no puede superar 100 caracteres.")
      .superRefine((value, ctx) => {
        const message = validatePersonName(value, { label: "tu apellido", maxWords: 3 });
        if (message) ctx.addIssue({ code: "custom", message });
      })
      .transform(normalizePersonName),
    recipientName: z
      .string()
      .trim()
      .min(2, "Ingresa el nombre de quien recibe (mínimo 2 caracteres).")
      .max(200, "El nombre de quien recibe no puede superar 200 caracteres.")
      .superRefine((value, ctx) => {
        const message = validatePersonName(value, {
          label: "el nombre de quien recibe",
          maxWords: 5,
        });
        if (message) ctx.addIssue({ code: "custom", message });
      })
      .transform(normalizePersonName),
    phoneE164: z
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
      }),
    buyerDocumentType: z.enum(["", "11", "12", "13", "21", "22", "31", "41", "42", "50", "91"], {
      error: "Selecciona un tipo de documento válido.",
    }),
    buyerDocumentNumber: z
      .string()
      .trim()
      .max(30, "El número de documento no puede superar 30 caracteres."),
    buyerTaxRegime: z.enum(["", "NO_RESPONSABLE_IVA", "RESPONSABLE_IVA"], {
      error: "Selecciona un régimen tributario válido.",
    }),
    departmentCode: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || /^[0-9]{2}$/.test(value),
        "Selecciona un departamento válido.",
      ),
    municipalityCode: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || /^[0-9]{5}$/.test(value),
        "Selecciona una ciudad o municipio válido.",
      ),
    localityCode: z
      .string()
      .trim()
      .max(60, "La localidad seleccionada no es válida.")
      .refine(
        (value) => value === "" || /^[a-z0-9-]{2,60}$/.test(value),
        "La localidad seleccionada no es válida.",
      ),
    addressLine1: z.string().trim().max(200, "La dirección no puede superar 200 caracteres."),
    addressLine2: z
      .string()
      .trim()
      .max(200, "El complemento de dirección no puede superar 200 caracteres.")
      .transform((value) => value || null),
    neighborhood: z
      .string()
      .trim()
      .max(120, "El barrio no puede superar 120 caracteres.")
      .transform((value) => value || null),
    postalCode: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || /^[0-9]{6}$/.test(value),
        "El código postal debe tener exactamente 6 dígitos.",
      ),
    clickCollectLocationId: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || z.string().uuid().safeParse(value).success,
        "Selecciona una sede de recogida válida.",
      ),
    localDeliveryZoneId: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || z.string().uuid().safeParse(value).success,
        "Selecciona una zona de entrega propia válida.",
      ),
    deliveryLatitude: z
      .string()
      .trim()
      .max(24, "La latitud de entrega propia en Bogotá no es válida."),
    deliveryLongitude: z
      .string()
      .trim()
      .max(24, "La longitud de entrega propia en Bogotá no es válida."),
    deliveryNotes: z
      .string()
      .transform((value) => value.replace(/[\r\n\t]+/g, " ").trim())
      .refine(
        (value) => !/[\u0000-\u001f\u007f]/.test(value),
        "Las notas de entrega contienen caracteres no permitidos.",
      )
      .refine(
        (value) => value.length <= 500,
        "Las notas de entrega no pueden superar 500 caracteres.",
      )
      .transform((value) => value || null),
    shippingOffersToken: z
      .string()
      .trim()
      .max(32_000, "El token de cotización de envío no es válido."),
    selectedShippingQuoteId: z
      .string()
      .trim()
      .max(80, "La transportadora seleccionada no es válida."),
    termsAccepted: z.literal("true", {
      error: "Debes aceptar los términos y condiciones para confirmar tu pedido.",
    }),
    dataProcessingAccepted: z.literal("true", {
      error: "Debes autorizar el tratamiento de datos personales para continuar.",
    }),
    advertisingAccepted: z.boolean(),
  })
  .superRefine((value, context) => {
    if (value.fulfillmentMethod !== "CLICK_COLLECT") {
      if (!value.departmentCode) {
        context.addIssue({
          code: "custom",
          path: ["departmentCode"],
          message: "Selecciona un departamento para el envío.",
        });
      }
      if (!value.municipalityCode) {
        context.addIssue({
          code: "custom",
          path: ["municipalityCode"],
          message: "Selecciona una ciudad o municipio para el envío.",
        });
      }
      const zoneCatalog = value.municipalityCode
        ? getCityZoneCatalog(value.municipalityCode)
        : null;
      if (zoneCatalog) {
        if (!value.localityCode) {
          context.addIssue({
            code: "custom",
            path: ["localityCode"],
            message: `Selecciona tu ${zoneCatalog.zoneLabel.toLowerCase()} para el envío.`,
          });
        } else if (!getCityZone(value.municipalityCode, value.localityCode)) {
          context.addIssue({
            code: "custom",
            path: ["localityCode"],
            message: `La ${zoneCatalog.zoneLabel.toLowerCase()} seleccionada no corresponde a ${zoneCatalog.cityName}.`,
          });
        }
      }
      if (value.addressLine1.length < 5) {
        context.addIssue({
          code: "custom",
          path: ["addressLine1"],
          message: "Ingresa una dirección de envío de al menos 5 caracteres.",
        });
      }
    } else if (!value.clickCollectLocationId) {
      context.addIssue({
        code: "custom",
        path: ["clickCollectLocationId"],
        message: "Selecciona una sede de recogida disponible.",
      });
    }
    const documentRequired =
      value.fulfillmentMethod !== "CLICK_COLLECT" || value.buyerTaxRegime !== "";
    if (documentRequired || value.buyerDocumentNumber !== "") {
      if (!value.buyerDocumentType) {
        context.addIssue({
          code: "custom",
          path: ["buyerDocumentType"],
          message: "Selecciona el tipo de documento.",
        });
      }
      if (value.buyerDocumentType === "12" || value.buyerDocumentType === "13") {
        if (!/^\d{6,10}$/.test(value.buyerDocumentNumber)) {
          context.addIssue({
            code: "custom",
            path: ["buyerDocumentNumber"],
            message: "Ingresa entre 6 y 10 dígitos, sin espacios ni símbolos.",
          });
        }
      } else if (value.buyerDocumentType === "31") {
        const match = /^(\d{6,10})-(\d)$/.exec(value.buyerDocumentNumber);
        if (!match?.[1] || !match[2]) {
          context.addIssue({
            code: "custom",
            path: ["buyerDocumentNumber"],
            message: "Ingresa un NIT de 6 a 10 dígitos y su dígito de verificación.",
          });
        } else {
          const expectedDigit = calculateColombianNitVerificationDigit(match[1]);
          if (expectedDigit !== match[2]) {
            context.addIssue({
              code: "custom",
              path: ["buyerDocumentNumber"],
              message: `El dígito de verificación esperado es ${expectedDigit}.`,
            });
          }
        }
      } else if (value.buyerDocumentType === "22" || value.buyerDocumentType === "41") {
        if (!/^[A-Za-z0-9]{3,30}$/.test(value.buyerDocumentNumber)) {
          context.addIssue({
            code: "custom",
            path: ["buyerDocumentNumber"],
            message: "Usa de 3 a 30 letras o números, sin espacios ni símbolos.",
          });
        }
      } else if (!/^[A-Za-z0-9.-]{3,30}$/.test(value.buyerDocumentNumber)) {
        context.addIssue({
          code: "custom",
          path: ["buyerDocumentNumber"],
          message: "Ingresa un número de documento válido (3 a 30 caracteres).",
        });
      }
    }
    if (value.fulfillmentMethod === "LOCAL_DELIVERY") {
      if (!value.localDeliveryZoneId) {
        context.addIssue({
          code: "custom",
          path: ["localDeliveryZoneId"],
          message: "Selecciona una zona de entrega propia disponible antes de confirmar.",
        });
      }
      if (!value.deliveryLatitude) {
        context.addIssue({
          code: "custom",
          path: ["deliveryLatitude"],
          message: "Ingresa la latitud de entrega propia en Bogotá.",
        });
      } else {
        try {
          coordinateE6(value.deliveryLatitude, "deliveryLatitude", -90_000_000, 90_000_000);
        } catch {
          context.addIssue({
            code: "custom",
            path: ["deliveryLatitude"],
            message: "La latitud de entrega propia en Bogotá no es válida.",
          });
        }
      }
      if (!value.deliveryLongitude) {
        context.addIssue({
          code: "custom",
          path: ["deliveryLongitude"],
          message: "Ingresa la longitud de entrega propia en Bogotá.",
        });
      } else {
        try {
          coordinateE6(value.deliveryLongitude, "deliveryLongitude", -180_000_000, 180_000_000);
        } catch {
          context.addIssue({
            code: "custom",
            path: ["deliveryLongitude"],
            message: "La longitud de entrega propia en Bogotá no es válida.",
          });
        }
      }
    }
  });

function digest(value: string | Uint8Array): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(createHash("sha256").update(value).digest());
}

export async function confirmCheckoutAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = formSnapshot(formData, checkoutFields);
  delete values.turnstileToken;
  delete values.shippingOffersToken;
  const raw = closedFormObject(formData, checkoutFields);
  if (!raw) {
    return actionError(
      "El formulario contiene campos no permitidos. Recarga la página e inténtalo de nuevo.",
      values,
    );
  }
  const parsed = submissionSchema.safeParse({
    submissionId: raw.submissionId ?? "",
    turnstileToken: raw.turnstileToken ?? "",
    reviewFingerprint: raw.reviewFingerprint ?? "",
    fulfillmentMethod: raw.fulfillmentMethod ?? "",
    paymentMethod: raw.paymentMethod ?? "",
    wompiCredentialId: raw.wompiCredentialId ?? "",
    email: raw.email ?? "",
    givenName: raw.givenName ?? "",
    familyName: raw.familyName ?? "",
    recipientName: raw.recipientName ?? "",
    phoneE164: raw.phoneE164 ?? "",
    buyerDocumentType: raw.buyerDocumentType ?? "",
    buyerDocumentNumber: raw.buyerDocumentNumber ?? "",
    buyerTaxRegime: raw.buyerTaxRegime ?? "",
    departmentCode: raw.departmentCode ?? "",
    municipalityCode: raw.municipalityCode ?? "",
    localityCode: raw.localityCode ?? "",
    addressLine1: raw.addressLine1 ?? "",
    addressLine2: raw.addressLine2 ?? "",
    neighborhood: raw.neighborhood ?? "",
    postalCode: raw.postalCode ?? "",
    clickCollectLocationId: raw.clickCollectLocationId ?? "",
    localDeliveryZoneId: raw.localDeliveryZoneId ?? "",
    deliveryLatitude: raw.deliveryLatitude ?? "",
    deliveryLongitude: raw.deliveryLongitude ?? "",
    deliveryNotes: raw.deliveryNotes ?? "",
    shippingOffersToken: raw.shippingOffersToken ?? "",
    selectedShippingQuoteId: raw.selectedShippingQuoteId ?? "",
    termsAccepted: raw.termsAccepted ?? "",
    dataProcessingAccepted: raw.dataProcessingAccepted ?? "",
    advertisingAccepted: raw.advertisingAccepted === "on",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = typeof issue.path[0] === "string" ? issue.path[0] : "_form";
      fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
    }
    const customIssue = parsed.error.issues.find((issue) => issue.code === "custom");
    return {
      ...actionError(
        customIssue?.message ??
          "Revisa los campos obligatorios, el formato de contacto, la dirección o sede y las dos aceptaciones.",
        values,
      ),
      fieldErrors,
    };
  }
  const input = parsed.data;
  const normalizedBuyerDocumentNumber =
    input.buyerDocumentType === "22" || input.buyerDocumentType === "41"
      ? input.buyerDocumentNumber.toUpperCase()
      : input.buyerDocumentNumber;
  let receiptUrl: string;
  try {
    const reference = await readCheckoutCartReference();
    if (!reference) return actionError("Tu carrito ya no está disponible.", values);
    const db = getDatabase();
    const security = await getRequestSecurityContext();
    const receiptToken = receiptTokenForSubmission(input.submissionId);
    const receiptAccessTokenHash = digest(receiptToken);
    const idempotencyKeyHash = digest(input.submissionId);
    const subjectHash = digest(reference.accessTokenHash);
    const isLikelyReplay = await orderService()
      .hasActiveCheckoutReplay({
        keyHash: idempotencyKeyHash,
        subjectHash,
        receiptAccessTokenHash,
      })
      .catch(() => false);
    if (isLikelyReplay) {
      try {
        await consumeOperationRateLimit(db, {
          operation: "checkout.confirm.replay.ip",
          subject: { type: "IP" },
          ipHash: security.ipHash,
          limit: 20,
          windowSeconds: 900,
        });
        await consumeOperationRateLimit(db, {
          operation: "checkout.confirm.replay.subject",
          subject: { type: "SUBJECT", subjectHash: idempotencyKeyHash },
          ipHash: security.ipHash,
          limit: 5,
          windowSeconds: 900,
        });
      } catch (error) {
        if (!(error instanceof OperationRateLimitError)) throw error;
        await recordSecurityEvent(db, {
          context: security,
          eventType: "CHECKOUT_CONFIRM_RATE_LIMITED",
          metadata: { operation: "checkout_confirm_replay" },
        }).catch(() => undefined);
        return {
          ...actionError(
            `Realizaste varias confirmaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
            values,
          ),
          retryAfterSeconds: error.retryAfterSeconds,
        };
      }
    } else {
      try {
        await consumeOperationRateLimit(db, {
          operation: "checkout.confirm.ip",
          subject: { type: "IP" },
          ipHash: security.ipHash,
          limit: 6,
          windowSeconds: 900,
        });
      } catch (error) {
        if (!(error instanceof OperationRateLimitError)) throw error;
        await recordSecurityEvent(db, {
          context: security,
          eventType: "CHECKOUT_CONFIRM_RATE_LIMITED",
          metadata: { operation: "checkout_confirm" },
        }).catch(() => undefined);
        return {
          ...actionError(
            `Realizaste varias confirmaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
            values,
          ),
          retryAfterSeconds: error.retryAfterSeconds,
        };
      }
      try {
        await verifyTurnstileToken(input.turnstileToken, { expectedAction: "checkout_confirm" });
      } catch {
        await recordSecurityEvent(db, {
          context: security,
          eventType: "CHECKOUT_CONFIRM_CAPTCHA_FAILED",
          metadata: { action: "checkout_confirm" },
        }).catch(() => undefined);
        return actionError(
          "La validación de seguridad no es válida o no está disponible. Inténtalo de nuevo.",
          values,
        );
      }
      try {
        await consumeOperationRateLimit(db, {
          operation: "checkout.confirm.cart",
          subject: { type: "SUBJECT", subjectHash },
          ipHash: security.ipHash,
          limit: 3,
          windowSeconds: 900,
        });
        await consumeOperationRateLimit(db, {
          operation: "checkout.confirm.identity",
          subject: { type: "SUBJECT", subjectHash: emailIdentityHash(input.email) },
          ipHash: security.ipHash,
          limit: 4,
          windowSeconds: 3600,
        });
      } catch (error) {
        if (!(error instanceof OperationRateLimitError)) throw error;
        await recordSecurityEvent(db, {
          context: security,
          eventType: "CHECKOUT_CONFIRM_RATE_LIMITED",
          metadata: { operation: "checkout_confirm" },
        }).catch(() => undefined);
        return {
          ...actionError(
            `Realizaste varias confirmaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
            values,
          ),
          retryAfterSeconds: error.retryAfterSeconds,
        };
      }
    }
    const [terms, privacy, dataProcessing] = await Promise.all([
      legalDocument("terminos-y-condiciones"),
      legalDocument("privacidad"),
      legalDocument("tratamiento-datos-personales"),
    ]);
    const resolvedLocality = input.municipalityCode
      ? (getCityZone(input.municipalityCode, input.localityCode)?.code ?? null)
      : null;
    let verifiedQuotedOffer: SerializedShippingOffer | null = null;
    let expectedReviewFingerprint = input.reviewFingerprint;
    let databaseClock: Date | null = null;
    if (!isLikelyReplay && input.fulfillmentMethod === "HOME_DELIVERY") {
      if (input.shippingOffersToken === "" || input.selectedShippingQuoteId === "") {
        return {
          ...actionError(
            "Selecciona una cotización de envío vigente antes de confirmar el pedido.",
            values,
          ),
          fieldErrors: {
            selectedShippingQuoteId: [
              "Vuelve a cotizar y selecciona una transportadora vigente antes de continuar.",
            ],
          },
        };
      }
      const [cartRecord, clockNow] = await Promise.all([
        "cartId" in reference && typeof reference.cartId === "string"
          ? db.cart.findUnique({ where: { id: reference.cartId }, select: { id: true } })
          : db.cart.findUnique({
              where: { accessTokenHash: Uint8Array.from(reference.accessTokenHash) },
              select: { id: true },
            }),
        getDatabaseClock(db),
      ]);
      databaseClock = clockNow;
      const verified = cartRecord
        ? verifyShippingOffersToken(input.shippingOffersToken, {
            cartId: cartRecord.id,
            municipalityCode: input.municipalityCode,
            localityCode: resolvedLocality ?? "",
            nowMs: clockNow.getTime(),
          })
        : null;
      const chosenOffer = verified?.offers.find(
        (offer) => offer.quoteId === input.selectedShippingQuoteId,
      );
      if (!verified || !chosenOffer) {
        return {
          ...actionError(
            "Las tarifas de envío vencieron o cambiaron para este destino. Actualiza las opciones de envío antes de confirmar.",
            values,
          ),
          fieldErrors: {
            selectedShippingQuoteId: [
              "Vuelve a cotizar y selecciona una transportadora vigente antes de continuar.",
            ],
          },
        };
      }
      if (input.paymentMethod === "COD") {
        if (!chosenOffer.codEligible || chosenOffer.estimated) {
          return actionError(
            "La transportadora seleccionada no admite pago contraentrega. Elige otro método de pago o cambia de transportadora.",
            values,
          );
        }
        if (
          !chosenOffer.isOwnCarrier &&
          chosenOffer.carrierCode !== STANDARD_CARRIER_CODE &&
          !chosenOffer.codTerms
        ) {
          return {
            ...actionError(
              "Las tarifas contraentrega vencieron o cambiaron para este destino. Actualiza las opciones de envío antes de confirmar.",
              values,
            ),
            fieldErrors: {
              selectedShippingQuoteId: [
                "Vuelve a cotizar y selecciona una transportadora vigente antes de continuar.",
              ],
            },
          };
        }
      }
      const sealedOfferFingerprint =
        input.paymentMethod === "COD" && chosenOffer.codTerms
          ? chosenOffer.codTerms.reviewFingerprint
          : chosenOffer.reviewFingerprint;
      const suppliedFingerprint = Buffer.from(input.reviewFingerprint, "utf8");
      const sealedFingerprint = Buffer.from(sealedOfferFingerprint, "utf8");
      if (
        suppliedFingerprint.length !== sealedFingerprint.length ||
        !timingSafeEqual(suppliedFingerprint, sealedFingerprint)
      ) {
        return {
          ...actionError(
            "El contenido del carrito, el método de pago o las tarifas de envío cambiaron. Actualiza las opciones de envío antes de confirmar.",
            values,
          ),
          fieldErrors: {
            selectedShippingQuoteId: [
              "Vuelve a cotizar y selecciona una transportadora vigente antes de continuar.",
            ],
          },
        };
      }
      verifiedQuotedOffer = chosenOffer;
      expectedReviewFingerprint = sealedOfferFingerprint;
    }
    const destination = {
      departmentCode: input.departmentCode,
      municipalityCode: input.municipalityCode,
      localityCode: resolvedLocality,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      neighborhood: input.neighborhood,
      postalCode: input.postalCode || null,
      deliveryNotes: input.deliveryNotes,
    };
    const fulfillment: CheckoutFulfillmentInput =
      input.fulfillmentMethod === "CLICK_COLLECT"
        ? {
            method: "CLICK_COLLECT",
            locationId: input.clickCollectLocationId,
            deliveryNotes: input.deliveryNotes,
          }
        : input.fulfillmentMethod === "LOCAL_DELIVERY"
          ? {
              ...destination,
              method: "LOCAL_DELIVERY",
              zoneId: input.localDeliveryZoneId,
              point: {
                latitudeE6: coordinateE6(
                  input.deliveryLatitude,
                  "deliveryLatitude",
                  -90_000_000,
                  90_000_000,
                ),
                longitudeE6: coordinateE6(
                  input.deliveryLongitude,
                  "deliveryLongitude",
                  -180_000_000,
                  180_000_000,
                ),
              },
            }
          : {
              ...destination,
              method: "HOME_DELIVERY",
              ...(verifiedQuotedOffer && verifiedQuotedOffer.carrierCode !== STANDARD_CARRIER_CODE
                ? {
                    quotedShipping: {
                      shippingCents: BigInt(
                        input.paymentMethod === "COD"
                          ? (verifiedQuotedOffer.codTerms?.shippingCents ??
                              verifiedQuotedOffer.shippingCents)
                          : verifiedQuotedOffer.shippingCents,
                      ),
                      carrierCode: verifiedQuotedOffer.carrierCode,
                      carrierName: verifiedQuotedOffer.carrierName,
                      carrierId: verifiedQuotedOffer.carrierId,
                      deliveryDays: verifiedQuotedOffer.deliveryDays,
                      quoteId:
                        input.paymentMethod === "COD"
                          ? (verifiedQuotedOffer.codTerms?.quoteId ?? verifiedQuotedOffer.quoteId)
                          : verifiedQuotedOffer.quoteId,
                      ...(verifiedQuotedOffer.originLocationId
                        ? { originLocationId: verifiedQuotedOffer.originLocationId }
                        : {}),
                      ...(verifiedQuotedOffer.originMunicipalityCode
                        ? { originMunicipalityCode: verifiedQuotedOffer.originMunicipalityCode }
                        : {}),
                      ...(verifiedQuotedOffer.credentialId
                        ? { credentialId: verifiedQuotedOffer.credentialId }
                        : {}),
                      ...(verifiedQuotedOffer.credentialVersion !== undefined
                        ? { credentialVersion: verifiedQuotedOffer.credentialVersion }
                        : {}),
                      codEligible:
                        input.paymentMethod === "COD" &&
                        verifiedQuotedOffer.codEligible &&
                        !verifiedQuotedOffer.estimated,
                      ...(input.paymentMethod === "COD" && verifiedQuotedOffer.codTerms
                        ? { codCollectionCents: BigInt(verifiedQuotedOffer.codTerms.totalCents) }
                        : {}),
                      deliveryPromiseAt: new Date(
                        input.paymentMethod === "COD"
                          ? (verifiedQuotedOffer.codTerms?.deliveryPromiseAt ??
                              verifiedQuotedOffer.deliveryPromiseAt)
                          : verifiedQuotedOffer.deliveryPromiseAt,
                      ),
                    },
                  }
                : {}),
              ...(verifiedQuotedOffer?.carrierCode === STANDARD_CARRIER_CODE
                ? {
                    useConfiguredStandardShipping: true,
                    configuredStandardCodEligible:
                      input.paymentMethod === "COD" &&
                      verifiedQuotedOffer.codEligible &&
                      !verifiedQuotedOffer.estimated,
                  }
                : {}),
            };
    const requestInput = { ...input, turnstileToken: "", shippingOffersToken: "" };
    const requestHash = digest(
      JSON.stringify({
        subjectHash: Buffer.from(subjectHash).toString("base64"),
        input: requestInput,
        termsVersion: terms.version,
        privacyPolicyVersion: dataProcessing.version,
      }),
    );
    const acceptanceProofHash = digest(
      JSON.stringify({
        terms,
        privacy,
        dataProcessing,
        advertisingAccepted: input.advertisingAccepted,
        reviewFingerprint: input.reviewFingerprint,
        email: input.email,
        recipientName: input.recipientName,
      }),
    );
    const creditCustomerId =
      input.paymentMethod === "STORE_CREDIT" ? await optionalCustomerId() : null;
    const credit = creditCustomerId ? await storeCreditService().get(creditCustomerId) : null;
    if (
      !isLikelyReplay &&
      input.paymentMethod === "STORE_CREDIT" &&
      (!creditCustomerId || !credit?.active || BigInt(credit.availableCents) <= 0n)
    ) {
      return actionError(
        "Inicia sesión con una cuenta que tenga saldo disponible para usar crédito de tienda.",
        values,
      );
    }
    if (
      !isLikelyReplay &&
      input.paymentMethod === "BANK_TRANSFER" &&
      getBankTransferInstructions() === null
    ) {
      return actionError(
        "La transferencia bancaria no está disponible en este momento. Elige otro método de pago.",
        values,
      );
    }
    if (!isLikelyReplay && input.paymentMethod === "COD") {
      const storedSettings = await getDatabase().storeSettings.findUnique({
        where: { key: "default" },
        select: { codEnabled: true },
      });
      const codEnabled = storedSettings?.codEnabled ?? storeConfig.storefront.codEnabled;
      if (!codEnabled) {
        return actionError(
          "El pago contraentrega no está habilitado en este momento. Elige otro método de pago.",
          values,
        );
      }
      if (verifiedQuotedOffer && !verifiedQuotedOffer.codEligible) {
        return actionError(
          "La transportadora seleccionada no admite pago contraentrega. Elige otro método de pago o cambia de transportadora.",
          values,
        );
      }
    }
    const codIdentityHashes =
      input.paymentMethod === "COD"
        ? {
            EMAIL: emailIdentityHash(input.email),
            PHONE: phoneIdentityHash(input.phoneE164),
            ...(normalizedBuyerDocumentNumber
              ? { DOCUMENT: documentIdentityHash(normalizedBuyerDocumentNumber) }
              : {}),
          }
        : undefined;
    if (
      !isLikelyReplay &&
      codIdentityHashes &&
      (await blockedIdentityService().isBlocked(codIdentityHashes))
    ) {
      return actionError(
        "El pago contraentrega no está disponible para tus datos de contacto. Elige otro método de pago antes de confirmar.",
        values,
      );
    }
    if (!isLikelyReplay && input.paymentMethod === "WOMPI") {
      const credentials = await getIntegrationCredentialVault()
        .forSystemProvider("wompi")
        .list({ limit: 100 });
      const activeWompi = credentials.items.filter(
        (item) => item.provider === "wompi" && !item.revokedAt,
      );
      const validSelection = input.wompiCredentialId
        ? activeWompi.some((item) => item.id === input.wompiCredentialId)
        : activeWompi.length === 1;
      if (!validSelection) {
        return actionError(
          "Selecciona una cuenta Wompi activa o elige otro método de pago antes de confirmar.",
          values,
        );
      }
    }
    const idempotencyNow = databaseClock ?? (await getDatabaseClock(db));
    const checkout = await orderService().checkout({
      cart: reference,
      contact: {
        email: input.email,
        givenName: input.givenName,
        familyName: input.familyName,
        recipientName: input.recipientName,
        phoneE164: input.phoneE164,
        buyerDocumentType:
          input.fulfillmentMethod === "CLICK_COLLECT" &&
          normalizedBuyerDocumentNumber === "" &&
          input.buyerTaxRegime === ""
            ? ""
            : input.buyerDocumentType,
        buyerDocumentNumber: normalizedBuyerDocumentNumber,
        buyerTaxRegime: input.buyerTaxRegime || null,
        termsVersion: terms.version,
        privacyPolicyVersion: dataProcessing.version,
        advertisingAccepted: input.advertisingAccepted,
        acceptanceProofHash,
        acceptanceIpHash: security.ipHash,
        acceptanceUserAgentHash: security.userAgentHash,
      },
      fulfillment,
      idempotency: {
        keyHash: idempotencyKeyHash,
        subjectHash,
        requestHash,
        expiresAt: new Date(idempotencyNow.getTime() + 24 * 3_600_000),
      },
      receiptAccessTokenHash,
      receiptDeliveryReference: input.submissionId,
      ...(codIdentityHashes ? { cod: { identityHashes: codIdentityHashes } } : {}),
      expectedReviewFingerprint,
    });
    updateTag("catalog:inventory");
    try {
      const paymentIdempotencyKey = `checkout:${input.submissionId}`;
      const existingAttempt = checkout.replayed
        ? await getDatabase().paymentAttempt.findFirst({
            where: { orderId: checkout.orderId, idempotencyKey: paymentIdempotencyKey },
            select: { id: true, provider: true, status: true, amountCents: true },
          })
        : null;
      if (existingAttempt) {
        await clearCartAccessToken();
        revalidatePath("/carrito");
        if (
          input.paymentMethod === "WOMPI" &&
          existingAttempt.provider === PaymentProvider.WOMPI &&
          ["REQUIRES_ACTION", "PENDING"].includes(existingAttempt.status)
        ) {
          const resumed = await paymentService().resumeWompiCheckout({
            paymentAttemptId: existingAttempt.id,
            orderId: checkout.orderId,
            returnUrl: `${getPublicSiteUrl()}/recibo/${receiptToken}`,
          });
          if (!resumed.checkoutUrl) {
            throw new PaymentValidationError("Wompi did not produce its signed checkout URL.");
          }
          receiptUrl = resumed.checkoutUrl;
        } else {
          receiptUrl = `/recibo/${receiptToken}?confirmado=1`;
        }
      } else {
        const payment = await paymentService().start({
          orderId: checkout.orderId,
          provider: PaymentProvider[input.paymentMethod],
          environment: getIntegrationEnvironment(),
          idempotencyKey: paymentIdempotencyKey,
          ...(input.paymentMethod === "STORE_CREDIT" && credit
            ? {
                amountCents:
                  BigInt(credit.availableCents) < BigInt(checkout.totalCents)
                    ? BigInt(credit.availableCents)
                    : BigInt(checkout.totalCents),
              }
            : {}),
          ...(input.paymentMethod === "WOMPI" && input.wompiCredentialId
            ? { credentialId: input.wompiCredentialId }
            : {}),
          ...(input.paymentMethod === "WOMPI"
            ? { returnUrl: `${getPublicSiteUrl()}/recibo/${receiptToken}` }
            : {}),
          ...(codIdentityHashes ? { identityHashes: codIdentityHashes } : {}),
        });
        await clearCartAccessToken();
        revalidatePath("/carrito");
        if (input.paymentMethod === "WOMPI" && !payment.checkoutUrl && !payment.replayed) {
          throw new PaymentValidationError("Wompi did not produce its signed checkout URL.");
        }
        receiptUrl =
          input.paymentMethod === "WOMPI" && payment.checkoutUrl
            ? payment.checkoutUrl
            : `/recibo/${receiptToken}?confirmado=1`;
      }
    } catch {
      await clearCartAccessToken();
      revalidatePath("/carrito");
      receiptUrl = `/recibo/${receiptToken}?confirmado=1&pago=pendiente`;
    }
  } catch (error) {
    return actionError(checkoutMutationMessage(error), values);
  }
  redirect(receiptUrl);
}

interface LocalDeliveryQuoteActionState {
  readonly status: "idle" | "success" | "error";
  readonly message: string;
  readonly quotes: readonly LocalDeliveryQuoteSnapshot[];
  readonly quotedKey?: string;
  readonly retryAfterSeconds?: number;
}

export async function quoteLocalDeliveryAction(
  _previous: LocalDeliveryQuoteActionState,
  formData: FormData,
): Promise<LocalDeliveryQuoteActionState> {
  try {
    const raw = closedFormObject(formData, quoteLocalDeliveryFields);
    if (!raw) {
      return {
        status: "error",
        message: "El formulario de cotización contiene campos no permitidos.",
        quotes: [],
      };
    }
    const security = await getRequestSecurityContext();
    const db = getDatabase();
    await consumeOperationRateLimit(db, {
      operation: "checkout.local-delivery.quote.ip",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: 30,
      windowSeconds: 60,
    });
    const reference = await existingCartReference();
    if (!reference)
      return { status: "error", message: "Tu carrito ya no está disponible.", quotes: [] };
    await consumeOperationRateLimit(db, {
      operation: "checkout.local-delivery.quote.cart",
      subject: { type: "SUBJECT", subjectHash: digest(reference.accessTokenHash) },
      ipHash: security.ipHash,
      limit: 20,
      windowSeconds: 60,
    });
    const municipalityCode = (raw.municipalityCode ?? "").trim();
    if (!/^[0-9]{5}$/.test(municipalityCode)) {
      return {
        status: "error",
        message: "Selecciona departamento y municipio antes de cotizar la entrega propia.",
        quotes: [],
      };
    }
    const rawLat = (raw.deliveryLatitude ?? "").trim();
    const rawLng = (raw.deliveryLongitude ?? "").trim();
    if (rawLat.length > 24 || rawLng.length > 24) {
      return {
        status: "error",
        message: "Las coordenadas de entrega no son válidas.",
        quotes: [],
      };
    }
    const point = {
      latitudeE6: coordinateE6(rawLat, "deliveryLatitude", -90_000_000, 90_000_000),
      longitudeE6: coordinateE6(rawLng, "deliveryLongitude", -180_000_000, 180_000_000),
    };
    const quotes = await orderService().localDeliveryQuotes(reference, { municipalityCode, point });
    return {
      status: "success",
      message: quotes.length
        ? "Cotizaciones de entrega propia actualizadas."
        : "No hay cobertura de entrega propia activa para estas coordenadas.",
      quotes,
      quotedKey: `${municipalityCode}:${point.latitudeE6}:${point.longitudeE6}`,
    };
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return {
        status: "error",
        message: `Realizaste varias cotizaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
        quotes: [],
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    return {
      status: "error",
      message: "No pudimos cotizar la entrega propia. Revisa las coordenadas e inténtalo de nuevo.",
      quotes: [],
    };
  }
}

export interface CheckoutShippingQuoteActionState {
  readonly status: "idle" | "success" | "error";
  readonly message: string;
  readonly offers: readonly SerializedShippingOffer[];
  readonly offersToken: string;
  readonly quotedKey: string;
  readonly estimated: boolean;
  readonly retryAfterSeconds?: number;
}

export async function quoteCheckoutShippingAction(
  _previous: CheckoutShippingQuoteActionState,
  formData: FormData,
): Promise<CheckoutShippingQuoteActionState> {
  const empty: CheckoutShippingQuoteActionState = {
    status: "error",
    message: "",
    offers: [],
    offersToken: "",
    quotedKey: "",
    estimated: false,
  };
  try {
    const raw = closedFormObject(formData, quoteShippingFields);
    if (!raw) {
      return {
        ...empty,
        message: "La solicitud de cotización contiene campos no permitidos.",
      };
    }
    const db = getDatabase();
    const security = await getRequestSecurityContext();
    await consumeOperationRateLimit(db, {
      operation: "checkout.shipping.quote.ip",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: 30,
      windowSeconds: 60,
    });
    const reference = await existingCartReference();
    if (!reference) {
      return { ...empty, message: "Tu carrito ya no está disponible." };
    }
    await consumeOperationRateLimit(db, {
      operation: "checkout.shipping.quote.cart",
      subject: { type: "SUBJECT", subjectHash: digest(reference.accessTokenHash) },
      ipHash: security.ipHash,
      limit: 20,
      windowSeconds: 60,
    });
    const municipalityCode = (raw.municipalityCode ?? "").trim();
    const departmentCode = (raw.departmentCode ?? "").trim();
    const rawLocalityCode = (raw.localityCode ?? "").trim().toLowerCase();
    if (!/^[0-9]{5}$/.test(municipalityCode) || !/^[0-9]{2}$/.test(departmentCode)) {
      return {
        ...empty,
        message: "Selecciona departamento y ciudad antes de cotizar las transportadoras.",
      };
    }
    const municipality = await db.daneMunicipality.findFirst({
      where: { code: municipalityCode, departmentCode },
      include: { department: true },
    });
    if (!municipality) {
      return {
        ...empty,
        message: "La ciudad y el departamento seleccionados no coinciden.",
      };
    }
    const zoneCatalog = getCityZoneCatalog(municipalityCode);
    const resolvedLocality = rawLocalityCode
      ? (getCityZone(municipalityCode, rawLocalityCode)?.code ?? null)
      : null;
    if (zoneCatalog && !resolvedLocality) {
      return {
        ...empty,
        message: `Selecciona tu ${zoneCatalog.zoneLabel.toLowerCase()} antes de cotizar el envío.`,
      };
    }
    const context = await orderService().prepareShippingQuoteContext(reference);
    if (!context) {
      return { ...empty, message: "Tu carrito venció o está vacío." };
    }
    const quotedKey = `${departmentCode}:${municipalityCode}:${resolvedLocality ?? ""}`;
    const defaultOwnLabel = `Envío propio ${storeConfig.name}`;
    const shippingConfig = parseShippingOperationalConfig(
      context.shippingConfigRaw,
      defaultOwnLabel,
    );
    const offers: SerializedShippingOffer[] = [];
    let anyEstimated = false;

    const ownOffer = buildOwnCarrierQuote({
      config: shippingConfig.ownCarrier,
      defaultLabel: defaultOwnLabel,
      municipalityCode,
      localityCode: resolvedLocality,
      merchandiseTotalCents: context.merchandiseTotalCents,
      now: context.now,
      timeZone: context.timeZone,
    });
    if (ownOffer) {
      offers.push({
        quoteId: ownOffer.quoteId,
        carrierCode: ownOffer.carrierCode,
        carrierName: ownOffer.carrierName,
        carrierId: ownOffer.carrierId,
        shippingCents: ownOffer.shippingCents.toString(),
        totalCents: (context.merchandiseTotalCents + ownOffer.shippingCents).toString(),
        deliveryDays: ownOffer.deliveryDays,
        deliveryPromiseAt: ownOffer.deliveryPromiseAt.toISOString(),
        codEligible: context.codEnabled && ownOffer.codEligible,
        isOwnCarrier: true,
        estimated: false,
        cutoffHour: ownOffer.cutoffHour,
        note: null,
        reviewFingerprint: context.fingerprintForOffer({
          shippingCents: ownOffer.shippingCents,
          carrierCode: ownOffer.carrierCode,
          carrierId: ownOffer.carrierId,
          quoteId: ownOffer.quoteId,
        }),
      });
    }

    let aveonlineConfigured = false;
    let aveonlineFailed = false;
    if (context.items.length > 0) {
      try {
        const MAX_AVEONLINE_OFFERS = 8;
        const MAX_AVEONLINE_COD_CARRIERS = 6;
        const MAX_AVEONLINE_COD_ITERATIONS = 3;
        const MAX_AVEONLINE_HTTP_CALLS = 13;
        const MAX_AVEONLINE_COD_CALLS = 11;
        const service = shippingService();
        const quoteSession =
          typeof service.openAveonlineQuoteSession === "function"
            ? await service.openAveonlineQuoteSession({
                ...(context.originLocation !== undefined
                  ? { originLocationId: context.originLocation?.id ?? null }
                  : {}),
                maxHttpRequests: MAX_AVEONLINE_HTTP_CALLS,
              })
            : undefined;
        const aveonlineResponse = await service.quoteAveonlineRates({
          destination: {
            municipalityCode: municipality.code,
            municipalityName: municipality.name,
            departmentName: municipality.department.name,
          },
          items: context.items,
          cashOnDelivery: false,
          ...(context.originLocation !== undefined
            ? { originLocationId: context.originLocation?.id ?? null }
            : {}),
          ...(quoteSession ? { session: quoteSession } : {}),
        });
        aveonlineConfigured = aveonlineResponse.configured;
        const sealedCredentialId = aveonlineResponse.credentialId ?? undefined;
        const sealedCredentialVersion =
          aveonlineResponse.credentialVersion ?? quoteSession?.credentialVersion ?? undefined;
        const sealedOriginLocationId =
          aveonlineResponse.originLocationId ?? context.originLocation?.id ?? undefined;
        const sealedOriginMunicipalityCode =
          aveonlineResponse.originMunicipalityCode ??
          context.originLocation?.municipalityCode ??
          undefined;
        if (
          aveonlineResponse.result &&
          sealedCredentialId &&
          sealedCredentialVersion !== undefined &&
          sealedOriginLocationId &&
          sealedOriginMunicipalityCode
        ) {
          anyEstimated = aveonlineResponse.result.estimated;
          const packed = aveonlineResponse.result.packed ?? computePackedPackage(context.items);
          const filtered = filterCarrierQuotesByConfig(
            aveonlineResponse.result.quotes,
            shippingConfig,
            packed.weightKg,
          );
          const sorted = [...filtered]
            .sort((left, right) => {
              if (left.shippingCents !== right.shippingCents) {
                return left.shippingCents < right.shippingCents ? -1 : 1;
              }
              return left.deliveryDays - right.deliveryDays;
            })
            .slice(0, MAX_AVEONLINE_OFFERS);
          let remainingCodCalls = MAX_AVEONLINE_COD_CALLS;
          const aveOffers: SerializedShippingOffer[] = [];
          for (const [index, quote] of sorted.entries()) {
            const displayName = formatCarrierDisplayName(quote.carrierName);
            const promiseAt = new Date(
              context.now.getTime() + Math.max(1, quote.deliveryDays) * 86_400_000,
            );
            let codTerms: SerializedShippingOffer["codTerms"];
            if (
              context.codEnabled &&
              !quote.estimated &&
              index < MAX_AVEONLINE_COD_CARRIERS &&
              remainingCodCalls > 0 &&
              (!quoteSession || quoteSession.remainingHttpRequests() > 0)
            ) {
              let candidateShippingCents = quote.shippingCents;
              for (
                let attempt = 0;
                attempt < MAX_AVEONLINE_COD_ITERATIONS &&
                remainingCodCalls > 0 &&
                (!quoteSession || quoteSession.remainingHttpRequests() > 0);
                attempt += 1
              ) {
                const cashOnDeliveryCents = context.merchandiseTotalCents + candidateShippingCents;
                if (cashOnDeliveryCents % 100n !== 0n) break;
                remainingCodCalls -= 1;
                try {
                  const codResponse = await service.quoteAveonlineRates({
                    destination: {
                      municipalityCode: municipality.code,
                      municipalityName: municipality.name,
                      departmentName: municipality.department.name,
                    },
                    items: context.items,
                    cashOnDelivery: true,
                    cashOnDeliveryCents,
                    merchandiseTotalCents: context.merchandiseTotalCents,
                    carrierId: quote.carrierId,
                    originLocationId: sealedOriginLocationId,
                    originMunicipalityCode: sealedOriginMunicipalityCode,
                    credentialId: sealedCredentialId,
                    credentialVersion: sealedCredentialVersion,
                    ...(quoteSession ? { session: quoteSession } : {}),
                  });
                  const codQuote = codResponse.result?.quotes.find(
                    (candidate) => candidate.carrierId === quote.carrierId,
                  );
                  if (
                    !codResponse.result ||
                    codResponse.result.estimated ||
                    !codQuote ||
                    codQuote.estimated
                  ) {
                    break;
                  }
                  if (
                    codQuote.codEligible &&
                    cashOnDeliveryCents === context.merchandiseTotalCents + codQuote.shippingCents
                  ) {
                    const codPromiseAt = new Date(
                      context.now.getTime() + Math.max(1, codQuote.deliveryDays) * 86_400_000,
                    );
                    codTerms = {
                      quoteId: codQuote.quoteId,
                      shippingCents: codQuote.shippingCents.toString(),
                      totalCents: (
                        context.merchandiseTotalCents + codQuote.shippingCents
                      ).toString(),
                      deliveryPromiseAt: codPromiseAt.toISOString(),
                      reviewFingerprint: context.fingerprintForOffer({
                        shippingCents: codQuote.shippingCents,
                        carrierCode: codQuote.carrierCode,
                        carrierId: codQuote.carrierId,
                        quoteId: codQuote.quoteId,
                        originLocationId: sealedOriginLocationId,
                        originMunicipalityCode: sealedOriginMunicipalityCode,
                        credentialId: sealedCredentialId,
                        credentialVersion: sealedCredentialVersion,
                      }),
                    };
                    break;
                  }
                  if (codQuote.shippingCents === candidateShippingCents) break;
                  candidateShippingCents = codQuote.shippingCents;
                } catch (codError) {
                  if (codError instanceof ShippingConflictError) throw codError;
                  break;
                }
              }
            }
            aveOffers.push({
              quoteId: quote.quoteId,
              carrierCode: quote.carrierCode,
              carrierName: displayName,
              carrierId: quote.carrierId,
              originLocationId: sealedOriginLocationId,
              originMunicipalityCode: sealedOriginMunicipalityCode,
              credentialId: sealedCredentialId,
              credentialVersion: sealedCredentialVersion,
              shippingCents: quote.shippingCents.toString(),
              totalCents: (context.merchandiseTotalCents + quote.shippingCents).toString(),
              deliveryDays: quote.deliveryDays,
              deliveryPromiseAt: promiseAt.toISOString(),
              codEligible: codTerms !== undefined,
              ...(codTerms ? { codTerms } : {}),
              isOwnCarrier: false,
              estimated: quote.estimated,
              cutoffHour: null,
              note: quote.note,
              reviewFingerprint: context.fingerprintForOffer({
                shippingCents: quote.shippingCents,
                carrierCode: quote.carrierCode,
                carrierId: quote.carrierId,
                quoteId: quote.quoteId,
                originLocationId: sealedOriginLocationId,
                originMunicipalityCode: sealedOriginMunicipalityCode,
                credentialId: sealedCredentialId,
                credentialVersion: sealedCredentialVersion,
              }),
            });
          }
          await quoteSession?.assertUnchanged();
          offers.push(...aveOffers);
        }
      } catch (error) {
        aveonlineConfigured = true;
        aveonlineFailed =
          error instanceof ShippingProviderError && error.code === "NETWORK_UNCERTAIN";
      }
    }

    if (offers.length === 0) {
      const allowStandardFallback =
        !aveonlineConfigured || (aveonlineFailed && context.standardShippingCents > 0n);
      if (allowStandardFallback) {
        const standardPromise = new Date(
          context.now.getTime() + context.deliveryPromiseDays * 86_400_000,
        );
        if (aveonlineFailed) anyEstimated = true;
        offers.push({
          quoteId: STANDARD_CARRIER_CODE,
          carrierCode: STANDARD_CARRIER_CODE,
          carrierName: "Envío estándar nacional",
          carrierId: STANDARD_CARRIER_CODE,
          shippingCents: context.standardShippingCents.toString(),
          totalCents: (context.merchandiseTotalCents + context.standardShippingCents).toString(),
          deliveryDays: context.deliveryPromiseDays,
          deliveryPromiseAt: standardPromise.toISOString(),
          codEligible: false,
          isOwnCarrier: false,
          estimated: aveonlineFailed,
          cutoffHour: null,
          note: aveonlineFailed
            ? "Tarifa estándar aplicada temporalmente mientras se restablece el cotizador en vivo."
            : null,
          reviewFingerprint: context.standardOfferFingerprint,
        });
      } else if (aveonlineFailed) {
        return {
          ...empty,
          quotedKey,
          message:
            "El cotizador de transportadoras no está disponible temporalmente. Inténtalo de nuevo en unos minutos.",
        };
      } else {
        return {
          ...empty,
          quotedKey,
          message: "No encontramos transportadoras activas con cobertura para este destino y peso.",
        };
      }
    }

    const offersToken = signShippingOffersToken({
      cartId: context.cartId,
      municipalityCode,
      localityCode: resolvedLocality ?? "",
      offers,
      nowMs: context.now.getTime(),
    });
    const ownNotice =
      offers.some((offer) => offer.carrierCode === OWN_CARRIER_CODE) && aveonlineFailed
        ? " Mostrando envío propio disponible mientras se restablecen las transportadoras nacionales."
        : "";
    return {
      status: "success",
      message: `${offers.length === 1 ? "1 opción de envío disponible." : `${offers.length} opciones de envío disponibles.`}${ownNotice}`,
      offers,
      offersToken,
      quotedKey,
      estimated: anyEstimated,
    };
  } catch (error) {
    if (error instanceof OperationRateLimitError) {
      return {
        ...empty,
        message: `Realizaste varias cotizaciones seguidas. Inténtalo de nuevo en ${error.retryAfterSeconds} segundos.`,
        retryAfterSeconds: error.retryAfterSeconds,
      };
    }
    return {
      ...empty,
      message: "No pudimos cotizar el envío en este momento. Inténtalo de nuevo.",
    };
  }
}
