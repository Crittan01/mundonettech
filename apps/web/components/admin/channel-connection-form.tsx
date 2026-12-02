"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent } from "react";

import { FormMessage } from "@/components/auth/form-message";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  startMercadoLibreConnectionAction,
  type ChannelActionState,
} from "@/lib/actions/admin-channels";
import { useHydrated } from "@/lib/use-hydrated";
import { sanitizeStrictIntegerInput } from "../forms/numeric-utils";

export function sanitizeChannelClientIdDigits(value: string): string {
  return sanitizeStrictIntegerInput(value).slice(0, 64);
}

export function channelClientIdWithInsertedText(
  input: HTMLInputElement,
  text: string,
): string | null {
  const inserted = text.trim();
  if (!/^[0-9]+$/.test(inserted)) return null;
  const candidate = valueWithInsertedText(input, inserted);
  return /^\d{1,64}$/.test(candidate) ? candidate : null;
}

function beforeInputText(event: FormEvent<HTMLInputElement>): string | null {
  const native = event.nativeEvent;
  return "data" in native && typeof native.data === "string" ? native.data : null;
}

function rejectInvalidChannelClientIdBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const text = beforeInputText(event);
  if (text && channelClientIdWithInsertedText(event.currentTarget, text) === null) {
    event.preventDefault();
  }
}

export function ChannelConnectionForm({
  environment,
  redirectUri,
  account,
}: {
  readonly environment: string;
  readonly redirectUri: string;
  readonly account?: { readonly id: string; readonly label: string };
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(startMercadoLibreConnectionAction, {
    status: "idle",
    message: "",
  } satisfies ChannelActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ChannelActionState | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      if (state.authorizationUrl) {
        window.location.assign(state.authorizationUrl);
      }
    }
  }, [state]);
  const suffix = account?.id ?? "new";
  if (state.status === "success" && state.authorizationUrl) {
    return (
      <div className="space-y-3 rounded-lg border border-success bg-card p-4">
        <FormMessage state={state} />
        <p className="text-sm text-muted-foreground">
          Si la redirección no comienza,{" "}
          <a className="underline" href={state.authorizationUrl}>
            autoriza la aplicación en Mercado Libre
          </a>
          .
        </p>
      </div>
    );
  }
  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="space-y-4"
      aria-busy={pending}
    >
      {account ? <input type="hidden" name="accountId" value={account.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`channel-label-${suffix}`}>Nombre operativo de la cuenta</Label>
          <Input
            id={`channel-label-${suffix}`}
            name="label"
            defaultValue={state.values?.label ?? account?.label ?? ""}
            maxLength={120}
            autoComplete="off"
            disabled={pending}
            required
          />
          <p className="text-xs text-muted-foreground">
            Ambiente aislado: {environment}. No incluyas datos personales ni secretos.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`channel-client-id-${suffix}`}>Client ID de la aplicación</Label>
          <Input
            id={`channel-client-id-${suffix}`}
            name="clientId"
            defaultValue={state.values?.clientId ?? ""}
            type="text"
            inputMode="numeric"
            pattern="[0-9]{5,64}"
            minLength={5}
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            disabled={pending}
            required
            className="tabular-nums"
            onChange={(event) => {
              const sanitized = sanitizeChannelClientIdDigits(event.currentTarget.value);
              if (event.currentTarget.value !== sanitized) event.currentTarget.value = sanitized;
            }}
            onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
            onBeforeInput={rejectInvalidChannelClientIdBeforeInput}
            onPaste={(event) => {
              event.preventDefault();
              const next = channelClientIdWithInsertedText(event.currentTarget, pastedText(event));
              if (next !== null) event.currentTarget.value = next;
            }}
            onDrop={(event) => {
              event.preventDefault();
              const next = channelClientIdWithInsertedText(event.currentTarget, droppedText(event));
              if (next !== null) event.currentTarget.value = next;
            }}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`channel-client-secret-${suffix}`}>Client Secret de la aplicación</Label>
        <Input
          id={`channel-client-secret-${suffix}`}
          name="clientSecret"
          type="password"
          minLength={8}
          maxLength={255}
          autoComplete="new-password"
          spellCheck={false}
          disabled={pending}
          required
        />
        <p className="text-xs text-muted-foreground">
          Se cifrará con la bóveda del ambiente y nunca volverá a mostrarse.
        </p>
      </div>
      <div className="rounded-lg border border-border bg-muted p-3 text-xs text-muted-foreground">
        <p className="font-medium text-foreground">
          Redirect URI que debes registrar en Mercado Libre
        </p>
        <code className="mt-1 block break-all">{redirectUri}</code>
        <p className="mt-2">
          La autorización usa PKCE S256 y los permisos offline_access, read y write. Debes entrar
          con la cuenta principal del vendedor, no con una cuenta de colaborador.
        </p>
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={!hydrated || pending}>
        {pending
          ? "Preparando conexión segura…"
          : account
            ? "Autorizar de nuevo con PKCE"
            : "Conectar con Mercado Libre"}
      </Button>
    </form>
  );
}
