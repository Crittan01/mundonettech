"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useState, useSyncExternalStore } from "react";

import type { ResolvedAnnouncementBar } from "@mundonettech/cms";

const DISMISSED_STORAGE_KEY = "mnt_announcement_dismissed_key";
const DISMISSED_EVENT = "mnt:announcement-dismissed";

function announcementFingerprint(announcement: ResolvedAnnouncementBar): string {
  return `${announcement.id}::${announcement.message}::${announcement.ctaLabel ?? ""}::${announcement.ctaHref ?? ""}`;
}

function subscribeDismissed(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(DISMISSED_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(DISMISSED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function readDismissedKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(DISMISSED_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function AnnouncementBar({
  announcement,
}: {
  readonly announcement: ResolvedAnnouncementBar;
}) {
  const fingerprint = announcementFingerprint(announcement);
  const [localDismissedKey, setLocalDismissedKey] = useState<string | null>(null);
  const storedDismissedKey = useSyncExternalStore(subscribeDismissed, readDismissedKey, () => null);

  const dismiss = useCallback(() => {
    setLocalDismissedKey(fingerprint);
    try {
      window.localStorage.setItem(DISMISSED_STORAGE_KEY, fingerprint);
      window.dispatchEvent(new Event(DISMISSED_EVENT));
    } catch {
      // localStorage may be restricted in private browsing contexts.
    }
  }, [fingerprint]);

  if (
    !announcement.enabled ||
    !announcement.message.trim() ||
    localDismissedKey === fingerprint ||
    storedDismissedKey === fingerprint
  ) {
    return null;
  }

  const isExternalCta = /^https:\/\//i.test(announcement.ctaHref ?? "");

  return (
    <div
      role="region"
      aria-label="Anuncio de la tienda"
      className="border-b border-studio-frame-border bg-studio-frame text-brand-surface-foreground"
    >
      <div className="mx-auto flex min-h-9 w-full max-w-[1440px] items-center justify-between gap-2 px-3 py-0.5 text-xs sm:gap-3 sm:px-6 sm:py-1 lg:px-8">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-start gap-x-2.5 gap-y-0.5 text-left">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium tracking-tight text-brand-surface-foreground sm:gap-2">
            <span
              aria-hidden="true"
              className="inline-flex size-1.5 shrink-0 rounded-full bg-brand-cyan shadow-[0_0_8px_var(--brand-cyan)]"
            />
            <span className="line-clamp-1 sm:line-clamp-none">{announcement.message}</span>
          </span>
          {announcement.ctaLabel && announcement.ctaHref ? (
            isExternalCta ? (
              <a
                href={announcement.ctaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-studio-frame-elevated px-2.5 py-0.5 font-semibold text-brand-cyan outline-hidden transition-colors hover:bg-brand-cyan hover:text-brand-cyan-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan sm:min-h-6"
              >
                <span>{announcement.ctaLabel}</span>
                <ArrowRight
                  className="size-3 transition-transform duration-150 hover-fine:group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </a>
            ) : (
              <Link
                href={announcement.ctaHref}
                prefetch={false}
                className="group inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-studio-frame-elevated px-2.5 py-0.5 font-semibold text-brand-cyan outline-hidden transition-colors hover:bg-brand-cyan hover:text-brand-cyan-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan sm:min-h-6"
              >
                <span>{announcement.ctaLabel}</span>
                <ArrowRight
                  className="size-3 transition-transform duration-150 hover-fine:group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            )
          ) : null}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Cerrar anuncio"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-brand-surface-muted outline-hidden transition-colors hover:bg-studio-frame-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan sm:min-h-9 sm:min-w-9"
        >
          <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
