import { randomUUID } from "node:crypto";

import Link from "next/link";
import { connection } from "next/server";

import { CheckoutForm } from "@/components/orders/checkout-form";
import { readCheckoutPreview } from "@/lib/checkout";
import { getAuthPageSecurity } from "@/lib/security/auth-page";

export const metadata = {
  title: "Finalizar compra",
  robots: { index: false, follow: false, nocache: true },
};

export default async function CheckoutPage() {
  await connection();
  const [preview, security] = await Promise.all([readCheckoutPreview(), getAuthPageSecurity()]);
  return (
    <div className="space-y-8">
      <div className="mnt-store-hero space-y-2 rounded-[26px] border border-studio-frame-border p-6 text-brand-surface-foreground sm:p-8 short-landscape:space-y-1 short-landscape:p-4">
        <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          Proceso protegido · Inventario reservado al confirmar
        </p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl short-landscape:text-2xl">
          Finalizar compra
        </h1>
        <p className="max-w-2xl text-sm text-brand-surface-muted sm:text-base short-landscape:hidden">
          Completa tus datos de envío, elige cómo recibir y paga de forma segura en pesos
          colombianos.
        </p>
      </div>
      {!preview || preview.cart.items.length === 0 ? (
        <section className="mnt-store-surface rounded-[26px] border border-border/80 bg-studio-canvas p-10 text-center">
          <h2 className="text-xl font-bold tracking-tight">Tu carrito está vacío</h2>
          <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
            Añade productos antes de ingresar los datos de envío y confirmar un pedido.
          </p>
          <Link
            href="/productos"
            className="mnt-btn-primary mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground outline-hidden transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0 hover-fine:-translate-y-0.5 hover-fine:bg-primary/90"
          >
            Explorar productos
          </Link>
        </section>
      ) : !preview.cart.canContinue ? (
        <section
          role="alert"
          className="mnt-store-surface rounded-[24px] border border-warning bg-card p-8"
        >
          <h2 className="text-xl font-semibold">Tu carrito necesita revisión</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Hay cambios de disponibilidad, productos o paquetes que impiden confirmar. No se ha
            creado ninguna orden ni reserva.
          </p>
          <Link
            href="/carrito"
            className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-input bg-background px-5 text-sm font-medium text-primary outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-10 hover-fine:bg-accent"
          >
            Revisar carrito
          </Link>
        </section>
      ) : (
        <CheckoutForm
          preview={preview}
          submissionId={randomUUID()}
          turnstileSiteKey={security.siteKey}
          turnstileNonce={security.nonce}
        />
      )}
    </div>
  );
}
