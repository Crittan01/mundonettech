import { buildWhatsAppUrl } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { Clock, ExternalLink, Mail, MessageCircle, ShieldCheck } from "lucide-react";
import { cacheLife, cacheTag } from "next/cache";
import Link from "next/link";

import { BrandWordmark } from "@/components/brand/brand-mark";
import { CookiePreferencesTrigger } from "@/components/layout/cookie-preferences-trigger";
import { NewsletterForm } from "@/components/layout/newsletter-form";
import { PaymentMethodBadges } from "@/components/layout/payment-method-badges";
import { getStorefrontNavigationData, getStorefrontPublicSettings } from "@/lib/storefront";

const socialLabels: ReadonlyArray<{
  readonly key: "instagram" | "facebook" | "youtube" | "tiktok" | "linkedin";
  readonly label: string;
}> = [
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "youtube", label: "YouTube" },
  { key: "tiktok", label: "TikTok" },
  { key: "linkedin", label: "LinkedIn" },
];

export async function StoreFooter() {
  "use cache";

  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
  cacheTag("storefront:footer");
  cacheTag("storefront:settings");
  cacheTag("catalog");
  cacheTag("storefront:catalog");
  cacheTag("legal");

  const [settings, navigation] = await Promise.all([
    getStorefrontPublicSettings(),
    getStorefrontNavigationData(),
  ]);

  const linkClass = "mnt-footer-link";
  const whatsappHref = buildWhatsAppUrl(settings.whatsappE164, settings.whatsapp.defaultMessage);
  const activeSocials = socialLabels
    .map((item) => ({
      ...item,
      href: settings.footer.socialLinks[item.key],
    }))
    .filter((item): item is { key: typeof item.key; label: string; href: string } =>
      Boolean(item.href),
    );
  const footerCategories = navigation.categories.slice(0, 6);

  return (
    <footer
      data-testid="store-footer"
      className="relative overflow-hidden border-t border-studio-frame-border bg-brand-surface text-brand-surface-foreground print:hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-cyan/70 to-transparent"
      />
      <div className="mx-auto w-full max-w-[1440px] space-y-14 px-4 pt-14 pb-24 text-sm sm:px-6 sm:pb-16 lg:px-8">
        <div
          className="mnt-obsidian-hero-card rounded-[26px] border p-6 sm:p-8"
          data-testid="footer-newsletter"
        >
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:items-center">
            <div className="space-y-2.5">
              <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-widest text-brand-cyan uppercase">
                <Mail className="size-3.5" aria-hidden="true" />
                <span>Club {storeConfig.name}</span>
              </p>
              <h2 className="text-xl font-bold tracking-tight text-brand-surface-foreground sm:text-2xl">
                Lanzamientos, ofertas verificadas y guías de compra
              </h2>
              <p className="max-w-xl text-xs leading-5 text-brand-surface-muted sm:text-sm">
                Recibe novedades reales de inventario y beneficios exclusivos. Cero spam y baja en
                un clic bajo Ley 1581.
              </p>
            </div>
            <NewsletterForm storeName={storeConfig.name} source="footer" />
          </div>
        </div>

        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.35fr_1fr_1fr_1fr]">
          {/* Columna 1: Marca, propuesta de valor, WhatsApp/horarios y redes */}
          <div className="space-y-4">
            <Link
              href="/"
              className="inline-flex rounded-xl outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
            >
              <BrandWordmark variant="on-dark" size={34} subtitle={storeConfig.domain} />
              <span className="sr-only">, inicio</span>
            </Link>
            <p className="leading-6 text-brand-surface-muted">{storeConfig.description}</p>
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3 py-1.5 text-xs font-medium text-brand-cyan">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Tecnología en Colombia · Precios en {storeConfig.currency}</span>
            </p>

            <div className="space-y-2 pt-1 text-xs text-brand-surface-muted">
              {settings.footer.businessHours ? (
                <p className="flex items-start gap-2">
                  <Clock className="mt-0.5 size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <span>{settings.footer.businessHours}</span>
                </p>
              ) : null}
              {settings.footer.supportEmail ? (
                <p className="flex items-center gap-2">
                  <Mail className="size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
                  <a
                    href={`mailto:${settings.footer.supportEmail}`}
                    className="rounded-sm text-brand-surface-foreground/90 underline-offset-4 outline-hidden hover:text-brand-cyan hover:underline focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    {settings.footer.supportEmail}
                  </a>
                </p>
              ) : null}
              {whatsappHref ? (
                <div className="pt-1">
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="footer-whatsapp-link"
                    className="inline-flex min-h-10 items-center gap-2 rounded-full border border-brand-cyan/40 bg-brand-cyan-muted px-3.5 text-xs font-semibold text-brand-cyan outline-hidden transition-colors hover:border-brand-cyan hover:bg-brand-cyan hover:text-brand-cyan-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
                  >
                    <MessageCircle className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>Asesoría por WhatsApp</span>
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </a>
                </div>
              ) : null}
            </div>

            {activeSocials.length > 0 ? (
              <div className="pt-1">
                <p className="text-[11px] font-semibold tracking-wider text-brand-surface-muted uppercase">
                  Redes oficiales
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {activeSocials.map((social) => (
                    <li key={social.key}>
                      <a
                        href={social.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3 text-xs font-medium text-brand-surface-foreground/90 outline-hidden transition-colors hover:border-brand-cyan hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
                      >
                        <span>{social.label}</span>
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        <span className="sr-only"> (se abre en una nueva pestaña)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {/* Columna 2: Categorías activas vivas desde PostgreSQL */}
          <nav aria-label="Categorías del catálogo" className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wider text-brand-surface-foreground uppercase">
              Categorías
            </h2>
            <ul className="space-y-1.5" data-testid="footer-categories">
              {footerCategories.map((category) => (
                <li key={category.id}>
                  <Link href={`/categoria/${category.slug}`} prefetch={false} className={linkClass}>
                    {category.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/productos" prefetch={false} className={linkClass}>
                  Todo el catálogo
                </Link>
              </li>
              <li>
                <Link href="/comparar" prefetch={false} className={linkClass}>
                  Comparador técnico
                </Link>
              </li>
              {storeConfig.modules.wholesale ? (
                <li>
                  <Link href="/empresas" prefetch={false} className={linkClass}>
                    Ventas empresariales B2B
                  </Link>
                </li>
              ) : null}
            </ul>
          </nav>

          {/* Columna 3: Atención al cliente, /rastrear, garantías, retracto, PQR y SIC */}
          <nav aria-label="Atención al cliente y consumidor" className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wider text-brand-surface-foreground uppercase">
              Atención al cliente
            </h2>
            <ul className="space-y-1.5">
              <li>
                <Link href="/rastrear" prefetch={false} className={linkClass}>
                  Rastrear tu pedido
                </Link>
              </li>
              <li>
                <Link href="/mi-cuenta" prefetch={false} className={linkClass}>
                  Mi cuenta y pedidos
                </Link>
              </li>
              <li>
                <Link href="/ayuda" prefetch={false} className={linkClass}>
                  Centro de ayuda
                </Link>
              </li>
              <li>
                <Link href="/legal/envios-y-entregas" prefetch={false} className={linkClass}>
                  Envíos y entregas
                </Link>
              </li>
              <li>
                <Link href="/legal/retracto-y-devoluciones" prefetch={false} className={linkClass}>
                  Retracto y devoluciones
                </Link>
              </li>
              <li>
                <Link href="/legal/garantias" prefetch={false} className={linkClass}>
                  Garantías
                </Link>
              </li>
              <li>
                <Link href="/legal/pqrs" prefetch={false} className={linkClass}>
                  PQR y soporte
                </Link>
              </li>
              <li>
                <a
                  href="https://www.sic.gov.co/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  Superintendencia de Industria y Comercio
                  <span className="sr-only"> (se abre en una nueva pestaña)</span>
                </a>
              </li>
            </ul>
          </nav>

          {/* Columna 4: Legal, privacidad, datos personales y Preferencias de cookies */}
          <nav aria-label="Legal y privacidad" className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wider text-brand-surface-foreground uppercase">
              Legal y privacidad
            </h2>
            <ul className="space-y-1.5">
              <li>
                <Link href="/legal" prefetch={false} className={linkClass}>
                  Centro legal
                </Link>
              </li>
              <li>
                <Link href="/legal/terminos-y-condiciones" prefetch={false} className={linkClass}>
                  Términos y condiciones
                </Link>
              </li>
              <li>
                <Link href="/legal/privacidad" prefetch={false} className={linkClass}>
                  Aviso de privacidad
                </Link>
              </li>
              <li>
                <Link
                  href="/legal/tratamiento-datos-personales"
                  prefetch={false}
                  className={linkClass}
                >
                  Datos personales (Ley 1581)
                </Link>
              </li>
              <li>
                <Link href="/legal/cookies" prefetch={false} className={linkClass}>
                  Política de cookies
                </Link>
              </li>
              <li>
                <CookiePreferencesTrigger variant="footer" />
              </li>
            </ul>
          </nav>
        </div>

        <div className="border-t border-brand-surface-border pt-8">
          <PaymentMethodBadges
            methods={settings.paymentMethods}
            codEnabled={settings.codEnabled}
            daneCoverageText={settings.footer.daneCoverageText}
            variant="on-dark"
          />
        </div>

        <div className="flex flex-col gap-2 border-t border-brand-surface-border pt-6 text-xs text-brand-surface-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            {storeConfig.name} · {storeConfig.domain} · Colombia
          </p>
          <p>Operación bajo Ley 1480 de 2011 y Ley 1581 de 2012.</p>
        </div>
      </div>
    </footer>
  );
}
