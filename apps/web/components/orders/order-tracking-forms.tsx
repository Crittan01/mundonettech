"use client";

import { KeyRound, LogOut, Mail, PackageSearch, Send, ShieldCheck } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState } from "@/lib/action-state";
import {
  requestOrderTrackingCodeAction,
  signOutOrderTrackingAction,
  verifyOrderTrackingCodeAction,
} from "@/lib/actions/postsale";
import { useHydrated } from "@/lib/use-hydrated";

function OrderTrackingSignOutButton() {
  const { pending } = useFormStatus();
  const hydrated = useHydrated();
  return (
    <Button
      type="submit"
      variant="outline"
      size="sm"
      disabled={!hydrated || pending}
      aria-busy={pending}
      data-testid="order-tracking-signout"
    >
      <LogOut className="size-4" aria-hidden="true" />
      <span>{pending ? "Cerrando consulta…" : "Cerrar consulta"}</span>
    </Button>
  );
}

export function OrderTrackingSignOutForm() {
  return (
    <form action={signOutOrderTrackingAction}>
      <OrderTrackingSignOutButton />
    </form>
  );
}

export function OrderTrackingForms({
  idempotencyKey,
  orderNumberPattern,
}: {
  readonly idempotencyKey: string;
  readonly orderNumberPattern: string;
}) {
  const hydrated = useHydrated();
  const [requestState, requestAction, requestPending] = useActionState(
    requestOrderTrackingCodeAction,
    initialActionState,
  );
  const [verifyState, verifyAction, verifyPending] = useActionState(
    verifyOrderTrackingCodeAction,
    initialActionState,
  );

  const [step, setStep] = useState<"request" | "verify">("request");
  const [requestKey, setRequestKey] = useState(idempotencyKey);
  const [orderNumber, setOrderNumber] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [showRequestFeedback, setShowRequestFeedback] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef(step);

  const [prevRequestState, setPrevRequestState] = useState(requestState);
  if (prevRequestState !== requestState) {
    setPrevRequestState(requestState);
    setShowRequestFeedback(true);
    if (requestState.status === "success" && requestState.values?.step === "verify") {
      setStep("verify");
      setCode("");
      if (requestState.values.orderNumber) {
        setOrderNumber(requestState.values.orderNumber);
      }
      if (requestState.values.email) {
        setEmail(requestState.values.email);
      }
    }
  }

  useEffect(() => {
    if (previousStepRef.current !== step) {
      previousStepRef.current = step;
      headingRef.current?.focus();
    }
  }, [step]);

  function rotateRequestKey() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      setRequestKey(crypto.randomUUID());
    }
  }

  return (
    <section
      aria-labelledby="track-guest-form-heading"
      className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 shadow-xs"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-secondary text-primary">
            {step === "request" ? (
              <PackageSearch className="size-5" aria-hidden="true" />
            ) : (
              <ShieldCheck className="size-5" aria-hidden="true" />
            )}
          </span>
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground tabular-nums">
            Paso {step === "request" ? "1" : "2"} de 2
          </span>
        </div>

        <div className="space-y-1.5">
          <h2
            ref={headingRef}
            id="track-guest-form-heading"
            tabIndex={-1}
            className="text-xl font-bold outline-hidden"
          >
            {step === "request" ? "Seguimiento como invitado" : "Ingresa tu código de acceso"}
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            {step === "request"
              ? "Ingresa el número de orden y el correo de tu compra para recibir un código temporal de seis dígitos."
              : "Revisa tu correo e ingresa el código temporal de seis dígitos para ver el seguimiento y las opciones de posventa."}
          </p>
        </div>

        {step === "request" ? (
          <form
            action={requestAction}
            aria-busy={requestPending}
            className="space-y-4"
            data-testid="order-tracking-request-form"
          >
            <input type="hidden" name="idempotencyKey" value={requestKey} />
            <div className="space-y-2">
              <Label htmlFor="track-order-number">Número de pedido</Label>
              <Input
                id="track-order-number"
                name="orderNumber"
                value={orderNumber}
                onChange={(event) => setOrderNumber(event.target.value.toUpperCase())}
                placeholder={orderNumberPattern}
                maxLength={30}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                required
                disabled={requestPending}
                className="font-mono uppercase"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="track-email">Correo electrónico</Label>
              <div className="relative">
                <Input
                  id="track-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="tu@correo.com"
                  maxLength={320}
                  autoComplete="email"
                  required
                  disabled={requestPending}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                disabled={!hydrated || requestPending}
                aria-busy={requestPending}
                className="rounded-full px-5"
              >
                <Send className="size-4" aria-hidden="true" />
                <span>{requestPending ? "Enviando código…" : "Enviar código de seguimiento"}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep("verify")}
                disabled={requestPending}
              >
                <KeyRound className="size-4" aria-hidden="true" />
                <span>Ya tengo un código</span>
              </Button>
            </div>
            {showRequestFeedback ? <FormMessage state={requestState} /> : null}
          </form>
        ) : (
          <form
            action={verifyAction}
            aria-busy={verifyPending}
            className="space-y-4"
            data-testid="order-tracking-verify-form"
          >
            {showRequestFeedback &&
            requestState.status === "success" &&
            requestState.message &&
            verifyState.status !== "error" ? (
              <div className="rounded-xl border border-primary/30 bg-accent/50 p-3 text-sm text-accent-foreground">
                <p role="status" className="flex items-start gap-2">
                  <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{requestState.message}</span>
                </p>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="track-verify-order-number">Número de pedido</Label>
                <Input
                  id="track-verify-order-number"
                  name="orderNumber"
                  value={orderNumber}
                  onChange={(event) => setOrderNumber(event.target.value.toUpperCase())}
                  placeholder={orderNumberPattern}
                  maxLength={30}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  disabled={verifyPending}
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="track-verify-email">Correo electrónico</Label>
                <Input
                  id="track-verify-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="tu@correo.com"
                  maxLength={320}
                  autoComplete="email"
                  required
                  disabled={verifyPending}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="track-verify-code">Código de seis dígitos</Label>
              <Input
                id="track-verify-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                minLength={6}
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                required
                disabled={verifyPending}
                className="font-mono tracking-[0.25em] tabular-nums"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                disabled={!hydrated || verifyPending}
                aria-busy={verifyPending}
                className="rounded-full px-5"
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                <span>{verifyPending ? "Verificando…" : "Consultar pedido"}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  rotateRequestKey();
                  setShowRequestFeedback(false);
                  setStep("request");
                }}
                disabled={verifyPending}
              >
                Solicitar otro código
              </Button>
            </div>
            <FormMessage state={verifyState} />
          </form>
        )}
      </div>
    </section>
  );
}
