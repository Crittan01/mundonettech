"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { lockDocumentScroll } from "./scroll-lock";
import { useHydrated } from "../../../lib/use-hydrated";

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

const widthClasses = {
  md: "max-w-md",
  lg: "max-w-xl",
} as const;

export function AdminSlideOver({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  badge,
  footer,
  width = "md",
  closeLabel = "Cerrar panel lateral",
  testId,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly eyebrow?: ReactNode;
  readonly badge?: ReactNode;
  readonly footer?: ReactNode;
  readonly width?: keyof typeof widthClasses | undefined;
  readonly closeLabel?: string | undefined;
  readonly testId?: string | undefined;
  readonly children: ReactNode;
}) {
  const hydrated = useHydrated();
  const titleId = useId();
  const subtitleId = useId();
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
      event.stopPropagation();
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
    <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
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
        aria-describedby={subtitle ? subtitleId : undefined}
        data-testid={testId}
        onKeyDown={handlePanelKeyDown}
        className={`mnt-slide-in-right relative z-10 flex h-full w-full ${widthClasses[width]} flex-col border-l border-border/80 bg-card text-card-foreground shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/75 bg-studio-canvas/75 px-5 py-4 sm:px-6">
          <div className="min-w-0 space-y-1">
            {eyebrow ? (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-primary uppercase">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
                <span>{eyebrow}</span>
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={titleId}
                className="text-base font-bold tracking-tight text-foreground sm:text-lg"
              >
                {title}
              </h2>
              {badge}
            </div>
            {subtitle ? (
              <p id={subtitleId} className="text-xs leading-5 text-muted-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label={closeLabel}
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-2xs outline-hidden transition-[border-color,background-color,scale] duration-150 hover:border-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-95"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div
          tabIndex={0}
          className="flex-1 overflow-y-auto overscroll-contain p-5 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:p-6"
        >
          {children}
        </div>

        {footer ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/75 bg-secondary/45 px-5 py-3.5 sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
