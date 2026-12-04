import { buildWhatsAppUrl } from "@mundonettech/cms";
import {
  helpArticles,
  helpCategories,
  helpFaqs,
  isHelpCategory,
  searchHelpArticles,
  type HelpCategoryId,
} from "@mundonettech/config/help";
import { storeConfig } from "@mundonettech/config/store";
import { buildBreadcrumbJsonLd, buildFaqJsonLd } from "@mundonettech/core";
import {
  ArrowRight,
  BookOpen,
  LifeBuoy,
  MessageCircle,
  MessageSquareWarning,
  PackageCheck,
  RotateCcw,
  Search,
  ShoppingBag,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { HelpFaqExplorer } from "@/components/help/help-faq-explorer";
import { JsonLd } from "@/components/seo/json-ld";
import { defaultSocialImage } from "@/lib/brand-seo";
import { getStorefrontPublicSettings } from "@/lib/storefront";

const canonicalUrl = new URL("/ayuda", storeConfig.url).toString();

export const metadata: Metadata = {
  title: "Centro de ayuda",
  description:
    "Guías de compras, pagos, pedidos, envíos, devoluciones, garantías, privacidad y PQR.",
  alternates: { canonical: canonicalUrl },
  openGraph: {
    type: "website",
    locale: "es_CO",
    url: canonicalUrl,
    title: "Centro de ayuda",
    description: "Encuentra respuestas y canales reales de atención.",
    images: [defaultSocialImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Centro de ayuda",
    description: "Encuentra respuestas y canales reales de atención.",
    images: [defaultSocialImage.url],
  },
};

const categoryIcons: Record<HelpCategoryId, LucideIcon> = {
  compras: ShoppingBag,
  pedidos: PackageCheck,
  posventa: RotateCcw,
  cuenta: UserCheck,
  soporte: MessageSquareWarning,
};

const articleCountsByCategory: Record<HelpCategoryId, number> = {
  compras: helpArticles.filter((article) => article.category === "compras").length,
  pedidos: helpArticles.filter((article) => article.category === "pedidos").length,
  posventa: helpArticles.filter((article) => article.category === "posventa").length,
  cuenta: helpArticles.filter((article) => article.category === "cuenta").length,
  soporte: helpArticles.filter((article) => article.category === "soporte").length,
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function HelpExplorer({
  searchParams,
}: {
  searchParams: PageProps<"/ayuda">["searchParams"];
}) {
  const queryParams = await searchParams;
  const rawQuery = first(queryParams.q)?.trim() ?? "";
  const rawCategory = first(queryParams.categoria)?.trim() ?? "";
  const invalidQuery = rawQuery.length > 120;
  const invalidCategory = rawCategory.length > 0 && !isHelpCategory(rawCategory);
  const query = invalidQuery ? "" : rawQuery;
  const category = isHelpCategory(rawCategory) ? rawCategory : undefined;
  const results = searchHelpArticles({ query, ...(category ? { category } : {}) });
  const hasFilters = query.length > 0 || category !== undefined;
  return (
    <>
      <section
        aria-labelledby="help-search-title"
        className="mnt-store-surface rounded-[24px] border border-border/80 p-6"
      >
        <div className="flex items-center gap-2.5">
          <Search className="size-5 text-primary" aria-hidden="true" />
          <h2 id="help-search-title" className="text-2xl font-semibold">
            Buscar en las guías
          </h2>
        </div>
        <form
          key={`${query}|${category ?? ""}`}
          method="get"
          role="search"
          className="mt-5 grid gap-4 lg:grid-cols-[1fr_16rem_auto] lg:items-end"
        >
          <div>
            <label htmlFor="help-query" className="text-sm font-medium">
              Palabras clave
            </label>
            <input
              id="help-query"
              name="q"
              type="search"
              defaultValue={query}
              maxLength={120}
              aria-describedby="help-query-hint"
              placeholder="Ejemplo: devolución, serial o pago"
              className="mt-2 min-h-11 w-full rounded-xl border border-input bg-card px-3.5 py-2 outline-hidden transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div>
            <label htmlFor="help-category" className="text-sm font-medium">
              Tema
            </label>
            <select
              id="help-category"
              name="categoria"
              defaultValue={category ?? ""}
              className="mt-2 min-h-11 w-full rounded-xl border border-input bg-card px-3.5 py-2 outline-hidden transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todos los temas</option>
              {helpCategories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="mnt-btn-primary min-h-11 rounded-full bg-primary px-6 py-2 font-semibold text-primary-foreground outline-hidden transition-all duration-150 hover:-translate-y-0.5 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0"
            >
              Buscar
            </button>
            {hasFilters || invalidQuery || invalidCategory ? (
              <Link
                href="/ayuda"
                className="min-h-11 content-center px-2 text-sm font-medium underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                Limpiar
              </Link>
            ) : null}
          </div>
          <p id="help-query-hint" className="text-xs text-muted-foreground lg:col-span-3">
            Puedes escribir con o sin tildes. Máximo 120 caracteres.
          </p>
        </form>
        {invalidQuery ? (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-destructive bg-card p-4 text-sm text-destructive"
          >
            La búsqueda supera 120 caracteres. Redúcela e inténtalo de nuevo.
          </p>
        ) : null}
        {invalidCategory ? (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-destructive bg-card p-4 text-sm text-destructive"
          >
            El tema solicitado no existe y no se aplicó ese filtro.
          </p>
        ) : null}
      </section>

      <nav aria-label="Temas de ayuda" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {helpCategories.map((item, index) => {
          const Icon = categoryIcons[item.id];
          const count = articleCountsByCategory[item.id];
          const isCurrent = category === item.id;
          const isLastOdd = helpCategories.length % 2 === 1 && index === helpCategories.length - 1;
          return (
            <Link
              key={item.id}
              href={`/ayuda?categoria=${item.id}#resultados`}
              aria-current={isCurrent ? "page" : undefined}
              className={`mnt-store-surface flex flex-col justify-between rounded-[22px] border border-border/80 p-4 outline-hidden hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-primary aria-[current=page]:bg-secondary ${isLastOdd ? "sm:col-span-2 lg:col-span-1" : ""}`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-9 items-center justify-center rounded-xl border border-border bg-secondary text-primary">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {count} {count === 1 ? "guía" : "guías"}
                  </span>
                </div>
                <span className="mt-3 block font-semibold text-foreground">{item.label}</span>
                <span className="mt-1.5 block text-sm text-muted-foreground">
                  {item.description}
                </span>
              </div>
            </Link>
          );
        })}
      </nav>

      <section
        id="resultados"
        aria-labelledby="help-results-title"
        className="scroll-mt-28 space-y-5"
      >
        <div>
          <h2 id="help-results-title" className="text-2xl font-semibold">
            {hasFilters ? "Resultados de búsqueda" : "Todas las guías"}
          </h2>
          <p role="status" className="mt-2 text-sm text-muted-foreground tabular-nums">
            {results.length} de {helpArticles.length} guías
            {category ? ` en ${helpCategories.find((item) => item.id === category)?.label}` : ""}
            {query ? ` para «${query}»` : ""}.
          </p>
        </div>
        {results.length === 0 ? (
          <div role="status" className="rounded-2xl border border-border bg-card p-6">
            <h3 className="font-semibold">No encontramos guías con esos criterios</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Prueba una palabra más general, otro tema o consulta los canales de atención. La
              búsqueda se limita a estas guías y no crea un historial en tu cuenta.
            </p>
            <Link
              href="/ayuda"
              className="mt-4 inline-flex min-h-10 items-center font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Ver todas las guías
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {results.map((article) => {
              const CategoryIcon = categoryIcons[article.category];
              const categoryLabel = helpCategories.find(
                (item) => item.id === article.category,
              )?.label;
              return (
                <article
                  key={article.slug}
                  className="mnt-card-hover flex flex-col justify-between rounded-2xl border border-border bg-card p-6"
                >
                  <div>
                    <p className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      <CategoryIcon className="size-3.5 text-primary" aria-hidden="true" />
                      <span>{categoryLabel}</span>
                    </p>
                    <h3 className="mt-3 text-xl font-semibold">
                      <Link
                        href={`/ayuda/${article.slug}`}
                        className="outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {article.title}
                      </Link>
                    </h3>
                    <p className="mt-3 text-sm leading-6 text-muted-foreground">
                      {article.summary}
                    </p>
                  </div>
                  <Link
                    href={`/ayuda/${article.slug}`}
                    className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Leer guía: {article.title}</span>
                    <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

async function HelpFaqSection({
  searchParams,
}: {
  searchParams: PageProps<"/ayuda">["searchParams"];
}) {
  const queryParams = await searchParams;
  const rawQuery = first(queryParams.q)?.trim() ?? "";
  const query = rawQuery.length > 120 ? "" : rawQuery;
  return <HelpFaqExplorer key={query} faqs={helpFaqs} initialQuery={query} />;
}

export default async function HelpCenterPage({ searchParams }: PageProps<"/ayuda">) {
  const storefrontSettings = await getStorefrontPublicSettings();
  const whatsappSupportHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    storefrontSettings.whatsapp.supportMessage,
  );
  const breadcrumbs = buildBreadcrumbJsonLd([
    { name: "Inicio", url: storeConfig.url },
    { name: "Centro de ayuda", url: canonicalUrl },
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-12">
      <JsonLd data={breadcrumbs} />
      <JsonLd data={buildFaqJsonLd(helpFaqs)} />

      <header className="mnt-store-hero relative overflow-hidden rounded-[26px] border border-studio-frame-border p-7 text-brand-surface-foreground sm:p-10">
        <div className="relative max-w-3xl space-y-4">
          <p className="inline-flex items-center gap-2 rounded-full border border-studio-frame-border bg-studio-frame-elevated px-3.5 py-1 text-xs font-semibold tracking-widest text-brand-cyan uppercase">
            <LifeBuoy className="size-3.5" aria-hidden="true" />
            <span>Centro de ayuda</span>
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">¿Cómo podemos ayudarte?</h1>
          <p className="text-base leading-7 text-brand-surface-muted sm:text-lg sm:leading-8">
            Consulta guías prácticas y procedimientos vigentes. Cuando necesites atención personal,
            encontrarás el canal adecuado sin compartir contraseñas ni códigos de verificación.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-brand-surface-muted tabular-nums">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3 py-1">
              <BookOpen className="size-3.5 text-brand-cyan" aria-hidden="true" />
              <span>{helpArticles.length} guías prácticas</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3 py-1">
              <span>{helpFaqs.length} preguntas frecuentes</span>
            </span>
          </div>
        </div>
      </header>

      <Suspense
        fallback={
          <p
            role="status"
            aria-busy="true"
            className="min-h-[70vh] rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
          >
            Cargando buscador y guías de ayuda…
          </p>
        }
      >
        <HelpExplorer searchParams={searchParams} />
      </Suspense>

      <section aria-labelledby="help-faq-title" className="space-y-5">
        <h2 id="help-faq-title" className="text-2xl font-semibold">
          Preguntas frecuentes
        </h2>
        <Suspense
          fallback={
            <p
              role="status"
              aria-busy="true"
              className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
            >
              Cargando preguntas frecuentes…
            </p>
          }
        >
          <HelpFaqSection searchParams={searchParams} />
        </Suspense>
      </section>

      <aside
        aria-labelledby="help-contact-title"
        className="rounded-2xl border border-border bg-secondary p-6 sm:p-8"
      >
        <h2 id="help-contact-title" className="text-2xl font-semibold">
          ¿Necesitas atención sobre un caso?
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">
          Para una PQR con constancia y seguimiento usa tu cuenta. Para conocer los canales formales
          y los términos aplicables consulta el centro legal. Nunca envíes contraseñas, códigos OTP
          ni números financieros completos.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4 text-sm font-semibold">
          <Link
            href="/mi-cuenta/soporte"
            className="underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Radicar o seguir una PQR
          </Link>
          <Link
            href="/legal/pqrs"
            className="underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Procedimiento PQR
          </Link>
          <Link
            href="/ayuda/seguimiento-de-pedidos"
            className="underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Ayuda con un pedido
          </Link>
          {whatsappSupportHref ? (
            <a
              href={whatsappSupportHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="support-whatsapp-link"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-card px-4 text-foreground no-underline outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>Soporte por WhatsApp</span>
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
