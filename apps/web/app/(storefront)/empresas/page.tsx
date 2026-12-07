import { buildWhatsAppUrl } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd } from "@mundonettech/core";
import {
  Briefcase,
  CheckCircle2,
  FileCheck2,
  MessageCircle,
  Receipt,
  ShieldCheck,
} from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { B2bLeadForm } from "@/components/b2b/lead-form";
import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getAuthPageSecurity } from "@/lib/security/auth-page";
import { getStorefrontPublicSettings } from "@/lib/storefront";

const canonical = new URL("/empresas", storeConfig.url).toString();

export const metadata: Metadata = {
  title: "Ventas a empresas",
  description: "Solicita una propuesta comercial para compras corporativas y al por mayor.",
  alternates: { canonical },
  openGraph: {
    type: "website",
    locale: "es_CO",
    url: canonical,
    title: "Ventas a empresas",
    description: "Solicita una propuesta comercial para compras corporativas y al por mayor.",
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Ventas a empresas",
    description: "Solicita una propuesta comercial para compras corporativas y al por mayor.",
    images: [defaultSocialImage.url],
  },
};

export default async function BusinessPage() {
  if (!storeConfig.modules.wholesale) notFound();
  const [security, storefrontSettings] = await Promise.all([
    getAuthPageSecurity(),
    getStorefrontPublicSettings(),
  ]);
  const whatsappB2bHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    storefrontSettings.whatsapp.b2bMessage,
  );
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Ventas a empresas", url: canonical },
  ]);
  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-8">
      <JsonLd data={breadcrumbs} />
      <header className="mnt-store-hero relative overflow-hidden rounded-[26px] border border-studio-frame-border p-7 text-brand-surface-foreground sm:p-10">
        <div className="relative max-w-3xl space-y-4">
          <p className="inline-flex items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1 text-xs font-semibold tracking-widest text-brand-cyan uppercase">
            <Briefcase className="size-3.5" aria-hidden="true" />
            <span>Canal empresas</span>
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Tecnología para tu operación
          </h1>
          <p className="text-sm leading-7 text-brand-surface-muted sm:text-base">
            Registra tu necesidad real de compra. Un asesor revisará disponibilidad, cantidades y
            condiciones para emitir una propuesta versionada con precios e impuestos claros.
          </p>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
        <section
          aria-labelledby="b2b-form-title"
          className="mnt-store-surface min-w-0 rounded-[24px] border border-border/80 p-6 sm:p-8 lg:col-span-7"
        >
          <div className="mb-6 border-b border-border pb-4">
            <h2 id="b2b-form-title" className="text-xl font-semibold">
              Solicitud de propuesta comercial
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Cuéntanos qué requiere tu organización y te enviaremos un enlace privado con totales e
              impuestos sellados.
            </p>
          </div>
          <B2bLeadForm {...security} />
        </section>

        <aside
          aria-label="Beneficios y proceso empresarial"
          className="min-w-0 space-y-6 lg:sticky lg:top-28 lg:col-span-5"
        >
          <section
            aria-labelledby="b2b-benefits"
            className="mnt-store-surface rounded-[24px] border border-border/80 p-6"
          >
            <h2 id="b2b-benefits" className="text-lg font-semibold">
              Beneficios para tu empresa
            </h2>
            <ul className="mt-4 space-y-3.5 text-sm text-muted-foreground">
              <li className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
                  <Receipt className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-medium text-foreground">Soporte tributario y régimen claro</p>
                  <p className="mt-0.5 leading-5">
                    Discriminación de IVA, descuentos comerciales y soporte para responsable o no
                    responsable de IVA.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
                  <FileCheck2 className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-medium text-foreground">Propuesta versionada y vigente</p>
                  <p className="mt-0.5 leading-5">
                    Cada versión sella precios, flete y fecha de expiración en hora de Colombia.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-medium text-foreground">Inventario verificado al firmar</p>
                  <p className="mt-0.5 leading-5">
                    Al aceptar la propuesta validamos disponibilidad real y la convertimos en pedido
                    al instante.
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <section
            aria-labelledby="b2b-process"
            className="space-y-4 rounded-2xl border border-border bg-secondary/70 p-6"
          >
            <h2 id="b2b-process" className="text-lg font-semibold">
              Cómo continúa la gestión
            </h2>
            <ol className="space-y-3">
              <li className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-xs font-bold text-primary tabular-nums">
                  01
                </span>
                <p>Revisamos tu solicitud y la disponibilidad actual de cada referencia.</p>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-xs font-bold text-primary tabular-nums">
                  02
                </span>
                <p>Recibes un enlace privado con una versión y una vigencia concretas.</p>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-mono text-xs font-bold text-primary tabular-nums">
                  03
                </span>
                <p>
                  Al firmar, el sistema vuelve a validar precios, impuestos y stock antes de crear
                  el pedido.
                </p>
              </li>
            </ol>
          </section>

          {whatsappB2bHref ? (
            <section
              aria-labelledby="b2b-whatsapp-title"
              className="relative overflow-hidden rounded-2xl border border-brand-surface-border bg-brand-surface p-6 text-brand-surface-foreground shadow-sm"
            >
              <div
                aria-hidden="true"
                className="mnt-hero-glow pointer-events-none absolute inset-0"
              />
              <div className="relative space-y-3">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-brand-cyan uppercase">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>Atención directa</span>
                </p>
                <h2 id="b2b-whatsapp-title" className="text-lg font-semibold">
                  ¿Necesitas resolver dudas antes de cotizar?
                </h2>
                <p className="text-sm leading-6 text-brand-surface-muted">
                  Conversa con nuestro equipo empresarial para validar volumen, tiempos de entrega o
                  disponibilidad por referencia.
                </p>
                <div className="pt-1">
                  <a
                    href={whatsappB2bHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="b2b-whatsapp-link"
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-brand-cyan/45 bg-brand-cyan-muted px-5 text-sm font-semibold text-brand-cyan outline-hidden transition-colors hover:border-brand-cyan hover:bg-brand-cyan hover:text-brand-cyan-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                    <span>Hablar con asesoría empresarial por WhatsApp</span>
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </a>
                </div>
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
