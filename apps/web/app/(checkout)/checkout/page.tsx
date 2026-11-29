import { randomUUID } from "node:crypto";

import Link from "next/link";
import { connection } from "next/server";

import { CheckoutForm } from "@/components/orders/checkout-form";
import { readCheckoutPreview } from "@/lib/checkout";

export const metadata = {
  title: "Finalizar compra",
  robots: { index: false, follow: false, nocache: true },
};

export default async function CheckoutPage() {
  await connection();
  const preview = await readCheckoutPreview();
  return (
    <div className="space-y-8">
      <div className="space-y-2 border-b border-border pb-5">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          Proceso protegido · Inventario reservado al confirmar
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Finalizar compra</h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          Tres pasos para confirmar tu pedido con datos DANE, impuestos sellados y stock reservado
          de forma atómica.
        </p>
      </div>
      {!preview || preview.cart.items.length === 0 ? (
        <section className="rounded-3xl border border-border bg-secondary/70 p-10 text-center">
          <h2 className="text-xl font-bold tracking-tight">Tu carrito está vacío</h2>
          <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
            Añade productos antes de ingresar los datos de entrega y confirmar un pedido.
          </p>
          <Link
            href="/productos"
            className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-xs outline-hidden transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Explorar productos
          </Link>
        </section>
      ) : !preview.cart.canContinue ? (
        <section role="alert" className="rounded-2xl border border-warning bg-card p-8 shadow-xs">
          <h2 className="text-xl font-semibold">Tu carrito necesita revisión</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Hay cambios de disponibilidad, productos o paquetes que impiden confirmar. No se ha
            creado ninguna orden ni reserva.
          </p>
          <Link
            href="/carrito"
            className="mt-6 inline-flex min-h-10 items-center justify-center rounded-lg border border-input bg-background px-4 text-sm font-medium text-primary outline-hidden hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Revisar carrito
          </Link>
        </section>
      ) : (
        <CheckoutForm preview={preview} submissionId={randomUUID()} />
      )}
    </div>
  );
}
