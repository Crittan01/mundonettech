"use client";

import { ExternalLink, LogOut, Pencil } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

export interface LiveEditPageSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const interactiveSelector =
  'a, button, input, textarea, select, summary, label, [role="button"], [role="link"]';

const settingsTargetByKey: Readonly<Record<string, string>> = {
  "settings:announcement-bar": "/admin/configuracion#settings-announcement-message",
  "settings:promo-banner": "/admin/configuracion#settings-promo-title",
  "settings:footer": "/admin/configuracion#settings-footer-email",
  "settings:privacy-version": "/admin/configuracion#privacyPolicyVersion",
};

export function resolveLiveEditTarget(
  key: string,
  pages: readonly LiveEditPageSummary[],
  canWriteSettings: boolean,
): string | null {
  if (Object.hasOwn(settingsTargetByKey, key)) {
    return canWriteSettings ? settingsTargetByKey[key]! : null;
  }
  if (key.startsWith("cms:page:")) {
    const rest = key.slice("cms:page:".length);
    const parts = rest.split(":");
    const pageIdentifier = parts[0];
    const blockId =
      parts[1] === "block" && parts[2] && uuidPattern.test(parts[2]) ? parts[2] : null;
    const blockHash = blockId ? `#block-${blockId}` : "";
    if (pageIdentifier) {
      const matched = pages.find(
        (page) => page.id === pageIdentifier || page.slug === pageIdentifier,
      );
      if (matched) return `/admin/contenido/${matched.id}${blockHash}`;
      if (uuidPattern.test(pageIdentifier)) {
        return `/admin/contenido/${pageIdentifier}${blockHash}`;
      }
    }
    return "/admin/contenido";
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

export function LiveEditOverlay({
  pages,
  canWriteSettings,
}: {
  readonly pages: readonly LiveEditPageSummary[];
  readonly canWriteSettings: boolean;
}) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const barRef = useRef<HTMLDivElement | null>(null);
  const exitButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnToInputRef = useRef<HTMLInputElement | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const previousPaddingTop = document.body.style.paddingTop;
    const syncBodyOffset = () => {
      const height = Math.ceil(bar.getBoundingClientRect().height);
      if (height > 0) {
        document.body.style.paddingTop = `${height}px`;
        document.documentElement.style.setProperty("--mnt-live-edit-offset", `${height}px`);
      }
    };
    syncBodyOffset();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(syncBodyOffset) : null;
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      document.body.style.paddingTop = previousPaddingTop;
      document.documentElement.style.removeProperty("--mnt-live-edit-offset");
    };
  }, []);

  const currentPageMatch = useMemo(() => {
    if (!pathname.startsWith("/pagina/")) return null;
    const slug = pathname.slice("/pagina/".length).split("/")[0] ?? "";
    return pages.find((page) => page.slug === slug) ?? null;
  }, [pages, pathname]);

  useEffect(() => {
    const tagged = new Set<HTMLElement>();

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
      tagged.add(element);
    };

    const scanEditableRegions = () => {
      if (canWriteSettings) {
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
    };

    scanEditableRegions();

    const mutationObserver =
      typeof MutationObserver === "function"
        ? new MutationObserver(() => {
            scanEditableRegions();
          })
        : null;
    mutationObserver?.observe(document.body, { childList: true, subtree: true });

    const syncActiveKeyFromEvent = (target: EventTarget | null) => {
      const annotated = target instanceof Element ? target.closest("[data-cms-key]") : null;
      setActiveKey(annotated?.getAttribute("data-cms-key") ?? null);
    };

    const handleMouseOver = (event: MouseEvent) => {
      syncActiveKeyFromEvent(event.target);
    };

    const handleFocusIn = (event: FocusEvent) => {
      syncActiveKeyFromEvent(event.target);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[aria-modal="true"], dialog[open]')) {
        exitButtonRef.current?.focus();
      }
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-testid="live-edit-bar"]')) return;
      const annotated = target.closest("[data-cms-key]");
      if (!annotated) return;
      const key = annotated.getAttribute("data-cms-key");
      if (!key) return;
      if (key.startsWith("settings:")) {
        const interactive = target.closest(interactiveSelector);
        if (interactive && interactive !== annotated && annotated.contains(interactive)) {
          return;
        }
      }
      const destination = resolveLiveEditTarget(key, pages, canWriteSettings);
      if (!destination) return;
      event.preventDefault();
      event.stopPropagation();
      router.push(destination);
    };

    document.addEventListener("mouseover", handleMouseOver);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("click", handleClick, { capture: true });

    return () => {
      mutationObserver?.disconnect();
      document.removeEventListener("mouseover", handleMouseOver);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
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
  }, [canWriteSettings, pages, pathname, router]);

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Modo edición en vivo"
      data-testid="live-edit-bar"
      className="fixed inset-x-0 top-0 z-[45] border-b border-brand-surface-border bg-brand-surface text-brand-surface-foreground shadow-md print:hidden"
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-cyan px-2.5 py-0.5 font-semibold text-brand-cyan-foreground">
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
            className="inline-flex min-h-10 items-center gap-1 rounded-md border border-brand-surface-border bg-brand-surface-elevated px-3 py-1.5 font-medium text-brand-surface-foreground outline-hidden transition-colors hover:border-brand-cyan hover:text-brand-cyan focus-visible:ring-2 focus-visible:ring-brand-cyan"
          >
            <span>Abrir CMS</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
          <form
            method="post"
            action="/api/admin/live-edit/disable"
            onSubmit={() => {
              if (returnToInputRef.current && typeof window !== "undefined") {
                returnToInputRef.current.value = `${pathname}${window.location.search}`;
              }
            }}
          >
            <input ref={returnToInputRef} type="hidden" name="returnTo" value={pathname} readOnly />
            <button
              ref={exitButtonRef}
              type="submit"
              data-testid="live-edit-exit-button"
              className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-md bg-brand-cyan px-3.5 py-1.5 font-semibold text-brand-cyan-foreground outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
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
