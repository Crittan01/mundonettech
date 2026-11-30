import "server-only";

import { buildCanonicalStoreTokens, type CmsTokens } from "@mundonettech/cms";
import { legalConfig } from "@mundonettech/config/legal";
import { storeConfig } from "@mundonettech/config/store";

import { getStorefrontPublicSettings } from "@/lib/storefront";

export async function getCanonicalStorefrontTokens(): Promise<CmsTokens> {
  const settings = await getStorefrontPublicSettings();
  return buildCanonicalStoreTokens({
    storeName: storeConfig.name,
    domain: storeConfig.domain,
    siteUrl: storeConfig.url,
    currency: storeConfig.currency,
    locale: storeConfig.locale,
    timeZone: storeConfig.timeZone,
    supportEmail: settings.footer.supportEmail,
    privacyEmail: legalConfig.operator.privacyEmail,
    whatsappE164: settings.whatsappE164,
    businessHours: settings.footer.businessHours,
    warrantySummary: settings.policies.warrantySummary,
    deliveryPromiseText: settings.policies.deliveryPromiseText,
    deliveryPromiseDays: settings.deliveryPromiseDays,
    daneCoverageText: settings.footer.daneCoverageText,
    privacyPolicyVersion: settings.privacyPolicyVersion,
  });
}
