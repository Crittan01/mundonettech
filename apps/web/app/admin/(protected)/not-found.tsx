import Link from "next/link";

import { BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";

export default function AdminNotFound() {
  return (
    <section className="mnt-admin-surface mx-auto max-w-xl rounded-xl border border-border/80 bg-card p-8 text-center">
      <div className="mx-auto inline-flex size-12 items-center justify-center rounded-xl border border-primary/20 bg-accent shadow-2xs">
        <BrandMark size={28} />
      </div>
      <p className="mt-4 text-xs font-semibold tracking-wider text-primary uppercase">Error 404</p>
      <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground">
        No encontramos esta página
      </h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        El recurso solicitado no existe, fue archivado o la dirección ya no está vigente.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button asChild>
          <Link href="/admin" prefetch={false}>
            Volver al Dashboard
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/hoy" prefetch={false}>
            Ir a Bandeja de hoy
          </Link>
        </Button>
      </div>
    </section>
  );
}
