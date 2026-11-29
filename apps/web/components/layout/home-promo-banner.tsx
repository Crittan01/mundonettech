"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { readStoredCookieConsent, subscribeCookieConsent } from "@/lib/cookie-consent";
import type { ResolvedHomePromoBanner } from "@/lib/storefront";

const HomePromoBannerCard = dynamic(
  () => import("@/components/layout/home-promo-banner-card").then(({ default: Card }) => Card),
  { ssr: false },
);

const SESSION_KEY_PREFIX = "mnt_promo_seen:";

function hasSeenInSession(campaignId: string): boolean {
  try {
    return window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${campaignId}`) === "1";
  } catch {
    return false;
  }
}

function markSeenInSession(campaignId: string): void {
  try {
    window.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${campaignId}`, "1");
  } catch {
    // Ignore restricted storage contexts
  }
}

export function HomePromoBanner({
  promo,
  privacyPolicyVersion,
}: {
  readonly promo: ResolvedHomePromoBanner;
  readonly privacyPolicyVersion: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function evaluateEligibility() {
      const root = document.documentElement;
      if (root.dataset.cookieBannerOpen === "1" || root.dataset.cookieModalOpen === "1") {
        setOpen(false);
        return;
      }
      const consent = readStoredCookieConsent(privacyPolicyVersion);
      if (consent === null) {
        setOpen(false);
        return;
      }
      if (hasSeenInSession(promo.campaignId)) {
        return;
      }
      markSeenInSession(promo.campaignId);
      setOpen(true);
    }

    let timerId: number | null = null;
    evaluateEligibility();

    const unsubscribe = subscribeCookieConsent(() => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        evaluateEligibility();
      }, 50);
    });

    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      if (root.dataset.cookieBannerOpen === "1" || root.dataset.cookieModalOpen === "1") {
        setOpen(false);
      } else {
        evaluateEligibility();
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-cookie-banner-open", "data-cookie-modal-open"],
    });

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      unsubscribe();
      observer.disconnect();
    };
  }, [privacyPolicyVersion, promo.campaignId]);

  if (!open) return null;

  return <HomePromoBannerCard promo={promo} onClose={() => setOpen(false)} />;
}
