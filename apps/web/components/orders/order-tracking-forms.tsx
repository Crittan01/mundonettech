"use client";

import { KeyRound, LogOut, Mail, PackageSearch, Send, ShieldCheck } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";

import { FormMessage } from "@/components/auth/form-message";
import { OrderCodeInput, OtpCodeInput, ValidatedEmailInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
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

function orderCodeOptions(orderNumberPattern: string): {
  readonly prefix: string;
  readonly sequenceLength: number;
} {
  const match = /^([A-Z][A-Z0-9-]{0,11})-YYYY-(N{1,12})$/.exec(orderNumberPattern);
  return {
    prefix: match?.[1] ?? "MNT",
    sequenceLength: match?.[2]?.length ?? 4,
  };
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

  const startsAtVerification =
    requestState.status === "success" && requestState.values?.step === "verify";
  const [step, setStep] = useState<"request" | "verify">(
    startsAtVerification ? "verify" : "request",
  );
  const [requestKey, setRequestKey] = useState(idempotencyKey);
  const [orderNumber, setOrderNumber] = useState(requestState.values?.orderNumber ?? "");
  const [email, setEmail] = useState(requestState.values?.email ?? "");
  const [showRequestFeedback, setShowRequestFeedback] = useState(Boolean(requestState.message));
  const [showVerifyFeedback, setShowVerifyFeedback] = useState(Boolean(verifyState.message));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef(step);
  const codeOptions = orderCodeOptions(orderNumberPattern);

  const [prevRequestState, setPrevRequestState] = useState(requestState);
  if (prevRequestState !== requestState) {
    setPrevRequestState(requestState);
    setShowRequestFeedback(true);
    if (requestState.status === "success" && requestState.values?.step === "verify") {
      setShowVerifyFeedback(false);
      setStep("verify");
      if (requestState.values.orderNumber) {
        setOrderNumber(requestState.values.orderNumber);
      }
      if (requestState.values.email) {
        setEmail(requestState.values.email);
      }
    }
  }

  const [prevVerifyState, setPrevVerifyState] = useState(verifyState);
  if (prevVerifyState !== verifyState) {
    setPrevVerifyState(verifyState);
    setShowVerifyFeedback(true);
  }

  function validateFormBeforeSubmit(event: FormEvent<HTMLFormElement>): void {
    const form = event.currentTarget;
    if (form.checkValidity()) return;
    event.preventDefault();
    const firstInvalid = form.querySelector<HTMLElement>(":invalid");
    firstInvalid?.focus();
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
      className="mnt-store-surface flex flex-col justify-between rounded-[24px] border border-border/80 p-6"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-2xl bg-studio-frame text-brand-cyan">
            {step === "request" ? (
              <PackageSearch className="size-5" aria-hidden="true" />
            ) : (
              <ShieldCheck className="size-5" aria-hidden="true" />
            )}
          </span>
          <span className="rounded-full border border-border bg-studio-canvas px-3 py-1 text-xs font-semibold text-foreground tabular-nums">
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
            noValidate
            onSubmit={validateFormBeforeSubmit}
            aria-busy={requestPending}
            className="space-y-4"
            data-testid="order-tracking-request-form"
          >
            <input type="hidden" name="idempotencyKey" value={requestKey} />
            <OrderCodeInput
              id="track-order-number"
              name="orderNumber"
              label="Número de pedido"
              description={`Usa el formato ${orderNumberPattern}.`}
              defaultValue={orderNumber}
              prefix={codeOptions.prefix}
              sequenceLength={codeOptions.sequenceLength}
              required
              disabled={requestPending}
              onValueChange={setOrderNumber}
            />
            <ValidatedEmailInput
              id="track-email"
              name="email"
              label="Correo electrónico"
              defaultValue={email}
              required
              disabled={requestPending}
              onValueChange={setEmail}
            />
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
            noValidate
            onSubmit={validateFormBeforeSubmit}
            aria-busy={verifyPending}
            className="space-y-4"
            data-testid="order-tracking-verify-form"
          >
            {showRequestFeedback &&
            requestState.status === "success" &&
            requestState.message &&
            !(showVerifyFeedback && verifyState.status === "error") ? (
              <div className="rounded-xl border border-primary/30 bg-accent/50 p-3 text-sm text-accent-foreground">
                <p role="status" className="flex items-start gap-2">
                  <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{requestState.message}</span>
                </p>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <OrderCodeInput
                id="track-verify-order-number"
                name="orderNumber"
                label="Número de pedido"
                description={`Usa el formato ${orderNumberPattern}.`}
                defaultValue={orderNumber}
                prefix={codeOptions.prefix}
                sequenceLength={codeOptions.sequenceLength}
                required
                disabled={verifyPending}
                onValueChange={setOrderNumber}
              />
              <ValidatedEmailInput
                id="track-verify-email"
                name="email"
                label="Correo electrónico"
                defaultValue={email}
                required
                disabled={verifyPending}
                onValueChange={setEmail}
              />
            </div>

            <OtpCodeInput
              id="track-verify-code"
              name="code"
              label="Código de seis dígitos"
              description="Puedes pegar el código completo en cualquier casilla."
              required
              disabled={verifyPending}
            />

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
                  setShowVerifyFeedback(false);
                  setStep("request");
                }}
                disabled={verifyPending}
              >
                Solicitar otro código
              </Button>
            </div>
            {showVerifyFeedback ? <FormMessage state={verifyState} /> : null}
          </form>
        )}
      </div>
    </section>
  );
}
