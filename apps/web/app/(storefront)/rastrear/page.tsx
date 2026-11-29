import { ArrowRight, PackageSearch, ShieldCheck, UserCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { storeConfig } from "@mundonettech/config/store";

import { defaultSocialImage } from "@/lib/brand-seo";

export const metadata: Metadata = {
  title: "Rastrear pedido",
  description:
    "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o desde tu enlace de compra.",
  alternates: { canonical: "/rastrear" },
  openGraph: {
    type: "website",
    locale: "es_CO",
    title: `Rastrear pedido | ${storeConfig.name}`,
    description:
      "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o desde tu enlace de compra.",
    url: "/rastrear",
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: `Rastrear pedido | ${storeConfig.name}`,
    description:
      "Consulta el estado de tu pedido, envío y comprobante con tu cuenta o desde tu enlace de compra.",
    images: [defaultSocialImage.url],
  },
};

export default function TrackOrderHubPage() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-10">
      <header className="space-y-4">
        <p className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-3.5 py-1 text-xs font-semibold tracking-wider text-primary uppercase">
          <PackageSearch className="size-3.5" aria-hidden="true" />
          <span>Seguimiento de compras · {storeConfig.orderNumber.pattern}</span>
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Rastrea tu pedido</h1>
        <p className="max-w-2xl text-base leading-7 text-muted-foreground">
          Consulta en tiempo real el estado del pago, alistamiento, guía de transporte y comprobante
          oficial de tu orden en {storeConfig.name}.
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-labelledby="track-account-heading"
          className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 shadow-xs"
        >
          <div className="space-y-3">
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <UserCheck className="size-5" aria-hidden="true" />
            </span>
            <h2 id="track-account-heading" className="text-xl font-bold">
              Compraste con tu cuenta
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Ingresa a tu historial para ver todos tus pedidos {storeConfig.orderNumber.pattern},
              descargar recibos, revisar guías de envío y gestionar cambios, retracto o garantías.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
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
        </section>

        <section
          aria-labelledby="track-guest-heading"
          className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 shadow-xs"
        >
          <div className="space-y-3">
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-secondary text-foreground">
              <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
            </span>
            <h2 id="track-guest-heading" className="text-xl font-bold">
              Compraste como invitado
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Abre el enlace privado enviado en tu correo de confirmación para consultar tu
              comprobante o iniciar la verificación de posventa con código OTP de seis dígitos.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/ayuda/seguimiento-de-pedidos"
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input bg-background px-5 text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Guía de seguimiento</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href="/legal/pqrs"
              prefetch={false}
              className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-primary underline underline-offset-4"
            >
              Canales de atención
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
