"use client";

import { ShieldCheck, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import type { CookieConsentPreferences } from "@/lib/cookie-consent";

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

interface CookieCategoryMeta {
  readonly key: "necessary" | "functional" | "analytics" | "marketing";
  readonly title: string;
  readonly description: string;
  readonly locked?: boolean;
}

const cookieCategories: readonly CookieCategoryMeta[] = [
  {
    key: "necessary",
    title: "Necesarias",
    description:
      "Indispensables para autenticación, protección anti-CSRF y Turnstile, continuidad del carrito y proceso seguro de compra.",
    locked: true,
  },
  {
    key: "functional",
    title: "Funcionales",
    description:
      "Recuerdan preferencias opcionales de interfaz y filtros locales para mejorar tu experiencia de navegación.",
  },
  {
    key: "analytics",
    title: "Analíticas",
    description:
      "Activan contadores agregados anónimos de embudo para medir uso del catálogo sin perfiles individuales.",
  },
  {
    key: "marketing",
    title: "Marketing",
    description:
      "Autorizan medición y atribución publicitaria opcional conforme a la Ley 1581 de 2012. Desactivadas por defecto.",
  },
];

interface CookiePreferencesModalProps {
  readonly privacyPolicyVersion: string;
  readonly initialPreferences: CookieConsentPreferences;
  readonly onSave: (preferences: CookieConsentPreferences) => void;
  readonly onClose: () => void;
}

export default function CookiePreferencesModal({
  privacyPolicyVersion,
  initialPreferences,
  onSave,
  onClose,
}: CookiePreferencesModalProps) {
  const [draft, setDraft] = useState<CookieConsentPreferences>(initialPreferences);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const modalTitleId = useId();
  const modalDescId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  function handleModalKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = modalRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
    if (!focusables || focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (event.shiftKey) {
      if (document.activeElement === first || !modalRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      !modalRef.current?.contains(document.activeElement)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-surface/75 p-4 backdrop-blur-xs print:hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={modalTitleId}
        aria-describedby={modalDescId}
        onKeyDown={handleModalKeyDown}
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border bg-card text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-primary uppercase">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              <span>Ley 1581 / SIC · v{privacyPolicyVersion}</span>
            </p>
            <h2 id={modalTitleId} className="text-lg font-bold tracking-tight">
              Configura tus preferencias de cookies
            </h2>
            <p id={modalDescId} className="text-xs leading-5 text-muted-foreground">
              Elige qué categorías opcionales autorizas. Puedes cambiar o revocar tu elección en
              cualquier momento sin afectar tus compras.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar preferencias de cookies"
            className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full border border-input bg-background text-muted-foreground outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-border px-6 py-2">
          {cookieCategories.map((category) => {
            const checked = category.key === "necessary" ? true : draft[category.key];
            const controlId = `cookie-category-${category.key}`;
            const descriptionId = `${controlId}-desc`;
            return (
              <div key={category.key} className="flex items-start justify-between gap-4 py-4">
                <div className="space-y-1">
                  <label
                    htmlFor={controlId}
                    className="flex items-center gap-2 text-sm font-semibold text-foreground"
                  >
                    <span>{category.title}</span>
                    {category.locked ? (
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                        Siempre activas
                      </span>
                    ) : null}
                  </label>
                  <p id={descriptionId} className="text-xs leading-5 text-muted-foreground">
                    {category.description}
                  </p>
                </div>
                <span className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                  <input
                    id={controlId}
                    type="checkbox"
                    checked={checked}
                    disabled={category.locked}
                    aria-describedby={descriptionId}
                    onChange={(event) => {
                      if (category.key === "necessary") return;
                      const nextChecked = event.target.checked;
                      setDraft((previous) => ({
                        ...previous,
                        [category.key]: nextChecked,
                      }));
                    }}
                    className="size-5 shrink-0 rounded accent-primary outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                  />
                </span>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-secondary/40 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-10 rounded-full"
            onClick={() => onSave({ functional: false, analytics: false, marketing: false })}
          >
            Solo necesarias
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-10 rounded-full"
              onClick={() => onSave(draft)}
            >
              Guardar preferencias
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-10 rounded-full"
              onClick={() => onSave({ functional: true, analytics: true, marketing: true })}
            >
              Aceptar todas
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
