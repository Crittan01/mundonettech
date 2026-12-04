import { formatCopCents } from "@mundonettech/core";
import type { FulfillmentStatus, OrderStatus } from "@mundonettech/db";
import { ArrowRight, Gift, Heart, MailCheck, MapPin, Package } from "lucide-react";
import Link from "next/link";

import { ProfileForm } from "@/components/account/account-forms";
import { accountService } from "@/lib/account";
import { catalogEngagementService } from "@/lib/engagement";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata = {
  title: "Mi cuenta",
  robots: { index: false, follow: false, nocache: true },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

function profileDocumentType(value: string | null) {
  switch (value) {
    case "13":
      return "CC";
    case "31":
      return "NIT";
    case "22":
      return "CE";
    case "12":
      return "TI";
    case "41":
      return "PP";
    default:
      return null;
  }
}

const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  COMPLETED: "Completado",
};

const fulfillmentStatusLabels: Record<FulfillmentStatus, string> = {
  UNFULFILLED: "Sin despachar",
  PARTIALLY_FULFILLED: "Despacho parcial",
  FULFILLED: "Despachado",
  CANCELLED: "Cancelado",
};

export default async function AccountPage() {
  const { profile } = await requireCustomerPage();
  const [account, ordersPage, wishlistItems] = await Promise.all([
    accountService().getProfile(profile.id),
    accountService().listOrdersPage(profile.id, { page: 1, pageSize: 3 }),
    catalogEngagementService().listWishlistItems(profile.id),
  ]);
  const marketingEmail = account.marketingEmailGranted;
  const advertising = account.advertisingGranted;
  const displayName = [account.givenName, account.familyName].filter(Boolean).join(" ");

  return (
    <div className="space-y-10">
      <header className="mnt-store-hero flex flex-wrap items-start justify-between gap-4 rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
            Espacio personal
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Mi cuenta</h1>
          <p className="text-brand-surface-muted">
            {displayName
              ? `Hola, ${displayName}. Administra tus pedidos, favoritos, direcciones y preferencias.`
              : "Administra tus datos personales y tus autorizaciones comerciales y publicitarias."}
          </p>
        </div>
        <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1.5 text-xs font-medium text-brand-surface-foreground">
          <MailCheck className="size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
          <span className="break-all">{account.email}</span>
        </div>
      </header>

      <section aria-label="Resumen de tu cuenta">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5 hover:-translate-y-0.5">
            <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>Pedidos</span>
              <Package className="size-4 text-primary" aria-hidden="true" />
            </dt>
            <dd className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
              {numberFormatter.format(ordersPage.total)}
            </dd>
            <dd className="mt-3">
              <Link
                href="/mi-cuenta/pedidos"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
              >
                <span>Ver pedidos y posventa</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </dd>
          </div>

          <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5 hover:-translate-y-0.5">
            <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>Favoritos</span>
              <Heart className="size-4 text-primary" aria-hidden="true" />
            </dt>
            <dd className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
              {numberFormatter.format(wishlistItems.length)}
            </dd>
            <dd className="mt-3">
              <Link
                href="/mi-cuenta/favoritos"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
              >
                <span>Ver guardados</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </dd>
          </div>

          <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5 hover:-translate-y-0.5">
            <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>Direcciones</span>
              <MapPin className="size-4 text-primary" aria-hidden="true" />
            </dt>
            <dd className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
              {numberFormatter.format(account.addresses.length)}
            </dd>
            <dd className="mt-3">
              <Link
                href="/mi-cuenta/direcciones"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
              >
                <span>Administrar direcciones</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </dd>
          </div>

          <div className="mnt-obsidian-hero-card rounded-[22px] border p-5 text-brand-surface-foreground hover:-translate-y-0.5">
            <dt className="flex items-center justify-between gap-2 text-sm text-brand-surface-muted">
              <span>Puntos disponibles</span>
              <Gift className="size-4 text-brand-cyan" aria-hidden="true" />
            </dt>
            <dd className="mt-2 text-3xl font-bold tracking-tight text-brand-surface-foreground tabular-nums">
              {numberFormatter.format(account.loyaltyPoints)}
            </dd>
            <dd className="mt-3">
              <Link
                href="/mi-cuenta/beneficios"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-cyan underline-offset-4 hover:underline"
              >
                <span>Ver beneficios y referidos</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="recent-orders-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="recent-orders-title" className="text-2xl font-semibold">
            Pedidos recientes
          </h2>
          {ordersPage.total > 0 ? (
            <Link
              href="/mi-cuenta/pedidos"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Ver todos</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </div>

        {ordersPage.items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-xs">
            <p>
              Aún no tienes pedidos registrados en tu cuenta.{" "}
              <Link href="/productos" className="font-semibold text-primary underline">
                Explorar catálogo
              </Link>
              .
            </p>
          </div>
        ) : (
          <ol className="grid gap-4 md:grid-cols-3">
            {ordersPage.items.map((order) => {
              const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);
              return (
                <li key={order.id} className="min-w-0">
                  <Link
                    href={`/mi-cuenta/pedidos/${order.id}`}
                    className="flex h-full flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="font-mono text-sm font-bold text-foreground">
                          {order.orderNumber}
                        </strong>
                        <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-secondary-foreground">
                          {orderStatusLabels[order.orderStatus]}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {dateFormatter.format(order.createdAt)} · {totalUnits}{" "}
                        {totalUnits === 1 ? "unidad" : "unidades"} ·{" "}
                        {fulfillmentStatusLabels[order.fulfillmentStatus]}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <span className="text-base font-bold text-foreground tabular-nums">
                        {formatCopCents(order.totalCents)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                        <span>Detalle</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="profile-title" className="space-y-4">
        <h2 id="profile-title" className="text-2xl font-semibold">
          Perfil y tratamiento de datos
        </h2>
        <ProfileForm
          initial={{
            updatedAt: account.updatedAt.toISOString(),
            givenName: account.givenName ?? "",
            familyName: account.familyName ?? "",
            phoneE164: account.phoneE164 ?? "",
            documentType: profileDocumentType(account.documentType),
            documentNumber: account.documentNumber ?? "",
            marketingEmail,
            advertising,
          }}
        />
      </section>
    </div>
  );
}
