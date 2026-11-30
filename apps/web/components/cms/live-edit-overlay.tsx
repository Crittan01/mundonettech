"use client";

import { ExternalLink, LogOut, Pencil } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

interface LiveEditPageSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
}

const settingsTargetByKey: Readonly<Record<string, string>> = {
  "settings:announcement-bar": "/admin/configuracion#settings-announcement-message",
  "settings:promo-banner": "/admin/configuracion#settings-promo-title",
  "settings:footer": "/admin/configuracion#settings-footer-email",
  "settings:privacy-version": "/admin/configuracion#privacyPolicyVersion",
};

function resolveKeyTarget(key: string, pages: readonly LiveEditPageSummary[]): string {
  if (Object.hasOwn(settingsTargetByKey, key)) {
    return settingsTargetByKey[key]!;
  }
  if (key.startsWith("cms:page:")) {
    const rest = key.slice("cms:page:".length);
    const pageId = rest.split(":")[0];
    if (pageId) {
      const matched = pages.find((page) => page.id === pageId || page.slug === pageId);
      if (matched) return `/admin/contenido/${matched.id}`;
    }
  }
  return "/admin/contenido";
}

function labelForKey(key: string): string {
  if (key === "settings:announcement-bar") return "Editar barra de anuncios";
  if (key === "settings:promo-banner") return "Editar banner promocional";
  if (key === "settings:footer") return "Editar pie de página y canales";
  if (key === "settings:privacy-version") return "Actualizar versión Ley 1581";
  if (key.startsWith("cms:page:")) return "Editar bloque CMS";
  return "Editar contenido";
}

export function LiveEditOverlay({ pages }: { readonly pages: readonly LiveEditPageSummary[] }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const barRef = useRef<HTMLDivElement | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const previousPaddingTop = document.body.style.paddingTop;
    const syncBodyOffset = () => {
      const height = Math.ceil(bar.getBoundingClientRect().height);
      if (height > 0) {
        document.body.style.paddingTop = `${height}px`;
      }
    };
    syncBodyOffset();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(syncBodyOffset) : null;
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      document.body.style.paddingTop = previousPaddingTop;
    };
  }, []);
  const currentPageMatch = useMemo(() => {
    if (!pathname.startsWith("/pagina/")) return null;
    const slug = pathname.slice("/pagina/".length).split("/")[0] ?? "";
    return pages.find((page) => page.slug === slug) ?? null;
  }, [pages, pathname]);

  useEffect(() => {
    const tagged: HTMLElement[] = [];

    const markElement = (element: Element | null, key: string) => {
      if (!(element instanceof HTMLElement)) return;
      if (element.hasAttribute("data-cms-key")) return;
      element.setAttribute("data-cms-key", key);
      element.setAttribute("data-live-edit-annotated", "1");
      element.classList.add(
        "outline-dashed",
        "outline-2",
        "outline-primary/70",
        "outline-offset-2",
        "cursor-pointer",
      );
      tagged.push(element);
    };

    markElement(
      document.querySelector(
        '[aria-label="Anuncio de la tienda"], [data-testid="announcement-bar"]',
      ),
      "settings:announcement-bar",
    );
    markElement(
      document.querySelector('[data-testid="home-promo-banner"]'),
      "settings:promo-banner",
    );
    markElement(document.querySelector("footer"), "settings:footer");

    if (pathname.startsWith("/legal")) {
      markElement(
        document.querySelector("main article header, main header"),
        "settings:privacy-version",
      );
    }

    const cmsContainers = document.querySelectorAll("[data-cms-page]");
    for (const container of cmsContainers) {
      const pageId = container.getAttribute("data-cms-page");
      if (!pageId) continue;
      const blocks = container.querySelectorAll("[data-cms-block]");
      if (blocks.length === 0) {
        markElement(container, `cms:page:${pageId}`);
      } else {
        for (const block of blocks) {
          const blockId = block.getAttribute("data-cms-block");
          markElement(
            block,
            blockId ? `cms:page:${pageId}:block:${blockId}` : `cms:page:${pageId}`,
          );
        }
      }
    }

    const handleMouseOver = (event: MouseEvent) => {
      const target =
        event.target instanceof Element ? event.target.closest("[data-cms-key]") : null;
      const key = target?.getAttribute("data-cms-key") ?? null;
      setActiveKey(key);
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-testid="live-edit-bar"]')) return;
      const annotated = target.closest("[data-cms-key]");
      if (!annotated) return;
      const key = annotated.getAttribute("data-cms-key");
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      router.push(resolveKeyTarget(key, pages));
    };

    document.addEventListener("mouseover", handleMouseOver);
    document.addEventListener("click", handleClick, { capture: true });

    return () => {
      document.removeEventListener("mouseover", handleMouseOver);
      document.removeEventListener("click", handleClick, { capture: true });
      for (const element of tagged) {
        if (element.getAttribute("data-live-edit-annotated") === "1") {
          element.removeAttribute("data-cms-key");
          element.removeAttribute("data-live-edit-annotated");
        }
        element.classList.remove(
          "outline-dashed",
          "outline-2",
          "outline-primary/70",
          "outline-offset-2",
          "cursor-pointer",
        );
      }
    };
  }, [pages, pathname, router]);

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Modo edición en vivo"
      data-testid="live-edit-bar"
      className="fixed inset-x-0 top-0 z-[70] border-b border-brand-surface-border bg-brand-surface text-brand-surface-foreground shadow-md print:hidden"
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-cyan px-2.5 py-0.5 font-semibold text-brand-surface">
            <Pencil className="size-3.5" aria-hidden="true" />
            <span>Modo edición</span>
          </span>
          <span className="text-brand-surface-muted">
            {activeKey
              ? `${labelForKey(activeKey)} (haz clic para abrir el editor)`
              : "Haz clic en una zona resaltada para abrir su editor en Admin."}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={currentPageMatch ? `/admin/contenido/${currentPageMatch.id}` : "/admin/contenido"}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-brand-surface-border bg-brand-surface-elevated px-2.5 py-1 font-medium text-brand-surface-foreground transition-colors hover:border-brand-cyan hover:text-brand-cyan"
          >
            <span>Abrir CMS</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
          <form method="post" action="/api/admin/live-edit/disable">
            <input type="hidden" name="returnTo" value={pathname} />
            <button
              type="submit"
              data-testid="live-edit-exit-button"
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md bg-brand-cyan px-3 py-1 font-semibold text-brand-surface transition-opacity hover:opacity-90"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
