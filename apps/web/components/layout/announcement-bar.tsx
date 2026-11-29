"use client";

import { ArrowRight, Sparkles, X } from "lucide-react";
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

  const isExternalCta = announcement.ctaHref?.startsWith("https://") ?? false;

  return (
    <div
      role="region"
      aria-label="Anuncio de la tienda"
      className="border-b border-brand-surface-border bg-brand-surface text-brand-surface-foreground"
    >
      <div className="mx-auto flex min-h-10 w-full max-w-[1440px] items-center justify-between gap-3 px-4 py-1.5 text-xs sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center sm:justify-start sm:text-left">
          <span className="inline-flex items-center gap-1.5 font-medium text-brand-surface-foreground">
            <Sparkles className="size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
            <span>{announcement.message}</span>
          </span>
          {announcement.ctaLabel && announcement.ctaHref ? (
            isExternalCta ? (
              <a
                href={announcement.ctaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-brand-cyan underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-brand-cyan"
              >
                <span>{announcement.ctaLabel}</span>
                <ArrowRight className="size-3" aria-hidden="true" />
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </a>
            ) : (
              <Link
                href={announcement.ctaHref}
                prefetch={false}
                className="inline-flex items-center gap-1 font-semibold text-brand-cyan underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-brand-cyan"
              >
                <span>{announcement.ctaLabel}</span>
                <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
            )
          ) : null}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Cerrar anuncio"
          className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full text-brand-surface-muted outline-hidden transition-colors hover:bg-brand-surface-elevated hover:text-brand-surface-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan"
        >
          <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
