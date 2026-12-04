"use client";

import { MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { buildClientWhatsAppUrl, formatClientProductWhatsAppMessage } from "@/lib/whatsapp";

export default function WhatsAppFloatingWidget({
  pathname,
  whatsappE164,
  defaultMessage,
  productMessageTemplate,
}: {
  readonly pathname: string;
  readonly whatsappE164: string;
  readonly defaultMessage: string;
  readonly productMessageTemplate: string;
}) {
  const [ready, setReady] = useState(false);
  const [bottomOffsetPx, setBottomOffsetPx] = useState(20);
  const [cookieModalOpen, setCookieModalOpen] = useState(false);
  const [repositioned, setRepositioned] = useState(false);
  const [productName, setProductName] = useState<string | null>(null);

  useEffect(() => {
    let observedTarget: HTMLElement | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId = 0;

    function measureAndSync() {
      rafId = 0;
      const root = document.documentElement;
      const modalOpen = root.dataset.cookieModalOpen === "1";
      const bannerOpen = root.dataset.cookieBannerOpen === "1";
      const stickyBarOpen = root.dataset.pdpStickyBarOpen === "1";
      setCookieModalOpen(modalOpen);

      const overlaySelector = bannerOpen
        ? '[data-testid="cookie-consent-banner"]'
        : stickyBarOpen
          ? '[data-testid="pdp-sticky-cta-bar"]'
          : null;

      if (overlaySelector) {
        setRepositioned(true);
        const overlayEl = document.querySelector<HTMLElement>(overlaySelector);
        if (overlayEl) {
          const rect = overlayEl.getBoundingClientRect();
          const distanceFromBottom = Math.ceil(window.innerHeight - rect.top);
          const fallbackOffset = bannerOpen ? 220 : 96;
          setBottomOffsetPx(distanceFromBottom > 0 ? distanceFromBottom + 16 : fallbackOffset);
          if (typeof ResizeObserver !== "undefined" && observedTarget !== overlayEl) {
            resizeObserver?.disconnect();
            observedTarget = overlayEl;
            resizeObserver = new ResizeObserver(scheduleSync);
            resizeObserver.observe(overlayEl);
          }
        } else {
          setBottomOffsetPx(bannerOpen ? 220 : 96);
          rafId = window.requestAnimationFrame(measureAndSync);
        }
      } else {
        setRepositioned(false);
        resizeObserver?.disconnect();
        resizeObserver = null;
        observedTarget = null;
        setBottomOffsetPx(20);
      }

      if (pathname.startsWith("/producto/")) {
        const marker = document.querySelector<HTMLElement>("[data-whatsapp-product-name]");
        setProductName(marker?.dataset.whatsappProductName ?? null);
      } else {
        setProductName(null);
      }

      setReady(true);
    }

    function scheduleSync() {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(measureAndSync);
    }

    scheduleSync();

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "data-cookie-banner-open",
        "data-cookie-modal-open",
        "data-pdp-sticky-bar-open",
      ],
    });

    let mainObserver: MutationObserver | null = null;
    if (pathname.startsWith("/producto/")) {
      const mainRegion = document.getElementById("contenido-principal");
      if (mainRegion) {
        mainObserver = new MutationObserver(scheduleSync);
        mainObserver.observe(mainRegion, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-whatsapp-product-name"],
        });
      }
    }

    window.addEventListener("resize", scheduleSync, { passive: true });
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      mainObserver?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleSync);
    };
  }, [pathname]);

  if (!ready || cookieModalOpen) return null;

  const message =
    pathname.startsWith("/producto/") && productName
      ? formatClientProductWhatsAppMessage(productMessageTemplate, productName)
      : defaultMessage;
  const href = buildClientWhatsAppUrl(whatsappE164, message);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="whatsapp-floating-button"
      data-repositioned={repositioned ? "1" : "0"}
      style={{ bottom: `${bottomOffsetPx}px` }}
      aria-label="Escribir por WhatsApp a un asesor (se abre en una nueva pestaña)"
      className="fixed right-4 z-30 inline-flex min-h-12 items-center gap-2 rounded-full border border-brand-cyan/40 bg-brand-surface px-4 text-sm font-semibold text-brand-surface-foreground shadow-lg outline-hidden transition-[bottom,transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:hover:translate-y-0 sm:right-6 print:hidden"
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-brand-cyan text-brand-cyan-foreground">
        <MessageCircle className="size-4" strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="hidden sm:inline">WhatsApp</span>
    </a>
  );
}
