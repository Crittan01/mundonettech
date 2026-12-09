"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminCharacterCount } from "@/components/admin/admin-character-count";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { IntegrationProviderGuide } from "@/components/admin/integration-provider-guide";
import {
  credentialFormValues,
  validateWompiCredentialValues,
} from "@/components/admin/integration-credential-validation";
import { FormMessage } from "@/components/auth/form-message";
import { FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createWompiCredentialAction,
  reencryptCredentialAction,
  revokeCredentialAction,
  rotateWompiCredentialAction,
  testIntegrationCredentialAction,
} from "@/lib/actions/admin-integrations";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

function withMfaReauthPrompt(
  serverAction: (previous: ActionState, formData: FormData) => Promise<ActionState>,
): (previous: ActionState, formData: FormData) => Promise<ActionState> {
  return async (previous, formData) => {
    const result = await serverAction(previous, formData);
    if (result.mfaStale) {
      requestAdminMfaReauth();
    }
    return result;
  };
}

const createWompiCredentialWithReauth = withMfaReauthPrompt(createWompiCredentialAction);
const rotateWompiCredentialWithReauth = withMfaReauthPrompt(rotateWompiCredentialAction);
const testIntegrationCredentialWithReauth = withMfaReauthPrompt(testIntegrationCredentialAction);
const reencryptCredentialWithReauth = withMfaReauthPrompt(reencryptCredentialAction);
const revokeCredentialWithReauth = withMfaReauthPrompt(revokeCredentialAction);

export interface IntegrationCredentialView {
  readonly id: string;
  readonly provider: string;
  readonly environment: string;
  readonly keyVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revokedAt: string | null;
}

export interface ActiveIntegrationProviderSummary {
  readonly id: string;
  readonly count: number;
  readonly keyVersion: number;
  readonly updatedAtLabel: string;
}

const wizardSteps = ["Cuenta", "Secretos", "Revisión"] as const;

function nativeFieldError(
  control: HTMLInputElement,
  label: string,
  patternMessage?: string,
): string | undefined {
  const validity = control.validity;
  if (validity.valid) return undefined;
  if (validity.valueMissing) return "Completa este campo.";
  if (validity.tooShort)
    return `El valor es demasiado corto para ${label.toLocaleLowerCase("es-CO")}.`;
  if (validity.tooLong) return "El valor supera la longitud permitida.";
  if (validity.patternMismatch) return patternMessage ?? `${label} no tiene el formato esperado.`;
  return `${label} no es válido.`;
}

function CredentialField({
  id,
  name,
  label,
  description,
  defaultValue = "",
  required = true,
  disabled = false,
  secret = false,
  minLength,
  maxLength,
  pattern,
  patternMessage,
  error: externalError,
  showCounter = false,
  onEdit,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly description?: string | undefined;
  readonly defaultValue?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly secret?: boolean;
  readonly minLength?: number | undefined;
  readonly maxLength?: number | undefined;
  readonly pattern?: string | undefined;
  readonly patternMessage?: string | undefined;
  readonly error?: string | undefined;
  readonly showCounter?: boolean;
  readonly onEdit?: (() => void) | undefined;
}) {
  const [nativeError, setNativeError] = useState<string>();
  const [length, setLength] = useState(defaultValue.length);
  const error = externalError ?? nativeError;
  const describedBy =
    [
      description ? `${id}-hint` : null,
      showCounter ? `${id}-count` : null,
      error ? `${id}-error` : null,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" ") || undefined;

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={secret ? "password" : "text"}
        autoComplete={secret ? "new-password" : "off"}
        spellCheck={false}
        defaultValue={defaultValue}
        minLength={minLength}
        maxLength={maxLength}
        pattern={pattern}
        required={required}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onInvalid={(event) => {
          setNativeError(nativeFieldError(event.currentTarget, label, patternMessage));
        }}
        onBlur={(event) => {
          const control = event.currentTarget;
          if (!control.checkValidity()) {
            window.requestAnimationFrame(() => {
              if (control.isConnected) {
                setNativeError(nativeFieldError(control, label, patternMessage));
              }
            });
          }
        }}
        onChange={(event) => {
          if (showCounter) setLength(event.currentTarget.value.length);
          if (nativeError) {
            setNativeError(nativeFieldError(event.currentTarget, label, patternMessage));
          }
          onEdit?.();
        }}
      />
      <FieldHelpHint id={`${id}-hint`} description={description} />
      {showCounter && maxLength !== undefined ? (
        <AdminCharacterCount id={`${id}-count`} length={length} maximum={maxLength} />
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function focusFirstInvalid(form: HTMLFormElement): void {
  window.requestAnimationFrame(() => {
    const target = Array.from(
      form.querySelectorAll<HTMLElement>(
        'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"], input:invalid, select:invalid, textarea:invalid',
      ),
    ).find((element) => !element.matches(":disabled") && element.getClientRects().length > 0);
    target?.focus();
  });
}

export function MfaStepUpTriggerButton({ label }: { readonly label: string }) {
  const hydrated = useHydrated();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!hydrated}
      onClick={() => requestAdminMfaReauth()}
    >
      {label}
    </Button>
  );
}

export function WompiCredentialWizard({
  environment,
  activeSummary,
  mfaStale = false,
}: {
  readonly environment: string;
  readonly activeSummary?: ActiveIntegrationProviderSummary | undefined;
  readonly mfaStale?: boolean | undefined;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    createWompiCredentialWithReauth,
    initialActionState,
  );
  const [step, setStep] = useState(1);
  const [dismissedState, setDismissedState] = useState<ActionState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmError, setConfirmError] = useState<string>();
  const sections = useRef<Record<number, HTMLFieldSetElement | null>>({});
  const form = useRef<HTMLFormElement>(null);
  const values = state.values;
  const clearError = (field: string) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  function continueForward() {
    const section = sections.current[step];
    const currentForm = form.current;
    if (!section || !currentForm) return;
    let firstInvalid: HTMLInputElement | undefined;
    const nativelyInvalidFields = new Set<string>();
    for (const control of section.querySelectorAll<HTMLInputElement>("input")) {
      if (!control.checkValidity()) {
        firstInvalid ??= control;
        if (control.name) nativelyInvalidFields.add(control.name);
      }
    }
    const stepFields =
      step === 1
        ? (["accountName", "publicKey"] as const)
        : (["privateKey", "integritySecret", "eventsSecret"] as const);
    const domainErrors = validateWompiCredentialValues(
      credentialFormValues(new FormData(currentForm)),
      environment,
    );
    const stepErrors: Record<string, string> = {};
    for (const field of stepFields) {
      if (!nativelyInvalidFields.has(field) && domainErrors[field]) {
        stepErrors[field] = domainErrors[field];
      }
    }
    if (Object.keys(stepErrors).length > 0) {
      setFieldErrors((current) => ({ ...current, ...stepErrors }));
    }
    if (firstInvalid || Object.keys(stepErrors).length > 0) {
      if (Object.keys(stepErrors).length === 0 && firstInvalid) {
        firstInvalid.focus();
      } else {
        focusFirstInvalid(currentForm);
      }
      return;
    }
    const nextStep = Math.min(3, step + 1);
    setStep(nextStep);
    window.requestAnimationFrame(() => {
      sections.current[nextStep]?.querySelector<HTMLInputElement>("input")?.focus();
    });
  }

  function advanceOrEncrypt() {
    if (!hydrated || pending) return;
    if (step < 3) {
      continueForward();
      return;
    }
    const currentForm = form.current;
    if (!currentForm) return;
    if (!currentForm.checkValidity()) {
      focusFirstInvalid(currentForm);
      return;
    }
    const formData = new FormData(currentForm);
    const errors = validateWompiCredentialValues(credentialFormValues(formData), environment);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setStep(errors.accountName || errors.publicKey ? 1 : 2);
      focusFirstInvalid(currentForm);
      return;
    }
    setFieldErrors({});
    setConfirmError(undefined);
    startTransition(() => action(formData));
  }

  if (!pending && state.status === "success" && dismissedState !== state) {
    return (
      <div className="space-y-4 rounded-lg border border-success bg-card p-5">
        <FormMessage state={state} />
        <p className="text-sm text-muted-foreground">
          Los campos secretos se descartaron de esta vista. La credencial ya está disponible en el
          descriptor del ambiente.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDismissedState(state);
            setFieldErrors({});
            setConfirmError(undefined);
            setStep(1);
          }}
        >
          Conectar otra cuenta
        </Button>
      </div>
    );
  }

  return (
    <form
      ref={form}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        advanceOrEncrypt();
      }}
      className="min-w-0 space-y-5"
      aria-busy={pending}
      noValidate
    >
      {activeSummary ? (
        <div
          role="status"
          data-testid="wompi-active-credential-banner"
          className="space-y-1.5 rounded-xl border border-success/45 bg-card p-4 text-sm"
        >
          <p className="font-semibold text-foreground">
            Wompi ya está conectado en {environment} (clave v{activeSummary.keyVersion} · act.{" "}
            {activeSummary.updatedAtLabel})
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            Por seguridad de la bóveda cifrada, los campos siguientes aparecen vacíos y nunca
            muestran llaves guardadas. Usa «Probar conexión» arriba o rota los secretos desde{" "}
            <a
              href="/admin/integraciones?tab=credenciales"
              className="font-medium text-primary underline underline-offset-4"
            >
              Credenciales registradas
            </a>
            .
          </p>
        </div>
      ) : mfaStale ? (
        <div
          role="status"
          data-testid="wompi-mfa-stale-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/45 bg-card p-4 text-sm"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-foreground">
              Confirma tu autenticador para ver si Wompi ya está conectado en {environment}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              Por seguridad de la bóveda, los campos siempre aparecen vacíos y el estado activo se
              oculta cuando vence la verificación de 10 minutos.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hydrated}
            onClick={() => requestAdminMfaReauth()}
          >
            Confirmar código ahora
          </Button>
        </div>
      ) : null}
      <ol aria-label="Pasos para conectar Wompi" className="grid gap-2 sm:grid-cols-3">
        {wizardSteps.map((label, index) => {
          const number = index + 1;
          return (
            <li
              key={label}
              className="rounded-lg border border-border p-3 text-sm aria-current:border-primary aria-current:text-primary"
              aria-current={step === number ? "step" : undefined}
            >
              Paso {number}: {label}
            </li>
          );
        })}
      </ol>
      <fieldset
        ref={(node) => {
          sections.current[1] = node;
        }}
        hidden={step !== 1}
        className="min-w-0 space-y-4"
      >
        <legend className="mb-3 font-semibold">Identidad de la cuenta</legend>
        <IntegrationProviderGuide provider="wompi" environment={environment} compact />
        <CredentialField
          id="wompi-account"
          name="accountName"
          label="Nombre operativo de la cuenta"
          description="Identifica esta cuenta sin incluir correos, NIT, nombres de personas ni secretos."
          defaultValue={values?.accountName ?? ""}
          minLength={1}
          maxLength={120}
          showCounter
          disabled={pending}
          error={fieldErrors.accountName}
          onEdit={() => clearError("accountName")}
        />
        <CredentialField
          id="wompi-public-key"
          name="publicKey"
          label="Llave pública Wompi"
          description="Comienza con pub_test_ o pub_prod_. Debe coincidir con el ambiente y con las demás llaves."
          defaultValue={values?.publicKey ?? ""}
          minLength={20}
          maxLength={255}
          pattern="pub_(test|prod)_[A-Za-z0-9]+"
          patternMessage="Usa una llave pública Wompi con prefijo pub_test_ o pub_prod_."
          disabled={pending}
          error={fieldErrors.publicKey}
          onEdit={() => clearError("publicKey")}
        />
        <p className="rounded-lg bg-secondary/50 p-3 text-sm text-muted-foreground">
          Ambiente aislado: <strong>{environment}</strong>. Las llaves de prueba no se aceptan en
          PRD y las llaves productivas no se aceptan en LOCAL o STG.
        </p>
      </fieldset>
      <fieldset
        ref={(node) => {
          sections.current[2] = node;
        }}
        hidden={step !== 2}
        className="min-w-0 space-y-4"
      >
        <legend className="mb-3 font-semibold">Material secreto</legend>
        <CredentialField
          id="wompi-private-key"
          name="privateKey"
          label="Llave privada Wompi"
          description="Comienza con prv_test_ o prv_prod_ y debe usar el mismo modo que la llave pública."
          secret
          minLength={20}
          maxLength={255}
          pattern="prv_(test|prod)_[A-Za-z0-9]+"
          patternMessage="Usa una llave privada Wompi con prefijo prv_test_ o prv_prod_."
          disabled={pending}
          error={fieldErrors.privateKey}
          onEdit={() => clearError("privateKey")}
        />
        <CredentialField
          id="wompi-integrity"
          name="integritySecret"
          label="Secreto de integridad"
          description="Comienza con test_integrity_ o prod_integrity_, según el ambiente."
          secret
          minLength={20}
          maxLength={255}
          pattern="(test|prod)_integrity_[A-Za-z0-9]+"
          patternMessage="Usa el secreto de integridad emitido por Wompi para este modo."
          disabled={pending}
          error={fieldErrors.integritySecret}
          onEdit={() => clearError("integritySecret")}
        />
        <CredentialField
          id="wompi-events"
          name="eventsSecret"
          label="Secreto de eventos"
          description="Comienza con test_events_ o prod_events_, según el ambiente."
          secret
          minLength={20}
          maxLength={255}
          pattern="(test|prod)_events_[A-Za-z0-9]+"
          patternMessage="Usa el secreto de eventos emitido por Wompi para este modo."
          disabled={pending}
          error={fieldErrors.eventsSecret}
          onEdit={() => clearError("eventsSecret")}
        />
        <p className="text-xs text-muted-foreground">
          Estos tres valores se cifran con AES-256-GCM antes de persistirse. Nunca se muestran de
          nuevo ni se incluyen en descriptores o auditoría.
        </p>
      </fieldset>
      <fieldset
        ref={(node) => {
          sections.current[3] = node;
        }}
        hidden={step !== 3}
        className="min-w-0 space-y-4"
      >
        <legend className="mb-3 font-semibold">Revisión y cifrado</legend>
        <dl className="grid gap-3 rounded-lg bg-secondary/40 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Proveedor</dt>
            <dd className="font-medium">Wompi</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Ambiente</dt>
            <dd className="font-medium">{environment}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Secretos</dt>
            <dd className="font-medium">Llave privada, integridad y eventos listos para cifrar</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Protección</dt>
            <dd className="font-medium">AES-256-GCM · nonce único · AAD por cuenta y ambiente</dd>
          </div>
        </dl>
        <div className="space-y-2">
          <label className="flex items-start gap-3 text-sm">
            <input
              id="wompi-confirm"
              type="checkbox"
              required
              disabled={pending}
              aria-invalid={confirmError ? true : undefined}
              aria-describedby={confirmError ? "wompi-confirm-error" : undefined}
              onInvalid={() =>
                setConfirmError(
                  "Confirma que las llaves pertenecen a la cuenta y al ambiente seleccionados antes de guardar.",
                )
              }
              onChange={(event) => {
                if (event.currentTarget.checked) setConfirmError(undefined);
              }}
              className="mt-1 size-4 accent-primary"
            />
            <span>Confirmo que las llaves pertenecen a la cuenta y al ambiente seleccionados.</span>
          </label>
          {confirmError ? (
            <p
              id="wompi-confirm-error"
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {confirmError}
            </p>
          ) : null}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <div className="flex flex-wrap justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={step === 1 || pending}
          onClick={() => setStep((current) => Math.max(1, current - 1))}
        >
          Anterior
        </Button>
        <Button
          type="button"
          disabled={!hydrated || pending}
          onMouseDown={(event) => event.preventDefault()}
          onClick={advanceOrEncrypt}
        >
          {step < 3 ? "Continuar" : pending ? "Cifrando…" : "Cifrar y guardar credencial"}
        </Button>
      </div>
    </form>
  );
}

export function CredentialRotationForm({
  credential,
  guideHeadingLevel = "h4",
  idPrefix = "",
}: {
  readonly credential: IntegrationCredentialView;
  readonly guideHeadingLevel?: "h3" | "h4" | undefined;
  readonly idPrefix?: string | undefined;
}) {
  const [state, action, pending] = useActionState(
    rotateWompiCredentialWithReauth,
    initialActionState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const values = state.values;
  const clearError = (field: string) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };
  const hydrated = useHydrated();
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setFieldErrors({});
    }
  }, [state]);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        if (!form.checkValidity()) {
          focusFirstInvalid(form);
          return;
        }
        const formData = new FormData(form);
        const errors = validateWompiCredentialValues(
          credentialFormValues(formData),
          credential.environment,
          false,
        );
        if (Object.keys(errors).length > 0) {
          setFieldErrors(errors);
          focusFirstInvalid(form);
          return;
        }
        setFieldErrors({});
        startTransition(() => action(formData));
      }}
      className="min-w-0 space-y-4"
      aria-busy={pending}
    >
      <input type="hidden" name="credentialId" value={credential.id} />
      <IntegrationProviderGuide
        provider="wompi"
        environment={credential.environment}
        compact
        headingLevel={guideHeadingLevel}
      />
      <CredentialField
        id={`${idPrefix}public-${credential.id}`}
        name="publicKey"
        label="Nueva llave pública"
        defaultValue={values?.publicKey ?? ""}
        minLength={20}
        maxLength={255}
        pattern="pub_(test|prod)_[A-Za-z0-9]+"
        patternMessage="Usa una llave pública Wompi con prefijo pub_test_ o pub_prod_."
        disabled={pending}
        error={fieldErrors.publicKey}
        onEdit={() => clearError("publicKey")}
      />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <CredentialField
          id={`${idPrefix}private-${credential.id}`}
          name="privateKey"
          label="Nueva llave privada"
          secret
          minLength={20}
          maxLength={255}
          pattern="prv_(test|prod)_[A-Za-z0-9]+"
          patternMessage="Usa una llave privada Wompi con prefijo prv_test_ o prv_prod_."
          disabled={pending}
          error={fieldErrors.privateKey}
          onEdit={() => clearError("privateKey")}
        />
        <CredentialField
          id={`${idPrefix}integrity-${credential.id}`}
          name="integritySecret"
          label="Nuevo secreto de integridad"
          secret
          minLength={20}
          maxLength={255}
          pattern="(test|prod)_integrity_[A-Za-z0-9]+"
          patternMessage="Usa un secreto de integridad con prefijo test_integrity_ o prod_integrity_."
          disabled={pending}
          error={fieldErrors.integritySecret}
          onEdit={() => clearError("integritySecret")}
        />
        <CredentialField
          id={`${idPrefix}events-${credential.id}`}
          name="eventsSecret"
          label="Nuevo secreto de eventos"
          secret
          minLength={20}
          maxLength={255}
          pattern="(test|prod)_events_[A-Za-z0-9]+"
          patternMessage="Usa un secreto de eventos con prefijo test_events_ o prod_events_."
          disabled={pending}
          error={fieldErrors.eventsSecret}
          onEdit={() => clearError("eventsSecret")}
        />
      </div>
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Rotando…" : "Rotar secretos"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function TestCredentialConnectionForm({ credentialId }: { credentialId: string }) {
  const [state, action, pending] = useActionState(
    testIntegrationCredentialWithReauth,
    initialActionState,
  );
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
      className="space-y-3"
      aria-busy={pending}
    >
      <input type="hidden" name="credentialId" value={credentialId} />
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Probando conexión…" : "Probar conexión"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function ReencryptCredentialForm({ credentialId }: { credentialId: string }) {
  const [state, action, pending] = useActionState(
    reencryptCredentialWithReauth,
    initialActionState,
  );
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingFormDataRef = useRef<FormData | null>(null);
  return (
    <>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          pendingFormDataRef.current = new FormData(event.currentTarget);
          setConfirmOpen(true);
        }}
        className="space-y-3"
        aria-busy={pending}
      >
        <input type="hidden" name="credentialId" value={credentialId} />
        <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
          {pending ? "Recifrando…" : "Recifrar con clave activa"}
        </Button>
        <FormMessage state={state} />
      </form>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) pendingFormDataRef.current = null;
          setConfirmOpen(nextOpen);
        }}
        title="Recifrar credencial con clave activa"
        description="La credencial se volverá a cifrar con la versión de clave activa del ambiente usando un nonce nuevo. No se contactará al proveedor ni cambiarán los secretos."
        confirmLabel="Confirmar recifrado"
        tone="primary"
        busy={pending}
        onConfirm={() => {
          const data = pendingFormDataRef.current;
          pendingFormDataRef.current = null;
          setConfirmOpen(false);
          if (data) startTransition(() => action(data));
        }}
      />
    </>
  );
}

export function RevokeCredentialForm({ credentialId }: { credentialId: string }) {
  const [state, action, pending] = useActionState(revokeCredentialWithReauth, initialActionState);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingFormDataRef = useRef<FormData | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [state]);
  return (
    <>
      <form
        ref={formRef}
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const form = event.currentTarget;
          if (!form.checkValidity()) {
            focusFirstInvalid(form);
            return;
          }
          pendingFormDataRef.current = new FormData(form);
          setConfirmOpen(true);
        }}
        className="space-y-3"
        aria-busy={pending}
      >
        <input type="hidden" name="credentialId" value={credentialId} />
        <CredentialField
          id={`confirmation-${credentialId}`}
          name="confirmation"
          label="Confirmación irreversible"
          description="Escribe REVOCAR en mayúsculas. La revocación impide nuevas operaciones con esta credencial."
          minLength={7}
          maxLength={7}
          pattern="REVOCAR"
          patternMessage="Escribe REVOCAR en mayúsculas para confirmar."
          disabled={pending}
        />
        <Button type="submit" variant="destructive" size="sm" disabled={!hydrated || pending}>
          {pending ? "Revocando…" : "Revocar credencial"}
        </Button>
        <FormMessage state={state} />
      </form>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) pendingFormDataRef.current = null;
          setConfirmOpen(nextOpen);
        }}
        title="Revocar credencial de forma irreversible"
        description="Esta acción bloquea de inmediato nuevas operaciones con esta credencial en el ambiente activo y no se puede deshacer."
        confirmLabel="Confirmar revocación"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          const data = pendingFormDataRef.current;
          pendingFormDataRef.current = null;
          setConfirmOpen(false);
          if (data) startTransition(() => action(data));
        }}
      />
    </>
  );
}
