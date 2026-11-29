"use client";

import { Menu } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";

import type { StorefrontNavCategory } from "@/lib/storefront";

const StoreMobileDrawer = dynamic(
  () => import("@/components/layout/store-mobile-drawer").then(({ default: Drawer }) => Drawer),
  { ssr: false },
);

interface StoreMobileMenuProps {
  readonly showWholesale: boolean;
  readonly categories: readonly StorefrontNavCategory[];
}

export function StoreMobileMenu({ showWholesale, categories }: StoreMobileMenuProps) {
  const [open, setOpen] = useState(false);
  const [activePath, setActivePath] = useState("/");
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeDrawer = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openDrawer = useCallback(() => {
    setActivePath(window.location.pathname || "/");
    setOpen(true);
  }, []);

  return (
    <div className="lg:hidden">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "store-mobile-drawer" : undefined}
        aria-label={open ? "Cerrar menú de tienda" : "Abrir menú de tienda"}
        onClick={() => (open ? closeDrawer(true) : openDrawer())}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-input bg-secondary/70 px-2.5 text-foreground outline-hidden transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Menu className="size-5" strokeWidth={2} aria-hidden="true" />
      </button>

      {open ? (
        <StoreMobileDrawer
          showWholesale={showWholesale}
          categories={categories}
          activePath={activePath}
          onClose={closeDrawer}
        />
      ) : null}
    </div>
  );
}
