"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import { TurnstileField } from "@/components/auth/turnstile-field";
import { OtpCodeInput, PasswordStrengthInput, ValidatedEmailInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";
import {
  cancelCustomerAuthRequestAction,
  registerCustomerAction,
  requestCustomerOtpAction,
  requestCustomerRecoveryAction,
  resetCustomerPasswordAction,
  verifyCustomerOtpAction,
} from "@/lib/actions/customer-auth";

interface SecurityProps {
  siteKey: string;
  nonce: string;
}

function EmailInput({
  value,
  onChange,
  state,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  state: ActionState;
  disabled?: boolean;
}) {
  return (
    <ValidatedEmailInput
      id="email"
      name="email"
      label="Correo electrónico"
      defaultValue={value}
      required
      disabled={disabled}
      error={state.fieldErrors?.email?.join(" ")}
      onValueChange={onChange}
    />
  );
}

function PasswordFields({
  state,
  idPrefix,
  disabled,
}: {
  state: ActionState;
  idPrefix: string;
  disabled?: boolean;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [confirmationTouched, setConfirmationTouched] = useState(false);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const passwordErrors = state.fieldErrors?.password;
  const confirmationErrors = state.fieldErrors?.confirmation;
  const confirmationErrorId = `${idPrefix}-confirmation-error`;
  const localConfirmationError =
    confirmation || confirmationTouched
      ? !confirmation
        ? "Confirma la contraseña."
        : confirmation !== password
          ? "Las contraseñas no coinciden."
          : undefined
      : undefined;
  const confirmationError = confirmationErrors?.join(" ") ?? localConfirmationError;

  useEffect(() => {
    confirmationRef.current?.setCustomValidity(localConfirmationError ?? "");
  }, [localConfirmationError]);

  return (
    <>
      <PasswordStrengthInput
        id="password"
        name="password"
        label="Contraseña"
        description="Los criterios se actualizan mientras escribes. También verificamos que la contraseña no aparezca en filtraciones conocidas."
        required
        minLength={12}
        disabled={disabled}
        error={passwordErrors?.join(" ")}
        onValueChange={setPassword}
      />
      <div className="space-y-2">
        <Label htmlFor="confirmation">Confirma la contraseña</Label>
        <Input
          ref={confirmationRef}
          id="confirmation"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
          disabled={disabled}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          onBlur={() => setConfirmationTouched(true)}
          onInvalid={() => setConfirmationTouched(true)}
          aria-describedby={confirmationError ? confirmationErrorId : undefined}
          aria-invalid={confirmationError ? true : undefined}
        />
        <FieldErrors
          id={confirmationErrorId}
          messages={confirmationError ? [confirmationError] : undefined}
        />
      </div>
    </>
  );
}

function CancelRequestSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="outline"
      className="w-full"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? "Cancelando…" : "Cancelar solicitud"}
    </Button>
  );
}

function CancelRequestForm() {
  return (
    <form action={cancelCustomerAuthRequestAction}>
      <CancelRequestSubmitButton />
    </form>
  );
}

export function RegistrationForm({
  siteKey,
  nonce,
  next = null,
}: SecurityProps & { next?: string | null }) {
  const [state, action, pending] = useActionState(registerCustomerAction, initialActionState);
  const [email, setEmail] = useState("");
  const hydrated = useHydrated();
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="space-y-5"
      aria-busy={pending}
    >
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <EmailInput value={email} onChange={setEmail} state={state} disabled={pending} />
      <PasswordFields state={state} idPrefix="registration" disabled={pending} />
      <TurnstileField siteKey={siteKey} nonce={nonce} action="customer_register" state={state} />
      <FormMessage state={state} />
      {state.status === "success" ? (
        <Button asChild variant="outline" className="w-full">
          <Link href="/verificar-correo">Ingresar el código</Link>
        </Button>
      ) : null}
      <Button type="submit" className="w-full" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? "Enviando solicitud…" : "Crear cuenta"}
      </Button>
    </form>
  );
}

export function CustomerLoginForm({
  siteKey,
  nonce,
  next,
}: SecurityProps & { next: string | null }) {
  const [state, action, pending] = useActionState(requestCustomerOtpAction, initialActionState);
  const [email, setEmail] = useState("");
  const hydrated = useHydrated();
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="space-y-5"
      aria-busy={pending}
    >
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <EmailInput value={email} onChange={setEmail} state={state} disabled={pending} />
      <TurnstileField siteKey={siteKey} nonce={nonce} action="customer_login" state={state} />
      <FormMessage state={state} />
      {state.status === "success" ? (
        <Button asChild variant="outline" className="w-full">
          <Link href="/verificar-correo">Ingresar el código</Link>
        </Button>
      ) : null}
      <Button type="submit" className="w-full" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? "Enviando código…" : "Enviar código de acceso"}
      </Button>
    </form>
  );
}

export function RecoveryRequestForm({ siteKey, nonce }: SecurityProps) {
  const [state, action, pending] = useActionState(
    requestCustomerRecoveryAction,
    initialActionState,
  );
  const [email, setEmail] = useState("");
  const hydrated = useHydrated();
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="space-y-5"
      aria-busy={pending}
    >
      <EmailInput value={email} onChange={setEmail} state={state} disabled={pending} />
      <TurnstileField siteKey={siteKey} nonce={nonce} action="customer_recovery" state={state} />
      <FormMessage state={state} />
      {state.status === "success" ? (
        <Button asChild variant="outline" className="w-full">
          <Link href="/recuperar?code=1">Ingresar código y nueva contraseña</Link>
        </Button>
      ) : null}
      <Button type="submit" className="w-full" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? "Enviando solicitud…" : "Solicitar recuperación"}
      </Button>
    </form>
  );
}

export function OtpVerificationForm({ siteKey, nonce }: SecurityProps) {
  const [state, action, pending] = useActionState(verifyCustomerOtpAction, initialActionState);
  const hydrated = useHydrated();
  return (
    <div className="space-y-3">
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          startTransition(() => action(formData));
        }}
        className="space-y-5"
        aria-busy={pending}
      >
        <p className="text-sm text-muted-foreground">
          Ingresa el código enviado al correo asociado a esta solicitud. Tu correo permanece
          protegido de forma privada y no se incluye en el enlace.
        </p>
        <OtpCodeInput
          id="otp-code"
          name="code"
          label="Código de seis dígitos"
          description="Puedes pegar el código completo en cualquier casilla."
          required
          disabled={pending}
          error={state.fieldErrors?.code?.join(" ")}
        />
        <TurnstileField siteKey={siteKey} nonce={nonce} action="customer_verify" state={state} />
        <FormMessage state={state} />
        <Button
          type="submit"
          className="w-full"
          disabled={!hydrated || pending}
          aria-busy={pending}
        >
          {pending ? "Verificando…" : "Verificar código"}
        </Button>
      </form>
      <CancelRequestForm />
    </div>
  );
}

export function PasswordResetForm({ siteKey, nonce }: SecurityProps) {
  const [state, action, pending] = useActionState(resetCustomerPasswordAction, initialActionState);
  const hydrated = useHydrated();
  return (
    <div className="space-y-3">
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          startTransition(() => action(formData));
        }}
        className="space-y-5"
        aria-busy={pending}
      >
        <p className="text-sm text-muted-foreground">
          Tu correo de recuperación permanece protegido de forma privada y con vencimiento de diez
          minutos mientras defines tu nueva contraseña.
        </p>
        <OtpCodeInput
          id="reset-code"
          name="code"
          label="Código de recuperación"
          description="Puedes pegar el código completo en cualquier casilla."
          required
          disabled={pending}
          error={state.fieldErrors?.code?.join(" ")}
        />
        <PasswordFields state={state} idPrefix="recovery-reset" disabled={pending} />
        <TurnstileField siteKey={siteKey} nonce={nonce} action="customer_reset" state={state} />
        <FormMessage state={state} />
        <Button
          type="submit"
          className="w-full"
          disabled={!hydrated || pending}
          aria-busy={pending}
        >
          {pending ? "Actualizando…" : "Actualizar contraseña e ingresar"}
        </Button>
      </form>
      <CancelRequestForm />
    </div>
  );
}
