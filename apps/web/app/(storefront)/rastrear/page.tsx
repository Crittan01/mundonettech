import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { PostSaleError } from "@mundonettech/db";
import { ArrowRight, PackageSearch, UserCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { OrderPostSaleView } from "@/components/orders/order-post-sale";
import { OrderTrackingForms } from "@/components/orders/order-tracking-forms";
import { postSaleService } from "@/lib/account";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getGuestOrderTrackingAccess } from "@/lib/security/guest-order-access";

export const metadata: Metadata = {
  title: "Rastrear pedido",
  description:
    "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o con tu número de pedido y correo.",
  alternates: { canonical: "/rastrear" },
  openGraph: {
    type: "website",
    locale: "es_CO",
    title: `Rastrear pedido | ${storeConfig.name}`,
    description:
      "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o con tu número de pedido y correo.",
    url: "/rastrear",
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: `Rastrear pedido | ${storeConfig.name}`,
    description:
      "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o con tu número de pedido y correo.",
    images: [defaultSocialImage.url],
  },
};

function TrackOrderUnauthenticatedView({ idempotencyKey }: { readonly idempotencyKey: string }) {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-8">
      <header className="mnt-store-hero space-y-3 rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 lg:p-10">
        <p className="inline-flex items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1 text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          <PackageSearch className="size-3.5" aria-hidden="true" />
          <span>Seguimiento de compras · {storeConfig.orderNumber.pattern}</span>
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Rastrea tu pedido</h1>
        <p className="max-w-2xl text-base leading-7 text-brand-surface-muted">
          Consulta en tiempo real el estado del pago, alistamiento, guía de transporte y posventa
          oficial de tu orden en {storeConfig.name}.
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <OrderTrackingForms
          idempotencyKey={idempotencyKey}
          orderNumberPattern={storeConfig.orderNumber.pattern}
        />

        <section
          aria-labelledby="track-account-heading"
          className="mnt-store-surface flex flex-col justify-between rounded-[24px] border border-border/80 p-6"
        >
          <div className="space-y-3">
            <span className="inline-flex size-10 items-center justify-center rounded-2xl bg-studio-frame text-brand-cyan">
              <UserCheck className="size-5" aria-hidden="true" />
            </span>
            <h2 id="track-account-heading" className="text-xl font-bold">
              Compraste con tu cuenta
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Ingresa a tu historial para ver todos tus pedidos {storeConfig.orderNumber.pattern},
              revisar guías de envío, repetir compras y gestionar cambios, retracto o garantías.
            </p>
          </div>
          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap gap-3">
              <Link
                href="/mi-cuenta/pedidos"
                prefetch={false}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground outline-hidden transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Ver mis pedidos</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                href="/ingresar?next=%2Fmi-cuenta%2Fpedidos"
                prefetch={false}
                className="inline-flex min-h-11 items-center rounded-full border border-input bg-background px-4 text-sm font-semibold text-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                Iniciar sesión
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-3 text-xs">
              <Link
                href="/ayuda/seguimiento-de-pedidos"
                prefetch={false}
                className="font-medium text-primary underline underline-offset-4"
              >
                Guía de seguimiento
              </Link>
              <Link
                href="/legal/pqrs"
                prefetch={false}
                className="font-medium text-primary underline underline-offset-4"
              >
                Canales de atención
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

async function TrackOrderContent() {
  const access = await getGuestOrderTrackingAccess();
  if (!access) {
    return <TrackOrderUnauthenticatedView idempotencyKey={randomUUID()} />;
  }

  let order: Awaited<ReturnType<ReturnType<typeof postSaleService>["getOrder"]>> | null = null;
  try {
    order = await postSaleService().getOrder(access.actor, access.orderId);
  } catch (error) {
    if (error instanceof PostSaleError && ["FORBIDDEN", "NOT_FOUND"].includes(error.code)) {
      order = null;
    } else {
      throw error;
    }
  }

  if (!order) {
    return <TrackOrderUnauthenticatedView idempotencyKey={randomUUID()} />;
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <p className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-3.5 py-1 text-xs font-semibold tracking-wider text-primary uppercase">
        <PackageSearch className="size-3.5" aria-hidden="true" />
        <span>Consulta de pedido verificada</span>
      </p>
      <OrderPostSaleView
        order={order}
        channel={{ channel: "guest-track", orderId: access.orderId }}
        idempotencySeed={randomUUID()}
      />
    </div>
  );
}

export default function TrackOrderHubPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-live="polite"
          className="mx-auto w-full max-w-4xl animate-pulse space-y-8"
        >
          <span className="sr-only">Cargando seguimiento de pedido…</span>
          <div className="space-y-3">
            <div className="h-6 w-56 rounded-full bg-muted" />
            <div className="h-10 w-72 max-w-full rounded-lg bg-muted" />
            <div className="h-5 w-96 max-w-full rounded bg-muted" />
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="h-80 rounded-2xl bg-muted" />
            <div className="h-80 rounded-2xl bg-muted" />
          </div>
        </div>
      }
    >
      <TrackOrderContent />
    </Suspense>
  );
}
