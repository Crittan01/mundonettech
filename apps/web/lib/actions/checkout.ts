"use server";

import { createHash } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import {
  calculateColombianNitVerificationDigit,
  getCityZone,
  getCityZoneCatalog,
  normalizePersonName,
  parseCoordinateE6 as coordinateE6,
  validatePersonName,
} from "@mundonettech/core";
import {
  PaymentProvider,
  type CheckoutFulfillmentInput,
  type LocalDeliveryQuoteSnapshot,
} from "@mundonettech/db";
import { PaymentValidationError } from "@mundonettech/integrations";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { actionError, closedFormObject, formSnapshot, type ActionState } from "@/lib/action-state";
import { clearCartAccessToken, existingCartReference, optionalCustomerId } from "@/lib/cart";
import { orderService, readCheckoutCartReference, receiptTokenForSubmission } from "@/lib/checkout";
import { checkoutMutationMessage } from "@/lib/checkout-errors";
import { getDatabase } from "@/lib/db";
import { normalizePhoneE164, phoneInputPattern } from "@/lib/form-validation";
import {
  blockedIdentityService,
  getBankTransferInstructions,
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  getPublicSiteUrl,
  paymentService,
  storeCreditService,
} from "@/lib/integrations";
import { getConfiguredLegalDocument as legalDocument } from "@/lib/legal";
import {
  documentIdentityHash,
  emailIdentityHash,
  phoneIdentityHash,
} from "@/lib/payment-identities";
import { getRequestSecurityContext } from "@/lib/security/request-context";

const phoneValidationMessage =
  "Ingresa un teléfono válido en Colombia (10 dígitos) o formato internacional (+57…).";

const checkoutFields = [
  "submissionId",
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
  "termsAccepted",
  "dataProcessingAccepted",
  "advertisingAccepted",
] as const;

const quoteLocalDeliveryFields = [
  "municipalityCode",
  "deliveryLatitude",
  "deliveryLongitude",
] as const;

const submissionSchema = z
  .object({
    submissionId: z.string().uuid("El identificador del formulario no es válido."),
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
  const raw = closedFormObject(formData, checkoutFields);
  if (!raw) {
    return actionError(
      "El formulario contiene campos no permitidos. Recarga la página e inténtalo de nuevo.",
      values,
    );
  }
  const parsed = submissionSchema.safeParse({
    submissionId: raw.submissionId ?? "",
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
    const [terms, privacy, dataProcessing] = await Promise.all([
      legalDocument("terminos-y-condiciones"),
      legalDocument("privacidad"),
      legalDocument("tratamiento-datos-personales"),
    ]);
    const resolvedLocality = input.municipalityCode
      ? (getCityZone(input.municipalityCode, input.localityCode)?.code ?? null)
      : null;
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
          : { ...destination, method: "HOME_DELIVERY" };
    const subjectHash = digest(reference.accessTokenHash);
    const requestHash = digest(
      JSON.stringify({
        subjectHash: Buffer.from(subjectHash).toString("base64"),
        input,
        termsVersion: terms.version,
        privacyPolicyVersion: dataProcessing.version,
      }),
    );
    const security = await getRequestSecurityContext();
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
    const receiptToken = receiptTokenForSubmission(input.submissionId);
    const idempotencyKeyHash = digest(input.submissionId);
    const existingReceipt = await orderService()
      .getReceiptByToken(digest(receiptToken))
      .catch(() => null);
    const isLikelyReplay = existingReceipt !== null;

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
        expiresAt: new Date(Date.now() + 24 * 3_600_000),
      },
      receiptAccessTokenHash: digest(receiptToken),
      receiptDeliveryReference: input.submissionId,
      expectedReviewFingerprint: input.reviewFingerprint,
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
          await paymentService().resumeWompiCheckout({
            paymentAttemptId: existingAttempt.id,
            orderId: checkout.orderId,
            returnUrl: `${getPublicSiteUrl()}/recibo/${receiptToken}`,
          });
          receiptUrl = `/recibo/${receiptToken}?confirmado=1&pagar=wompi`;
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
            ? `/recibo/${receiptToken}?confirmado=1&pagar=wompi`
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
    const reference = await existingCartReference();
    if (!reference)
      return { status: "error", message: "Tu carrito ya no está disponible.", quotes: [] };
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
  } catch {
    return {
      status: "error",
      message: "No pudimos cotizar la entrega propia. Revisa las coordenadas e inténtalo de nuevo.",
      quotes: [],
    };
  }
}
