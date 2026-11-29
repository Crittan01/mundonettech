import type { Metadata } from "next";

import { WishlistAccountList } from "@/components/account/wishlist-account-list";
import { catalogEngagementService } from "@/lib/engagement";
import { getPublicMediaOrigin } from "@/lib/env";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata: Metadata = {
  title: "Mis favoritos",
  robots: { index: false, follow: false, nocache: true },
};

export default async function FavoritesPage() {
  const { profile } = await requireCustomerPage();
  const items = await catalogEngagementService().listWishlistItems(profile.id);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Mis favoritos</h1>
        <p className="mt-2 text-muted-foreground">
          Tus productos y variantes guardadas con precio y disponibilidad actualizados en tiempo
          real.
        </p>
      </div>
      <WishlistAccountList items={items} mediaOrigin={getPublicMediaOrigin()} />
    </div>
  );
}
