import { z } from "zod";

if (typeof globalThis !== "undefined" && "document" in globalThis) {
  z.config({ jitless: true });
}

export const cmsBlockTypes = ["HERO", "RICH_TEXT", "IMAGE", "CTA", "PRODUCT_GRID", "FAQ"] as const;
export type CmsBlockType = (typeof cmsBlockTypes)[number];

const singleLineControlPattern = /[\u0000-\u001f\u007f]/;
const multiLineControlPattern = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const htmlTagOrCommentPattern = /<(?:[a-zA-Z!/])/;
const slugValuePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function safePlainText(max: number, multiline = false) {
  const controlPattern = multiline ? multiLineControlPattern : singleLineControlPattern;
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !controlPattern.test(value), "Control characters are not allowed.")
    .refine((value) => !htmlTagOrCommentPattern.test(value), "Arbitrary HTML is not allowed.");
}

function optionalPlainText(max: number, multiline = false) {
  return safePlainText(max, multiline).optional();
}

const slugSchema = z.string().trim().min(1).max(160).regex(slugValuePattern);

const linkSchema = z
  .object({
    label: safePlainText(120),
    href: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .refine((value) => {
        if (/[\s\\\u0000-\u001f\u007f]/.test(value) || htmlTagOrCommentPattern.test(value)) {
          return false;
        }
        if (value.startsWith("/")) {
          return !value.startsWith("//");
        }
        try {
          const parsed = new URL(value);
          return parsed.protocol === "https:" && !parsed.username && !parsed.password;
        } catch {
          return false;
        }
      }, "Only safe local paths or HTTPS links without embedded credentials are allowed."),
  })
  .strict();

const heroSchema = z
  .object({
    heading: safePlainText(160),
    subheading: optionalPlainText(500, true),
    mediaId: z.uuid().optional(),
    primaryCta: linkSchema.optional(),
  })
  .strict();

const richTextSchema = z
  .object({
    heading: optionalPlainText(200),
    body: safePlainText(20_000, true),
  })
  .strict();

const imageSchema = z
  .object({
    mediaId: z.uuid(),
    caption: optionalPlainText(500, true),
  })
  .strict();

const ctaSchema = z
  .object({
    title: safePlainText(200),
    body: optionalPlainText(1000, true),
    primaryCta: linkSchema,
    secondaryCta: linkSchema.optional(),
  })
  .strict();

const productGridSchema = z
  .object({
    heading: optionalPlainText(200),
    categorySlug: slugSchema.optional(),
    productSlugs: z.array(slugSchema).max(24).default([]),
    maxItems: z.int().min(1).max(24).default(8),
  })
  .strict()
  .refine((value) => new Set(value.productSlugs).size === value.productSlugs.length, {
    message: "Product slugs must be unique.",
  });

const faqSchema = z
  .object({
    heading: optionalPlainText(200),
    items: z
      .array(
        z
          .object({
            question: safePlainText(500),
            answer: safePlainText(5000, true),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();

export const cmsBlockSchemas = {
  HERO: heroSchema,
  RICH_TEXT: richTextSchema,
  IMAGE: imageSchema,
  CTA: ctaSchema,
  PRODUCT_GRID: productGridSchema,
  FAQ: faqSchema,
} as const;

export type CmsContentFor<Type extends CmsBlockType> = z.infer<(typeof cmsBlockSchemas)[Type]>;
export type CmsContent = CmsContentFor<CmsBlockType>;

export type CmsTokens = Readonly<Record<string, string>>;
const tokenPattern = /(?<!\{)\{\{\s*([a-z][a-z0-9_.]{0,63})\s*\}\}(?!\})/g;

function visitStrings(value: unknown, visitor: (text: string) => string): unknown {
  if (typeof value === "string") return visitor(value);
  if (Array.isArray(value)) {
    return value.map((entry) => visitStrings(entry, visitor));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, visitStrings(entry, visitor)]),
    );
  }
  return value;
}

export function interpolateCmsText(input: string, tokens: CmsTokens): string {
  if (multiLineControlPattern.test(input) || htmlTagOrCommentPattern.test(input)) {
    throw new Error("Arbitrary HTML or control characters are not allowed in CMS text.");
  }
  const resolved = input.replace(tokenPattern, (_match, token: string) => {
    if (!Object.hasOwn(tokens, token)) throw new Error(`Unknown CMS token: ${token}.`);
    const replacement = tokens[token]!;
    if (
      replacement.includes("{{") ||
      replacement.includes("}}") ||
      multiLineControlPattern.test(replacement) ||
      htmlTagOrCommentPattern.test(replacement)
    ) {
      throw new Error(`Unsafe value for CMS token: ${token}.`);
    }
    return replacement;
  });
  if (resolved.includes("{{") || resolved.includes("}}")) {
    throw new Error("Malformed CMS token expression.");
  }
  if (htmlTagOrCommentPattern.test(resolved)) {
    throw new Error("Arbitrary HTML is not allowed in CMS text.");
  }
  return resolved;
}

export function parseCmsBlock<Type extends CmsBlockType>(
  type: Type,
  input: unknown,
): CmsContentFor<Type> {
  if (!cmsBlockTypes.includes(type)) throw new Error("Unsupported CMS block type.");
  const parsed = cmsBlockSchemas[type].parse(input) as CmsContentFor<Type>;
  visitStrings(parsed, (value) => {
    const remainder = value.replace(tokenPattern, "");
    if (remainder.includes("{{") || remainder.includes("}}")) {
      throw new Error("Malformed CMS token expression.");
    }
    return value;
  });
  return parsed;
}

const renderSafetyMaxLength = 40_000;

function isSafeLinkHref(value: string): boolean {
  if (/[\s\\\u0000-\u001f\u007f]/.test(value) || htmlTagOrCommentPattern.test(value)) {
    return false;
  }
  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function assertSafeRenderedBlock(type: CmsBlockType, value: unknown): void {
  const checkText = (text: unknown, multiline = false) => {
    if (typeof text !== "string") throw new Error("Invalid interpolated CMS text.");
    const trimmed = text.trim();
    const controlPattern = multiline ? multiLineControlPattern : singleLineControlPattern;
    if (
      trimmed.length === 0 ||
      trimmed.length > renderSafetyMaxLength ||
      controlPattern.test(trimmed) ||
      htmlTagOrCommentPattern.test(trimmed)
    ) {
      throw new Error("Unsafe interpolated CMS text.");
    }
  };
  const checkLink = (link: unknown) => {
    if (typeof link !== "object" || link === null) throw new Error("Invalid CMS link.");
    const record = link as { label?: unknown; href?: unknown };
    checkText(record.label, false);
    if (
      typeof record.href !== "string" ||
      record.href.trim().length === 0 ||
      record.href.trim().length > 2048 ||
      !isSafeLinkHref(record.href.trim())
    ) {
      throw new Error(
        "Only safe local paths or HTTPS links without embedded credentials are allowed.",
      );
    }
  };
  const record = value as Record<string, unknown>;
  switch (type) {
    case "HERO":
      checkText(record.heading, false);
      if (record.subheading !== undefined) checkText(record.subheading, true);
      if (record.primaryCta !== undefined) checkLink(record.primaryCta);
      break;
    case "RICH_TEXT":
      if (record.heading !== undefined) checkText(record.heading, false);
      checkText(record.body, true);
      break;
    case "IMAGE":
      if (record.caption !== undefined) checkText(record.caption, true);
      break;
    case "CTA":
      checkText(record.title, false);
      if (record.body !== undefined) checkText(record.body, true);
      checkLink(record.primaryCta);
      if (record.secondaryCta !== undefined) checkLink(record.secondaryCta);
      break;
    case "PRODUCT_GRID":
      if (record.heading !== undefined) checkText(record.heading, false);
      break;
    case "FAQ":
      if (record.heading !== undefined) checkText(record.heading, false);
      for (const item of record.items as Array<{ question: unknown; answer: unknown }>) {
        checkText(item.question, false);
        checkText(item.answer, true);
      }
      break;
  }
}

export function renderCmsBlock<Type extends CmsBlockType>(
  type: Type,
  input: unknown,
  tokens: CmsTokens,
  options?: { readonly allowExpandedLength?: boolean },
): CmsContentFor<Type> {
  const parsed = parseCmsBlock(type, input);
  const interpolated = visitStrings(parsed, (value) => interpolateCmsText(value, tokens).trim());
  if (options?.allowExpandedLength) {
    assertSafeRenderedBlock(type, interpolated);
    return interpolated as CmsContentFor<Type>;
  }
  return cmsBlockSchemas[type].parse(interpolated) as CmsContentFor<Type>;
}
