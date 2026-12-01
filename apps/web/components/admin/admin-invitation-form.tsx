"use client";

import { validatePasswordPolicy } from "@mundonettech/core";
import { startTransition, useActionState, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { TurnstileField } from "@/components/auth/turnstile-field";
import { OtpCodeInput, PasswordStrengthInput, ValidatedEmailInput } from "@/components/forms";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState } from "@/lib/action-state";
import { acceptAdminInvitationAction } from "@/lib/actions/admin-invitation";
import { useHydrated } from "@/lib/use-hydrated";

export function validateAdminInvitationPassword(password: string): string | undefined {
  if (!password) return undefined;
  const issues = validatePasswordPolicy(password);
  if (issues.length === 0) return undefined;
  return `La contraseña no es segura: ${issues.map((issue) => issue.message).join(" ")}`;
}

export function validateAdminInvitationConfirmation(
  password: string,
  confirmation: string,
  touched: boolean,
): string | undefined {
  if (!confirmation) {
    return touched ? "Confirma tu contraseña." : undefined;
  }
  if (confirmation !== password) {
    return "Las contraseñas no coinciden.";
  }
  return undefined;
}

export function AdminInvitationForm({
  siteKey,
  nonce,
  defaultEmail,
}: {
  siteKey: string;
  nonce: string;
  defaultEmail: string;
}) {
  const [state, action, pending] = useActionState(acceptAdminInvitationAction, initialActionState);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [confirmationTouched, setConfirmationTouched] = useState(false);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const passwordPolicyError = validateAdminInvitationPassword(password);
  const confirmationError = validateAdminInvitationConfirmation(
    password,
    confirmation,
    confirmationTouched,
  );
  const nativeConfirmationError =
    confirmation && confirmation !== password ? "Las contraseñas no coinciden." : undefined;
  useNativeValidity(confirmationRef, nativeConfirmationError);

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        setConfirmationTouched(true);
        const form = event.currentTarget;
        const nativeValid = form.checkValidity();
        if (!nativeValid || passwordPolicyError || !confirmation || confirmation !== password) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      <ValidatedEmailInput
        id="email"
        name="email"
        label="Correo invitado"
        description="Debe coincidir con el correo de la invitación. Eliminamos espacios y normalizamos mayúsculas."
        required
        defaultValue={defaultEmail}
        disabled={pending}
      />
      <OtpCodeInput
        id="code"
        name="code"
        label="Código de invitación"
        description="Ingresa los 6 dígitos del correo. Puedes pegar el código completo en la primera casilla."
        required
        disabled={pending}
      />
      <PasswordStrengthInput
        id="password"
        name="password"
        label="Contraseña nueva"
        description="Los criterios se actualizan mientras escribes. Antes de activar la cuenta también verificamos que no aparezca en filtraciones conocidas."
        required
        minLength={12}
        disabled={pending}
        error={passwordPolicyError}
        onValueChange={setPassword}
      />
      <div className="min-w-0 space-y-2">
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
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          onBlur={() => setConfirmationTouched(true)}
          onInvalid={() => setConfirmationTouched(true)}
          disabled={pending}
          aria-invalid={confirmationError ? true : undefined}
          aria-describedby={
            confirmationError ? "confirmation-help confirmation-error" : "confirmation-help"
          }
        />
        <p id="confirmation-help" className="text-xs text-muted-foreground">
          Escribe exactamente la misma contraseña. Este campo no se conserva tras activar la cuenta.
        </p>
        {confirmationError ? (
          <p id="confirmation-error" role="alert" className="text-xs font-medium text-destructive">
            {confirmationError}
          </p>
        ) : null}
      </div>
      <TurnstileField siteKey={siteKey} nonce={nonce} action="admin_invite" state={state} />
      <FormMessage state={state} />
      <Button type="submit" className="w-full" disabled={!hydrated || pending}>
        {pending ? "Activando…" : "Activar invitación"}
      </Button>
    </form>
  );
}
