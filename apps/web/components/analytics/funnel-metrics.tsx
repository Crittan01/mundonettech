"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { hasAnalyticsConsent, subscribeCookieConsent } from "@/lib/cookie-consent";

type PublicFunnelEvent = "page_view" | "product_view" | "cart_addition" | "checkout_start";

export function FunnelMetrics({ privacyPolicyVersion }: { readonly privacyPolicyVersion: string }) {
  const pathname = usePathname();
  const previousPath = useRef<string | null>(null);

  const analyticsAllowed = useSyncExternalStore(
    subscribeCookieConsent,
    () => hasAnalyticsConsent(privacyPolicyVersion),
    () => false,
  );

  useEffect(() => {
    if (!analyticsAllowed) previousPath.current = null;
  }, [analyticsAllowed]);

  const recordEvent = useCallback(
    (event: PublicFunnelEvent) => {
      if (
        !hasAnalyticsConsent(privacyPolicyVersion) ||
        typeof window.crypto?.randomUUID !== "function"
      ) {
        return;
      }
      const body = JSON.stringify({ eventId: window.crypto.randomUUID(), event });
      void fetch("/api/metrics/funnel", {
        method: "POST",
        credentials: "omit",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body,
      })
        .then((response) => response.arrayBuffer())
        .catch(() => undefined);
    },
    [privacyPolicyVersion],
  );

  useEffect(() => {
    if (!analyticsAllowed || previousPath.current === pathname) return;
    previousPath.current = pathname;
    recordEvent("page_view");
    if (pathname.startsWith("/producto/")) recordEvent("product_view");
    if (pathname === "/checkout") recordEvent("checkout_start");
  }, [analyticsAllowed, pathname, recordEvent]);

  useEffect(() => {
    if (!analyticsAllowed) return;
    function added() {
      recordEvent("cart_addition");
    }
    window.addEventListener("store:cart-add", added);
    return () => window.removeEventListener("store:cart-add", added);
  }, [analyticsAllowed, recordEvent]);

  return null;
}
