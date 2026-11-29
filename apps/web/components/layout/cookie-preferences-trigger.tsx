"use client";

import { SlidersHorizontal } from "lucide-react";

import { openCookiePreferencesModal } from "@/lib/cookie-consent";
import { cn } from "@/lib/utils";

export function CookiePreferencesTrigger({
  variant = "footer",
  className,
}: {
  readonly variant?: "footer" | "inline" | "subtle";
  readonly className?: string;
}) {
  if (variant === "inline") {
    return (
      <button
        type="button"
        onClick={openCookiePreferencesModal}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 rounded-full border border-input bg-card px-4 py-2 text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
        <span>Configurar cookies</span>
      </button>
    );
  }

  if (variant === "subtle") {
    return (
      <button
        type="button"
        onClick={openCookiePreferencesModal}
        className={cn(
          "inline-flex min-h-8 items-center text-left text-xs text-muted-foreground underline-offset-4 outline-hidden transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        Configurar cookies
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openCookiePreferencesModal}
      className={cn("mnt-footer-link text-left", className)}
    >
      Configurar cookies
    </button>
  );
}
