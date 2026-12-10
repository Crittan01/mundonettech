"use client";

import {
  adminHelpAreaLabels,
  canRoleWriteModule,
  getModuleGuideByPathname,
  getPlaybookById,
  resolveAdminContextualHelp,
  type AdminRoleValue,
} from "@mundonettech/core";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import type { AdminNavItem } from "@/components/admin/admin-nav-groups";
import { lockDocumentScroll } from "@/components/admin/ui/scroll-lock";
import { roleLabels } from "@/lib/admin-presenters";
import { useHydrated } from "@/lib/use-hydrated";

const focusableSelector =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

function getVisibleFocusables(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) =>
      !element.closest("[inert], [hidden]") &&
      element.getClientRects().length > 0 &&
      window.getComputedStyle(element).visibility !== "hidden",
  );
}

export function AdminHelpDrawer({
  open,
  onClose,
  role,
  items,
  unreadReleaseNotesCount,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly role: AdminRoleValue;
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

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const openModals = document.querySelectorAll('[aria-modal="true"]');
      if (openModals.length > 0 && openModals[openModals.length - 1] !== panelRef.current) {
        return;
      }
      event.preventDefault();
      onCloseRef.current();
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.cancelAnimationFrame(frame);
      releaseScrollLock();
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    };
  }, [open]);

  const moduleGuide = useMemo(() => getModuleGuideByPathname(pathname, role), [pathname, role]);
  const fallbackHelp = useMemo(() => resolveAdminContextualHelp(pathname), [pathname]);
  const canWrite = useMemo(
    () => (moduleGuide ? canRoleWriteModule(moduleGuide, role) : false),
    [moduleGuide, role],
  );
  const relatedPlaybook = useMemo(() => {
    if (!moduleGuide) return null;
    for (const playbookId of moduleGuide.relatedPlaybookIds) {
      const found = getPlaybookById(playbookId, role);
      if (found) return found;
    }
    return null;
  }, [moduleGuide, role]);

  const title = moduleGuide?.title ?? fallbackHelp.title;
  const purpose = moduleGuide?.purpose ?? fallbackHelp.purpose;
  const areaLabel = adminHelpAreaLabels[moduleGuide?.area ?? fallbackHelp.area];
  const requiresStepUpMfa = moduleGuide
    ? moduleGuide.requiresStepUpMfa && (moduleGuide.writePermission === null || canWrite)
    : fallbackHelp.requiresStepUpMfa;
  const checklist = moduleGuide?.checklist ?? fallbackHelp.checklist;
  const securityTip = moduleGuide?.cautions[0] ?? fallbackHelp.securityTip;
  const dontTouch = moduleGuide?.dontTouch ?? [];

  const quickModules = useMemo(
    () =>
      items
        .filter(
          (item) =>
            item.href !== pathname &&
            (item.href === "/admin/hoy" ||
              item.href === "/admin/notificaciones" ||
              item.href === "/admin/ayuda"),
        )
        .slice(0, 3),
    [items, pathname],
  );

  if (!open || !hydrated || typeof document === "undefined") return null;

  function handlePanelKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = getVisibleFocusables(panelRef.current);
    if (focusables.length === 0) return;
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
    <div className="mnt-admin-studio fixed inset-0 z-50 flex justify-end overflow-hidden">
      <div
        aria-hidden="true"
        onMouseDown={() => onCloseRef.current()}
        className="mnt-backdrop-in fixed inset-0 bg-studio-frame/60 backdrop-blur-xs"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="admin-contextual-help-drawer"
        onKeyDown={handlePanelKeyDown}
        className="mnt-slide-in-right relative z-10 flex h-full w-full max-w-md flex-col border-l border-border/80 bg-card text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/75 bg-studio-canvas/75 px-5 py-4">
          <div className="min-w-0 space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-primary uppercase">
              <HelpCircle className="size-3.5 text-primary" aria-hidden="true" />
              <span>{areaLabel}</span>
            </p>
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-foreground">
              {title}
            </h2>
            <p id={descriptionId} className="text-xs leading-5 text-muted-foreground">
              {purpose}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Cerrar ayuda contextual"
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-95 hover-fine:border-primary hover-fine:bg-accent"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          <div className="rounded-xl border border-border bg-secondary/45 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">Tu alcance en esta ruta</p>
              <span className="font-mono text-[11px] text-muted-foreground">
                {roleLabels[role]}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs break-all text-muted-foreground">{pathname}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {moduleGuide ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground">
                  <ShieldCheck className="size-3 text-primary" aria-hidden="true" />
                  <span>{canWrite ? "Lectura y escritura" : "Solo lectura"}</span>
                </span>
              ) : null}
              <span className="rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground">
                {requiresStepUpMfa
                  ? "Requiere MFA reciente (≤ 10 min) para mutar"
                  : "Consulta operativa sin step-up MFA"}
              </span>
            </div>
          </div>

          {moduleGuide ? (
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/admin/ayuda?guia=${moduleGuide.id}`}
                onClick={() => onCloseRef.current()}
                data-testid="drawer-open-module-guide"
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground outline-hidden transition-colors hover:bg-primary/92 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Guía completa e interactiva</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </Link>
              <Link
                href="/admin/ayuda?tab=dia-1"
                onClick={() => onCloseRef.current()}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-secondary px-3.5 text-xs font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <GraduationCap className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Mi Día 1</span>
              </Link>
            </div>
          ) : null}

          <section aria-labelledby="contextual-checklist-heading" className="space-y-2.5">
            <h3
              id="contextual-checklist-heading"
              className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
            >
              <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
              <span>Lista de verificación operativa</span>
            </h3>
            <ul className="space-y-2">
              {checklist.map((step) => (
                <li
                  key={step}
                  className="rounded-xl border border-border/80 bg-background px-3.5 py-2.5 text-xs leading-5 text-foreground"
                >
                  {step}
                </li>
              ))}
            </ul>
          </section>

          {dontTouch.length > 0 ? (
            <section
              aria-labelledby="contextual-dont-touch-heading"
              className="rounded-xl border border-destructive/35 bg-destructive/10 p-4"
            >
              <h3
                id="contextual-dont-touch-heading"
                className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
              >
                <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
                <span>Qué NO tocar</span>
              </h3>
              <ul className="mt-1.5 space-y-1 text-xs leading-5 text-foreground/90">
                {dontTouch.map((item) => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </section>
          ) : null}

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
            <p className="mt-1.5 text-xs leading-5 text-foreground/90">{securityTip}</p>
          </section>

          {relatedPlaybook ? (
            <section
              aria-labelledby="contextual-guide-heading"
              className="space-y-2 rounded-xl border border-border bg-secondary/35 p-4"
            >
              <h3
                id="contextual-guide-heading"
                className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
              >
                <Workflow className="size-3.5 text-primary" aria-hidden="true" />
                <span>Flujo E2E recomendado</span>
              </h3>
              <p className="text-sm font-semibold text-foreground">{relatedPlaybook.title}</p>
              <p className="text-xs leading-5 text-muted-foreground">{relatedPlaybook.summary}</p>
              <Link
                href={`/admin/ayuda?flujo=${relatedPlaybook.id}`}
                onClick={() => onCloseRef.current()}
                className="inline-flex min-h-9 items-center gap-1 rounded-sm text-xs font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Abrir flujo paso a paso</span>
                <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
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
                    className="inline-flex min-h-9 items-center rounded-full border border-border bg-secondary px-3 text-xs font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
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
            className="inline-flex min-h-9 items-center gap-2 rounded-full bg-primary px-3.5 font-semibold text-primary-foreground outline-hidden transition-colors hover:bg-primary/92 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <span>Centro de ayuda y novedades</span>
            {unreadReleaseNotesCount > 0 ? (
              <span className="rounded-full bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary tabular-nums">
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
