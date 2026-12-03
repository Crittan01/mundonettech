"use client";

import { KeyRound, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { FormMessage } from "@/components/auth/form-message";
import { sanitizeOtpInput } from "@/components/forms/access-utils";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { stepUpAdminAction } from "@/lib/actions/admin-auth";
import { useHydrated } from "@/lib/use-hydrated";

import { ADMIN_MFA_REAUTH_EVENT } from "../../../lib/admin-mfa-reauth-event";
import { lockDocumentScroll } from "./scroll-lock";

const STEP_UP_WINDOW_MS = 600_000;

function sanitizeTotpCode(value: string): string {
  return sanitizeOtpInput(value).slice(0, 6);
}

function rejectInvalidBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (data && !/^[0-9]+$/.test(data)) event.preventDefault();
}

function writeTotpCode(input: HTMLInputElement, value: string): string {
  const sanitized = sanitizeTotpCode(value);
  if (input.value !== sanitized) input.value = sanitized;
  return sanitized;
}

function insertTotpCode(input: HTMLInputElement, text: string): string | null {
  const digits = sanitizeTotpCode(text);
  if (!digits) return null;
  return writeTotpCode(input, valueWithInsertedText(input, digits));
}

interface ServerSyncSnapshot {
  readonly checkedAtMs: number | undefined;
  readonly initialRemainingMs: number;
}

const focusableSelector =
  'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

function useStepUpDeadline({
  initialRemainingMs,
  checkedAtMs,
}: {
  initialRemainingMs: number;
  checkedAtMs?: number | undefined;
}) {
  const router = useRouter();
  const normalizedRemainingMs = Math.max(0, initialRemainingMs);
  const [expired, setExpired] = useState(() => normalizedRemainingMs <= 0);
  const [confirmedMessage, setConfirmedMessage] = useState<string | null>(null);
  const [localStepUpCycle, setLocalStepUpCycle] = useState(0);

  const deadlineMsRef = useRef<number | null>(null);
  const lastSyncRef = useRef<ServerSyncSnapshot | null>(null);
  const localStepUpAtMsRef = useRef<number | null>(null);
  const wasActiveRef = useRef(normalizedRemainingMs > 0);
  const expiryRefreshedRef = useRef(false);

  const markConfirmed = useCallback(
    (message: string) => {
      const now = Date.now();
      deadlineMsRef.current = now + STEP_UP_WINDOW_MS;
      localStepUpAtMsRef.current = now;
      wasActiveRef.current = true;
      expiryRefreshedRef.current = false;
      setConfirmedMessage(message);
      setExpired(false);
      setLocalStepUpCycle((cycle) => cycle + 1);
      router.refresh();
    },
    [router],
  );

  const markStale = useCallback(() => {
    deadlineMsRef.current = null;
    localStepUpAtMsRef.current = null;
    wasActiveRef.current = false;
    setConfirmedMessage(null);
    setExpired(true);
    setLocalStepUpCycle((cycle) => cycle + 1);
  }, []);

  useEffect(() => {
    const now = Date.now();
    const prevSync = lastSyncRef.current;
    const syncChanged =
      prevSync === null ||
      prevSync.checkedAtMs !== checkedAtMs ||
      prevSync.initialRemainingMs !== normalizedRemainingMs;

    let timer: number | null = null;
    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const transitionToExpired = (triggerRefresh: boolean) => {
      clearTimer();
      deadlineMsRef.current = null;
      localStepUpAtMsRef.current = null;
      setConfirmedMessage(null);
      setExpired(true);
      if (triggerRefresh && wasActiveRef.current && !expiryRefreshedRef.current) {
        wasActiveRef.current = false;
        expiryRefreshedRef.current = true;
        router.refresh();
      } else {
        wasActiveRef.current = false;
      }
    };

    let syncTimer: number | null = null;
    const clearSyncTimer = () => {
      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
        syncTimer = null;
      }
    };

    if (syncChanged) {
      lastSyncRef.current = { checkedAtMs, initialRemainingMs: normalizedRemainingMs };

      if (normalizedRemainingMs <= 0) {
        const checkedAdvanced =
          checkedAtMs !== undefined &&
          prevSync?.checkedAtMs !== undefined &&
          checkedAtMs > prevSync.checkedAtMs;
        const decreasedToZero =
          prevSync !== null && prevSync.initialRemainingMs > 0 && normalizedRemainingMs <= 0;
        const newerAfterStepUp =
          localStepUpAtMsRef.current === null || checkedAdvanced || decreasedToZero;

        if (newerAfterStepUp) {
          syncTimer = window.setTimeout(() => transitionToExpired(false), 0);
          return () => {
            clearTimer();
            clearSyncTimer();
          };
        }
      } else {
        const serverDeadlineMs = now + normalizedRemainingMs;
        const checkedAdvanced =
          checkedAtMs !== undefined &&
          prevSync?.checkedAtMs !== undefined &&
          checkedAtMs > prevSync.checkedAtMs;
        if (deadlineMsRef.current === null) {
          deadlineMsRef.current = serverDeadlineMs;
          wasActiveRef.current = true;
          expiryRefreshedRef.current = false;
          syncTimer = window.setTimeout(() => setExpired(false), 0);
        } else if (checkedAdvanced && serverDeadlineMs > deadlineMsRef.current) {
          deadlineMsRef.current = serverDeadlineMs;
          wasActiveRef.current = true;
          expiryRefreshedRef.current = false;
          syncTimer = window.setTimeout(() => setExpired(false), 0);
        } else {
          deadlineMsRef.current = Math.min(deadlineMsRef.current, serverDeadlineMs);
          wasActiveRef.current = true;
        }
      }
    }

    const scheduleCheck = () => {
      clearTimer();
      const deadline = deadlineMsRef.current;
      if (deadline === null) return;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        transitionToExpired(true);
        return;
      }
      timer = window.setTimeout(
        () => {
          scheduleCheck();
        },
        Math.max(1, remaining),
      );
    };

    if (deadlineMsRef.current !== null) {
      scheduleCheck();
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "hidden") return;
      scheduleCheck();
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      clearTimer();
      clearSyncTimer();
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [checkedAtMs, localStepUpCycle, normalizedRemainingMs, router]);

  return { expired, confirmedMessage, markConfirmed, markStale };
}

export function AdminMfaReauth({
  factorId,
  initialRemainingMs = 0,
  checkedAtMs,
  onExpiredChange,
}: {
  readonly factorId: string;
  readonly initialRemainingMs?: number | undefined;
  readonly checkedAtMs?: number | undefined;
  readonly onExpiredChange?: ((expired: boolean) => void) | undefined;
}) {
  const inlineCodeId = useId();
  const inlineErrorId = useId();
  const modalCodeId = useId();
  const modalErrorId = useId();
  const modalTitleId = useId();
  const modalDescriptionId = useId();
  const hydrated = useHydrated();
  const [modalOpen, setModalOpen] = useState(false);
  const [inlineCode, setInlineCode] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [modalCode, setModalCode] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<ActionState | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const modalInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modalOpenRef = useRef(false);

  function handleCodeKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    rejectInvalidKey(event, /^[0-9]$/);
  }

  function updateInlineCode(nextCode: string): void {
    setInlineCode(nextCode);
    if (inlineError) setInlineError(null);
  }

  function updateModalCode(nextCode: string): void {
    setModalCode(nextCode);
    if (modalError) setModalError(null);
  }

  const { expired, confirmedMessage, markConfirmed, markStale } = useStepUpDeadline({
    initialRemainingMs,
    checkedAtMs,
  });

  useEffect(() => {
    onExpiredChange?.(expired);
  }, [expired, onExpiredChange]);

  const [stepUp, stepUpAction, stepping] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await stepUpAdminAction(prev, formData);
      if (result.status === "success") {
        setModalOpen(false);
        setInlineCode("");
        setModalCode("");
        setInlineError(null);
        setModalError(null);
        markConfirmed(result.message ?? "Identidad confirmada por diez minutos.");
      }
      return result;
    },
    initialActionState,
  );
  const steppingRef = useRef(stepping);
  const stepUpRef = useRef(stepUp);

  useEffect(() => {
    steppingRef.current = stepping;
  }, [stepping]);

  useEffect(() => {
    stepUpRef.current = stepUp;
  }, [stepUp]);

  useEffect(() => {
    modalOpenRef.current = modalOpen;
  }, [modalOpen]);

  const closeModal = useCallback(() => {
    if (steppingRef.current) return;
    if (stepUpRef.current.status === "error") {
      setDismissedError(stepUpRef.current);
    }
    setModalOpen(false);
  }, []);

  useEffect(() => {
    function handleReauthEvent() {
      markStale();
      if (stepUpRef.current.status === "error") {
        setDismissedError(stepUpRef.current);
      }
      if (!modalOpenRef.current) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      setModalOpen(true);
    }
    window.addEventListener(ADMIN_MFA_REAUTH_EVENT, handleReauthEvent);
    return () => window.removeEventListener(ADMIN_MFA_REAUTH_EVENT, handleReauthEvent);
  }, [markStale]);

  useEffect(() => {
    if (!modalOpen) return;
    const releaseScrollLock = lockDocumentScroll();
    const frame = window.requestAnimationFrame(() => {
      modalInputRef.current?.focus();
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !steppingRef.current) {
        event.preventDefault();
        closeModal();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      releaseScrollLock();
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    };
  }, [closeModal, modalOpen]);

  function openModal() {
    if (stepUp.status === "error") {
      setDismissedError(stepUp);
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setModalOpen(true);
  }

  const visibleStepUpError = stepUp.status === "error" && stepUp !== dismissedError ? stepUp : null;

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

  return (
    <>
      {expired ? (
        <form
          id="admin-step-up-prompt"
          method="post"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || stepping) return;
            if (!/^[0-9]{6}$/.test(inlineCode)) {
              setInlineError("Ingresa los 6 dígitos actuales de tu autenticador.");
              inlineInputRef.current?.focus();
              return;
            }
            setInlineError(null);
            const formData = new FormData(event.currentTarget);
            startTransition(() => stepUpAction(formData));
          }}
          aria-busy={stepping}
          className="mnt-admin-surface space-y-4 rounded-3xl border border-warning/45 bg-card p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-2xl border border-warning/40 bg-warning/10 text-warning shadow-2xs"
              >
                <KeyRound className="size-4" strokeWidth={2} />
              </span>
              <div className="space-y-1">
                <h2 className="font-semibold text-foreground">
                  Confirma tu identidad (step-up MFA)
                </h2>
                <p className="text-sm text-muted-foreground">
                  Las acciones críticas exigen haber verificado tu autenticador en los últimos diez
                  minutos. Confirma aquí sin perder lo que estás editando.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hydrated || stepping}
              onClick={openModal}
            >
              Confirmar en modal
            </Button>
          </div>
          <input type="hidden" name="factorId" value={factorId} />
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor={inlineCodeId}>Código actual del autenticador</Label>
              <Input
                ref={inlineInputRef}
                id={inlineCodeId}
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={inlineCode}
                onKeyDown={handleCodeKeyDown}
                onBeforeInput={rejectInvalidBeforeInput}
                onChange={(event) => {
                  updateInlineCode(writeTotpCode(event.currentTarget, event.target.value));
                }}
                onPaste={(event) => {
                  event.preventDefault();
                  const next = insertTotpCode(event.currentTarget, pastedText(event));
                  if (next !== null) updateInlineCode(next);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const next = insertTotpCode(event.currentTarget, droppedText(event));
                  if (next !== null) updateInlineCode(next);
                }}
                aria-invalid={inlineError ? true : undefined}
                aria-describedby={inlineError ? inlineErrorId : undefined}
                disabled={stepping}
                className="w-44 font-mono tracking-widest tabular-nums"
              />
              {inlineError ? (
                <p id={inlineErrorId} role="alert" className="text-xs font-medium text-destructive">
                  {inlineError}
                </p>
              ) : null}
            </div>
            <Button type="submit" disabled={!hydrated || stepping}>
              {stepping ? "Confirmando…" : "Confirmar identidad"}
            </Button>
          </div>
          {!modalOpen && visibleStepUpError ? <FormMessage state={visibleStepUpError} /> : null}
        </form>
      ) : confirmedMessage ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/40 bg-card px-4 py-3 text-sm text-foreground shadow-xs"
        >
          <span className="flex items-center gap-2">
            <ShieldCheck
              className="size-4 shrink-0 text-success"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>{confirmedMessage}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" disabled={!hydrated} onClick={openModal}>
            Renovar ventana MFA
          </Button>
        </div>
      ) : null}

      {modalOpen && hydrated && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-brand-surface/75 p-4 backdrop-blur-xs"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !stepping) {
                  closeModal();
                }
              }}
            >
              <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={modalTitleId}
                aria-describedby={modalDescriptionId}
                onKeyDown={handleModalKeyDown}
                className="w-full max-w-md space-y-4 rounded-3xl border border-border/80 bg-card p-6 text-card-foreground shadow-2xl"
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-2xl border border-primary/35 bg-accent text-primary shadow-2xs"
                  >
                    <KeyRound className="size-4" strokeWidth={2} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h2 id={modalTitleId} className="text-lg font-semibold text-foreground">
                      Reautenticación TOTP requerida
                    </h2>
                    <p id={modalDescriptionId} className="text-sm text-muted-foreground">
                      Ingresa tu código TOTP actual de 6 dígitos para renovar tu ventana de 10
                      minutos sin perder el formulario en curso.
                    </p>
                  </div>
                </div>
                <form
                  method="post"
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!hydrated || stepping) return;
                    if (!/^[0-9]{6}$/.test(modalCode)) {
                      setModalError("Ingresa los 6 dígitos actuales de tu autenticador.");
                      modalInputRef.current?.focus();
                      return;
                    }
                    setModalError(null);
                    const formData = new FormData(event.currentTarget);
                    startTransition(() => stepUpAction(formData));
                  }}
                  aria-busy={stepping}
                  className="space-y-4"
                >
                  <input type="hidden" name="factorId" value={factorId} />
                  <div className="space-y-2">
                    <Label htmlFor={modalCodeId}>Código TOTP de 6 dígitos</Label>
                    <Input
                      ref={modalInputRef}
                      id={modalCodeId}
                      name="code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={modalCode}
                      onKeyDown={handleCodeKeyDown}
                      onBeforeInput={rejectInvalidBeforeInput}
                      onChange={(event) => {
                        updateModalCode(writeTotpCode(event.currentTarget, event.target.value));
                      }}
                      onPaste={(event) => {
                        event.preventDefault();
                        const next = insertTotpCode(event.currentTarget, pastedText(event));
                        if (next !== null) updateModalCode(next);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const next = insertTotpCode(event.currentTarget, droppedText(event));
                        if (next !== null) updateModalCode(next);
                      }}
                      aria-invalid={modalError ? true : undefined}
                      aria-describedby={modalError ? modalErrorId : undefined}
                      disabled={stepping}
                      className="font-mono tracking-widest tabular-nums"
                    />
                    {modalError ? (
                      <p
                        id={modalErrorId}
                        role="alert"
                        className="text-xs font-medium text-destructive"
                      >
                        {modalError}
                      </p>
                    ) : null}
                  </div>
                  {visibleStepUpError ? <FormMessage state={visibleStepUpError} /> : null}
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={stepping}
                      onClick={closeModal}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={!hydrated || stepping}>
                      {stepping ? "Confirmando…" : "Confirmar y continuar"}
                    </Button>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
