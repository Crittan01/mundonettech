import { Heart } from "lucide-react";
import type { Metadata } from "next";

import { WishlistAccountList } from "@/components/account/wishlist-account-list";
import { catalogEngagementService } from "@/lib/engagement";
import { getPublicMediaOrigin } from "@/lib/env";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata: Metadata = {
  title: "Mis favoritos",
  robots: { index: false, follow: false, nocache: true },
};

const numberFormatter = new Intl.NumberFormat("es-CO");

export default async function FavoritesPage() {
  const { profile } = await requireCustomerPage();
  const items = await catalogEngagementService().listWishlistItems(profile.id);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Mis favoritos</h1>
          <p className="text-muted-foreground">
            Tus productos y variantes guardadas con precio y disponibilidad actualizados en tiempo
            real.
          </p>
        </div>
        {items.length > 0 ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground tabular-nums shadow-xs">
            <Heart className="size-3.5 text-primary" aria-hidden="true" />
            <span>
              {numberFormatter.format(items.length)}{" "}
              {items.length === 1 ? "producto guardado" : "productos guardados"}
            </span>
          </span>
        ) : null}
      </header>
      <WishlistAccountList items={items} mediaOrigin={getPublicMediaOrigin()} />
    </div>
  );
}
