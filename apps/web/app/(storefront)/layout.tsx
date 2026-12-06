import { cacheLife, cacheTag } from "next/cache";
import { Suspense, type ReactNode } from "react";

import { FunnelMetrics } from "@/components/analytics/funnel-metrics";
import { LiveEditMount } from "@/components/cms/live-edit-mount";
import { CookieConsentManager } from "@/components/layout/cookie-consent-manager";
import { StoreFooter } from "@/components/layout/store-footer";
import { StoreHeader } from "@/components/layout/store-header";
import { StoreNavActiveSync } from "@/components/layout/store-nav-active-sync";
import { WhatsAppFloatingButton } from "@/components/layout/whatsapp-floating-button";
import { getStorefrontPublicSettings } from "@/lib/storefront";

export default async function StorefrontLayout({ children }: Readonly<{ children: ReactNode }>) {
  "use cache";

  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
  cacheTag("storefront:layout");
  cacheTag("storefront:settings");

  const settings = await getStorefrontPublicSettings();

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#contenido-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-[calc(var(--mnt-live-edit-offset,0px)+0.75rem)] focus:left-3 focus:z-[60] focus:rounded-md focus:border focus:border-input focus:bg-background focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Saltar al contenido principal
      </a>
      <StoreHeader />
      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 outline-hidden sm:px-6 sm:py-7 lg:px-8 lg:py-9"
      >
        {children}
      </main>
      <StoreFooter />
      <Suspense fallback={null}>
        <StoreNavActiveSync />
      </Suspense>
      <Suspense fallback={null}>
        <CookieConsentManager privacyPolicyVersion={settings.privacyPolicyVersion} />
      </Suspense>
      <Suspense fallback={null}>
        <WhatsAppFloatingButton
          whatsappE164={settings.whatsappE164}
          enabled={settings.whatsapp.floatingEnabled}
          defaultMessage={settings.whatsapp.defaultMessage}
          productMessageTemplate={settings.whatsapp.productMessageTemplate}
        />
      </Suspense>
      <Suspense fallback={null}>
        <FunnelMetrics privacyPolicyVersion={settings.privacyPolicyVersion} />
      </Suspense>
      <LiveEditMount />
    </div>
  );
}
