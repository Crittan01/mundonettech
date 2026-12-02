"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { rejectInvalidKey } from "../forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attributeReferralAction, createReferralCodeAction } from "@/lib/actions/growth";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

const referralCodePattern = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/;

export function normalizeReferralCodeInput(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^23456789ABCDEFGHJKLMNPQRSTUVWXYZ]/g, "")
    .slice(0, 12);
}

export function validateReferralCodeInput(value: string): string | undefined {
  const normalized = normalizeReferralCodeInput(value);
  if (!normalized) return "Ingresa el código de referido de 12 caracteres.";
  if (!referralCodePattern.test(normalized)) {
    return "Usa exactamente 12 caracteres válidos (sin 0, 1, I, O ni espacios).";
  }
  return undefined;
}

export function CopyReferralValueButton({
  value,
  label,
  copiedAnnouncement,
  testId,
}: {
  readonly value: string;
  readonly label: string;
  readonly copiedAnnouncement: string;
  readonly testId?: string;
}) {
  const hydrated = useHydrated();
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
      timeoutRef.current = setTimeout(() => {
        setStatus("idle");
      }, 2500);
    } catch {
      setStatus("error");
      timeoutRef.current = setTimeout(() => {
        setStatus("idle");
      }, 5000);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleCopy}
        disabled={!hydrated}
        data-testid={testId}
        className="shrink-0"
      >
        {status === "copied" ? (
          <>
            <Check className="size-4 text-success" aria-hidden="true" />
            <span>Copiado</span>
          </>
        ) : (
          <>
            <Copy className="size-4" aria-hidden="true" />
            <span>{label}</span>
          </>
        )}
      </Button>
      <span className="sr-only" aria-live="polite" role="status">
        {status === "copied" ? copiedAnnouncement : ""}
      </span>
      {status === "error" ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          No pudimos copiar automáticamente. Selecciona y copia el texto.
        </p>
      ) : null}
    </div>
  );
}

export function CreateReferralCodeForm() {
  const [state, action, pending] = useActionState(createReferralCodeAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="space-y-3">
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Generando…" : "Generar mi código de referidos"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function AttributeReferralForm({ initialCode }: { readonly initialCode: string }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(attributeReferralAction, initialActionState);
  const [code, setCode] = useState(() => normalizeReferralCodeInput(initialCode));
  const [touched, setTouched] = useState(false);
  const [editedSinceError, setEditedSinceError] = useState(false);

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    setEditedSinceError(false);
    if (state.status === "error" && state.values?.code !== undefined) {
      setCode(normalizeReferralCodeInput(state.values.code));
    }
  }

  const localError = validateReferralCodeInput(code);
  const serverError = editedSinceError ? undefined : state.fieldErrors?.code?.[0];
  const visibleError = serverError ?? (touched || code ? localError : undefined);
  const describedBy = [
    "referral-code-help",
    "referral-code-count",
    visibleError ? "referral-code-error" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => {
        if (!hydrated || pending) {
          event.preventDefault();
          return;
        }
        if (localError) {
          event.preventDefault();
          setTouched(true);
          document.getElementById("referral-code")?.focus();
        }
      }}
      aria-busy={pending}
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <Label htmlFor="referral-code">
            Código de quien te refirió
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          </Label>
          <span
            id="referral-code-count"
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {code.length} de 12 caracteres
          </span>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input
            id="referral-code"
            name="code"
            value={code}
            onKeyDown={(event) => rejectInvalidKey(event, /^[23456789A-HJ-NP-Za-hj-np-z]$/)}
            onChange={(event) => {
              setCode(normalizeReferralCodeInput(event.target.value));
              setEditedSinceError(true);
            }}
            onBlur={() => setTouched(true)}
            minLength={12}
            maxLength={12}
            required
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            disabled={pending}
            aria-invalid={visibleError ? true : undefined}
            aria-describedby={describedBy}
            className="min-w-0 font-mono uppercase tabular-nums"
          />
          <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
            {pending ? "Validando…" : "Atribuir código"}
          </Button>
        </div>
        <p id="referral-code-help" className="text-sm text-muted-foreground">
          Debes atribuirlo antes de tu primera compra pagada. No se permiten autorreferidos.
        </p>
        {visibleError ? (
          <p id="referral-code-error" role="alert" className="text-xs font-medium text-destructive">
            {visibleError}
          </p>
        ) : null}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
