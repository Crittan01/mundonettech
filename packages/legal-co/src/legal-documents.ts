import {
  requiredLegalSlugs,
  type LegalConfiguration,
  type LegalDocument,
  type LegalLink,
  type LegalOperator,
  type LegalSection,
} from "./legal-types.js";

const htmlPattern = /<(?:[a-zA-Z!/])/;
const controlPattern = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sectionPattern = /^[a-z][a-z0-9-]{0,79}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class LegalConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegalConfigurationError";
  }
}

function fail(path: string, message: string): never {
  throw new LegalConfigurationError(`${path}: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(path, "must be an object.");
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], path: string): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedSet.has(key)) fail(path, `contains unknown field ${key}.`);
  }
}

function text(value: unknown, path: string, max: number, min = 1): string {
  if (
    typeof value !== "string" ||
    value.trim() !== value ||
    value.length < min ||
    value.length > max ||
    controlPattern.test(value) ||
    htmlPattern.test(value)
  ) {
    return fail(path, `must be trimmed safe plain text between ${min} and ${max} characters.`);
  }
  return value;
}

function list(value: unknown, path: string, max: number, min = 0): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    return fail(path, `must contain between ${min} and ${max} entries.`);
  }
  return value;
}

function validDate(value: unknown, path: string): string {
  const normalized = text(value, path, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) fail(path, "must use YYYY-MM-DD.");
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    fail(path, "must be a real calendar date.");
  }
  return normalized;
}

function httpsUrl(value: unknown, path: string): string {
  const normalized = text(value, path, 2048);
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return fail(path, "must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    fail(path, "must use HTTPS without embedded credentials.");
  }
  return url.toString();
}

function link(value: unknown, path: string): LegalLink {
  const input = record(value, path);
  exactKeys(input, ["label", "href"], path);
  const label = text(input.label, `${path}.label`, 160);
  const rawHref = text(input.href, `${path}.href`, 2048);
  if (rawHref.includes("{{") || rawHref.includes("}}")) {
    fail(`${path}.href`, "cannot contain template token markers.");
  }
  if (rawHref.startsWith("/")) {
    const [rawPathname = "", rawHash, extraHash] = rawHref.split("#");
    if (
      extraHash !== undefined ||
      rawHref.startsWith("//") ||
      rawPathname.includes("//") ||
      /[\s\\?\u0000-\u001f\u007f]/.test(rawHref) ||
      /%(?:2f|2e)/i.test(rawPathname) ||
      rawPathname.split("/").some((part) => part === "." || part === "..") ||
      (rawHash !== undefined && !sectionPattern.test(rawHash))
    ) {
      fail(`${path}.href`, "contains an unsafe local path.");
    }
    return { label, href: rawHref };
  }
  return { label, href: httpsUrl(rawHref, `${path}.href`) };
}

function section(value: unknown, path: string): LegalSection {
  const input = record(value, path);
  exactKeys(input, ["id", "title", "paragraphs", "bullets", "links"], path);
  const id = text(input.id, `${path}.id`, 80);
  if (!sectionPattern.test(id)) fail(`${path}.id`, "is not a safe section anchor.");
  const paragraphs = list(input.paragraphs, `${path}.paragraphs`, 40, 1).map((item, index) =>
    text(item, `${path}.paragraphs[${index}]`, 10_000),
  );
  const bullets =
    input.bullets === undefined
      ? undefined
      : list(input.bullets, `${path}.bullets`, 50, 1).map((item, index) =>
          text(item, `${path}.bullets[${index}]`, 2000),
        );
  const links =
    input.links === undefined
      ? undefined
      : list(input.links, `${path}.links`, 12, 1).map((item, index) =>
          link(item, `${path}.links[${index}]`),
        );
  return {
    id,
    title: text(input.title, `${path}.title`, 240),
    paragraphs,
    ...(bullets ? { bullets } : {}),
    ...(links ? { links } : {}),
  };
}

function document(value: unknown, path: string): LegalDocument {
  const input = record(value, path);
  exactKeys(input, ["slug", "title", "summary", "version", "effectiveDate", "sections"], path);
  const slug = text(input.slug, `${path}.slug`, 100);
  if (!slugPattern.test(slug)) fail(`${path}.slug`, "is not a safe legal-document slug.");
  const version = text(input.version, `${path}.version`, 20);
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`${path}.version`, "must use semantic versioning.");
  const sections = list(input.sections, `${path}.sections`, 30, 1).map((item, index) =>
    section(item, `${path}.sections[${index}]`),
  );
  if (new Set(sections.map((item) => item.id)).size !== sections.length) {
    fail(`${path}.sections`, "contains duplicate anchors.");
  }
  return {
    slug,
    title: text(input.title, `${path}.title`, 240),
    summary: text(input.summary, `${path}.summary`, 600),
    version,
    effectiveDate: validDate(input.effectiveDate, `${path}.effectiveDate`),
    sections,
  };
}

const taxIdPattern = /^[0-9][0-9.\- ]{4,28}[0-9]$/;

function optionalEmail(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  const normalized = text(value, path, 320);
  if (!emailPattern.test(normalized)) fail(path, "is invalid.");
  return normalized;
}

function operator(value: unknown): LegalOperator {
  const input = record(value, "operator");
  exactKeys(
    input,
    [
      "legalName",
      "tradeName",
      "countryCode",
      "siteUrl",
      "contactEmail",
      "privacyEmail",
      "b2bEmail",
      "ordersEmail",
      "entityType",
      "taxId",
      "notificationAddress",
      "city",
      "taxRegime",
    ],
    "operator",
  );
  if (input.countryCode !== "CO") fail("operator.countryCode", "must be CO.");
  const contactEmail = text(input.contactEmail, "operator.contactEmail", 320);
  const privacyEmail = text(input.privacyEmail, "operator.privacyEmail", 320);
  if (!emailPattern.test(contactEmail)) fail("operator.contactEmail", "is invalid.");
  if (!emailPattern.test(privacyEmail)) fail("operator.privacyEmail", "is invalid.");
  const b2bEmail = optionalEmail(input.b2bEmail, "operator.b2bEmail");
  const ordersEmail = optionalEmail(input.ordersEmail, "operator.ordersEmail");
  if (
    input.entityType !== undefined &&
    input.entityType !== "NATURAL_PERSON" &&
    input.entityType !== "LEGAL_ENTITY"
  ) {
    fail("operator.entityType", "must be NATURAL_PERSON or LEGAL_ENTITY.");
  }
  if (
    input.taxRegime !== undefined &&
    input.taxRegime !== "NO_RESPONSABLE_IVA" &&
    input.taxRegime !== "RESPONSABLE_IVA"
  ) {
    fail("operator.taxRegime", "must be NO_RESPONSABLE_IVA or RESPONSABLE_IVA.");
  }
  let taxId: string | null | undefined;
  if (input.taxId === null) {
    taxId = null;
  } else if (input.taxId !== undefined) {
    const normalizedTaxId = text(input.taxId, "operator.taxId", 40);
    if (!taxIdPattern.test(normalizedTaxId)) fail("operator.taxId", "is invalid.");
    taxId = normalizedTaxId;
  }
  let notificationAddress: string | null | undefined;
  if (input.notificationAddress === null) {
    notificationAddress = null;
  } else if (input.notificationAddress !== undefined) {
    notificationAddress = text(input.notificationAddress, "operator.notificationAddress", 240);
  }
  const city = input.city !== undefined ? text(input.city, "operator.city", 80) : undefined;
  const siteUrl = httpsUrl(input.siteUrl, "operator.siteUrl");
  if (new URL(siteUrl).pathname !== "/") fail("operator.siteUrl", "must be the site origin.");
  return {
    legalName: text(input.legalName, "operator.legalName", 200),
    tradeName: text(input.tradeName, "operator.tradeName", 200),
    countryCode: "CO",
    siteUrl: siteUrl.replace(/\/$/, ""),
    contactEmail,
    privacyEmail,
    ...(b2bEmail !== undefined ? { b2bEmail } : {}),
    ...(ordersEmail !== undefined ? { ordersEmail } : {}),
    ...(input.entityType !== undefined ? { entityType: input.entityType } : {}),
    ...(taxId !== undefined ? { taxId } : {}),
    ...(notificationAddress !== undefined ? { notificationAddress } : {}),
    ...(city !== undefined ? { city } : {}),
    ...(input.taxRegime !== undefined ? { taxRegime: input.taxRegime } : {}),
  };
}

export function buildLegalConfiguration(value: unknown): LegalConfiguration {
  const input = record(value, "legalConfig");
  exactKeys(input, ["operator", "documents"], "legalConfig");
  const documents = list(input.documents, "legalConfig.documents", 8, 8).map((item, index) =>
    document(item, `legalConfig.documents[${index}]`),
  );
  const bySlug = new Map(documents.map((item) => [item.slug, item]));
  if (bySlug.size !== documents.length) fail("legalConfig.documents", "contains duplicate slugs.");
  for (const slug of requiredLegalSlugs) {
    if (!bySlug.has(slug)) fail("legalConfig.documents", `is missing required document ${slug}.`);
  }
  if (documents.some((item) => !requiredLegalSlugs.includes(item.slug as never))) {
    fail("legalConfig.documents", "contains a document outside the eight-document contract.");
  }
  return {
    operator: operator(input.operator),
    documents: requiredLegalSlugs.map((slug) => bySlug.get(slug)!),
  };
}

const legalTokenPattern = /(?<!\{)\{\{\s*([a-z][a-z0-9_.]{0,63})\s*\}\}(?!\})/g;
const privacyVersionedSlugs = new Set<string>([
  "privacidad",
  "tratamiento-datos-personales",
  "cookies",
]);

export type LegalTokens = Readonly<Record<string, string>>;

export interface LegalResolutionOverrides {
  readonly legalName?: string;
  readonly contactEmail?: string;
  readonly privacyEmail?: string;
  readonly b2bEmail?: string;
  readonly ordersEmail?: string;
  readonly entityType?: "NATURAL_PERSON" | "LEGAL_ENTITY";
  readonly taxId?: string | null;
  readonly notificationAddress?: string | null;
  readonly city?: string;
  readonly taxRegime?: "NO_RESPONSABLE_IVA" | "RESPONSABLE_IVA";
  readonly privacyPolicyVersion?: string;
}

export function interpolateLegalText(input: string, tokens: LegalTokens): string {
  if (controlPattern.test(input) || htmlPattern.test(input)) {
    throw new LegalConfigurationError("Legal text contains forbidden HTML or control characters.");
  }
  const resolved = input.replace(legalTokenPattern, (_match, token: string) => {
    if (!Object.hasOwn(tokens, token)) {
      throw new LegalConfigurationError(`Unknown legal token: ${token}.`);
    }
    const replacement = tokens[token]!;
    if (
      replacement.includes("{{") ||
      replacement.includes("}}") ||
      controlPattern.test(replacement) ||
      htmlPattern.test(replacement)
    ) {
      throw new LegalConfigurationError(`Unsafe value for legal token: ${token}.`);
    }
    return replacement;
  });
  if (resolved.includes("{{") || resolved.includes("}}")) {
    throw new LegalConfigurationError("Legal text contains unresolved or malformed token markers.");
  }
  if (htmlPattern.test(resolved) || controlPattern.test(resolved)) {
    throw new LegalConfigurationError("Resolved legal text contains forbidden HTML or controls.");
  }
  return resolved;
}

export function resolveLegalConfiguration(
  config: LegalConfiguration,
  tokens: LegalTokens,
  overrides: LegalResolutionOverrides = {},
): LegalConfiguration {
  const normalizedVersion = overrides.privacyPolicyVersion?.trim();
  const nextOperator: LegalOperator = {
    ...config.operator,
    ...(overrides.legalName?.trim() ? { legalName: overrides.legalName.trim() } : {}),
    ...(overrides.contactEmail?.trim() ? { contactEmail: overrides.contactEmail.trim() } : {}),
    ...(overrides.privacyEmail?.trim() ? { privacyEmail: overrides.privacyEmail.trim() } : {}),
    ...(overrides.b2bEmail?.trim() ? { b2bEmail: overrides.b2bEmail.trim() } : {}),
    ...(overrides.ordersEmail?.trim() ? { ordersEmail: overrides.ordersEmail.trim() } : {}),
    ...(overrides.entityType !== undefined ? { entityType: overrides.entityType } : {}),
    ...(overrides.taxId !== undefined ? { taxId: overrides.taxId } : {}),
    ...(overrides.notificationAddress !== undefined
      ? { notificationAddress: overrides.notificationAddress }
      : {}),
    ...(overrides.city?.trim() ? { city: overrides.city.trim() } : {}),
    ...(overrides.taxRegime !== undefined ? { taxRegime: overrides.taxRegime } : {}),
  };
  const nextDocuments = config.documents.map((doc) => ({
    ...doc,
    version:
      normalizedVersion && privacyVersionedSlugs.has(doc.slug) ? normalizedVersion : doc.version,
    title: interpolateLegalText(doc.title, tokens),
    summary: interpolateLegalText(doc.summary, tokens),
    sections: doc.sections.map((item) => ({
      ...item,
      title: interpolateLegalText(item.title, tokens),
      paragraphs: item.paragraphs.map((p) => interpolateLegalText(p, tokens)),
      ...(item.bullets
        ? { bullets: item.bullets.map((b) => interpolateLegalText(b, tokens)) }
        : {}),
      ...(item.links
        ? {
            links: item.links.map((entry) => ({
              label: interpolateLegalText(entry.label, tokens),
              href: entry.href,
            })),
          }
        : {}),
    })),
  }));
  return buildLegalConfiguration({
    operator: nextOperator,
    documents: nextDocuments,
  });
}
