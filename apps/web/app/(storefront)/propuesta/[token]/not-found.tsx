import { ArrowLeft, Briefcase } from "lucide-react";
import Link from "next/link";

import { BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";

export default function ProposalNotFound() {
  return (
    <section
      aria-labelledby="proposal-not-found-title"
      className="mx-auto flex max-w-xl flex-col items-center justify-center py-8 text-center sm:py-16"
    >
      <div className="mnt-store-hero w-full rounded-[28px] border border-studio-frame-border px-6 py-10 text-brand-surface-foreground sm:px-10 sm:py-14">
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border border-studio-frame-border bg-studio-frame-elevated">
          <BrandMark variant="on-dark" className="size-8" />
        </div>
        <p className="inline-flex rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1 font-mono text-xs font-semibold tracking-widest text-brand-cyan uppercase">
          Error 404
        </p>
        <h1
          id="proposal-not-found-title"
          className="mt-4 text-2xl font-bold tracking-tight text-balance text-brand-surface-foreground sm:text-3xl"
        >
          No encontramos esta propuesta
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-brand-surface-muted sm:text-base">
          El enlace comercial es inválido, fue reemplazado o ya no está disponible. Puedes solicitar
          una cotización nueva en el canal empresarial.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Button
            asChild
            className="min-h-11 rounded-full bg-brand-cyan px-6 text-brand-cyan-foreground hover-fine:bg-brand-cyan/95"
          >
            <Link href="/empresas">
              <Briefcase className="size-4" aria-hidden="true" />
              <span>Ir a ventas a empresas</span>
            </Link>
          </Button>
          <Button
            asChild
            variant="outline"
            className="min-h-11 rounded-full border-studio-frame-border bg-studio-frame-elevated text-brand-surface-foreground hover-fine:border-brand-cyan/70 hover-fine:bg-studio-frame-elevated hover-fine:text-brand-surface-foreground"
          >
            <Link href="/">
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>Volver al inicio</span>
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
