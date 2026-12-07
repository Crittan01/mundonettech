"use client";

import { startTransition, useActionState, useMemo, useState, type FormEvent } from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import {
  ColombianDocumentInput,
  ColombianPhoneInput,
  DaneCombobox,
  TitleCaseInput,
  type ColombianDocumentType,
  type DaneOption,
} from "@/components/forms";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteAddressAction,
  anonymizeAccountAction,
  saveAddressAction,
  updateProfileAction,
} from "@/lib/actions/account";
import { initialActionState, type ActionState } from "@/lib/action-state";

export const ACCOUNT_CONFIRMATION = "ELIMINAR MI CUENTA";

function sanitizeNumericValue(value: string, maximum: number): string {
  return value.replace(/\D/g, "").slice(0, maximum);
}

function rejectInvalidBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (data && !/^[0-9]+$/.test(data)) event.preventDefault();
}

export function accountTextError(
  value: string,
  minimum: number,
  maximum: number,
  label: string,
  optional = false,
): string | undefined {
  const length = value.trim().length;
  if (length === 0) return optional ? undefined : `Completa ${label}.`;
  if (length < minimum) return `${label} debe tener al menos ${minimum} caracteres.`;
  if (length > maximum) return `${label} no puede superar ${maximum} caracteres.`;
  return undefined;
}

const accountDocumentTypes = ["CC", "NIT", "CE", "TI", "PP"] as const;

export function accountDocumentPairError(
  documentType: ColombianDocumentType | "",
  documentNumber: string,
  typeTouched: boolean,
): string | undefined {
  if (!documentType && !documentNumber) return undefined;
  if (!documentType && documentNumber) {
    return "Selecciona el tipo de documento.";
  }
  if (!documentNumber) {
    return typeTouched || documentType
      ? "Ingresa el número de documento o deja ambos campos vacíos."
      : undefined;
  }
  if (
    (documentType === "CE" || documentType === "PP") &&
    !/^[A-Z0-9]{3,30}$/.test(documentNumber)
  ) {
    return "Usa de 3 a 30 letras o números, sin espacios ni símbolos.";
  }
  return undefined;
}

export function accountPostalCodeError(value: string): string | undefined {
  return value === "" || /^\d{6}$/.test(value)
    ? undefined
    : "El código postal debe tener exactamente 6 dígitos.";
}

export function accountConfirmationError(value: string): string | undefined {
  return value === ACCOUNT_CONFIRMATION
    ? undefined
    : `Escribe exactamente ${ACCOUNT_CONFIRMATION} en mayúsculas.`;
}

export function accountCharacterCountLabel(value: string, maximum: number): string {
  return `${value.length} de ${maximum} caracteres`;
}

function firstServerError(
  state: ActionState,
  field: string,
  currentValue: string,
): string | undefined {
  const snapshotValue = state.values?.[field];
  if (snapshotValue !== undefined && snapshotValue !== currentValue) return undefined;
  return state.fieldErrors?.[field]?.[0];
}

function CharacterCounter({ id, value, maximum }: { id: string; value: string; maximum: number }) {
  return (
    <p id={id} className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
      {accountCharacterCountLabel(value, maximum)}
    </p>
  );
}

function firstInvalidControlInDom(
  form: HTMLFormElement,
  customInvalidIds: readonly string[],
): HTMLElement | null {
  const candidates: HTMLElement[] = [];
  for (const id of customInvalidIds) {
    const element = document.getElementById(id);
    if (element && form.contains(element)) candidates.push(element);
  }
  const nativeInvalid = form.querySelector<HTMLElement>(":invalid");
  if (nativeInvalid && !candidates.includes(nativeInvalid)) {
    candidates.push(nativeInvalid);
  }
  if (candidates.length <= 1) return candidates[0] ?? null;
  candidates.sort((left, right) => {
    const position = left.compareDocumentPosition(right);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
  return candidates[0] ?? null;
}

function submitValidatedForm(
  event: FormEvent<HTMLFormElement>,
  pending: boolean,
  errors: Readonly<Record<string, string | undefined>>,
  dispatch: (formData: FormData) => void,
  markTouched?: () => void,
): void {
  event.preventDefault();
  if (pending) return;
  const form = event.currentTarget;
  const nativeValid = form.checkValidity();
  const customInvalidIds = Object.entries(errors)
    .filter(([, error]) => Boolean(error))
    .map(([id]) => id);
  if (customInvalidIds.length > 0 || !nativeValid) {
    markTouched?.();
    window.requestAnimationFrame(() => {
      firstInvalidControlInDom(form, customInvalidIds)?.focus();
    });
    return;
  }
  const formData = new FormData(form);
  startTransition(() => dispatch(formData));
}

function ValidatedTextInput({
  id,
  name,
  label,
  value,
  minimum = 0,
  maximum,
  optional = false,
  hint,
  autoComplete,
  inputMode,
  showCounter = false,
  touched,
  disabled,
  error,
  serverError,
  onChange,
  onBlur,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly minimum?: number;
  readonly maximum: number;
  readonly optional?: boolean;
  readonly hint?: string;
  readonly autoComplete?: string;
  readonly inputMode?: "text" | "numeric";
  readonly showCounter?: boolean;
  readonly touched: boolean;
  readonly disabled: boolean;
  readonly error: string | undefined;
  readonly serverError?: string | undefined;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
}) {
  const visibleError = serverError ?? (touched || value ? error : undefined);
  const hintId = hint ? `${id}-hint` : null;
  const counterId = showCounter ? `${id}-count` : null;
  const errorId = visibleError ? `${id}-error` : null;
  const describedBy = [hintId, errorId, counterId].filter(Boolean).join(" ") || undefined;

  function applyNumericText(input: HTMLInputElement, rawText: string): void {
    const insertedDigits = sanitizeNumericValue(rawText, maximum);
    if (!insertedDigits) return;
    const nextValue = sanitizeNumericValue(valueWithInsertedText(input, insertedDigits), maximum);
    if (input.value !== nextValue) input.value = nextValue;
    onChange(nextValue);
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id}>
          {label}
          {!optional ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </Label>
        {showCounter ? (
          <CharacterCounter id={`${id}-count`} value={value} maximum={maximum} />
        ) : null}
      </div>
      <Input
        id={id}
        name={name}
        type="text"
        value={value}
        className={inputMode === "numeric" ? "tabular-nums" : undefined}
        onChange={(event) => {
          const nextValue =
            inputMode === "numeric"
              ? sanitizeNumericValue(event.target.value, maximum)
              : event.target.value;
          if (inputMode === "numeric" && event.currentTarget.value !== nextValue) {
            event.currentTarget.value = nextValue;
          }
          onChange(nextValue);
        }}
        onKeyDown={(event) => {
          if (inputMode === "numeric") rejectInvalidKey(event, /^[0-9]$/);
        }}
        onBeforeInput={(event) => {
          if (inputMode === "numeric") rejectInvalidBeforeInput(event);
        }}
        onPaste={(event) => {
          if (inputMode !== "numeric") return;
          event.preventDefault();
          applyNumericText(event.currentTarget, pastedText(event));
        }}
        onDrop={(event) => {
          if (inputMode !== "numeric") return;
          event.preventDefault();
          applyNumericText(event.currentTarget, droppedText(event));
        }}
        onBlur={onBlur}
        onInvalid={onBlur}
        minLength={!optional && minimum > 0 ? minimum : undefined}
        maxLength={maximum}
        autoComplete={autoComplete}
        inputMode={inputMode}
        required={!optional}
        disabled={disabled}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function ProfileForm({
  initial,
}: {
  readonly initial: {
    updatedAt: string;
    givenName: string;
    familyName: string;
    phoneE164: string;
    documentType: ColombianDocumentType | null;
    documentNumber: string;
    marketingEmail: boolean;
    advertising: boolean;
  };
}) {
  const [state, action, pending] = useActionState(updateProfileAction, initialActionState);
  const expectedUpdatedAt = state.values?.expectedUpdatedAt ?? initial.updatedAt;
  const [givenName, setGivenName] = useState(initial.givenName);
  const [familyName, setFamilyName] = useState(initial.familyName);
  const [phoneE164, setPhoneE164] = useState(initial.phoneE164);
  const [documentType, setDocumentType] = useState<ColombianDocumentType | "">(
    initial.documentType ?? "",
  );
  const [documentNumber, setDocumentNumber] = useState(initial.documentNumber);
  const [documentTypeTouched, setDocumentTypeTouched] = useState(false);
  const [marketingEmail, setMarketingEmail] = useState(initial.marketingEmail);
  const [advertising, setAdvertising] = useState(initial.advertising);
  const documentError = accountDocumentPairError(documentType, documentNumber, documentTypeTouched);
  const visibleDocumentError =
    firstServerError(state, "documentType", documentType) ??
    firstServerError(state, "documentNumber", documentNumber) ??
    documentError;

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") setDocumentTypeTouched(false);
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedForm(event, pending, { documentNumber: documentError }, action, () => {
          if (documentType) setDocumentTypeTouched(true);
        })
      }
      aria-busy={pending}
      className="space-y-6 rounded-xl border border-border bg-card p-4 sm:p-6"
    >
      <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
      <fieldset className="min-w-0 space-y-4">
        <legend className="text-base font-semibold">Datos personales</legend>
        <p className="text-sm text-muted-foreground">
          Usa tus nombres como quieres que aparezcan en los pedidos. El teléfono y el documento son
          opcionales.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TitleCaseInput
            id="givenName"
            name="givenName"
            label="Nombres"
            defaultValue={initial.givenName}
            onValueChange={setGivenName}
            maxLength={100}
            optional
            disabled={pending}
            error={firstServerError(state, "givenName", givenName)}
            description="Se normalizará la capitalización al salir del campo."
          />
          <TitleCaseInput
            id="familyName"
            name="familyName"
            label="Apellidos"
            defaultValue={initial.familyName}
            onValueChange={setFamilyName}
            maxLength={100}
            optional
            disabled={pending}
            error={firstServerError(state, "familyName", familyName)}
          />
        </div>
        <ColombianPhoneInput
          id="phoneE164"
          name="phoneE164"
          label="Teléfono"
          defaultValue={initial.phoneE164}
          onValueChange={setPhoneE164}
          optional
          disabled={pending}
          error={firstServerError(state, "phoneE164", phoneE164)}
          description="Ingresa 10 dígitos: un móvil que inicie en 3 o un fijo que inicie en 60."
          impact="Contacto de entrega y soporte"
        />
        <ColombianDocumentInput
          id="documentNumber"
          name="documentNumber"
          typeName="documentType"
          label="Número de documento"
          types={accountDocumentTypes}
          allowEmptyType
          defaultType={initial.documentType ?? ""}
          defaultValue={initial.documentNumber}
          onTypeChange={(nextType) => {
            setDocumentType(nextType);
            setDocumentTypeTouched(nextType !== "");
          }}
          onValueChange={setDocumentNumber}
          optional
          disabled={pending}
          error={visibleDocumentError}
          description="Tipo y número se guardan juntos; elige «Sin documento» para dejarlo vacío. Para NIT, validamos el dígito de verificación DIAN."
          impact="Identificación del comprador en tus pedidos"
        />
      </fieldset>
      <fieldset className="min-w-0 space-y-4 border-t border-border pt-5">
        <legend className="px-0 text-base font-semibold">Autorizaciones opcionales</legend>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="marketingEmail"
            checked={marketingEmail}
            onChange={(event) => setMarketingEmail(event.target.checked)}
            className="mt-1 size-4 shrink-0 accent-primary"
            disabled={pending}
          />
          <span>
            Autorizo correos comerciales opcionales. Puedo revocar esta autorización en cualquier
            momento; los avisos transaccionales seguirán activos.
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="advertising"
            checked={advertising}
            onChange={(event) => setAdvertising(event.target.checked)}
            className="mt-1 size-4 shrink-0 accent-primary"
            disabled={pending}
          />
          <span>
            Autorizo compartir con Meta identificadores seudonimizados y datos de mis compras para
            atribución publicitaria. Es opcional, puedo revocarlo aquí y no condiciona mis compras.
          </span>
        </label>
      </fieldset>
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Guardando…" : "Guardar perfil"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export interface DaneDepartmentOption {
  readonly code: string;
  readonly name: string;
  readonly municipalities: readonly { code: string; name: string }[];
}

interface AddressFormValue {
  readonly id?: string;
  readonly updatedAt?: string;
  readonly label: string;
  readonly recipientName: string;
  readonly phoneE164: string;
  readonly departmentCode: string;
  readonly municipalityCode: string;
  readonly addressLine1: string;
  readonly addressLine2: string;
  readonly neighborhood: string;
  readonly postalCode: string;
  readonly deliveryNotes: string;
  readonly isDefault: boolean;
}

export function AddressForm({
  departments,
  initial,
}: {
  readonly departments: readonly DaneDepartmentOption[];
  readonly initial?: Partial<AddressFormValue>;
}) {
  const [state, action, pending] = useActionState(saveAddressAction, initialActionState);
  const initialDeptCode = initial?.departmentCode ?? departments[0]?.code ?? "";
  const initialDepartment =
    departments.find((item) => item.code === initialDeptCode) ?? departments[0];
  const initialMunicipalities = initialDepartment?.municipalities ?? [];
  const initialMunCode =
    initial?.municipalityCode &&
    initialMunicipalities.some((item) => item.code === initial.municipalityCode)
      ? initial.municipalityCode
      : (initialMunicipalities[0]?.code ?? "");

  const [labelText, setLabelText] = useState(initial?.label ?? "Casa");
  const [recipientName, setRecipientName] = useState(initial?.recipientName ?? "");
  const [phoneE164, setPhoneE164] = useState(initial?.phoneE164 ?? "");
  const [departmentCode, setDepartmentCode] = useState(initialDeptCode);
  const [municipalityCode, setMunicipalityCode] = useState(initialMunCode);
  const [postalCode, setPostalCode] = useState(initial?.postalCode ?? "");
  const [addressLine1, setAddressLine1] = useState(initial?.addressLine1 ?? "");
  const [addressLine2, setAddressLine2] = useState(initial?.addressLine2 ?? "");
  const [neighborhood, setNeighborhood] = useState(initial?.neighborhood ?? "");
  const [deliveryNotes, setDeliveryNotes] = useState(initial?.deliveryNotes ?? "");
  const [isDefault, setIsDefault] = useState(Boolean(initial?.isDefault));
  const [touched, setTouched] = useState<Readonly<Record<string, boolean>>>({});
  const [identityRevision, setIdentityRevision] = useState(0);

  const department = departments.find((item) => item.code === departmentCode) ?? departments[0];
  const municipalities = department?.municipalities ?? [];
  const daneOptions = useMemo<readonly DaneOption[]>(
    () =>
      departments.flatMap((item) =>
        item.municipalities.map((municipality) => ({
          code: municipality.code,
          name: municipality.name,
          departmentCode: item.code,
          departmentName: item.name,
        })),
      ),
    [departments],
  );
  const formId = initial?.id ?? "new";
  const ids = {
    label: `label-${formId}`,
    recipient: `recipient-${formId}`,
    phone: `phone-${formId}`,
    municipality: `municipality-${formId}`,
    postal: `postal-${formId}`,
    line1: `line1-${formId}`,
    line2: `line2-${formId}`,
    neighborhood: `neighborhood-${formId}`,
    notes: `notes-${formId}`,
  } as const;

  const [prevUpdatedAt, setPrevUpdatedAt] = useState(initial?.updatedAt);
  if (prevUpdatedAt !== initial?.updatedAt) {
    setPrevUpdatedAt(initial?.updatedAt);
    if (initial?.id) {
      setLabelText(initial.label ?? "Casa");
      setRecipientName(initial.recipientName ?? "");
      setPhoneE164(initial.phoneE164 ?? "");
      setDepartmentCode(initialDeptCode);
      setMunicipalityCode(initialMunCode);
      setPostalCode(initial.postalCode ?? "");
      setAddressLine1(initial.addressLine1 ?? "");
      setAddressLine2(initial.addressLine2 ?? "");
      setNeighborhood(initial.neighborhood ?? "");
      setDeliveryNotes(initial.deliveryNotes ?? "");
      setIsDefault(Boolean(initial.isDefault));
      setTouched({});
      setIdentityRevision((current) => current + 1);
    }
  }

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success" && !initial?.id) {
      setLabelText("Casa");
      setAddressLine1("");
      setAddressLine2("");
      setNeighborhood("");
      setPostalCode("");
      setDeliveryNotes("");
      setIsDefault(false);
      setTouched({});
    }
  }

  const errors: Readonly<Record<string, string | undefined>> = {
    [ids.label]: accountTextError(labelText, 2, 80, "El nombre de la dirección"),
    [ids.recipient]: accountTextError(recipientName, 2, 200, "El nombre de quien recibe"),
    [ids.line1]: accountTextError(addressLine1, 3, 200, "La dirección principal"),
    [ids.line2]: accountTextError(addressLine2, 0, 200, "El complemento", true),
    [ids.neighborhood]: accountTextError(neighborhood, 0, 120, "El barrio", true),
    [ids.postal]: accountPostalCodeError(postalCode),
    [ids.notes]: accountTextError(deliveryNotes, 0, 500, "Las indicaciones de entrega", true),
  };
  const markTouched = () =>
    setTouched(
      Object.fromEntries(Object.values(ids).map((id) => [id, true])) as Readonly<
        Record<string, boolean>
      >,
    );
  const fieldTouched = (id: string) => touched[id] ?? false;
  const touch = (id: string) => setTouched((current) => ({ ...current, [id]: true }));
  const notesError =
    firstServerError(state, "deliveryNotes", deliveryNotes) ??
    (fieldTouched(ids.notes) || deliveryNotes ? errors[ids.notes] : undefined);
  const notesDescribedBy = [
    `${ids.notes}-hint`,
    notesError ? `${ids.notes}-error` : null,
    `${ids.notes}-count`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => submitValidatedForm(event, pending, errors, action, markTouched)}
      aria-busy={pending}
      className={
        initial?.id
          ? "space-y-5 border-t border-border/70 pt-5"
          : "mnt-store-surface space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6"
      }
    >
      <input type="hidden" name="addressId" value={initial?.id ?? ""} />
      <input type="hidden" name="expectedUpdatedAt" value={initial?.updatedAt ?? ""} />
      <fieldset className="min-w-0 space-y-4">
        <legend className="text-base font-semibold">Contacto y ubicación</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedTextInput
            id={ids.label}
            name="label"
            label="Nombre de la dirección"
            value={labelText}
            minimum={2}
            maximum={80}
            hint="Por ejemplo: Casa, Oficina o Casa de mamá."
            touched={fieldTouched(ids.label)}
            disabled={pending}
            error={errors[ids.label]}
            serverError={firstServerError(state, "label", labelText)}
            onChange={setLabelText}
            onBlur={() => touch(ids.label)}
          />
          <TitleCaseInput
            key={`recipient-${formId}-${identityRevision}`}
            id={ids.recipient}
            name="recipientName"
            label="Persona que recibe"
            defaultValue={initial?.recipientName ?? ""}
            onValueChange={setRecipientName}
            minLength={2}
            maxLength={200}
            autoComplete="name"
            required
            disabled={pending}
            error={firstServerError(state, "recipientName", recipientName)}
          />
          <ColombianPhoneInput
            key={`phone-${formId}-${identityRevision}`}
            id={ids.phone}
            name="phoneE164"
            label="Teléfono"
            defaultValue={initial?.phoneE164 ?? ""}
            onValueChange={setPhoneE164}
            required
            disabled={pending}
            error={firstServerError(state, "phoneE164", phoneE164)}
            description="10 dígitos, sin el indicativo +57."
          />
          <div className="min-w-0 space-y-2">
            <Label htmlFor={`department-${formId}`}>
              Departamento
              <span className="text-destructive" aria-hidden="true">
                {" "}
                *
              </span>
            </Label>
            <Select
              id={`department-${formId}`}
              name="departmentCode"
              value={departmentCode}
              onChange={(event) => {
                setDepartmentCode(event.target.value);
                setMunicipalityCode("");
              }}
              className="disabled:opacity-50"
              required
              disabled={pending}
              aria-invalid={
                firstServerError(state, "departmentCode", departmentCode) ? true : undefined
              }
              aria-describedby={
                firstServerError(state, "departmentCode", departmentCode)
                  ? `department-error-${formId}`
                  : undefined
              }
            >
              {departments.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </Select>
            <FieldErrors
              id={`department-error-${formId}`}
              messages={
                firstServerError(state, "departmentCode", departmentCode)
                  ? [firstServerError(state, "departmentCode", departmentCode)!]
                  : undefined
              }
            />
          </div>
          <DaneCombobox
            key={`dane-${formId}-${identityRevision}`}
            id={ids.municipality}
            name="municipalityCode"
            label="Municipio o área"
            options={daneOptions}
            departmentCode={departmentCode}
            defaultValue={initialMunCode}
            onValueChange={setMunicipalityCode}
            required
            disabled={pending || municipalities.length === 0}
            error={firstServerError(state, "municipalityCode", municipalityCode)}
            description="Busca por nombre, departamento o código DANE; puedes escribir sin acentos."
          />
          <ValidatedTextInput
            id={ids.postal}
            name="postalCode"
            label="Código postal (opcional)"
            value={postalCode}
            maximum={6}
            optional
            inputMode="numeric"
            hint="Seis dígitos numéricos, por ejemplo 110231."
            touched={fieldTouched(ids.postal)}
            disabled={pending}
            error={errors[ids.postal]}
            serverError={firstServerError(state, "postalCode", postalCode)}
            onChange={(value) => setPostalCode(value.replace(/\D/g, "").slice(0, 6))}
            onBlur={() => touch(ids.postal)}
          />
        </div>
      </fieldset>
      <fieldset className="min-w-0 space-y-4 border-t border-border pt-5">
        <legend className="px-0 text-base font-semibold">Datos de entrega</legend>
        <ValidatedTextInput
          id={ids.line1}
          name="addressLine1"
          label="Dirección principal"
          value={addressLine1}
          minimum={3}
          maximum={200}
          autoComplete="address-line1"
          hint="Incluye vía, número y placa; evita repetir el municipio."
          touched={fieldTouched(ids.line1)}
          disabled={pending}
          error={errors[ids.line1]}
          serverError={firstServerError(state, "addressLine1", addressLine1)}
          onChange={setAddressLine1}
          onBlur={() => touch(ids.line1)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedTextInput
            id={ids.line2}
            name="addressLine2"
            label="Complemento (opcional)"
            value={addressLine2}
            maximum={200}
            optional
            autoComplete="address-line2"
            hint="Apartamento, torre, interior o conjunto."
            touched={fieldTouched(ids.line2)}
            disabled={pending}
            error={errors[ids.line2]}
            serverError={firstServerError(state, "addressLine2", addressLine2)}
            onChange={setAddressLine2}
            onBlur={() => touch(ids.line2)}
          />
          <ValidatedTextInput
            id={ids.neighborhood}
            name="neighborhood"
            label="Barrio (opcional)"
            value={neighborhood}
            maximum={120}
            optional
            touched={fieldTouched(ids.neighborhood)}
            disabled={pending}
            error={errors[ids.neighborhood]}
            serverError={firstServerError(state, "neighborhood", neighborhood)}
            onChange={setNeighborhood}
            onBlur={() => touch(ids.neighborhood)}
          />
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <Label htmlFor={ids.notes}>Indicaciones de entrega (opcional)</Label>
            <CharacterCounter id={`${ids.notes}-count`} value={deliveryNotes} maximum={500} />
          </div>
          <Textarea
            id={ids.notes}
            name="deliveryNotes"
            value={deliveryNotes}
            onChange={(event) => setDeliveryNotes(event.target.value)}
            onBlur={() => touch(ids.notes)}
            onInvalid={() => touch(ids.notes)}
            maxLength={500}
            disabled={pending}
            aria-invalid={notesError ? true : undefined}
            aria-describedby={notesDescribedBy}
          />
          <p id={`${ids.notes}-hint`} className="text-xs text-muted-foreground">
            Agrega referencias útiles para el transportador; no incluyas datos sensibles.
          </p>
          {notesError ? (
            <p
              id={`${ids.notes}-error`}
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {notesError}
            </p>
          ) : null}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="isDefault"
          checked={isDefault}
          onChange={(event) => setIsDefault(event.target.checked)}
          className="size-4 shrink-0 accent-primary"
          disabled={pending}
        />
        Usar como dirección predeterminada
      </label>
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Validando…" : initial?.id ? "Guardar cambios" : "Agregar dirección"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteAddressForm({ addressId }: { readonly addressId: string }) {
  const [state, action, pending] = useActionState(deleteAddressAction, initialActionState);
  const [confirming, setConfirming] = useState(false);
  return (
    <form method="post" action={action} className="space-y-2" aria-busy={pending}>
      <input type="hidden" name="addressId" value={addressId} />
      {confirming ? (
        <div
          role="group"
          aria-label="Confirmar eliminación de dirección"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <span className="text-foreground">¿Eliminar esta dirección de forma permanente?</span>
          <Button
            type="submit"
            variant="destructive"
            size="sm"
            disabled={pending}
            aria-busy={pending}
          >
            {pending ? "Eliminando…" : "Confirmar eliminación"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Eliminar dirección
        </Button>
      )}
      <FormMessage state={state} />
    </form>
  );
}

export function AnonymizeAccountForm() {
  const [state, action, pending] = useActionState(anonymizeAccountAction, initialActionState);
  const [confirmation, setConfirmation] = useState("");
  const [touched, setTouched] = useState(false);
  const error = accountConfirmationError(confirmation);
  const visibleError =
    firstServerError(state, "confirmation", confirmation) ??
    (touched || confirmation ? error : undefined);
  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedForm(event, pending, { confirmation: error }, action, () => setTouched(true))
      }
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-destructive bg-card p-4 sm:p-6"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <Label htmlFor="confirmation">Escribe {ACCOUNT_CONFIRMATION} para confirmar</Label>
          <CharacterCounter
            id="anonymize-confirmation-count"
            value={confirmation}
            maximum={ACCOUNT_CONFIRMATION.length}
          />
        </div>
        <Input
          id="confirmation"
          name="confirmation"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          onBlur={() => setTouched(true)}
          onInvalid={() => setTouched(true)}
          autoComplete="off"
          maxLength={ACCOUNT_CONFIRMATION.length}
          required
          disabled={pending}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={`anonymize-confirmation-hint${
            visibleError ? " anonymize-confirmation-error" : ""
          } anonymize-confirmation-count`}
        />
        <p id="anonymize-confirmation-hint" className="text-xs text-muted-foreground">
          Esta validación evita eliminar la cuenta por un envío accidental.
        </p>
        {visibleError ? (
          <p
            id="anonymize-confirmation-error"
            role="alert"
            className="text-xs font-medium text-destructive"
          >
            {visibleError}
          </p>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        Se cerrará tu sesión, se anonimizarán tus datos personales, se cancelarán tus preferencias y
        renunciarás a tus puntos disponibles. El historial financiero exigido por ley se conservará
        sin identificadores directos.
      </p>
      <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending}>
        {pending ? "Anonimizando…" : "Anonimizar mi cuenta definitivamente"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
