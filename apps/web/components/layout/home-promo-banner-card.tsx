"use client";

import { ArrowRight, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import type { ResolvedHomePromoBanner } from "@/lib/storefront";

export default function HomePromoBannerCard({
  promo,
  onClose,
}: {
  readonly promo: ResolvedHomePromoBanner;
  readonly onClose: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isExternalCta = promo.ctaHref ? /^https:\/\//i.test(promo.ctaHref) : false;

  return (
    <section
      aria-label="Promoción destacada"
      data-testid="home-promo-banner"
      data-promo-campaign={promo.campaignId}
      data-promo-source={promo.source}
      className="fixed right-4 bottom-4 left-4 z-30 mx-auto max-w-sm rounded-2xl border border-brand-surface-border bg-brand-surface p-5 text-brand-surface-foreground shadow-2xl sm:right-6 sm:bottom-6 sm:left-auto"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5">
          {promo.badge ? (
            <p className="inline-flex items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-cyan-muted px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-brand-cyan uppercase">
              <Sparkles className="size-3" aria-hidden="true" />
              <span>{promo.badge}</span>
            </p>
          ) : null}
          <h2 className="text-base font-bold tracking-tight text-brand-surface-foreground">
            {promo.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar promoción destacada"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-brand-surface-border bg-brand-surface-elevated text-brand-surface-muted outline-hidden transition-colors hover:border-brand-cyan hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {promo.body.trim() ? (
        <p className="mt-2 text-xs leading-5 text-brand-surface-muted">{promo.body}</p>
      ) : null}

      {promo.ctaLabel && promo.ctaHref ? (
        <div className="mt-4 flex items-center justify-between gap-2">
          {isExternalCta ? (
            <a
              href={promo.ctaHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand-cyan px-4 text-xs font-semibold text-brand-cyan-foreground outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
            >
              <span>{promo.ctaLabel}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
          ) : (
            <Link
              href={promo.ctaHref}
              onClick={onClose}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand-cyan px-4 text-xs font-semibold text-brand-cyan-foreground outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
            >
              <span>{promo.ctaLabel}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-10 items-center rounded-full px-3 text-xs font-medium text-brand-surface-muted outline-hidden hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
          >
            Ahora no
          </button>
        </div>
      ) : null}
    </section>
  );
}
