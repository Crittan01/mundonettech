import { buildWhatsAppUrl } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd } from "@mundonettech/core";
import {
  ArrowRight,
  Award,
  Building2,
  Clock,
  Cookie,
  Database,
  ExternalLink,
  FileText,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  RotateCcw,
  Scale,
  ShieldCheck,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";

import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getLegalDocuments, getLegalOperator } from "@/lib/legal";
import { getStorefrontPublicSettings } from "@/lib/storefront";

const canonicalUrl = new URL("/legal", storeConfig.url).toString();
const pageTitle = "Legal, privacidad y atención al consumidor";
const pageDescription =
  "Términos, privacidad, retracto, garantías, envíos y canales de atención en Colombia.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: canonicalUrl },
  openGraph: {
    type: "website",
    locale: "es_CO",
    url: canonicalUrl,
    title: pageTitle,
    description: pageDescription,
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: pageTitle,
    description: pageDescription,
    images: [defaultSocialImage.url],
  },
};

const documentIcons: Record<string, LucideIcon> = {
  "terminos-y-condiciones": FileText,
  privacidad: ShieldCheck,
  "tratamiento-datos-personales": Database,
  cookies: Cookie,
  "retracto-y-devoluciones": RotateCcw,
  garantias: Award,
  "envios-y-entregas": Truck,
  pqrs: MessageSquareWarning,
};

export default async function LegalIndexPage() {
  "use cache";
  cacheLife("max");
  cacheTag("legal", "legal:documents", "storefront:settings");
  const [documents, operator, storefrontSettings] = await Promise.all([
    getLegalDocuments(),
    getLegalOperator(),
    getStorefrontPublicSettings(),
  ]);
  const whatsappHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    storefrontSettings.whatsapp.supportMessage,
  );
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Centro legal", url: canonicalUrl },
  ]);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-10">
      <JsonLd data={breadcrumbs} />

      <header className="relative overflow-hidden rounded-3xl border border-brand-surface-border bg-brand-surface p-7 text-brand-surface-foreground shadow-lg sm:p-10">
        <div aria-hidden="true" className="mnt-hero-glow pointer-events-none absolute inset-0" />
        <div className="relative max-w-3xl space-y-4">
          <p className="inline-flex items-center gap-2 rounded-full border border-brand-surface-border bg-brand-cyan-muted px-3 py-1 text-xs font-semibold tracking-wider text-brand-cyan uppercase">
            <Scale className="size-3.5" aria-hidden="true" />
            <span>Cumplimiento colombiano</span>
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Legal, privacidad y atención al consumidor
          </h1>
          <p className="text-base leading-7 text-brand-surface-muted sm:text-lg sm:leading-8">
            Consulta las condiciones aplicables a tus compras y los procedimientos para ejercer tus
            derechos. Cada documento identifica su versión y fecha de entrada en vigor.
          </p>
        </div>
      </header>

      <section aria-labelledby="legal-documents-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="legal-documents-title" className="text-2xl font-bold">
            Documentos vigentes
          </h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {documents.length} {documents.length === 1 ? "documento" : "documentos"}
          </p>
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          {documents.map((document) => {
            const Icon = documentIcons[document.slug] ?? Scale;
            return (
              <article
                key={document.slug}
                className="mnt-card-hover flex flex-col justify-between rounded-2xl border border-border bg-card p-6"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                      v{document.version}
                    </span>
                  </div>
                  <h3 className="mt-4 text-xl font-semibold">
                    <Link
                      href={`/legal/${document.slug}`}
                      className="outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {document.title}
                    </Link>
                  </h3>
                  <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
                    {document.summary}
                  </p>
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Versión {document.version} · Vigente desde {document.effectiveDate}
                  </span>
                  <Link
                    href={`/legal/${document.slug}`}
                    className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Consultar</span>
                    <span className="sr-only">: {document.title}</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="operator-title"
        className="rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
      >
        <h2 id="operator-title" className="text-2xl font-bold">
          Operador y canales
        </h2>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-secondary/50 p-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              <span>Titular y marca comercial</span>
            </dt>
            <dd className="mt-1.5 font-semibold text-foreground">
              <span className="block">
                {operator.legalName !== operator.tradeName
                  ? `${operator.legalName} (${operator.tradeName})`
                  : operator.tradeName}
              </span>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {operator.entityType === "LEGAL_ENTITY"
                  ? "Persona jurídica"
                  : "Persona natural comerciante"}{" "}
                ·{" "}
                {operator.taxRegime === "RESPONSABLE_IVA"
                  ? "Responsable de IVA"
                  : "No responsable de IVA"}
              </span>
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-secondary/50 p-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <MapPin className="size-4 text-primary" aria-hidden="true" />
              <span>Domicilio y notificación</span>
            </dt>
            <dd className="mt-1.5 font-semibold text-foreground">
              <span className="block">
                {operator.notificationAddress
                  ? `${operator.notificationAddress}, ${operator.city ?? "Bogotá D.C."}, Colombia`
                  : `${operator.city ?? "Bogotá D.C."}, Colombia`}
              </span>
              {operator.taxId ? (
                <span className="mt-1 block text-xs font-normal text-muted-foreground tabular-nums">
                  NIT: {operator.taxId}
                </span>
              ) : null}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-secondary/50 p-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <Mail className="size-4 text-primary" aria-hidden="true" />
              <span>Atención al consumidor</span>
            </dt>
            <dd className="mt-1.5 font-medium break-all">
              <a
                className="text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                href={`mailto:${operator.contactEmail}`}
              >
                {operator.contactEmail}
              </a>
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-secondary/50 p-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              <span>Privacidad y datos personales</span>
            </dt>
            <dd className="mt-1.5 font-medium break-all">
              <a
                className="text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                href={`mailto:${operator.privacyEmail}`}
              >
                {operator.privacyEmail}
              </a>
            </dd>
          </div>
          {operator.b2bEmail ? (
            <div className="rounded-xl border border-border bg-secondary/50 p-4">
              <dt className="flex items-center gap-1.5 text-muted-foreground">
                <Building2 className="size-4 text-primary" aria-hidden="true" />
                <span>Empresas y mayoristas (B2B)</span>
              </dt>
              <dd className="mt-1.5 font-medium break-all">
                <a
                  className="text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  href={`mailto:${operator.b2bEmail}`}
                >
                  {operator.b2bEmail}
                </a>
              </dd>
            </div>
          ) : null}
          <div className="rounded-xl border border-border bg-secondary/50 p-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <Clock className="size-4 text-primary" aria-hidden="true" />
              <span>Horario de atención</span>
            </dt>
            <dd className="mt-1.5 font-medium text-foreground">
              {storefrontSettings.footer.businessHours}
            </dd>
          </div>
          {whatsappHref && storefrontSettings.whatsappE164 ? (
            <div className="rounded-xl border border-border bg-secondary/50 p-4">
              <dt className="flex items-center gap-1.5 text-muted-foreground">
                <MessageCircle className="size-4 text-primary" aria-hidden="true" />
                <span>WhatsApp comercial</span>
              </dt>
              <dd className="mt-1.5 font-medium">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {storefrontSettings.whatsappE164}
                  <span className="sr-only"> (se abre en una nueva pestaña)</span>
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-6 rounded-xl border border-border bg-secondary/40 p-4 text-sm leading-6 text-muted-foreground">
          También puedes acudir a la{" "}
          <a
            href="https://www.sic.gov.co/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Superintendencia de Industria y Comercio</span>
            <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only"> (se abre en una nueva pestaña)</span>
          </a>
          .
        </div>
      </section>
    </div>
  );
}
