import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { storeConfig } from "@mundonettech/config/store";
import { FunnelMetrics } from "@/components/analytics/funnel-metrics";
import { BrandWordmark } from "@/components/brand/brand-mark";
import { CookieConsentManager } from "@/components/layout/cookie-consent-manager";
import { CookiePreferencesTrigger } from "@/components/layout/cookie-preferences-trigger";
import { getStorefrontPublicSettings } from "@/lib/storefront";

async function CheckoutCookieLayer() {
  const settings = await getStorefrontPublicSettings();
  return (
    <>
      <CookieConsentManager privacyPolicyVersion={settings.privacyPolicyVersion} />
      <FunnelMetrics privacyPolicyVersion={settings.privacyPolicyVersion} />
    </>
  );
}

export default function FocusedCheckoutLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <a
        href="#contenido-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-md focus:border focus:border-input focus:bg-background focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Saltar al contenido principal
      </a>
      <header className="mnt-obsidian-topbar sticky top-0 z-40 border-b border-border/80">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="shrink-0 rounded-xl outline-hidden transition-opacity focus-visible:ring-2 focus-visible:ring-ring hover-fine:opacity-90"
            aria-label={`${storeConfig.name}, inicio`}
          >
            <BrandWordmark variant="on-light" size={30} />
          </Link>
          <div className="flex items-center gap-3 text-xs sm:gap-4 sm:text-sm">
            <span className="hidden items-center gap-1.5 rounded-full border border-studio-frame-border bg-studio-frame px-3.5 py-1.5 text-xs font-semibold text-brand-surface-foreground sm:inline-flex">
              <Lock className="size-3.5 text-brand-cyan" aria-hidden="true" />
              <span>Compra protegida · {storeConfig.currency}</span>
            </span>
            <Link
              href="/carrito"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 font-semibold text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10 hover-fine:border-primary/50 hover-fine:bg-studio-canvas"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Carrito</span>
            </Link>
          </div>
        </div>
      </header>
      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-hidden sm:px-6 sm:py-8 lg:px-8 lg:py-10 short-landscape:py-4"
      >
        {children}
      </main>
      <footer className="border-t border-border bg-secondary/40 text-xs text-muted-foreground">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>
            {storeConfig.name} · Operación en Colombia bajo Ley 1480 de 2011 y Ley 1581 de 2012.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              href="/legal/privacidad"
              prefetch={false}
              className="inline-flex min-h-11 items-center sm:min-h-0 hover-fine:text-foreground hover-fine:underline"
            >
              Privacidad
            </Link>
            <Link
              href="/legal/retracto-y-devoluciones"
              prefetch={false}
              className="inline-flex min-h-11 items-center sm:min-h-0 hover-fine:text-foreground hover-fine:underline"
            >
              Retracto
            </Link>
            <CookiePreferencesTrigger variant="subtle" />
          </div>
        </div>
      </footer>
      <Suspense fallback={null}>
        <CheckoutCookieLayer />
      </Suspense>
    </div>
  );
}
