import { z } from "zod";

const controlCharsPattern = /[\u0000-\u001f\u007f]/;
const htmlTagOrCommentPattern = /<(?:[a-zA-Z!/])/;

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

export const storefrontConfigSchema = z
  .object({
    announcementBar: announcementBarSchema.optional(),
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

export interface StorefrontConfigFallback {
  readonly announcementBar: {
    readonly enabled: boolean;
    readonly id: string;
    readonly message: string;
    readonly ctaLabel?: string | null;
    readonly ctaHref?: string | null;
  };
}

export interface ResolvedStorefrontConfig {
  readonly announcementBar: ResolvedAnnouncementBar;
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
  const bar = parsed.success ? parsed.data.announcementBar : undefined;
  const source = bar ?? fallback.announcementBar;
  const ctaLabel = source.ctaLabel?.trim() || null;
  const ctaHref = source.ctaHref?.trim() || null;
  return {
    announcementBar: {
      enabled: source.enabled,
      id: source.id,
      message: source.message,
      ctaLabel: ctaLabel && ctaHref ? ctaLabel : null,
      ctaHref: ctaLabel && ctaHref ? ctaHref : null,
    },
  };
}
