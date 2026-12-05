import { buildWhatsAppUrl } from "@mundonettech/cms";
import { getHelpArticle, helpArticles, helpCategories } from "@mundonettech/config/help";
import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd } from "@mundonettech/core";
import { ArrowRight, BookOpen, ListTree, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getStorefrontPublicSettings } from "@/lib/storefront";

// ADR-036: htmlLimitedBots resolves per-slug generateMetadata synchronously in <head>,
// while generateStaticParams and <Suspense> keep prerendering and streaming intact.
export const instant = false;

export function generateStaticParams() {
  return helpArticles.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({ params }: PageProps<"/ayuda/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const article = getHelpArticle(slug);
  if (!article) return { title: "Guía no encontrada", robots: { index: false, follow: false } };
  const canonical = new URL(`/ayuda/${article.slug}`, storeConfig.url).toString();
  return {
    title: article.title,
    description: article.summary,
    alternates: { canonical },
    openGraph: {
      type: "article",
      locale: "es_CO",
      url: canonical,
      title: article.title,
      description: article.summary,
      images: [defaultSocialImage],
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.summary,
      images: [defaultSocialImage.url],
    },
  };
}

async function CachedHelpArticle({ slug }: { readonly slug: string }) {
  "use cache";
  cacheLife("max");
  cacheTag("help-center", "storefront:settings");
  const storefrontSettings = await getStorefrontPublicSettings();
  const article = getHelpArticle(slug);
  if (!article) notFound();
  const canonical = new URL(`/ayuda/${article.slug}`, storeConfig.url).toString();
  const category = helpCategories.find((item) => item.id === article.category);
  const related = helpArticles
    .filter(
      (candidate) => candidate.category === article.category && candidate.slug !== article.slug,
    )
    .slice(0, 3);
  const whatsappSupportHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    storefrontSettings.whatsapp.supportMessage,
  );
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Centro de ayuda", url: new URL("/ayuda", storeConfig.url).toString() },
    { name: article.title, url: canonical },
  ]);
  return (
    <article className="mx-auto w-full max-w-4xl space-y-10">
      <JsonLd data={breadcrumbs} />
      <nav aria-label="Migas de pan" className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link
              href="/ayuda"
              className="rounded-sm underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Centro de ayuda
            </Link>
          </li>
          {category ? (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link
                  href={`/ayuda?categoria=${article.category}`}
                  className="rounded-sm underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {category.label}
                </Link>
              </li>
            </>
          ) : null}
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-foreground">
            {article.title}
          </li>
        </ol>
      </nav>

      <header className="mnt-store-hero relative overflow-hidden rounded-[26px] border border-studio-frame-border p-7 text-brand-surface-foreground sm:p-10">
        <div className="relative space-y-4">
          {category ? (
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-surface-border bg-brand-cyan-muted px-3 py-1 text-xs font-semibold tracking-wider text-brand-cyan uppercase">
              <BookOpen className="size-3.5" aria-hidden="true" />
              <span>{category.label}</span>
            </p>
          ) : null}
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {article.title}
          </h1>
          <p className="max-w-3xl text-base leading-7 text-brand-surface-muted sm:text-lg sm:leading-8">
            {article.summary}
          </p>
        </div>
      </header>

      <nav
        aria-label="Contenido de la guía"
        className="rounded-2xl border border-border bg-card p-5 shadow-xs"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <ListTree className="size-4 text-primary" aria-hidden="true" />
          <span>En esta guía</span>
        </p>
        <ol className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {article.sections.map((section, index) => (
            <li key={section.heading}>
              <a
                href={`#help-section-${index}`}
                className="inline-flex items-center gap-2 rounded-sm text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span>{section.heading}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="space-y-6">
        {article.sections.map((section, index) => (
          <section
            key={section.heading}
            id={`help-section-${index}`}
            aria-labelledby={`help-section-${index}-title`}
            className="scroll-mt-28 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
          >
            <h2 id={`help-section-${index}-title`} className="text-2xl font-semibold">
              {section.heading}
            </h2>
            <div className="cms-markdown mt-4">
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.bullets ? (
                <ul>
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              ) : null}
            </div>
            {section.links ? (
              <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-5 text-sm font-semibold">
                {section.links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border bg-secondary px-3.5 py-2 text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            ) : null}
          </section>
        ))}
      </div>

      <aside
        className="rounded-2xl border border-border bg-secondary p-6 sm:p-8"
        aria-labelledby="article-help-title"
      >
        <h2 id="article-help-title" className="text-xl font-semibold">
          ¿Necesitas revisar un caso específico?
        </h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Consulta tus pedidos o radica una PQR para conservar constancia. No compartas contraseñas,
          códigos de verificación ni números financieros completos.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4 text-sm font-semibold">
          <Link
            href="/mi-cuenta/pedidos"
            className="underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ver mis pedidos
          </Link>
          <Link
            href="/mi-cuenta/soporte"
            className="underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ir a soporte
          </Link>
          {whatsappSupportHref ? (
            <a
              href={whatsappSupportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-card px-4 text-foreground no-underline outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>Soporte por WhatsApp</span>
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
          ) : null}
        </div>
      </aside>

      {related.length > 0 ? (
        <nav aria-label="Guías relacionadas" className="space-y-4">
          <h2 className="text-xl font-semibold">Guías relacionadas</h2>
          <ul className={related.length === 1 ? "grid gap-4" : "grid gap-4 sm:grid-cols-2"}>
            {related.map((candidate) => (
              <li
                key={candidate.slug}
                className="mnt-store-surface rounded-[22px] border border-border/80 p-5"
              >
                <Link
                  href={`/ayuda/${candidate.slug}`}
                  className="font-semibold text-foreground underline underline-offset-4 outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {candidate.title}
                </Link>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{candidate.summary}</p>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </article>
  );
}

async function HelpArticleContent({ params }: Pick<PageProps<"/ayuda/[slug]">, "params">) {
  const { slug } = await params;
  return <CachedHelpArticle slug={slug} />;
}

export default function HelpArticlePage({ params }: PageProps<"/ayuda/[slug]">) {
  return (
    <Suspense
      fallback={
        <div role="status" aria-live="polite" className="mx-auto w-full max-w-4xl space-y-6">
          <span className="sr-only">Cargando guía de ayuda…</span>
          <div className="mnt-shimmer h-44 rounded-[26px] border border-border/70 bg-card" />
          <div className="h-64 rounded-2xl border border-border bg-card p-6" />
        </div>
      }
    >
      <HelpArticleContent params={params} />
    </Suspense>
  );
}
