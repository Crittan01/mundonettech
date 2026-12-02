"use client";

import {
  adminHelpAreaLabels,
  adminHelpGuides,
  resolveAdminContextualHelp,
} from "@mundonettech/core";
import { BookOpen, CheckCircle2, HelpCircle, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import type { AdminNavItem } from "@/components/admin/admin-nav-groups";
import { lockDocumentScroll } from "@/components/admin/ui/scroll-lock";
import { useHydrated } from "@/lib/use-hydrated";

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

export function AdminHelpDrawer({
  open,
  onClose,
  items,
  unreadReleaseNotesCount,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly items: readonly AdminNavItem[];
  readonly unreadReleaseNotesCount: number;
}) {
  const pathname = usePathname() ?? "/admin";
  const hydrated = useHydrated();
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = lockDocumentScroll();
    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      releaseScrollLock();
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    };
  }, [open]);

  const contextHelp = useMemo(() => resolveAdminContextualHelp(pathname), [pathname]);
  const relatedGuide = useMemo(
    () => adminHelpGuides.find((guide) => guide.id === contextHelp.relatedGuideId) ?? null,
    [contextHelp.relatedGuideId],
  );
  const allowedHrefs = useMemo(() => new Set(items.map((item) => item.href)), [items]);
  const quickModules = useMemo(
    () =>
      items
        .filter(
          (item) =>
            item.href !== pathname &&
            (item.href === "/admin/ayuda" ||
              item.href === "/admin/hoy" ||
              item.href === "/admin/notificaciones"),
        )
        .slice(0, 3),
    [items, pathname],
  );

  if (!open || !hydrated || typeof document === "undefined") return null;

  function handlePanelKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = panelRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
    if (!focusables || focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (event.shiftKey) {
      if (document.activeElement === first || !panelRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      !panelRef.current?.contains(document.activeElement)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-brand-surface/70 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="admin-contextual-help-drawer"
        onKeyDown={handlePanelKeyDown}
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0 space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-primary uppercase">
              <HelpCircle className="size-3.5" aria-hidden="true" />
              <span>{adminHelpAreaLabels[contextHelp.area]}</span>
            </p>
            <h2 id={titleId} className="text-lg font-bold tracking-tight">
              {contextHelp.title}
            </h2>
            <p id={descriptionId} className="text-xs leading-5 text-muted-foreground">
              {contextHelp.purpose}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Cerrar ayuda contextual"
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary/70 text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          <div className="rounded-xl border border-border bg-secondary/45 p-4">
            <p className="text-xs font-semibold text-foreground">Ruta activa</p>
            <p className="mt-1 font-mono text-xs break-all text-muted-foreground">{pathname}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground">
                {contextHelp.requiresStepUpMfa
                  ? "Requiere MFA reciente (≤ 10 min) para mutar"
                  : "Consulta operativa sin step-up MFA"}
              </span>
            </div>
          </div>

          <section aria-labelledby="contextual-checklist-heading" className="space-y-2.5">
            <h3
              id="contextual-checklist-heading"
              className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
            >
              <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
              <span>Lista de verificación operativa</span>
            </h3>
            <ul className="space-y-2">
              {contextHelp.checklist.map((step) => (
                <li
                  key={step}
                  className="rounded-xl border border-border/80 bg-background px-3.5 py-2.5 text-xs leading-5 text-foreground"
                >
                  {step}
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="contextual-security-heading"
            className="rounded-xl border border-warning/40 bg-warning/10 p-4"
          >
            <h3
              id="contextual-security-heading"
              className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
            >
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              <span>Seguridad y trazabilidad</span>
            </h3>
            <p className="mt-1.5 text-xs leading-5 text-foreground/90">{contextHelp.securityTip}</p>
          </section>

          {relatedGuide ? (
            <section
              aria-labelledby="contextual-guide-heading"
              className="space-y-2 rounded-xl border border-border bg-secondary/35 p-4"
            >
              <h3
                id="contextual-guide-heading"
                className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
              >
                <BookOpen className="size-3.5 text-primary" aria-hidden="true" />
                <span>Playbook recomendado</span>
              </h3>
              <p className="text-sm font-semibold text-foreground">{relatedGuide.title}</p>
              <p className="text-xs leading-5 text-muted-foreground">{relatedGuide.summary}</p>
              {allowedHrefs.has(relatedGuide.routeHref) ? (
                <Link
                  href={relatedGuide.routeHref}
                  onClick={() => onCloseRef.current()}
                  className="inline-flex text-xs font-semibold text-primary underline underline-offset-4"
                >
                  Ir a {relatedGuide.routeHref}
                </Link>
              ) : null}
            </section>
          ) : null}

          {quickModules.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Accesos rápidos RBAC
              </p>
              <div className="flex flex-wrap gap-2">
                {quickModules.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => onCloseRef.current()}
                    className="inline-flex min-h-9 items-center rounded-full border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-secondary/45 px-5 py-3.5 text-xs">
          <span className="text-muted-foreground">
            Atajo:{" "}
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono">?</kbd> ·{" "}
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono">Esc</kbd>
          </span>
          <Link
            href="/admin/ayuda"
            onClick={() => onCloseRef.current()}
            className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-3.5 font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <span>Centro de ayuda y novedades</span>
            {unreadReleaseNotesCount > 0 ? (
              <span className="rounded-full bg-primary-foreground/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                {unreadReleaseNotesCount > 99 ? "99+" : unreadReleaseNotesCount}
              </span>
            ) : null}
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  );
}
