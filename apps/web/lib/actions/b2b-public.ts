"use server";

import { storeConfig } from "@mundonettech/config/store";
import { calculateColombianNitVerificationDigit } from "@mundonettech/core";
import {
  B2bError,
  CheckoutConflictError,
  consumeOperationRateLimit,
  CrmError,
  OperationRateLimitError,
} from "@mundonettech/db";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  closedFormObject,
  formString,
  type ActionState,
} from "@/lib/action-state";
import { b2bService, hashProposalToken, receiptTokenForProposal, sha256 } from "@/lib/b2b";
import { orderService } from "@/lib/checkout";
import { checkoutMutationMessage } from "@/lib/checkout-errors";
import { getDatabase } from "@/lib/db";
import {
  normalizePhoneE164,
  optionalTrimmedText as optionalText,
  phoneInputPattern,
} from "@/lib/form-validation";
import { getConfiguredLegalDocument as legalDocument } from "@/lib/legal";
import { getRequestSecurityContext } from "@/lib/security/request-context";
import { verifyTurnstileToken } from "@/lib/security/turnstile";

const leadSchema = z
  .object({
    submissionId: z.string().uuid(),
    legalName: z.string().trim().min(2).max(200),
    commercialName: optionalText(200),
    taxId: z
      .string()
      .trim()
      .transform((value) => value.replace(/[.\s]/g, ""))
      .superRefine((value, ctx) => {
        const match = /^(\d{6,10})-(\d)$/.exec(value);
        if (!match?.[1] || !match[2]) {
          ctx.addIssue({
            code: "custom",
            message: "Ingresa un NIT de 6 a 10 dígitos y su dígito de verificación.",
          });
          return;
        }
        const expectedDigit = calculateColombianNitVerificationDigit(match[1]);
        if (expectedDigit !== match[2]) {
          ctx.addIssue({
            code: "custom",
            message: `El dígito de verificación esperado es ${expectedDigit}.`,
          });
        }
      }),
    givenName: z.string().trim().min(2).max(100),
    familyName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(320),
    phoneE164: z
      .string()
      .trim()
      .min(8)
      .max(24)
      .regex(phoneInputPattern)
      .transform((value, ctx) => {
        try {
          return normalizePhoneE164(value);
        } catch {
          ctx.addIssue({ code: "custom", message: "Teléfono inválido." });
          return z.NEVER;
        }
      }),
    requirements: z.string().trim().min(10).max(5000),
    dataProcessingAccepted: z.literal("true"),
    turnstileToken: z.string().max(2048),
    website: z.string().max(0),
  })
  .strict();

const acceptanceSchema = z
  .object({
    submissionId: z.string().uuid(),
    proposalId: z.string().uuid(),
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    reviewFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    recipientName: z.string().trim().min(2).max(200),
    signerName: z.string().trim().min(2).max(200),
    signerDocumentType: z.enum(["11", "12", "13", "21", "22", "31", "41", "42", "50", "91"]),
    signerDocumentNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9.-]{3,30}$/),
    buyerDocumentType: z.enum(["11", "12", "13", "21", "22", "31", "41", "42", "50", "91"]),
    buyerTaxRegime: z.enum(["NO_RESPONSABLE_IVA", "RESPONSABLE_IVA"]),
    departmentCode: z.string().regex(/^[0-9]{2}$/),
    municipalityCode: z.string().regex(/^[0-9]{5}$/),
    addressLine1: z.string().trim().min(5).max(200),
    addressLine2: optionalText(200),
    neighborhood: optionalText(120),
    postalCode: z.union([z.string().regex(/^[0-9]{6}$/), z.literal("")]),
    deliveryNotes: z
      .string()
      .optional()
      .transform((value) => {
        const normalized = (value ?? "").replace(/[\r\n\t]+/g, " ").trim();
        return normalized.length === 0 ? null : normalized;
      })
      .refine(
        (value) => value === null || (value.length <= 500 && !/[\u0000-\u001f\u007f]/.test(value)),
        "Indicaciones inválidas.",
      ),
    termsAccepted: z.literal("true"),
    dataProcessingAccepted: z.literal("true"),
    signatureAccepted: z.literal("true"),
  })
  .strict()
  .superRefine((value, ctx) => {
    const compact = value.signerDocumentNumber.trim();
    if (value.signerDocumentType === "12" || value.signerDocumentType === "13") {
      if (!/^\d{6,10}$/.test(compact)) {
        ctx.addIssue({
          code: "custom",
          path: ["signerDocumentNumber"],
          message: "Ingresa entre 6 y 10 dígitos, sin espacios ni símbolos.",
        });
      }
    } else if (value.signerDocumentType === "31") {
      const match = /^(\d{6,10})-(\d)$/.exec(compact.replace(/[.\s]/g, ""));
      if (!match?.[1] || !match[2]) {
        ctx.addIssue({
          code: "custom",
          path: ["signerDocumentNumber"],
          message: "Ingresa un NIT de 6 a 10 dígitos y su dígito de verificación.",
        });
      } else {
        const expectedDigit = calculateColombianNitVerificationDigit(match[1]);
        if (expectedDigit !== match[2]) {
          ctx.addIssue({
            code: "custom",
            path: ["signerDocumentNumber"],
            message: `El dígito de verificación esperado es ${expectedDigit}.`,
          });
        }
      }
    } else if (value.signerDocumentType === "22" || value.signerDocumentType === "41") {
      if (!/^[A-Za-z0-9]{3,30}$/.test(compact)) {
        ctx.addIssue({
          code: "custom",
          path: ["signerDocumentNumber"],
          message: "Usa de 3 a 30 letras o números, sin espacios ni símbolos.",
        });
      }
    }
  });

const publicValueSchemas = { submissionId: z.string().uuid() } as const;
const validationFields = new Set([
  ...Object.keys(leadSchema.shape),
  ...Object.keys(acceptanceSchema.shape),
]);

function publicValues(formData: FormData): Record<string, string> {
  const submissionId = formString(formData, "submissionId");
  return publicValueSchemas.submissionId.safeParse(submissionId).success ? { submissionId } : {};
}

function fieldErrors(error: z.ZodError): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && validationFields.has(field) && !result[field]) {
      result[field] = ["Revisa este campo."];
    }
  }
  return result;
}

function validationFailure(
  message: string,
  values: Record<string, string>,
  error: z.ZodError,
): ActionState {
  return { ...actionError(message, values), fieldErrors: fieldErrors(error) };
}

function b2bFailure(error: unknown, values: Record<string, string>): ActionState {
  if (error instanceof OperationRateLimitError) {
    return actionError(
      `Demasiadas solicitudes. Espera ${error.retryAfterSeconds} segundos e inténtalo de nuevo.`,
      values,
    );
  }
  if (error instanceof CrmError) {
    return actionError("Revisa los campos obligatorios y los formatos ingresados.", values);
  }
  if (error instanceof B2bError) {
    const messages = {
      VALIDATION: "Revisa los datos comerciales, cantidades, precios y vigencia ingresados.",
      NOT_FOUND: "La propuesta o el registro comercial ya no está disponible.",
      CONFLICT: "La propuesta cambió o ya fue procesada. Recarga y revisa antes de continuar.",
      EXPIRED: "La propuesta venció. Solicita una nueva versión a tu asesor.",
      FORBIDDEN: "No tienes autorización para esta operación B2B.",
    } as const;
    return actionError(messages[error.code], values);
  }
  if (error instanceof z.ZodError) {
    return validationFailure(
      "Revisa los campos obligatorios y los formatos ingresados.",
      values,
      error,
    );
  }
  if (error instanceof TypeError || error instanceof RangeError) {
    return actionError("Revisa los campos obligatorios y los formatos ingresados.", values);
  }
  return actionError(checkoutMutationMessage(error), values);
}

export async function captureB2bOpportunityAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!storeConfig.modules.wholesale) {
    return actionError("El canal empresarial no está habilitado en este momento.");
  }
  const values = publicValues(formData);
  const raw = closedFormObject(formData, Object.keys(leadSchema.shape));
  if (!raw) {
    return actionError("La solicitud contiene campos desconocidos o duplicados.", values);
  }
  const honeypot = raw.website ?? "";
  if (honeypot.trim().length > 0) {
    try {
      const security = await getRequestSecurityContext();
      await consumeOperationRateLimit(getDatabase(), {
        operation: "b2b.opportunity.capture",
        subject: { type: "IP" },
        ipHash: security.ipHash,
        limit: 10,
        windowSeconds: 900,
      });
    } catch (error) {
      return b2bFailure(error, values);
    }
    return actionSuccess(
      "Recibimos tu solicitud. Un asesor revisará tu necesidad y preparará una propuesta comercial.",
    );
  }
  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    return validationFailure(
      "Revisa la empresa, el contacto, tu necesidad, el desafío y la autorización de datos.",
      values,
      parsed.error,
    );
  }
  const input = parsed.data;
  try {
    const security = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "b2b.opportunity.capture",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: 10,
      windowSeconds: 900,
    });
    try {
      await verifyTurnstileToken(input.turnstileToken, { expectedAction: "b2b_lead" });
    } catch (error) {
      return actionError(
        error instanceof Error ? error.message : "No pudimos validar el desafío de seguridad.",
        values,
      );
    }
    const [privacy, dataProcessing] = await Promise.all([
      legalDocument("privacidad"),
      legalDocument("tratamiento-datos-personales"),
    ]);
    const acceptanceProofHash = sha256(
      JSON.stringify({
        legalName: input.legalName,
        taxId: input.taxId,
        email: input.email,
        privacy,
        dataProcessing,
        requirements: input.requirements,
      }),
    );
    const result = await b2bService().captureOpportunity({
      legalName: input.legalName,
      commercialName: input.commercialName,
      taxId: input.taxId,
      givenName: input.givenName,
      familyName: input.familyName,
      email: input.email,
      phoneE164: input.phoneE164,
      requirements: input.requirements,
      privacyPolicyVersion: dataProcessing.version,
      acceptanceProofHash,
      acceptanceIpHash: security.ipHash,
      acceptanceUserAgentHash: security.userAgentHash,
      idempotency: {
        keyHash: sha256(input.submissionId),
        subjectHash: sha256(`${input.taxId}:${input.email.toLowerCase()}`),
        requestHash: sha256(JSON.stringify({ ...input, turnstileToken: undefined })),
        expiresAt: new Date(Date.now() + 24 * 3_600_000),
      },
    });
    revalidatePath("/admin/b2b");
    revalidatePath(`/admin/b2b/${result.opportunityId}`);
    return actionSuccess(
      result.replayed
        ? "Tu solicitud ya estaba registrada. Un asesor continuará la gestión comercial."
        : "Recibimos tu solicitud. Un asesor revisará tu necesidad y preparará una propuesta comercial.",
    );
  } catch (error) {
    return b2bFailure(error, values);
  }
}

export async function acceptB2bProposalAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = publicValues(formData);
  const raw = closedFormObject(formData, Object.keys(acceptanceSchema.shape));
  if (!raw) {
    return actionError("La solicitud contiene campos desconocidos o duplicados.", values);
  }
  const parsed = acceptanceSchema.safeParse(raw);
  if (!parsed.success) {
    return validationFailure(
      "Revisa la firma, el documento, el régimen fiscal, la dirección y las tres aceptaciones.",
      values,
      parsed.error,
    );
  }
  const input = parsed.data;
  let receiptUrl: string;
  try {
    const security = await getRequestSecurityContext();
    await consumeOperationRateLimit(getDatabase(), {
      operation: "b2b.proposal.accept",
      subject: { type: "IP" },
      ipHash: security.ipHash,
      limit: 20,
      windowSeconds: 900,
    });
    const proposal = await b2bService().getPublicProposal(hashProposalToken(input.token));
    const canReplayConverted =
      proposal !== null &&
      proposal.id === input.proposalId &&
      Boolean(proposal.cartId) &&
      proposal.status === "CONVERTED";
    if (
      !proposal ||
      proposal.id !== input.proposalId ||
      !proposal.cartId ||
      (!proposal.available && !canReplayConverted)
    ) {
      return actionError(
        "Esta propuesta ya no está vigente o fue reemplazada. Solicita una nueva versión.",
        values,
      );
    }
    const [terms, privacy, dataProcessing] = await Promise.all([
      legalDocument("terminos-y-condiciones"),
      legalDocument("privacidad"),
      legalDocument("tratamiento-datos-personales"),
    ]);
    const acceptanceProofHash = sha256(
      JSON.stringify({
        proposalId: proposal.id,
        version: proposal.version,
        reviewFingerprint: input.reviewFingerprint,
        signerName: input.signerName,
        signerDocumentType: input.signerDocumentType,
        signerDocumentNumber: input.signerDocumentNumber,
        recipientName: input.recipientName,
        buyerDocumentType: input.buyerDocumentType,
        buyerTaxRegime: input.buyerTaxRegime,
        terms,
        privacy,
        dataProcessing,
      }),
    );
    const receiptToken = receiptTokenForProposal(input.token);
    let checkout: Awaited<ReturnType<ReturnType<typeof orderService>["checkout"]>>;
    try {
      checkout = await orderService().checkout({
        cart: { cartId: proposal.cartId },
        contact: {
          email: proposal.contact.email,
          givenName: proposal.contact.givenName,
          familyName: proposal.contact.familyName,
          recipientName: input.recipientName,
          phoneE164: proposal.contact.phoneE164,
          buyerDocumentType: input.buyerDocumentType,
          buyerDocumentNumber: proposal.contact.documentNumber,
          buyerTaxRegime: input.buyerTaxRegime,
          termsVersion: terms.version,
          privacyPolicyVersion: dataProcessing.version,
          acceptanceProofHash,
          acceptanceIpHash: security.ipHash,
          acceptanceUserAgentHash: security.userAgentHash,
        },
        fulfillment: {
          method: "HOME_DELIVERY",
          departmentCode: input.departmentCode,
          municipalityCode: input.municipalityCode,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2,
          neighborhood: input.neighborhood,
          postalCode: input.postalCode || null,
          deliveryNotes: input.deliveryNotes,
        },
        idempotency: {
          keyHash: sha256(input.submissionId),
          subjectHash: sha256(input.token),
          requestHash: sha256(
            JSON.stringify({
              input,
              termsVersion: terms.version,
              privacyPolicyVersion: dataProcessing.version,
            }),
          ),
          expiresAt: new Date(Date.now() + 24 * 3_600_000),
        },
        receiptAccessTokenHash: sha256(receiptToken),
        receiptDeliveryReference: input.submissionId,
        b2bAcceptance: {
          proposalId: proposal.id,
          signerName: input.signerName,
          signerDocumentType: input.signerDocumentType,
          signerDocumentNumber: input.signerDocumentNumber,
        },
        expectedReviewFingerprint: input.reviewFingerprint,
      });
    } catch (checkoutError) {
      if (canReplayConverted && checkoutError instanceof CheckoutConflictError) {
        return actionError(
          "Esta propuesta ya fue aceptada y convertida en pedido. Recarga la página para abrir tu recibo.",
          values,
        );
      }
      throw checkoutError;
    }
    updateTag("catalog:inventory");
    revalidatePath(`/propuesta/${input.token}`);
    revalidatePath(`/admin/b2b/${proposal.opportunityId}`);
    revalidatePath("/admin/b2b");
    receiptUrl = `/recibo/${receiptToken}?confirmado=1${checkout.replayed ? "&repetido=1" : ""}`;
  } catch (error) {
    return b2bFailure(error, values);
  }
  redirect(receiptUrl);
}
