"use client";

import { formatCopCents } from "@mundonettech/core";
import type { CatalogVariant } from "@mundonettech/db";
import Link from "next/link";
import { useActionState, useEffect, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { addCartVariantAction } from "@/lib/actions/cart";
import { formatVariantShortLabel } from "@/lib/pdp-cro-helpers";
import { useHydrated } from "@/lib/use-hydrated";

export function ProductStickyBar({
  variant,
  ctaAnchorRef,
}: {
  readonly variant: CatalogVariant;
  readonly ctaAnchorRef: RefObject<HTMLDivElement | null>;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(addCartVariantAction, initialActionState);
  const [ctaOutOfView, setCtaOutOfView] = useState(false);
  const [isStickyViewport, setIsStickyViewport] = useState(false);
  const [cookieBlocking, setCookieBlocking] = useState(false);

  useEffect(() => {
    if (state.status === "success") {
      window.dispatchEvent(new Event("store:cart-add"));
    }
  }, [state]);

  useEffect(() => {
    const mobileLayoutQuery = window.matchMedia("(max-width: 1023px)");
    const shortLandscapeQuery = window.matchMedia(
      "(orientation: landscape) and (max-height: 480px)",
    );
    const syncViewport = () => {
      setIsStickyViewport(mobileLayoutQuery.matches && !shortLandscapeQuery.matches);
    };
    syncViewport();
    mobileLayoutQuery.addEventListener("change", syncViewport);
    shortLandscapeQuery.addEventListener("change", syncViewport);
    window.addEventListener("resize", syncViewport, { passive: true });
    return () => {
      mobileLayoutQuery.removeEventListener("change", syncViewport);
      shortLandscapeQuery.removeEventListener("change", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, []);

  useEffect(() => {
    const syncCookieState = () => {
      const root = document.documentElement;
      setCookieBlocking(
        root.dataset.cookieBannerOpen === "1" || root.dataset.cookieModalOpen === "1",
      );
    };
    syncCookieState();
    const observer = new MutationObserver(syncCookieState);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-cookie-banner-open", "data-cookie-modal-open"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const anchor = ctaAnchorRef.current;
    if (!anchor) return;
    let rafId = 0;

    const syncAnchor = () => {
      rafId = 0;
      const rect = anchor.getBoundingClientRect();
      const isIntersecting = rect.bottom > 0 && rect.top < window.innerHeight;
      setCtaOutOfView(!isIntersecting);
    };

    const scheduleSync = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(syncAnchor);
    };

    syncAnchor();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          setCtaOutOfView(!entry.isIntersecting);
        },
        { threshold: 0 },
      );
      observer.observe(anchor);
    }

    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
    };
  }, [ctaAnchorRef]);

  const visible = hydrated && isStickyViewport && ctaOutOfView && !cookieBlocking;

  useEffect(() => {
    const root = document.documentElement;
    if (visible) {
      root.dataset.pdpStickyBarOpen = "1";
    } else {
      delete root.dataset.pdpStickyBarOpen;
    }
    return () => {
      delete root.dataset.pdpStickyBarOpen;
    };
  }, [visible]);

  if (!visible) return null;

  const shortLabel = formatVariantShortLabel(variant);

  return (
    <div
      data-testid="pdp-sticky-cta-bar"
      role="region"
      aria-label="Compra rápida del producto"
      className="mnt-store-glass-bar fixed inset-x-0 bottom-0 z-30 border-t border-border/90 px-4 py-3 shadow-xl lg:hidden print:hidden short-landscape:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-bold text-foreground tabular-nums">
            {formatCopCents(variant.priceCents)}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {shortLabel} · {variant.available > 0 ? "Disponible" : "Agotada"}
          </p>
          {state.status === "success" ? (
            <p role="status" className="mt-0.5 text-xs font-semibold text-success">
              Añadido ·{" "}
              <Link
                href="/carrito"
                prefetch={false}
                className="text-primary underline underline-offset-4"
              >
                Ver carrito
              </Link>
            </p>
          ) : state.status === "error" && state.message ? (
            <p role="alert" className="mt-0.5 truncate text-xs font-medium text-destructive">
              {state.message}
            </p>
          ) : null}
        </div>

        {variant.available > 0 ? (
          <form action={action} aria-busy={pending} className="shrink-0">
            <input type="hidden" name="variantId" value={variant.id} />
            <input type="hidden" name="quantity" value="1" />
            <Button
              type="submit"
              size="lg"
              disabled={!hydrated || pending}
              data-testid="pdp-sticky-add-to-cart"
              className="min-h-11 rounded-full px-5"
            >
              {pending ? (
                "Añadiendo…"
              ) : (
                <>
                  Añadir<span className="hidden min-[360px]:inline"> al carrito</span>
                </>
              )}
            </Button>
          </form>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            data-testid="pdp-sticky-restock-jump"
            className="min-h-11 shrink-0 rounded-full px-4"
            onClick={() => {
              const target = document.querySelector<HTMLElement>(
                '[data-testid="back-in-stock-card"]',
              );
              const prefersReducedMotion = window.matchMedia(
                "(prefers-reduced-motion: reduce)",
              ).matches;
              target?.scrollIntoView({
                behavior: prefersReducedMotion ? "auto" : "smooth",
                block: "center",
              });
              target?.querySelector<HTMLInputElement>('input[type="email"]')?.focus();
            }}
          >
            Avísame
          </Button>
        )}
      </div>
    </div>
  );
}
