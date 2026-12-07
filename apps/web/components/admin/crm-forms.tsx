"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import {
  InlineField,
  InlineTextarea,
  submitValidatedForm,
} from "@/components/admin/crm-b2b-fields";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import {
  ColombianNitInput,
  ColombianPhoneInput,
  TitleCaseInput,
  ValidatedEmailInput,
} from "@/components/forms";
import { FieldShell, fieldDescribedBy } from "@/components/forms/field-shell";
import { normalizeTitleCase } from "@/components/forms/identity-utils";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  archiveCrmOrganizationAction,
  createCrmActivityAction,
  createCrmContactAction,
  createCrmOrganizationAction,
  createCrmTaskAction,
  detectCrmDuplicatesAction,
  mergeCrmContactsAction,
  rejectCrmMergeAction,
  reverseCrmMergeAction,
  suppressCrmContactAction,
  updateCrmContactAction,
  updateCrmOrganizationAction,
  updateCrmTaskAction,
  verifyCrmContactAction,
} from "@/lib/actions/admin-crm";
import {
  contactChannelsError,
  crmDocumentFieldError,
  localDateTimeError,
  sanitizeCrmDocumentInput,
  textFieldError,
} from "@/lib/crm-b2b-validation";
import { useHydrated } from "@/lib/use-hydrated";

function useResetOnSuccess(
  state: ActionState,
  formRef: React.RefObject<HTMLFormElement | null>,
  enabled = true,
) {
  const handled = useRef<ActionState | null>(null);
  useEffect(() => {
    if (enabled && state.status === "success" && handled.current !== state) {
      handled.current = state;
      formRef.current?.reset();
    }
  }, [enabled, formRef, state]);
}

function useResetKeyOnSuccess(state: ActionState, enabled = true): number {
  const [resetKey, setResetKey] = useState(0);
  const handled = useRef<ActionState | null>(null);
  useEffect(() => {
    if (enabled && state.status === "success" && handled.current !== state) {
      handled.current = state;
      setResetKey((current) => current + 1);
    }
  }, [enabled, state]);
  return resetKey;
}

function submitWithTransition(
  event: React.FormEvent<HTMLFormElement>,
  action: (formData: FormData) => void,
  pending: boolean,
  hydrated: boolean,
  validate?: (form: HTMLFormElement) => string | undefined,
) {
  submitValidatedForm(event, action, pending, validate, hydrated);
}

function Field({
  id,
  name,
  label,
  value = "",
  required = false,
  minLength,
  maxLength,
  type = "text",
  disabled = false,
  description,
  validator,
  normalizeOnBlur,
  className,
}: {
  id: string;
  name: string;
  label: string;
  value?: string | undefined;
  required?: boolean;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  type?: "text" | "datetime-local";
  disabled?: boolean;
  description?: string | undefined;
  validator?: ((value: string) => string | undefined) | undefined;
  normalizeOnBlur?: ((value: string) => string) | undefined;
  className?: string | undefined;
}) {
  return (
    <InlineField
      id={id}
      name={name}
      label={label}
      defaultValue={value}
      required={required}
      minLength={minLength}
      maxLength={maxLength}
      type={type}
      disabled={disabled}
      description={description}
      validator={validator}
      normalizeOnBlur={normalizeOnBlur}
      className={className}
    />
  );
}

export function CrmOrganizationForm({
  organizations,
}: {
  organizations: Array<{
    id: string;
    legalName: string;
    commercialName: string | null;
    taxId: string;
    version: number;
  }>;
}) {
  const hydrated = useHydrated();
  const [createState, createAction, creating] = useActionState(
    createCrmOrganizationAction,
    initialActionState,
  );
  const resetKey = useResetKeyOnSuccess(createState);
  return (
    <div className="space-y-4">
      <form
        key={resetKey}
        method="post"
        noValidate
        onSubmit={(event) => submitWithTransition(event, createAction, creating, hydrated)}
        aria-busy={creating}
        className="grid min-w-0 gap-4 rounded-xl border border-border p-4 lg:grid-cols-3"
      >
        <InlineField
          id="org-legal"
          name="legalName"
          label="Razón social"
          defaultValue={createState.values?.legalName}
          required
          minLength={2}
          maxLength={200}
          disabled={creating}
          normalizeOnBlur={normalizeTitleCase}
          validator={(value) =>
            textFieldError(value, {
              label: "la razón social",
              required: true,
              minLength: 2,
              maxLength: 200,
            })
          }
        />
        <InlineField
          id="org-commercial"
          name="commercialName"
          label="Nombre comercial (opcional)"
          defaultValue={createState.values?.commercialName}
          minLength={2}
          maxLength={200}
          disabled={creating}
          normalizeOnBlur={normalizeTitleCase}
          validator={(value) =>
            textFieldError(value, {
              label: "el nombre comercial",
              minLength: 2,
              maxLength: 200,
            })
          }
        />
        <ColombianNitInput
          id="org-tax"
          name="taxId"
          label="NIT (opcional)"
          defaultValue={createState.values?.taxId}
          description="Incluye el dígito de verificación DIAN; se calcula al salir del campo si ingresas solo la base."
          optional
          disabled={creating}
        />
        <div className="lg:col-span-3">
          <Button type="submit" disabled={!hydrated || creating}>
            {creating ? "Guardando…" : "Crear organización"}
          </Button>
        </div>
        <div className="lg:col-span-3">
          <FormMessage state={createState} />
        </div>
      </form>
      {organizations.map((organization) => (
        <OrganizationEditor key={organization.id} organization={organization} />
      ))}
    </div>
  );
}

function OrganizationEditor({
  organization,
}: {
  organization: {
    id: string;
    legalName: string;
    commercialName: string | null;
    taxId: string;
    version: number;
  };
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(updateCrmOrganizationAction, initialActionState);
  const [archiveState, archiveAction, archiving] = useActionState(
    archiveCrmOrganizationAction,
    initialActionState,
  );
  const [clearTaxId, setClearTaxId] = useState(false);
  const [taxInputKey, setTaxInputKey] = useState(0);
  const [pendingOrgArchive, setPendingOrgArchive] = useState<FormData | null>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      setClearTaxId(false);
      setTaxInputKey((current) => current + 1);
    }
  }, [state]);
  return (
    <details className="min-w-0 rounded-xl border border-border p-4">
      <summary className="cursor-pointer font-medium break-words">
        {organization.legalName} · {organization.taxId}
      </summary>
      <form
        method="post"
        noValidate
        onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
        aria-busy={pending}
        className="mt-4 grid min-w-0 gap-4 lg:grid-cols-3"
      >
        <input type="hidden" name="organizationId" value={organization.id} />
        <input type="hidden" name="expectedVersion" value={organization.version} />
        <InlineField
          id={`legal-${organization.id}`}
          name="legalName"
          label="Razón social"
          defaultValue={state.values?.legalName ?? organization.legalName}
          required
          minLength={2}
          maxLength={200}
          disabled={pending}
          normalizeOnBlur={normalizeTitleCase}
          validator={(value) =>
            textFieldError(value, {
              label: "la razón social",
              required: true,
              minLength: 2,
              maxLength: 200,
            })
          }
        />
        <InlineField
          id={`commercial-${organization.id}`}
          name="commercialName"
          label="Nombre comercial (opcional)"
          defaultValue={state.values?.commercialName ?? organization.commercialName ?? ""}
          minLength={2}
          maxLength={200}
          disabled={pending}
          normalizeOnBlur={normalizeTitleCase}
          validator={(value) =>
            textFieldError(value, {
              label: "el nombre comercial",
              minLength: 2,
              maxLength: 200,
            })
          }
        />
        <ColombianNitInput
          key={taxInputKey}
          id={`tax-${organization.id}`}
          name="taxId"
          label="Nuevo NIT (opcional)"
          defaultValue={state.values?.taxId}
          description="Déjalo vacío para conservar el actual. El dígito de verificación DIAN se valida antes de guardar."
          optional
          disabled={pending || clearTaxId}
        />
        <label className="flex items-center gap-2 text-xs text-muted-foreground lg:col-span-3">
          <input
            type="checkbox"
            name="clearTaxId"
            value="1"
            checked={clearTaxId}
            onChange={(event) => setClearTaxId(event.target.checked)}
            disabled={pending}
            className="size-4 rounded border-input accent-primary"
          />
          Eliminar el NIT actual al guardar
        </label>
        <div className="flex gap-2 lg:col-span-3">
          <Button type="submit" size="sm" disabled={!hydrated || pending}>
            {pending ? "Guardando…" : "Actualizar"}
          </Button>
        </div>
        <div className="lg:col-span-3">
          <FormMessage state={state} />
        </div>
      </form>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || archiving) return;
          setPendingOrgArchive(new FormData(event.currentTarget));
        }}
        aria-busy={archiving}
        className="mt-3"
      >
        <input type="hidden" name="organizationId" value={organization.id} />
        <input type="hidden" name="expectedVersion" value={organization.version} />
        <Button type="submit" size="sm" variant="outline" disabled={!hydrated || archiving}>
          {archiving ? "Archivando…" : "Archivar si no tiene contactos activos"}
        </Button>
        <FormMessage state={archiveState} />
        <AdminConfirmDialog
          open={pendingOrgArchive !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingOrgArchive(null);
          }}
          title="Confirmar archivo de organización"
          description="La organización dejará de estar activa si no tiene contactos activos vinculados."
          confirmLabel="Archivar organización"
          tone="destructive"
          busy={archiving}
          onConfirm={() => {
            if (!pendingOrgArchive || archiving) return;
            const nextFormData = pendingOrgArchive;
            setPendingOrgArchive(null);
            startTransition(() => archiveAction(nextFormData));
          }}
        />
      </form>
    </details>
  );
}

interface CrmContactFormProps {
  readonly organizations: Array<{ id: string; legalName: string }>;
  readonly contact?: { id: string; version: number; organizationId: string | null } | undefined;
}

export function CrmContactForm({ organizations, contact }: CrmContactFormProps) {
  const [state, action, pending] = useActionState(
    contact ? updateCrmContactAction : createCrmContactAction,
    initialActionState,
  );
  const resetKey = useResetKeyOnSuccess(state, !contact);
  return (
    <CrmContactFields
      key={resetKey}
      organizations={organizations}
      contact={contact}
      state={state}
      action={action}
      pending={pending}
      resetKey={resetKey}
    />
  );
}

function CrmContactFields({
  organizations,
  contact,
  state,
  action,
  pending,
  resetKey,
}: CrmContactFormProps & {
  readonly state: ActionState;
  readonly action: (formData: FormData) => void;
  readonly pending: boolean;
  readonly resetKey: number;
}) {
  const hydrated = useHydrated();
  const prefix = contact ? `edit-${contact.id}` : "new-contact";
  const emailId = `${prefix}-email`;
  const phoneId = `${prefix}-phone`;
  const [email, setEmail] = useState(state.values?.email ?? "");
  const [phone, setPhone] = useState(state.values?.phoneE164 ?? "");
  const [phoneHasRawText, setPhoneHasRawText] = useState(() =>
    Boolean(state.values?.phoneE164?.trim()),
  );
  const [submitted, setSubmitted] = useState(false);
  const missingChannels = !email.trim() && !phone.trim() && !phoneHasRawText;
  const channelsError =
    submitted && missingChannels ? contactChannelsError(email, phone) : undefined;

  function syncPhoneRawText() {
    window.requestAnimationFrame(() => {
      const element = document.getElementById(phoneId);
      if (element instanceof HTMLInputElement) {
        setPhoneHasRawText(element.value.trim().length > 0);
      }
    });
  }

  return (
    <form
      key={`${prefix}-${resetKey}`}
      method="post"
      noValidate
      onSubmit={(event) => {
        const phoneElement = document.getElementById(phoneId);
        const hasRawPhone =
          (phoneElement instanceof HTMLInputElement && phoneElement.value.trim().length > 0) ||
          Boolean(phone.trim());
        setPhoneHasRawText(hasRawPhone);
        const noChannels = !email.trim() && !hasRawPhone;
        setSubmitted(true);
        submitWithTransition(event, action, pending, hydrated, () =>
          noChannels ? emailId : undefined,
        );
      }}
      aria-busy={pending}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
    >
      {contact ? (
        <>
          <input type="hidden" name="contactId" value={contact.id} />
          <input type="hidden" name="expectedVersion" value={contact.version} />
        </>
      ) : null}
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${prefix}-organization`}>Organización</Label>
        <Select
          id={`${prefix}-organization`}
          name="organizationId"
          defaultValue={state.values?.organizationId ?? contact?.organizationId ?? ""}
          disabled={pending}
        >
          <option value="">Sin organización</option>
          {organizations.map((organization) => (
            <option key={organization.id} value={organization.id}>
              {organization.legalName}
            </option>
          ))}
        </Select>
      </div>
      <TitleCaseInput
        id={`${prefix}-given`}
        name="givenName"
        label={contact ? "Reingresa los nombres" : "Nombres"}
        defaultValue={state.values?.givenName}
        required
        maxLength={100}
        disabled={pending}
      />
      <TitleCaseInput
        id={`${prefix}-family`}
        name="familyName"
        label={contact ? "Reingresa los apellidos" : "Apellidos"}
        defaultValue={state.values?.familyName}
        required
        maxLength={100}
        disabled={pending}
      />
      <ValidatedEmailInput
        id={emailId}
        name="email"
        label={contact ? "Reingresa el correo" : "Correo (opcional si hay teléfono)"}
        defaultValue={state.values?.email}
        optional
        error={channelsError}
        onValueChange={setEmail}
        disabled={pending}
      />
      <div
        className="min-w-0"
        onInput={(event) => {
          if (event.target instanceof HTMLInputElement && event.target.id === phoneId) {
            setPhoneHasRawText(event.target.value.trim().length > 0);
          }
        }}
        onPaste={syncPhoneRawText}
        onDrop={syncPhoneRawText}
      >
        <ColombianPhoneInput
          id={phoneId}
          name="phoneE164"
          label={contact ? "Reingresa el teléfono colombiano" : "Teléfono (opcional si hay correo)"}
          defaultValue={state.values?.phoneE164}
          optional
          onValueChange={(next) => {
            setPhone(next);
            if (next.trim()) setPhoneHasRawText(true);
          }}
          disabled={pending}
        />
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Ingresa al menos un canal. Los valores actuales permanecen enmascarados y no se devuelven al
        navegador.
      </p>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : contact ? "Actualizar contacto" : "Crear contacto"}
        </Button>
      </div>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CrmVerificationForm({
  contactId,
  version,
}: {
  contactId: string;
  version: number;
}) {
  const [state, action, pending] = useActionState(verifyCrmContactAction, initialActionState);
  const resetKey = useResetKeyOnSuccess(state);
  return (
    <CrmVerificationFields
      key={resetKey}
      contactId={contactId}
      version={version}
      state={state}
      action={action}
      pending={pending}
      resetKey={resetKey}
    />
  );
}

function CrmVerificationFields({
  contactId,
  version,
  state,
  action,
  pending,
  resetKey,
}: {
  readonly contactId: string;
  readonly version: number;
  readonly state: ActionState;
  readonly action: (formData: FormData) => void;
  readonly pending: boolean;
  readonly resetKey: number;
}) {
  const hydrated = useHydrated();
  const [level, setLevel] = useState(state.values?.level ?? "SINGLE_CHANNEL_VERIFIED");
  const documentRequired = level === "IDENTITY_VERIFIED";
  const [documentValue, setDocumentValue] = useState(() =>
    documentRequired ? sanitizeCrmDocumentInput(state.values?.document ?? "") : "",
  );
  const [documentTouched, setDocumentTouched] = useState(false);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const documentError = documentRequired ? crmDocumentFieldError(documentValue, true) : undefined;
  const visibleDocumentError =
    documentRequired && (documentTouched || documentValue) ? documentError : undefined;
  const documentDescription = documentRequired
    ? "Obligatorio para registrar la verificación documental (5 a 30 letras, números, puntos o guiones)."
    : "Se habilita como obligatorio al elegir el nivel documental.";
  const documentDescribedBy = fieldDescribedBy("verification-document", true, visibleDocumentError);
  useNativeValidity(documentInputRef, documentError);

  function applyPastedDocument(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !/^[A-Za-z0-9.-]+$/.test(trimmed)) return;
    const candidate = valueWithInsertedText(input, trimmed.toUpperCase());
    setDocumentValue(sanitizeCrmDocumentInput(candidate));
  }

  return (
    <form
      key={resetKey}
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      aria-busy={pending}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
    >
      <input type="hidden" name="contactId" value={contactId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <div className="space-y-2">
        <Label htmlFor="verification-level">Nivel a verificar</Label>
        <Select
          id="verification-level"
          name="level"
          value={level}
          onChange={(event) => {
            const nextLevel = event.target.value;
            setLevel(nextLevel);
            if (nextLevel !== "IDENTITY_VERIFIED") {
              setDocumentValue("");
              setDocumentTouched(false);
            }
          }}
          disabled={pending}
        >
          <option value="SINGLE_CHANNEL_VERIFIED">Un canal</option>
          <option value="DUAL_CHANNEL_VERIFIED">Correo y teléfono</option>
          <option value="IDENTITY_VERIFIED">Identidad documental</option>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="verification-channel">Canal, si es individual</Label>
        <Select
          id="verification-channel"
          name="channel"
          defaultValue={state.values?.channel ?? "EMAIL"}
          disabled={pending || level !== "SINGLE_CHANNEL_VERIFIED"}
        >
          <option value="EMAIL">Correo</option>
          <option value="PHONE">Teléfono</option>
        </Select>
      </div>
      <FieldShell
        id="verification-document"
        label="Documento revisado"
        description={documentDescription}
        required={documentRequired}
        error={visibleDocumentError}
        className="sm:col-span-2"
      >
        <Input
          ref={documentInputRef}
          id="verification-document"
          name="document"
          type="text"
          value={documentRequired ? documentValue : ""}
          required={documentRequired}
          disabled={pending || !documentRequired}
          maxLength={30}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={visibleDocumentError ? true : undefined}
          aria-describedby={documentDescribedBy}
          onChange={(event) => {
            setDocumentValue(sanitizeCrmDocumentInput(event.target.value));
          }}
          onKeyDown={(event) => rejectInvalidKey(event, /^[A-Za-z0-9.-]$/)}
          onPaste={(event) => {
            event.preventDefault();
            applyPastedDocument(event.currentTarget, pastedText(event));
          }}
          onDrop={(event) => {
            event.preventDefault();
            applyPastedDocument(event.currentTarget, droppedText(event));
          }}
          onBlur={() => {
            setDocumentTouched(true);
            setDocumentValue((current) => sanitizeCrmDocumentInput(current));
          }}
          onInvalid={() => setDocumentTouched(true)}
        />
      </FieldShell>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Verificando…" : "Registrar verificación con MFA"}
        </Button>
      </div>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CrmDetectDuplicatesForm({ contactId }: { contactId?: string }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(detectCrmDuplicatesAction, initialActionState);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      aria-busy={pending}
      className="space-y-2"
    >
      {contactId ? <input type="hidden" name="contactId" value={contactId} /> : null}
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Analizando…" : "Detectar duplicados"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CrmMergeForm({
  candidateId,
  version,
  sourceVersion,
  targetVersion,
  status,
}: {
  candidateId: string;
  version: number;
  sourceVersion: number;
  targetVersion: number;
  status: "PENDING" | "MERGED";
}) {
  const hydrated = useHydrated();
  const [mergeState, mergeAction, merging] = useActionState(
    mergeCrmContactsAction,
    initialActionState,
  );
  const [rejectState, rejectAction, rejecting] = useActionState(
    rejectCrmMergeAction,
    initialActionState,
  );
  const [reverseState, reverseAction, reversing] = useActionState(
    reverseCrmMergeAction,
    initialActionState,
  );
  const [lastIntent, setLastIntent] = useState<"primary" | "reject">("primary");
  const [pendingMergeConfirm, setPendingMergeConfirm] = useState<{
    readonly formData: FormData;
    readonly intent: "merge" | "reverse" | "reject";
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const state = status === "PENDING" ? mergeState : reverseState;
  useResetOnSuccess(state, formRef);
  useResetOnSuccess(rejectState, formRef);
  const busy = merging || rejecting || reversing;
  const activeMessageState = status === "PENDING" && lastIntent === "reject" ? rejectState : state;
  return (
    <div className="space-y-3">
      <form
        ref={formRef}
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || busy) return;
          const form = event.currentTarget;
          if (!form.checkValidity()) {
            const firstInvalid = form.querySelector<HTMLElement>(
              "input:invalid, select:invalid, textarea:invalid",
            );
            firstInvalid?.focus();
            form.reportValidity();
            return;
          }
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const isReject = submitter?.getAttribute("data-intent") === "reject";
          setLastIntent(isReject ? "reject" : "primary");
          setPendingMergeConfirm({
            formData: new FormData(form),
            intent: isReject ? "reject" : status === "PENDING" ? "merge" : "reverse",
          });
        }}
        aria-busy={busy}
        className="space-y-3"
      >
        <input type="hidden" name="candidateId" value={candidateId} />
        <input type="hidden" name="expectedVersion" value={version} />
        <input type="hidden" name="expectedSourceVersion" value={sourceVersion} />
        <input type="hidden" name="expectedTargetVersion" value={targetVersion} />
        <InlineTextarea
          id={`merge-note-${candidateId}`}
          name="note"
          label="Justificación obligatoria"
          defaultValue={state.values?.note ?? rejectState.values?.note ?? ""}
          minLength={10}
          maxLength={500}
          required
          disabled={busy}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={!hydrated || busy}>
            {merging
              ? "Fusionando…"
              : reversing
                ? "Revirtiendo…"
                : status === "PENDING"
                  ? "Fusionar con MFA"
                  : "Revertir fusión con MFA"}
          </Button>
          {status === "PENDING" ? (
            <Button
              type="submit"
              data-intent="reject"
              size="sm"
              variant="outline"
              disabled={!hydrated || busy}
            >
              {rejecting ? "Rechazando…" : "Rechazar candidata"}
            </Button>
          ) : null}
        </div>
        <FormMessage state={activeMessageState} />
        <AdminConfirmDialog
          open={pendingMergeConfirm !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingMergeConfirm(null);
          }}
          title={
            pendingMergeConfirm?.intent === "merge"
              ? "Confirmar fusión de contactos"
              : pendingMergeConfirm?.intent === "reverse"
                ? "Confirmar reversa de fusión"
                : "Confirmar rechazo de candidata"
          }
          description={
            pendingMergeConfirm?.intent === "merge"
              ? "Se consolidarán las identidades, actividades y tareas del contacto origen en el contacto destino conservando instantánea reversible y auditoría Anillo 1."
              : pendingMergeConfirm?.intent === "reverse"
                ? "Se restaurará el linaje anterior usando la instantánea sellada y las versiones optimistas actuales."
                : "La candidata de duplicado quedará marcada como rechazada con tu justificación."
          }
          confirmLabel={
            pendingMergeConfirm?.intent === "merge"
              ? "Confirmar fusión"
              : pendingMergeConfirm?.intent === "reverse"
                ? "Confirmar reversa"
                : "Rechazar candidata"
          }
          tone={pendingMergeConfirm?.intent === "reject" ? "destructive" : "primary"}
          busy={busy}
          onConfirm={() => {
            if (!pendingMergeConfirm || busy) return;
            const { formData, intent } = pendingMergeConfirm;
            setPendingMergeConfirm(null);
            const nextAction =
              intent === "reject" ? rejectAction : intent === "merge" ? mergeAction : reverseAction;
            startTransition(() => nextAction(formData));
          }}
        />
      </form>
    </div>
  );
}

export function CrmActivityForm({ contactId }: { contactId: string }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createCrmActivityAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  useResetOnSuccess(state, formRef);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      aria-busy={pending}
      className="space-y-4"
    >
      <input type="hidden" name="contactId" value={contactId} />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="activity-kind">Tipo</Label>
          <Select
            id="activity-kind"
            name="kind"
            defaultValue={state.values?.kind ?? "NOTE"}
            disabled={pending}
          >
            <option value="NOTE">Nota</option>
            <option value="CALL">Llamada</option>
            <option value="EMAIL">Correo</option>
            <option value="MEETING">Reunión</option>
          </Select>
        </div>
        <Field
          id="activity-subject"
          name="subject"
          label="Asunto (opcional)"
          value={state.values?.subject}
          maxLength={200}
          disabled={pending}
        />
      </div>
      <InlineTextarea
        id="activity-body"
        name="body"
        label="Detalle de la actividad"
        defaultValue={state.values?.body ?? ""}
        minLength={1}
        maxLength={5000}
        required
        disabled={pending}
      />
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Registrando…" : "Añadir actividad"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CrmTaskForm({
  contactId,
  assignees,
  task,
}: {
  contactId: string;
  assignees: Array<{ id: string; displayName: string }>;
  task?: {
    id: string;
    version: number;
    title: string;
    description: string | null;
    status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
    priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
    dueAt: string;
    assignedToAdminUserId: string | null;
  };
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    task ? updateCrmTaskAction : createCrmTaskAction,
    initialActionState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  useResetOnSuccess(state, formRef, !task);
  const prefix = task ? `task-${task.id}` : "new-task";
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      aria-busy={pending}
      className="grid min-w-0 gap-4 sm:grid-cols-2"
    >
      <input type="hidden" name="contactId" value={contactId} />
      {task ? (
        <>
          <input type="hidden" name="taskId" value={task.id} />
          <input type="hidden" name="expectedVersion" value={task.version} />
        </>
      ) : null}
      <Field
        id={`${prefix}-title`}
        name="title"
        label="Título"
        value={state.values?.title ?? task?.title}
        required
        minLength={2}
        maxLength={160}
        disabled={pending}
        className="sm:col-span-2"
      />
      <InlineTextarea
        id={`${prefix}-description`}
        name="description"
        label="Descripción (opcional)"
        defaultValue={state.values?.description ?? task?.description ?? ""}
        maxLength={5000}
        disabled={pending}
        className="sm:col-span-2"
      />
      <Field
        id={`${prefix}-due`}
        name="dueAt"
        label="Vencimiento (hora de Colombia)"
        value={state.values?.dueAt ?? task?.dueAt}
        type="datetime-local"
        required
        disabled={pending}
        validator={(value) => localDateTimeError(value, "el vencimiento")}
      />
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-assignee`}>Responsable</Label>
        <Select
          id={`${prefix}-assignee`}
          name="assignedToAdminUserId"
          defaultValue={state.values?.assignedToAdminUserId ?? task?.assignedToAdminUserId ?? ""}
          disabled={pending}
        >
          <option value="">Sin asignar</option>
          {assignees.map((assignee) => (
            <option key={assignee.id} value={assignee.id}>
              {assignee.displayName}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}-priority`}>Prioridad</Label>
        <Select
          id={`${prefix}-priority`}
          name="priority"
          defaultValue={state.values?.priority ?? task?.priority ?? "NORMAL"}
          disabled={pending}
        >
          <option value="LOW">Baja</option>
          <option value="NORMAL">Normal</option>
          <option value="HIGH">Alta</option>
          <option value="URGENT">Urgente</option>
        </Select>
      </div>
      {task ? (
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-status`}>Estado</Label>
          <Select
            id={`${prefix}-status`}
            name="status"
            defaultValue={state.values?.status ?? task.status}
            disabled={pending}
          >
            <option value="PENDING">Pendiente</option>
            <option value="IN_PROGRESS">En curso</option>
            <option value="COMPLETED">Completada</option>
            <option value="CANCELLED">Cancelada</option>
          </Select>
        </div>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : task ? "Actualizar tarea" : "Crear tarea"}
        </Button>
      </div>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function CrmSuppressionForm({ contactId, version }: { contactId: string; version: number }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(suppressCrmContactAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  useResetOnSuccess(state, formRef);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitWithTransition(event, action, pending, hydrated)}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-destructive p-4"
    >
      <input type="hidden" name="contactId" value={contactId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <div className="space-y-2">
        <Label htmlFor="suppression-reason">Fundamento de supresión</Label>
        <Select
          id="suppression-reason"
          name="reason"
          defaultValue={state.values?.reason ?? "DATA_SUBJECT_REQUEST"}
          disabled={pending}
        >
          <option value="DATA_SUBJECT_REQUEST">Solicitud del titular</option>
          <option value="RETENTION_EXPIRED">Retención vencida</option>
          <option value="OPERATIONAL_REVIEW">Revisión operativa</option>
        </Select>
      </div>
      <Field
        id="suppression-confirmation"
        name="confirmation"
        label="Escribe SUPRIMIR CONTACTO"
        value={state.values?.confirmation}
        required
        maxLength={18}
        disabled={pending}
        validator={(value) =>
          value === "SUPRIMIR CONTACTO"
            ? undefined
            : "Escribe exactamente SUPRIMIR CONTACTO, en mayúsculas y sin espacios adicionales."
        }
      />
      <p className="text-sm text-muted-foreground">
        Se bloquea si existen tareas, fusiones u obligaciones abiertas. La anonimización es
        irreversible y redacta el linaje y las actividades.
      </p>
      <Button type="submit" variant="destructive" disabled={!hydrated || pending}>
        {pending ? "Anonimizando…" : "Suprimir con MFA"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
