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

  cacheLife("max");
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
      <header className="border-b border-border/80 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 w-full max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
          <Link
            href="/"
            prefetch={false}
            className="min-w-0 shrink rounded-xl outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            aria-label={`${storeConfig.name}, inicio`}
          >
            <BrandWordmark variant="on-light" size={30} />
          </Link>

          <StoreQuickSearch categories={navigation.categories} />

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <nav
              aria-label="Navegación principal"
              className="flex items-center gap-1 text-sm font-medium"
            >
              <StoreMegaMenu
                categories={navigation.categories}
                brands={navigation.brands}
                totalActiveProducts={navigation.totalActiveProducts}
              />
              <StoreNavLink
                href="/comparar"
                prefetch={false}
                className="hidden rounded-full px-2.5 lg:inline-flex xl:px-3"
              >
                Comparar
              </StoreNavLink>
              <StoreNavLink
                href="/rastrear"
                prefetch={false}
                className="hidden rounded-full px-2.5 lg:inline-flex xl:px-3"
              >
                Rastrear
              </StoreNavLink>
              {storeConfig.modules.wholesale ? (
                <StoreNavLink
                  href="/empresas"
                  prefetch={false}
                  className="hidden rounded-full px-2.5 lg:inline-flex xl:px-3"
                >
                  Empresas
                </StoreNavLink>
              ) : null}
              <StoreNavLink
                href="/ayuda"
                prefetch={false}
                className="hidden rounded-full px-2.5 lg:inline-flex xl:px-3"
              >
                Ayuda
              </StoreNavLink>
              <StoreNavLink
                href="/mi-cuenta"
                prefetch={false}
                className="hidden rounded-full px-2.5 lg:inline-flex xl:px-3"
              >
                Mi cuenta
              </StoreNavLink>
              <StoreNavLink
                href="/carrito"
                prefetch={false}
                matchPrefixes={["/checkout"]}
                className="gap-1.5 rounded-full border border-brand-surface bg-brand-surface px-3 font-semibold text-brand-surface-foreground shadow-xs hover:border-brand-surface-elevated hover:bg-brand-surface-elevated hover:text-brand-surface-foreground aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground sm:gap-2 sm:px-4"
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
  );
}
