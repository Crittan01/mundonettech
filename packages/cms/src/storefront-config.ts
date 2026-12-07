import { calculateColombianNitVerificationDigit } from "@mundonettech/core";
import { z } from "zod";

if (typeof globalThis !== "undefined" && "document" in globalThis) {
  z.config({ jitless: true });
}

const controlCharsPattern = /[\u0000-\u001f\u007f]/;
const htmlTagOrCommentPattern = /<(?:[a-zA-Z!/])/;
const e164Pattern = /^\+[1-9][0-9]{7,14}$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isSafePlainText(value: string): boolean {
  return !controlCharsPattern.test(value) && !htmlTagOrCommentPattern.test(value);
}

function isSafeStorefrontHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return false;
  if (/[\s\\\u0000-\u001f\u007f]/.test(trimmed) || htmlTagOrCommentPattern.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isSafeHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return false;
  if (/[\s\\\u0000-\u001f\u007f]/.test(trimmed) || htmlTagOrCommentPattern.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const optionalHttpsUrlSchema = z
  .union([
    z
      .string()
      .trim()
      .max(300)
      .refine((value) => value === "" || isSafeHttpsUrl(value), {
        message: "Social URL must be a safe HTTPS URL without embedded credentials.",
      }),
    z.null(),
  ])
  .optional();

const announcementBarSchema = z
  .object({
    enabled: z.boolean(),
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9_-]*$/i),
    message: z
      .string()
      .trim()
      .max(200)
      .refine(isSafePlainText, "Announcement text cannot include HTML or control characters."),
    ctaLabel: z
      .string()
      .trim()
      .max(48)
      .refine(isSafePlainText, "CTA label cannot include HTML or control characters.")
      .optional(),
    ctaHref: z
      .string()
      .trim()
      .max(300)
      .refine((value) => value === "" || isSafeStorefrontHref(value), {
        message: "CTA link must be a safe local path or HTTPS URL without embedded credentials.",
      })
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.enabled && value.message.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["message"],
        message: "Announcement message is required when the bar is enabled.",
      });
    }
    const hasLabel = Boolean(value.ctaLabel && value.ctaLabel.length > 0);
    const hasHref = Boolean(value.ctaHref && value.ctaHref.length > 0);
    if (hasLabel !== hasHref) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasLabel ? "ctaHref" : "ctaLabel"],
        message: "CTA label and link must both be provided or both left empty.",
      });
    }
  });

const whatsappConfigSchema = z
  .object({
    floatingEnabled: z.boolean().optional(),
    defaultMessage: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(isSafePlainText, "WhatsApp message cannot include HTML or control characters.")
      .optional(),
    productMessageTemplate: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(isSafePlainText, "WhatsApp template cannot include HTML or control characters.")
      .optional(),
    b2bMessage: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(isSafePlainText, "WhatsApp B2B message cannot include HTML or control characters.")
      .optional(),
    supportMessage: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(
        isSafePlainText,
        "WhatsApp support message cannot include HTML or control characters.",
      )
      .optional(),
  })
  .strict();

const socialLinksSchema = z
  .object({
    instagram: optionalHttpsUrlSchema,
    facebook: optionalHttpsUrlSchema,
    youtube: optionalHttpsUrlSchema,
    tiktok: optionalHttpsUrlSchema,
    linkedin: optionalHttpsUrlSchema,
  })
  .strict();

const footerConfigSchema = z
  .object({
    supportEmail: z.string().trim().email().max(320).optional(),
    businessHours: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(isSafePlainText, "Business hours cannot include HTML or control characters.")
      .optional(),
    daneCoverageText: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(isSafePlainText, "DANE coverage text cannot include HTML or control characters.")
      .optional(),
    socialLinks: socialLinksSchema.optional(),
  })
  .strict();

const paymentMethodsSchema = z
  .object({
    wompi: z.boolean().optional(),
    visa: z.boolean().optional(),
    mastercard: z.boolean().optional(),
    pse: z.boolean().optional(),
    nequi: z.boolean().optional(),
    bancolombia: z.boolean().optional(),
    daviplata: z.boolean().optional(),
  })
  .strict();

const promoBannerSchema = z
  .object({
    enabled: z.boolean(),
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9_-]*$/i),
    cmsPageSlug: z
      .string()
      .trim()
      .max(160)
      .refine((value) => value === "" || slugPattern.test(value), {
        message: "CMS page slug must contain lowercase letters, digits, and hyphens.",
      })
      .optional(),
    badge: z
      .string()
      .trim()
      .max(48)
      .refine(isSafePlainText, "Promo badge cannot include HTML or control characters.")
      .optional(),
    title: z
      .string()
      .trim()
      .max(120)
      .refine(isSafePlainText, "Promo title cannot include HTML or control characters."),
    body: z
      .string()
      .trim()
      .max(300)
      .refine(isSafePlainText, "Promo body cannot include HTML or control characters."),
    ctaLabel: z
      .string()
      .trim()
      .max(48)
      .refine(isSafePlainText, "Promo CTA label cannot include HTML or control characters.")
      .optional(),
    ctaHref: z
      .string()
      .trim()
      .max(300)
      .refine((value) => value === "" || isSafeStorefrontHref(value), {
        message: "Promo CTA link must be a safe local path or HTTPS URL.",
      })
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasLabel = Boolean(value.ctaLabel && value.ctaLabel.length > 0);
    const hasHref = Boolean(value.ctaHref && value.ctaHref.length > 0);
    if (hasLabel !== hasHref) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasLabel ? "ctaHref" : "ctaLabel"],
        message: "Promo CTA label and link must both be provided or both left empty.",
      });
    }
    if (
      value.enabled &&
      !(value.cmsPageSlug && value.cmsPageSlug.length > 0) &&
      value.title.length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["title"],
        message: "Enabled promo banner requires a CMS page slug or title.",
      });
    }
  });

const policiesConfigSchema = z
  .object({
    deliveryPromiseText: z
      .string()
      .trim()
      .min(1)
      .max(360)
      .refine(isSafePlainText, "Delivery promise text cannot include HTML or control characters.")
      .optional(),
    warrantySummary: z
      .string()
      .trim()
      .min(1)
      .max(360)
      .refine(isSafePlainText, "Warranty summary cannot include HTML or control characters.")
      .optional(),
  })
  .strict();

const optionalPlainText = (max: number, label: string) =>
  z
    .union([
      z
        .string()
        .trim()
        .max(max)
        .refine((value) => value === "" || isSafePlainText(value), {
          message: `${label} cannot include HTML or control characters.`,
        }),
      z.null(),
    ])
    .optional();

const taxIdPattern = /^[0-9][0-9.\- ]{4,28}[0-9]$/;

function isValidColombianTaxId(value: string): boolean {
  if (!taxIdPattern.test(value)) return false;
  const compact = value.replace(/[.\s]/g, "");
  const nitMatch = /^([0-9]{5,15})-([0-9])$/.exec(compact);
  if (nitMatch) {
    const expectedDv = calculateColombianNitVerificationDigit(nitMatch[1]!);
    return expectedDv !== null && expectedDv === nitMatch[2];
  }
  return /^[0-9]{5,15}$/.test(compact);
}

const legalIdentitySchema = z
  .object({
    entityType: z.enum(["NATURAL_PERSON", "LEGAL_ENTITY"]).optional(),
    holderName: optionalPlainText(200, "Legal holder name"),
    taxId: z
      .union([
        z
          .string()
          .trim()
          .max(40)
          .refine((value) => value === "" || isValidColombianTaxId(value), {
            message:
              "Tax ID (NIT / CC-DV) must be valid and match DIAN Modulo 11 verification digit.",
          }),
        z.null(),
      ])
      .optional(),
    notificationAddress: optionalPlainText(240, "Judicial notification address"),
    city: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine(isSafePlainText, "City cannot include HTML or control characters.")
      .optional(),
    privacyEmail: z.string().trim().email().max(320).optional(),
    b2bEmail: z.string().trim().email().max(320).optional(),
    ordersEmail: z.string().trim().email().max(320).optional(),
  })
  .strict();

export const storefrontConfigSchema = z
  .object({
    announcementBar: announcementBarSchema.optional(),
    whatsapp: whatsappConfigSchema.optional(),
    footer: footerConfigSchema.optional(),
    paymentMethods: paymentMethodsSchema.optional(),
    promoBanner: promoBannerSchema.optional(),
    policies: policiesConfigSchema.optional(),
    legalIdentity: legalIdentitySchema.optional(),
  })
  .strict();

export type StorefrontConfigData = z.infer<typeof storefrontConfigSchema>;

export interface ResolvedAnnouncementBar {
  readonly enabled: boolean;
  readonly id: string;
  readonly message: string;
  readonly ctaLabel: string | null;
  readonly ctaHref: string | null;
}

export interface ResolvedWhatsAppConfig {
  readonly floatingEnabled: boolean;
  readonly defaultMessage: string;
  readonly productMessageTemplate: string;
  readonly b2bMessage: string;
  readonly supportMessage: string;
}

export interface ResolvedSocialLinks {
  readonly instagram: string | null;
  readonly facebook: string | null;
  readonly youtube: string | null;
  readonly tiktok: string | null;
  readonly linkedin: string | null;
}

export interface ResolvedFooterConfig {
  readonly supportEmail: string;
  readonly businessHours: string;
  readonly daneCoverageText: string;
  readonly socialLinks: ResolvedSocialLinks;
}

export interface ResolvedPaymentMethodsConfig {
  readonly wompi: boolean;
  readonly visa: boolean;
  readonly mastercard: boolean;
  readonly pse: boolean;
  readonly nequi: boolean;
  readonly bancolombia: boolean;
  readonly daviplata: boolean;
}

export interface ResolvedPromoBannerConfig {
  readonly enabled: boolean;
  readonly id: string;
  readonly cmsPageSlug: string | null;
  readonly badge: string | null;
  readonly title: string;
  readonly body: string;
  readonly ctaLabel: string | null;
  readonly ctaHref: string | null;
}

export interface ResolvedPoliciesConfig {
  readonly deliveryPromiseText: string;
  readonly warrantySummary: string;
}

export type LegalEntityType = "NATURAL_PERSON" | "LEGAL_ENTITY";

export interface ResolvedLegalIdentityConfig {
  readonly entityType: LegalEntityType;
  readonly holderName: string | null;
  readonly taxId: string | null;
  readonly notificationAddress: string | null;
  readonly city: string;
  readonly privacyEmail: string;
  readonly b2bEmail: string;
  readonly ordersEmail: string;
}

export interface StorefrontConfigFallback {
  readonly announcementBar: {
    readonly enabled: boolean;
    readonly id: string;
    readonly message: string;
    readonly ctaLabel?: string | null;
    readonly ctaHref?: string | null;
  };
  readonly whatsapp?: Partial<ResolvedWhatsAppConfig>;
  readonly footer?: {
    readonly supportEmail?: string;
    readonly businessHours?: string;
    readonly daneCoverageText?: string;
    readonly socialLinks?: Partial<ResolvedSocialLinks>;
  };
  readonly paymentMethods?: Partial<ResolvedPaymentMethodsConfig>;
  readonly promoBanner?: {
    readonly enabled: boolean;
    readonly id: string;
    readonly cmsPageSlug?: string | null;
    readonly badge?: string | null;
    readonly title: string;
    readonly body: string;
    readonly ctaLabel?: string | null;
    readonly ctaHref?: string | null;
  };
  readonly policies?: Partial<ResolvedPoliciesConfig>;
  readonly legalIdentity?: Partial<ResolvedLegalIdentityConfig>;
}

export interface ResolvedStorefrontConfig {
  readonly announcementBar: ResolvedAnnouncementBar;
  readonly whatsapp: ResolvedWhatsAppConfig;
  readonly footer: ResolvedFooterConfig;
  readonly paymentMethods: ResolvedPaymentMethodsConfig;
  readonly promoBanner: ResolvedPromoBannerConfig;
  readonly policies: ResolvedPoliciesConfig;
  readonly legalIdentity: ResolvedLegalIdentityConfig;
}

function cleanOptionalUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed && isSafeHttpsUrl(trimmed) ? trimmed : null;
}

function cleanOptionalPlainText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed && isSafePlainText(trimmed) ? trimmed : null;
}

export function parseStorefrontConfig(raw: unknown): StorefrontConfigData {
  if (raw === null || raw === undefined) return {};
  return storefrontConfigSchema.parse(raw);
}

export function resolveStorefrontConfig(
  raw: unknown,
  fallback: StorefrontConfigFallback,
): ResolvedStorefrontConfig {
  const parsed = storefrontConfigSchema.safeParse(raw);
  const data = parsed.success ? parsed.data : {};

  const barSource = data.announcementBar ?? fallback.announcementBar;
  const barCtaLabel = barSource.ctaLabel?.trim() || null;
  const barCtaHref = barSource.ctaHref?.trim() || null;

  const waData = data.whatsapp;
  const waFallback = fallback.whatsapp;

  const footerData = data.footer;
  const footerFallback = fallback.footer;
  const socialData = footerData?.socialLinks;
  const socialFallback = footerFallback?.socialLinks;

  const payData = data.paymentMethods;
  const payFallback = fallback.paymentMethods;

  const promoSource = data.promoBanner ??
    fallback.promoBanner ?? {
      enabled: false,
      id: "promo-default",
      cmsPageSlug: "promo-home",
      badge: null,
      title: "",
      body: "",
      ctaLabel: null,
      ctaHref: null,
    };
  const promoCtaLabel = promoSource.ctaLabel?.trim() || null;
  const promoCtaHref = promoSource.ctaHref?.trim() || null;

  return {
    announcementBar: {
      enabled: barSource.enabled,
      id: barSource.id,
      message: barSource.message,
      ctaLabel: barCtaLabel && barCtaHref ? barCtaLabel : null,
      ctaHref: barCtaLabel && barCtaHref ? barCtaHref : null,
    },
    whatsapp: {
      floatingEnabled: waData?.floatingEnabled ?? waFallback?.floatingEnabled ?? true,
      defaultMessage:
        waData?.defaultMessage?.trim() ||
        waFallback?.defaultMessage?.trim() ||
        "Hola, necesito asesoría sobre productos disponibles.",
      productMessageTemplate:
        waData?.productMessageTemplate?.trim() ||
        waFallback?.productMessageTemplate?.trim() ||
        "Hola, quiero consultar disponibilidad y detalles de {{productName}}.",
      b2bMessage:
        waData?.b2bMessage?.trim() ||
        waFallback?.b2bMessage?.trim() ||
        "Hola, necesito una cotización corporativa para mi empresa.",
      supportMessage:
        waData?.supportMessage?.trim() ||
        waFallback?.supportMessage?.trim() ||
        "Hola, necesito ayuda con mi pedido o garantía.",
    },
    footer: {
      supportEmail: footerData?.supportEmail?.trim() || footerFallback?.supportEmail?.trim() || "",
      businessHours:
        footerData?.businessHours?.trim() || footerFallback?.businessHours?.trim() || "",
      daneCoverageText:
        footerData?.daneCoverageText?.trim() ||
        footerFallback?.daneCoverageText?.trim() ||
        "Envíos verificados DANE en Colombia",
      socialLinks: {
        instagram:
          socialData && "instagram" in socialData
            ? cleanOptionalUrl(socialData.instagram)
            : cleanOptionalUrl(socialFallback?.instagram),
        facebook:
          socialData && "facebook" in socialData
            ? cleanOptionalUrl(socialData.facebook)
            : cleanOptionalUrl(socialFallback?.facebook),
        youtube:
          socialData && "youtube" in socialData
            ? cleanOptionalUrl(socialData.youtube)
            : cleanOptionalUrl(socialFallback?.youtube),
        tiktok:
          socialData && "tiktok" in socialData
            ? cleanOptionalUrl(socialData.tiktok)
            : cleanOptionalUrl(socialFallback?.tiktok),
        linkedin:
          socialData && "linkedin" in socialData
            ? cleanOptionalUrl(socialData.linkedin)
            : cleanOptionalUrl(socialFallback?.linkedin),
      },
    },
    paymentMethods: {
      wompi: payData?.wompi ?? payFallback?.wompi ?? true,
      visa: payData?.visa ?? payFallback?.visa ?? true,
      mastercard: payData?.mastercard ?? payFallback?.mastercard ?? true,
      pse: payData?.pse ?? payFallback?.pse ?? true,
      nequi: payData?.nequi ?? payFallback?.nequi ?? true,
      bancolombia: payData?.bancolombia ?? payFallback?.bancolombia ?? true,
      daviplata: payData?.daviplata ?? payFallback?.daviplata ?? true,
    },
    promoBanner: {
      enabled: promoSource.enabled,
      id: promoSource.id,
      cmsPageSlug: promoSource.cmsPageSlug?.trim() || null,
      badge: promoSource.badge?.trim() || null,
      title: promoSource.title,
      body: promoSource.body,
      ctaLabel: promoCtaLabel && promoCtaHref ? promoCtaLabel : null,
      ctaHref: promoCtaLabel && promoCtaHref ? promoCtaHref : null,
    },
    policies: {
      deliveryPromiseText:
        data.policies?.deliveryPromiseText?.trim() ||
        fallback.policies?.deliveryPromiseText?.trim() ||
        "Despachos verificados DANE en toda Colombia.",
      warrantySummary:
        data.policies?.warrantySummary?.trim() ||
        fallback.policies?.warrantySummary?.trim() ||
        "Garantía legal y del fabricante en Colombia (Ley 1480 de 2011).",
    },
    legalIdentity: {
      entityType:
        data.legalIdentity?.entityType ?? fallback.legalIdentity?.entityType ?? "NATURAL_PERSON",
      holderName:
        data.legalIdentity && "holderName" in data.legalIdentity
          ? cleanOptionalPlainText(data.legalIdentity.holderName)
          : cleanOptionalPlainText(fallback.legalIdentity?.holderName),
      taxId:
        data.legalIdentity && "taxId" in data.legalIdentity
          ? cleanOptionalPlainText(data.legalIdentity.taxId)
          : cleanOptionalPlainText(fallback.legalIdentity?.taxId),
      notificationAddress:
        data.legalIdentity && "notificationAddress" in data.legalIdentity
          ? cleanOptionalPlainText(data.legalIdentity.notificationAddress)
          : cleanOptionalPlainText(fallback.legalIdentity?.notificationAddress),
      city:
        data.legalIdentity?.city?.trim() || fallback.legalIdentity?.city?.trim() || "Bogotá D.C.",
      privacyEmail:
        data.legalIdentity?.privacyEmail?.trim() ||
        fallback.legalIdentity?.privacyEmail?.trim() ||
        footerData?.supportEmail?.trim() ||
        footerFallback?.supportEmail?.trim() ||
        "",
      b2bEmail:
        data.legalIdentity?.b2bEmail?.trim() ||
        fallback.legalIdentity?.b2bEmail?.trim() ||
        footerData?.supportEmail?.trim() ||
        footerFallback?.supportEmail?.trim() ||
        "",
      ordersEmail:
        data.legalIdentity?.ordersEmail?.trim() ||
        fallback.legalIdentity?.ordersEmail?.trim() ||
        footerData?.supportEmail?.trim() ||
        footerFallback?.supportEmail?.trim() ||
        "",
    },
  };
}

export function buildWhatsAppUrl(
  whatsappE164: string | null | undefined,
  message: string,
): string | null {
  const trimmed = whatsappE164?.trim() ?? "";
  if (!e164Pattern.test(trimmed)) return null;
  const digits = trimmed.slice(1);
  const cleanMessage = message
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 500);
  if (!cleanMessage) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(cleanMessage)}`;
}

export function formatProductWhatsAppMessage(template: string, productName: string): string {
  const safeName = productName
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 140);
  if (template.includes("{{productName}}")) {
    return template.replaceAll("{{productName}}", safeName);
  }
  return safeName ? `${template} (${safeName})` : template;
}
