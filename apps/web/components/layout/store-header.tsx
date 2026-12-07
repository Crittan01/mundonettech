import { ShoppingBag } from "lucide-react";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";

import { storeConfig } from "@mundonettech/config/store";
import { BrandWordmark } from "@/components/brand/brand-mark";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { HeaderCartBadge } from "@/components/layout/header-cart-badge";
import { StoreMegaMenu } from "@/components/layout/store-mega-menu";
import { StoreMobileMenu } from "@/components/layout/store-mobile-menu";
import { StoreNavLink } from "@/components/layout/store-nav-link";
import { StoreQuickSearch } from "@/components/layout/store-quick-search";
import { getStorefrontNavigationData, getStorefrontPublicSettings } from "@/lib/storefront";

export async function StoreHeader() {
  "use cache";

  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
  cacheTag("storefront:header");
  cacheTag("storefront:settings");
  cacheTag("catalog");
  cacheTag("storefront:catalog");

  const [settings, navigation] = await Promise.all([
    getStorefrontPublicSettings(),
    getStorefrontNavigationData(),
  ]);

  return (
    <div className="sticky top-[var(--mnt-live-edit-offset,0px)] z-40 print:hidden">
      <AnnouncementBar announcement={settings.announcementBar} />
      <div className="mx-auto w-full max-w-[1440px] px-0 sm:px-5 sm:pt-2.5 lg:px-6 xl:px-8">
        <header className="mnt-store-glass-bar border-b border-border/80 sm:rounded-full sm:border">
          <div className="flex min-h-15 w-full items-center gap-1.5 px-3 py-2 sm:gap-3 sm:px-4 lg:px-5 xl:justify-between">
            <Link
              href="/"
              prefetch={false}
              className="mr-auto min-w-0 shrink rounded-full px-1 py-0.5 outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background xl:mr-0"
              aria-label={`${storeConfig.name}, inicio`}
            >
              <BrandWordmark variant="on-light" size={29} />
            </Link>

            <StoreQuickSearch categories={navigation.categories} />

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <nav
                aria-label="Navegación principal"
                className="flex items-center gap-0.5 text-sm font-medium xl:gap-1"
              >
                <StoreMegaMenu
                  categories={navigation.categories}
                  brands={navigation.brands}
                  totalActiveProducts={navigation.totalActiveProducts}
                />
                <StoreNavLink
                  href="/comparar"
                  prefetch={false}
                  className="hidden px-2.5 lg:inline-flex xl:px-3"
                >
                  Comparar
                </StoreNavLink>
                <StoreNavLink
                  href="/rastrear"
                  prefetch={false}
                  className="hidden px-2.5 lg:inline-flex xl:px-3"
                >
                  Rastrear
                </StoreNavLink>
                {storeConfig.modules.wholesale ? (
                  <StoreNavLink
                    href="/empresas"
                    prefetch={false}
                    className="hidden px-2.5 lg:inline-flex xl:px-3"
                  >
                    Empresas
                  </StoreNavLink>
                ) : null}
                <StoreNavLink
                  href="/ayuda"
                  prefetch={false}
                  className="hidden px-2.5 lg:inline-flex xl:px-3"
                >
                  Ayuda
                </StoreNavLink>
                <StoreNavLink
                  href="/mi-cuenta"
                  prefetch={false}
                  className="hidden px-2.5 lg:inline-flex xl:px-3"
                >
                  Mi cuenta
                </StoreNavLink>
                <StoreNavLink
                  href="/carrito"
                  prefetch={false}
                  matchPrefixes={["/checkout"]}
                  className="ml-0.5 min-w-11 justify-center gap-1.5 rounded-full border border-studio-frame bg-studio-frame px-3 font-semibold text-brand-surface-foreground shadow-xs transition-all duration-150 active:translate-y-0 aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground sm:min-w-0 sm:gap-2 sm:px-4 hover-fine:-translate-y-px hover-fine:border-studio-frame-elevated hover-fine:bg-studio-frame-elevated hover-fine:text-brand-surface-foreground"
                >
                  <ShoppingBag className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Carrito</span>
                  <HeaderCartBadge />
                </StoreNavLink>
              </nav>
              <StoreMobileMenu
                showWholesale={storeConfig.modules.wholesale}
                categories={navigation.categories}
              />
            </div>
          </div>
        </header>
      </div>
    </div>
  );
}
