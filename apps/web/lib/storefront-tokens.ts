import "server-only";

import type { CmsTokens } from "@mundonettech/cms";

import { buildTokensFromStorefrontSettings, getStorefrontPublicSettings } from "@/lib/storefront";

export async function getCanonicalStorefrontTokens(): Promise<CmsTokens> {
  const settings = await getStorefrontPublicSettings();
  return buildTokensFromStorefrontSettings(settings);
}
