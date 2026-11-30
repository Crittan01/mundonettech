"use client";

import { Cookie, SlidersHorizontal } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import {
  COOKIE_CONSENT_OPEN_EVENT,
  hasMarketingConsent,
  readAnyCookieConsent,
  readStoredCookieConsent,
  subscribeCookieConsent,
  writeCookieConsent,
  type CookieConsentPreferences,
  type CookieConsentRecord,
} from "@/lib/cookie-consent";

const CookiePreferencesModal = dynamic(
  () => import("@/components/layout/cookie-preferences-modal").then(({ default: Modal }) => Modal),
  { ssr: false },
);

function persistCookieAudit(
  record: CookieConsentRecord,
  source: "cookie-banner" | "cookie-modal",
): void {
  void fetch("/api/consent/cookies", {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policyVersion: record.policyVersion,
      anonymousId: record.anonymousId,
      functional: record.functional,
      analytics: record.analytics,
      marketing: record.marketing,
      source,
    }),
  })
    .then((response) => response.arrayBuffer())
    .catch(() => undefined);
}

export function CookieConsentManager({
  privacyPolicyVersion,
}: {
  readonly privacyPolicyVersion: string;
}) {
  const pathname = usePathname() ?? "/";
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const [isClient, setIsClient] = useState(false);
  const [, setVersionTick] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialPrefs, setModalInitialPrefs] = useState<CookieConsentPreferences>({
    functional: false,
    analytics: false,
    marketing: false,
  });

  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const activate = () => startTransition(() => setIsClient(true));
    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(activate, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(activate, 500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return subscribeCookieConsent(() => setVersionTick((value) => value + 1));
  }, []);

  const currentConsent = isClient ? readStoredCookieConsent(privacyPolicyVersion) : null;
  const priorConsent = isClient ? readAnyCookieConsent() : null;
  const requiresReconsent =
    priorConsent !== null && priorConsent.policyVersion !== privacyPolicyVersion;
  const showBanner = isClient && !isAdminRoute && currentConsent === null && !modalOpen;

  useEffect(() => {
    if (!isClient) return;
    const w = window as Window & { __mntConsent?: CookieConsentRecord | null };
    w.__mntConsent = currentConsent;
    document.documentElement.dataset.privacyPolicyVersion = privacyPolicyVersion;
    document.documentElement.dataset.marketingConsent = hasMarketingConsent(privacyPolicyVersion)
      ? "1"
      : "0";
  }, [isClient, currentConsent, privacyPolicyVersion]);

  useEffect(() => {
    if (!isClient) return;
    if (showBanner) {
      document.documentElement.dataset.cookieBannerOpen = "1";
    } else {
      delete document.documentElement.dataset.cookieBannerOpen;
    }
    return () => {
      delete document.documentElement.dataset.cookieBannerOpen;
    };
  }, [isClient, showBanner]);

  useEffect(() => {
    if (!isClient) return;
    if (modalOpen) {
      document.documentElement.dataset.cookieModalOpen = "1";
    } else {
      delete document.documentElement.dataset.cookieModalOpen;
    }
    return () => {
      delete document.documentElement.dataset.cookieModalOpen;
    };
  }, [isClient, modalOpen]);

  const openModal = useCallback(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const base = readStoredCookieConsent(privacyPolicyVersion);
    setModalInitialPrefs({
      functional: base?.functional ?? false,
      analytics: base?.analytics ?? false,
      marketing: base?.marketing ?? false,
    });
    setIsClient(true);
    setModalOpen(true);
  }, [privacyPolicyVersion]);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus());
    }
  }, []);

  useEffect(() => {
    if (!isClient || isAdminRoute) return;
    window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, openModal);
    return () => window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, openModal);
  }, [isClient, isAdminRoute, openModal]);

  const savePreferences = useCallback(
    (preferences: CookieConsentPreferences, source: "cookie-banner" | "cookie-modal") => {
      const record = writeCookieConsent(preferences, privacyPolicyVersion);
      persistCookieAudit(record, source);
      setModalOpen(false);
      setVersionTick((value) => value + 1);
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    },
    [privacyPolicyVersion],
  );

  if (!isClient || isAdminRoute) return null;

  return (
    <>
      {showBanner
        ? createPortal(
            <div
              role="region"
              aria-label="Preferencias de cookies"
              data-testid="cookie-consent-banner"
              className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card text-card-foreground shadow-xl print:hidden"
            >
              <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-2.5 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 hidden size-8 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground sm:inline-flex">
                    <Cookie className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-0.5 text-xs leading-4">
                    <p className="font-semibold text-foreground">
                      {requiresReconsent
                        ? `Actualizamos nuestra política de privacidad (v${privacyPolicyVersion})`
                        : "Tu privacidad y cookies (Ley 1581)"}
                    </p>
                    <p className="text-muted-foreground">
                      Solo cookies necesarias activas por defecto; analíticas y marketing requieren
                      tu permiso.
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                      <Link
                        href="/legal/cookies"
                        prefetch={false}
                        className="font-medium text-primary underline underline-offset-4"
                      >
                        Política de cookies
                      </Link>
                      <span aria-hidden="true">·</span>
                      <Link
                        href="/legal/privacidad"
                        prefetch={false}
                        className="font-medium text-primary underline underline-offset-4"
                      >
                        Aviso de privacidad
                      </Link>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10 rounded-full"
                    onClick={() =>
                      savePreferences(
                        { functional: false, analytics: false, marketing: false },
                        "cookie-banner",
                      )
                    }
                  >
                    Solo necesarias
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-10 gap-1.5 rounded-full"
                    onClick={openModal}
                  >
                    <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                    <span>Personalizar</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-10 rounded-full"
                    onClick={() =>
                      savePreferences(
                        { functional: true, analytics: true, marketing: true },
                        "cookie-banner",
                      )
                    }
                  >
                    Aceptar todas
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {modalOpen ? (
        <CookiePreferencesModal
          privacyPolicyVersion={privacyPolicyVersion}
          initialPreferences={modalInitialPrefs}
          onSave={(prefs) => savePreferences(prefs, "cookie-modal")}
          onClose={closeModal}
        />
      ) : null}
    </>
  );
}
