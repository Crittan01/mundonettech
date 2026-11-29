"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attributeReferralAction, createReferralCodeAction } from "@/lib/actions/growth";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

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
  const [state, action, pending] = useActionState(attributeReferralAction, initialActionState);
  const code = state.status === "error" ? (state.values?.code ?? initialCode) : initialCode;
  return (
    <form
      action={action}
      aria-busy={pending}
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs"
    >
      <div className="space-y-2">
        <Label htmlFor="referral-code">Código de quien te refirió</Label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input
            key={code}
            id="referral-code"
            name="code"
            defaultValue={code}
            minLength={12}
            maxLength={12}
            required
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            disabled={pending}
            aria-describedby="referral-code-help"
            className="font-mono uppercase"
          />
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? "Validando…" : "Atribuir código"}
          </Button>
        </div>
        <p id="referral-code-help" className="text-sm text-muted-foreground">
          Debes atribuirlo antes de tu primera compra pagada. No se permiten autorreferidos.
        </p>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
