import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd } from "@mundonettech/core";
import { requiredLegalSlugs, type LegalDocument } from "@mundonettech/legal-co";
import { ArrowLeft, CalendarCheck2, ExternalLink, ListOrdered, Scale } from "lucide-react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CookiePreferencesTrigger } from "@/components/layout/cookie-preferences-trigger";
import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getLegalDocument } from "@/lib/legal";

// ADR-036: htmlLimitedBots resolves per-slug generateMetadata synchronously in <head>,
// while generateStaticParams and <Suspense> keep prerendering and streaming intact.
export const instant = false;

export function generateStaticParams() {
  return requiredLegalSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/legal/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const document = await getLegalDocument(slug);
  if (!document) {
    return { title: "Documento legal no encontrado", robots: { index: false, follow: false } };
  }
  const canonical = new URL(`/legal/${document.slug}`, storeConfig.url).toString();
  return {
    title: document.title,
    description: document.summary,
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "es_CO",
      url: canonical,
      title: document.title,
      description: document.summary,
      images: [defaultSocialImage],
    },
    twitter: {
      card: "summary_large_image",
      title: document.title,
      description: document.summary,
      images: [defaultSocialImage.url],
    },
  };
}

async function CachedLegalArticle({ document }: { document: LegalDocument }) {
  "use cache";
  cacheLife("max");
  cacheTag("legal", "legal:documents", "storefront:settings", `legal:doc:${document.slug}`);
  const canonical = new URL(`/legal/${document.slug}`, storeConfig.url).toString();
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Centro legal", url: new URL("/legal", storeConfig.url).toString() },
    { name: document.title, url: canonical },
  ]);
  return (
    <article className="mx-auto w-full max-w-4xl space-y-10">
      <JsonLd data={breadcrumbs} />
      <header className="mnt-store-hero relative overflow-hidden rounded-[26px] border border-studio-frame-border p-7 text-brand-surface-foreground sm:p-10">
        <div className="relative space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/legal"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3.5 text-xs font-medium text-brand-surface-foreground outline-hidden transition-colors hover:border-brand-cyan hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Volver al centro legal</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-cyan-muted px-3 py-1 text-xs font-semibold text-brand-cyan">
              <Scale className="size-3.5" aria-hidden="true" />
              <span>Documento legal</span>
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {document.title}
          </h1>
          <p className="max-w-3xl text-base leading-7 text-brand-surface-muted sm:text-lg sm:leading-8">
            {document.summary}
          </p>
          <p className="inline-flex items-center gap-2 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3.5 py-1.5 text-xs font-medium text-brand-surface-muted tabular-nums">
            <CalendarCheck2 className="size-3.5 text-brand-cyan" aria-hidden="true" />
            <span>
              Versión {document.version} · Vigente desde {document.effectiveDate}
            </span>
          </p>
        </div>
      </header>

      <nav
        aria-label="Contenido del documento"
        className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <ListOrdered className="size-4 text-primary" aria-hidden="true" />
          <span>Contenido</span>
        </h2>
        <ol className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {document.sections.map((section, index) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="inline-flex items-baseline gap-2 rounded-sm text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {String(index + 1).padStart(2, "0")}.
                </span>
                <span>{section.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="space-y-6">
        {document.sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="scroll-mt-28 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
          >
            <h2 id={`${section.id}-title`} className="text-2xl font-bold">
              {section.title}
            </h2>
            <div className="cms-markdown mt-4">
              {section.paragraphs.map((paragraph, paragraphIndex) => (
                <p key={`${section.id}-paragraph-${paragraphIndex}`}>{paragraph}</p>
              ))}
              {section.bullets ? (
                <ul>
                  {section.bullets.map((bullet, bulletIndex) => (
                    <li key={`${section.id}-bullet-${bulletIndex}`}>{bullet}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            {section.links ? (
              <ul className="mt-6 flex flex-wrap gap-3 border-t border-border pt-5 text-sm">
                {section.links.map((link) => (
                  <li key={`${section.id}-${link.href}-${link.label}`}>
                    {link.href.startsWith("/") ? (
                      <Link
                        href={link.href}
                        className="inline-flex min-h-9 items-center rounded-md border border-border bg-secondary px-3 py-1.5 font-medium text-primary underline-offset-4 outline-hidden transition-colors hover:border-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-1.5 font-medium text-primary underline-offset-4 outline-hidden transition-colors hover:border-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="sr-only"> (se abre en una nueva pestaña)</span>
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>

      {document.slug === "cookies" ? (
        <aside
          aria-labelledby="cookie-preferences-section"
          className="flex flex-col gap-4 rounded-2xl border border-border bg-secondary/50 p-6 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <h2 id="cookie-preferences-section" className="text-lg font-bold">
              Gestiona tu consentimiento ahora
            </h2>
            <p className="text-sm text-muted-foreground">
              Ajusta tus categorías de cookies opcionales conforme a la Ley 1581 de 2012.
            </p>
          </div>
          <CookiePreferencesTrigger variant="inline" className="shrink-0" />
        </aside>
      ) : null}

      <footer className="border-t border-border pt-6 text-sm text-muted-foreground">
        <p>
          ¿Necesitas ejercer un derecho? Consulta los canales en el{" "}
          <Link
            href="/legal#operator-title"
            className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            centro legal
          </Link>
          .
        </p>
      </footer>
    </article>
  );
}

async function LegalDocumentContent({ params }: Pick<PageProps<"/legal/[slug]">, "params">) {
  const { slug } = await params;
  const document = await getLegalDocument(slug);
  if (!document) notFound();
  return <CachedLegalArticle document={document} />;
}

export default function LegalDocumentPage({ params }: PageProps<"/legal/[slug]">) {
  return (
    <Suspense
      fallback={
        <div role="status" aria-live="polite" className="mx-auto w-full max-w-4xl space-y-6">
          <span className="sr-only">Cargando documento legal…</span>
          <div className="mnt-shimmer h-48 rounded-[26px] border border-border/70 bg-card" />
          <div className="h-64 rounded-2xl border border-border bg-card p-6" />
        </div>
      }
    >
      <LegalDocumentContent params={params} />
    </Suspense>
  );
}
