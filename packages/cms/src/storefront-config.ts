import { z } from "zod";

function isSafeStorefrontHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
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
    message: z.string().trim().min(1).max(200),
    ctaLabel: z.string().trim().max(48).optional(),
    ctaHref: z
      .string()
      .trim()
      .max(300)
      .refine((value) => value === "" || isSafeStorefrontHref(value), {
        message: "CTA link must be a local path or HTTPS URL.",
      })
      .optional(),
  })
  .strict();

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
