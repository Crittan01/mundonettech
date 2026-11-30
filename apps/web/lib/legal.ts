import "server-only";

import { legalConfig } from "@mundonettech/config/legal";
import {
  buildLegalConfiguration,
  resolveLegalConfiguration,
  type LegalDocument,
  type LegalOperator,
} from "@mundonettech/legal-co";
import { cacheLife, cacheTag } from "next/cache";

import { getStorefrontPublicSettings } from "@/lib/storefront";
import { getCanonicalStorefrontTokens } from "@/lib/storefront-tokens";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const semverPattern = /^\d+\.\d+\.\d+$/;

export async function getConfiguredLegalDocument(slug: string): Promise<LegalDocument> {
  const document = await getLegalDocument(slug);
  if (!document) throw new Error(`Legal document ${slug} is not configured.`);
  return document;
}

async function readLegalDocuments(): Promise<LegalDocument[]> {
  "use cache";
  cacheLife("max");
  cacheTag("legal", "legal:documents", "storefront:settings");
  const [settings, tokens] = await Promise.all([
    getStorefrontPublicSettings(),
    getCanonicalStorefrontTokens(),
  ]);
  const safePrivacyVersion = semverPattern.test(settings.privacyPolicyVersion)
    ? settings.privacyPolicyVersion
    : undefined;
  const resolved = resolveLegalConfiguration(buildLegalConfiguration(legalConfig), tokens, {
    contactEmail: settings.footer.supportEmail,
    ...(safePrivacyVersion ? { privacyPolicyVersion: safePrivacyVersion } : {}),
  });
  return [...resolved.documents];
}

export async function getLegalOperator(): Promise<LegalOperator> {
  "use cache";
  cacheLife("max");
  cacheTag("legal", "storefront:settings");
  const settings = await getStorefrontPublicSettings();
  const base = buildLegalConfiguration(legalConfig).operator;
  return {
    ...base,
    contactEmail: settings.footer.supportEmail || base.contactEmail,
  };
}

export function getLegalDocuments(): Promise<LegalDocument[]> {
  return readLegalDocuments();
}

export async function getLegalDocument(slug: string): Promise<LegalDocument | null> {
  if (!slugPattern.test(slug) || slug.length > 100) return null;
  const documents = await readLegalDocuments();
  return documents.find((document) => document.slug === slug) ?? null;
}
