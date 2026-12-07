"use client";

import { MapPin, PenTool, ShieldCheck } from "lucide-react";
import Link from "next/link";
import {
  startTransition,
  useActionState,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import {
  ColombianDocumentInput,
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
import { acceptB2bProposalAction } from "@/lib/actions/b2b-public";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";
import { sanitizeStrictIntegerInput } from "../forms/numeric-utils";

export function sanitizeProposalPostalCodeInput(value: string): string {
  return sanitizeStrictIntegerInput(value).slice(0, 6);
}

export function proposalPostalCodeWithInsertedText(
  input: HTMLInputElement,
  text: string,
): string | null {
  const inserted = text.trim();
  if (!/^[0-9]+$/.test(inserted)) return null;
  const candidate = valueWithInsertedText(input, inserted);
  return /^\d{1,6}$/.test(candidate) ? candidate : null;
}

function beforeInputText(event: FormEvent<HTMLInputElement>): string | null {
  const native = event.nativeEvent;
  return "data" in native && typeof native.data === "string" ? native.data : null;
}

function rejectInvalidProposalPostalCodeBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const text = beforeInputText(event);
  if (text && proposalPostalCodeWithInsertedText(event.currentTarget, text) === null) {
    event.preventDefault();
  }
}

const initialTextValues = {
  recipientName: "",
  signerName: "",
  buyerDocumentType: "31",
  buyerTaxRegime: "NO_RESPONSABLE_IVA",
  addressLine1: "",
  addressLine2: "",
  neighborhood: "",
  postalCode: "",
  deliveryNotes: "",
};
type PlainTextField = Exclude<
  keyof typeof initialTextValues,
  "buyerDocumentType" | "buyerTaxRegime"
>;
type AcceptanceField = "termsAccepted" | "dataProcessingAccepted" | "signatureAccepted";

const signerDocumentTypes = ["CC", "NIT", "CE", "TI", "PP"] as const;
const dianSignerDocumentTypes: Readonly<Record<ColombianDocumentType, string>> = {
  CC: "13",
  NIT: "31",
  CE: "22",
  TI: "12",
  PP: "41",
};

function isSignerDocumentType(value: string): value is ColombianDocumentType {
  return (signerDocumentTypes as readonly string[]).includes(value);
}

export function serializeProposalAcceptanceFormData(formData: FormData): FormData {
  const signerDocumentType = formData.get("signerDocumentType");
  if (typeof signerDocumentType !== "string" || !isSignerDocumentType(signerDocumentType)) {
    throw new TypeError("Invalid signer document type.");
  }
  formData.set("signerDocumentType", dianSignerDocumentTypes[signerDocumentType]);
  return formData;
}

export function proposalAcceptanceTextError(
  field: PlainTextField,
  value: string,
): string | undefined {
  if (field === "postalCode") {
    return !value || /^\d{6}$/.test(value)
      ? undefined
      : "Ingresa un código postal de 6 dígitos o déjalo vacío.";
  }
  const length = value.trim().length;
  const rules = {
    recipientName: { label: "el nombre de quien recibe", minimum: 2, maximum: 200, required: true },
    signerName: { label: "el nombre del firmante", minimum: 2, maximum: 200, required: true },
    addressLine1: { label: "la dirección de entrega", minimum: 5, maximum: 200, required: true },
    addressLine2: { label: "el complemento", minimum: 0, maximum: 200, required: false },
    neighborhood: { label: "el barrio", minimum: 0, maximum: 120, required: false },
    deliveryNotes: {
      label: "las indicaciones de entrega",
      minimum: 0,
      maximum: 500,
      required: false,
    },
  } as const;
  const rule = rules[field];
  if (!length) return rule.required ? `Ingresa ${rule.label}.` : undefined;
  if (length < rule.minimum || length > rule.maximum) {
    return rule.minimum
      ? `Usa entre ${rule.minimum} y ${rule.maximum} caracteres para ${rule.label}.`
      : `Usa máximo ${rule.maximum} caracteres para ${rule.label}.`;
  }
  return undefined;
}

export function ProposalAcceptanceForm({
  proposalId,
  token,
  reviewFingerprint,
  submissionId,
  departments,
  municipalities,
}: {
  readonly proposalId: string;
  readonly token: string;
  readonly reviewFingerprint: string;
  readonly submissionId: string;
  readonly departments: readonly { code: string; name: string }[];
  readonly municipalities: readonly { code: string; departmentCode: string; name: string }[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(acceptB2bProposalAction, initialActionState);
  const [values, setValues] = useState(initialTextValues);
  const [touched, setTouched] = useState<Partial<Record<PlainTextField, boolean>>>({});
  const [editedSinceError, setEditedSinceError] = useState<Record<string, boolean>>({});
  const [departmentCode, setDepartmentCode] = useState("");
  const [departmentTouched, setDepartmentTouched] = useState(false);
  const [municipalityCode, setMunicipalityCode] = useState("");
  const [acceptances, setAcceptances] = useState({
    termsAccepted: false,
    dataProcessingAccepted: false,
    signatureAccepted: false,
  });
  const [acceptanceTouched, setAcceptanceTouched] = useState<
    Partial<Record<AcceptanceField, boolean>>
  >({});

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    setEditedSinceError({});
  }

  function serverFieldError(name: string): string | undefined {
    if (editedSinceError[name]) return undefined;
    return state.fieldErrors?.[name]?.[0];
  }

  function markEdited(...names: string[]): void {
    setEditedSinceError((current) => {
      if (names.every((name) => current[name])) return current;
      const next = { ...current };
      for (const name of names) next[name] = true;
      return next;
    });
  }
  const departmentNames = useMemo(
    () => new Map(departments.map((department) => [department.code, department.name])),
    [departments],
  );
  const daneOptions = useMemo<readonly DaneOption[]>(
    () =>
      municipalities.map((municipality) => ({
        code: municipality.code,
        name: municipality.name,
        departmentCode: municipality.departmentCode,
        departmentName:
          departmentNames.get(municipality.departmentCode) ?? "Departamento no disponible",
      })),
    [departmentNames, municipalities],
  );

  function field(name: PlainTextField) {
    return {
      value: values[name],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setValues((current) => ({ ...current, [name]: event.target.value }));
        markEdited(name);
      },
      onBlur: () => setTouched((current) => ({ ...current, [name]: true })),
      onInvalid: () => setTouched((current) => ({ ...current, [name]: true })),
    };
  }

  function updatePostalCode(postalCode: string): void {
    setValues((current) => ({ ...current, postalCode }));
    markEdited("postalCode");
  }

  function textError(name: PlainTextField): string | undefined {
    return touched[name] ? proposalAcceptanceTextError(name, values[name]) : serverFieldError(name);
  }

  function acceptanceError(name: AcceptanceField): string | undefined {
    if (acceptanceTouched[name]) {
      if (acceptances[name]) return undefined;
      const messages = {
        termsAccepted: "Acepta los términos y las condiciones de esta versión.",
        dataProcessingAccepted: "Autoriza el tratamiento de datos necesario para el pedido.",
        signatureAccepted: "Confirma tu autorización y la veracidad de la firma.",
      } as const;
      return messages[name];
    }
    return serverFieldError(name);
  }

  function updateAcceptance(name: AcceptanceField, checked: boolean) {
    setAcceptances((current) => ({ ...current, [name]: checked }));
    setAcceptanceTouched((current) => ({ ...current, [name]: true }));
    markEdited(name);
  }

  const departmentError = departmentTouched
    ? departmentCode
      ? undefined
      : "Selecciona un departamento."
    : serverFieldError("departmentCode");

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        const nativeValid = form.checkValidity();
        const customErrors: ReadonlyArray<readonly [string, string | undefined]> = [
          [
            "proposal-recipient",
            proposalAcceptanceTextError("recipientName", values.recipientName),
          ],
          ["proposal-signer", proposalAcceptanceTextError("signerName", values.signerName)],
          ["proposal-department", departmentCode ? undefined : "Selecciona un departamento."],
          ["proposal-municipality", municipalityCode ? undefined : "Selecciona un municipio."],
          ["proposal-address", proposalAcceptanceTextError("addressLine1", values.addressLine1)],
          ["proposal-address-2", proposalAcceptanceTextError("addressLine2", values.addressLine2)],
          [
            "proposal-neighborhood",
            proposalAcceptanceTextError("neighborhood", values.neighborhood),
          ],
          ["proposal-postal", proposalAcceptanceTextError("postalCode", values.postalCode)],
          ["proposal-notes", proposalAcceptanceTextError("deliveryNotes", values.deliveryNotes)],
          [
            "proposal-terms",
            acceptances.termsAccepted
              ? undefined
              : "Acepta los términos y las condiciones de esta versión.",
          ],
          [
            "proposal-data",
            acceptances.dataProcessingAccepted
              ? undefined
              : "Autoriza el tratamiento de datos necesario para el pedido.",
          ],
          [
            "proposal-signature",
            acceptances.signatureAccepted
              ? undefined
              : "Confirma tu autorización y la veracidad de la firma.",
          ],
        ];
        const firstCustomError = customErrors.find(([, message]) => Boolean(message));
        if (!nativeValid || firstCustomError) {
          setTouched({
            recipientName: true,
            signerName: true,
            addressLine1: true,
            addressLine2: true,
            neighborhood: true,
            postalCode: true,
            deliveryNotes: true,
          });
          setDepartmentTouched(true);
          setAcceptanceTouched({
            termsAccepted: true,
            dataProcessingAccepted: true,
            signatureAccepted: true,
          });
          window.requestAnimationFrame(() => {
            const firstNative = form.querySelector<HTMLElement>(":invalid");
            const firstCustom = firstCustomError
              ? document.getElementById(firstCustomError[0])
              : null;
            if (firstNative && firstCustom) {
              const target =
                firstNative.compareDocumentPosition(firstCustom) & Node.DOCUMENT_POSITION_FOLLOWING
                  ? firstNative
                  : firstCustom;
              target.focus();
            } else {
              (firstNative ?? firstCustom)?.focus();
            }
          });
          return;
        }
        let formData: FormData;
        try {
          formData = serializeProposalAcceptanceFormData(new FormData(form));
        } catch {
          document.getElementById("proposal-document-number-type")?.focus();
          return;
        }
        startTransition(() => action(formData));
      }}
      className="min-w-0 space-y-6"
      aria-busy={pending}
    >
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="reviewFingerprint" value={reviewFingerprint} />
      <input type="hidden" name="submissionId" value={submissionId} />

      <fieldset
        className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <PenTool className="size-4 text-primary" aria-hidden="true" />
          <span>Recepción y firma</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TitleCaseInput
            id="proposal-recipient"
            name="recipientName"
            label="Quien recibe el pedido"
            defaultValue={values.recipientName}
            minLength={2}
            maxLength={200}
            autoComplete="name"
            required
            disabled={pending}
            error={textError("recipientName")}
            onValueChange={(recipientName) => {
              setValues((current) => ({ ...current, recipientName }));
              markEdited("recipientName");
            }}
          />
          <TitleCaseInput
            id="proposal-signer"
            name="signerName"
            label="Quien acepta y firma"
            defaultValue={values.signerName}
            minLength={2}
            maxLength={200}
            required
            disabled={pending}
            error={textError("signerName")}
            onValueChange={(signerName) => {
              setValues((current) => ({ ...current, signerName }));
              markEdited("signerName");
            }}
          />
          <div className="min-w-0 sm:col-span-2">
            <ColombianDocumentInput
              id="proposal-document-number"
              name="signerDocumentNumber"
              typeName="signerDocumentType"
              types={signerDocumentTypes}
              defaultType="CC"
              label="Documento del firmante"
              description="Selecciona el tipo y escribe el número. Para NIT se valida el dígito de verificación DIAN."
              required
              disabled={pending}
              error={
                serverFieldError("signerDocumentNumber") ?? serverFieldError("signerDocumentType")
              }
              onTypeChange={() => markEdited("signerDocumentType", "signerDocumentNumber")}
              onValueChange={() => markEdited("signerDocumentNumber")}
            />
          </div>
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-buyer-document-type">
              Tipo de documento fiscal de la empresa
            </Label>
            <Select
              id="proposal-buyer-document-type"
              name="buyerDocumentType"
              value={values.buyerDocumentType}
              onChange={(event) => {
                markEdited("buyerDocumentType");
                setValues((current) => ({ ...current, buyerDocumentType: event.target.value }));
              }}
              required
              aria-invalid={serverFieldError("buyerDocumentType") ? true : undefined}
              aria-describedby={
                serverFieldError("buyerDocumentType")
                  ? "proposal-buyer-document-type-error"
                  : undefined
              }
            >
              <option value="31">NIT</option>
              <option value="13">Cédula de ciudadanía</option>
              <option value="22">Cédula de extranjería</option>
              <option value="42">Documento de identificación extranjero</option>
              <option value="50">NIT de otro país</option>
              <option value="91">Otro documento</option>
            </Select>
            <FieldErrors
              id="proposal-buyer-document-type-error"
              messages={
                serverFieldError("buyerDocumentType")
                  ? [serverFieldError("buyerDocumentType")!]
                  : undefined
              }
            />
          </div>
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-tax-regime">Régimen de IVA del comprador</Label>
            <Select
              id="proposal-tax-regime"
              name="buyerTaxRegime"
              value={values.buyerTaxRegime}
              onChange={(event) => {
                markEdited("buyerTaxRegime");
                setValues((current) => ({ ...current, buyerTaxRegime: event.target.value }));
              }}
              required
              aria-invalid={serverFieldError("buyerTaxRegime") ? true : undefined}
              aria-describedby={
                serverFieldError("buyerTaxRegime") ? "proposal-tax-regime-error" : undefined
              }
            >
              <option value="NO_RESPONSABLE_IVA">No responsable de IVA</option>
              <option value="RESPONSABLE_IVA">Responsable de IVA</option>
            </Select>
            <FieldErrors
              id="proposal-tax-regime-error"
              messages={
                serverFieldError("buyerTaxRegime")
                  ? [serverFieldError("buyerTaxRegime")!]
                  : undefined
              }
            />
          </div>
        </div>
      </fieldset>

      <fieldset
        className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          <span>Dirección de entrega</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-department">
              Departamento
              <span className="text-destructive" aria-hidden="true">
                {" "}
                *
              </span>
            </Label>
            <Select
              id="proposal-department"
              name="departmentCode"
              value={departmentCode}
              onChange={(event) => {
                setDepartmentCode(event.target.value);
                setDepartmentTouched(true);
                setMunicipalityCode("");
                markEdited("departmentCode", "municipalityCode");
              }}
              onBlur={() => setDepartmentTouched(true)}
              onInvalid={() => setDepartmentTouched(true)}
              required
              aria-invalid={departmentError ? true : undefined}
              aria-describedby={departmentError ? "proposal-department-error" : undefined}
            >
              <option value="">Selecciona un departamento</option>
              {departments.map((department) => (
                <option key={department.code} value={department.code}>
                  {department.name}
                </option>
              ))}
            </Select>
            <FieldErrors
              id="proposal-department-error"
              messages={departmentError ? [departmentError] : undefined}
            />
          </div>
          <DaneCombobox
            key={departmentCode || "empty"}
            id="proposal-municipality"
            name="municipalityCode"
            label="Municipio"
            description="Busca sin acentos por municipio, departamento o código DANE y selecciona una opción de la lista."
            options={daneOptions}
            departmentCode={departmentCode}
            defaultValue={municipalityCode}
            required
            disabled={pending || !departmentCode}
            error={serverFieldError("municipalityCode")}
            onValueChange={(value) => {
              setMunicipalityCode(value);
              markEdited("municipalityCode");
            }}
          />
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-address">
              Dirección
              <span className="text-destructive" aria-hidden="true">
                {" "}
                *
              </span>
            </Label>
            <Input
              {...field("addressLine1")}
              id="proposal-address"
              name="addressLine1"
              minLength={5}
              maxLength={200}
              autoComplete="street-address"
              required
              aria-invalid={textError("addressLine1") ? true : undefined}
              aria-describedby={textError("addressLine1") ? "proposal-address-error" : undefined}
            />
            <FieldErrors
              id="proposal-address-error"
              messages={textError("addressLine1") ? [textError("addressLine1")!] : undefined}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-address-2">Complemento (opcional)</Label>
            <Input
              {...field("addressLine2")}
              id="proposal-address-2"
              name="addressLine2"
              maxLength={200}
              aria-invalid={textError("addressLine2") ? true : undefined}
              aria-describedby={textError("addressLine2") ? "proposal-address-2-error" : undefined}
            />
            <FieldErrors
              id="proposal-address-2-error"
              messages={textError("addressLine2") ? [textError("addressLine2")!] : undefined}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-neighborhood">Barrio (opcional)</Label>
            <Input
              {...field("neighborhood")}
              id="proposal-neighborhood"
              name="neighborhood"
              maxLength={120}
              aria-invalid={textError("neighborhood") ? true : undefined}
              aria-describedby={
                textError("neighborhood") ? "proposal-neighborhood-error" : undefined
              }
            />
            <FieldErrors
              id="proposal-neighborhood-error"
              messages={textError("neighborhood") ? [textError("neighborhood")!] : undefined}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-postal">Código postal (opcional)</Label>
            <Input
              {...field("postalCode")}
              type="text"
              onChange={(event) =>
                updatePostalCode(sanitizeProposalPostalCodeInput(event.currentTarget.value))
              }
              onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
              onBeforeInput={rejectInvalidProposalPostalCodeBeforeInput}
              onPaste={(event) => {
                event.preventDefault();
                const next = proposalPostalCodeWithInsertedText(
                  event.currentTarget,
                  pastedText(event),
                );
                if (next !== null) updatePostalCode(next);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const next = proposalPostalCodeWithInsertedText(
                  event.currentTarget,
                  droppedText(event),
                );
                if (next !== null) updatePostalCode(next);
              }}
              id="proposal-postal"
              name="postalCode"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoComplete="postal-code"
              className="tabular-nums"
              aria-invalid={textError("postalCode") ? true : undefined}
              aria-describedby={textError("postalCode") ? "proposal-postal-error" : undefined}
            />
            <FieldErrors
              id="proposal-postal-error"
              messages={textError("postalCode") ? [textError("postalCode")!] : undefined}
            />
          </div>
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-notes">Indicaciones de entrega (opcional)</Label>
            <Textarea
              {...field("deliveryNotes")}
              id="proposal-notes"
              name="deliveryNotes"
              maxLength={500}
              rows={3}
              aria-invalid={textError("deliveryNotes") ? true : undefined}
              aria-describedby={`proposal-notes-count${
                textError("deliveryNotes") ? " proposal-notes-error" : ""
              }`}
            />
            <FieldErrors
              id="proposal-notes-error"
              messages={textError("deliveryNotes") ? [textError("deliveryNotes")!] : undefined}
            />
            <p
              id="proposal-notes-count"
              className="text-right text-xs text-muted-foreground tabular-nums"
            >
              {values.deliveryNotes.length}/500<span className="sr-only"> caracteres</span>
            </p>
          </div>
        </div>
      </fieldset>

      <fieldset
        className="min-w-0 space-y-3 rounded-xl border border-border bg-secondary/25 p-4 text-sm sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-foreground">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          <span>Declaraciones y consentimientos</span>
        </legend>
        <div className="space-y-1">
          <label className="flex items-start gap-3">
            <input
              id="proposal-terms"
              type="checkbox"
              name="termsAccepted"
              value="true"
              checked={acceptances.termsAccepted}
              onChange={(event) => updateAcceptance("termsAccepted", event.target.checked)}
              onInvalid={() =>
                setAcceptanceTouched((current) => ({ ...current, termsAccepted: true }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={acceptanceError("termsAccepted") ? true : undefined}
              aria-describedby={
                acceptanceError("termsAccepted") ? "proposal-terms-error" : undefined
              }
            />
            <span>
              Acepto los{" "}
              <Link
                href="/legal/terminos-y-condiciones"
                className="rounded-sm text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                target="_blank"
                rel="noopener noreferrer"
              >
                términos y condiciones
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </Link>{" "}
              y las condiciones de esta versión.
            </span>
          </label>
          <FieldErrors
            id="proposal-terms-error"
            messages={
              acceptanceError("termsAccepted") ? [acceptanceError("termsAccepted")!] : undefined
            }
          />
        </div>
        <div className="space-y-1">
          <label className="flex items-start gap-3">
            <input
              id="proposal-data"
              type="checkbox"
              name="dataProcessingAccepted"
              value="true"
              checked={acceptances.dataProcessingAccepted}
              onChange={(event) => updateAcceptance("dataProcessingAccepted", event.target.checked)}
              onInvalid={() =>
                setAcceptanceTouched((current) => ({
                  ...current,
                  dataProcessingAccepted: true,
                }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={acceptanceError("dataProcessingAccepted") ? true : undefined}
              aria-describedby={
                acceptanceError("dataProcessingAccepted") ? "proposal-data-error" : undefined
              }
            />
            <span>
              Autorizo el tratamiento de datos necesario para el pedido según la{" "}
              <Link
                href="/legal/tratamiento-datos-personales"
                className="rounded-sm text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                target="_blank"
                rel="noopener noreferrer"
              >
                política de datos
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </Link>
              .
            </span>
          </label>
          <FieldErrors
            id="proposal-data-error"
            messages={
              acceptanceError("dataProcessingAccepted")
                ? [acceptanceError("dataProcessingAccepted")!]
                : undefined
            }
          />
        </div>
        <div className="space-y-1">
          <label className="flex items-start gap-3">
            <input
              id="proposal-signature"
              type="checkbox"
              name="signatureAccepted"
              value="true"
              checked={acceptances.signatureAccepted}
              onChange={(event) => updateAcceptance("signatureAccepted", event.target.checked)}
              onInvalid={() =>
                setAcceptanceTouched((current) => ({ ...current, signatureAccepted: true }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={acceptanceError("signatureAccepted") ? true : undefined}
              aria-describedby={
                acceptanceError("signatureAccepted") ? "proposal-signature-error" : undefined
              }
            />
            <span>
              Declaro que estoy autorizado para aceptar esta propuesta a nombre de la empresa y que
              la firma registrada es veraz.
            </span>
          </label>
          <FieldErrors
            id="proposal-signature-error"
            messages={
              acceptanceError("signatureAccepted")
                ? [acceptanceError("signatureAccepted")!]
                : undefined
            }
          />
        </div>
      </fieldset>

      <div className="rounded-xl border border-primary/25 bg-accent/30 p-3.5 text-xs leading-5 text-muted-foreground">
        <p className="font-semibold text-foreground">Devoluciones, garantía y Ley 1480 de 2011</p>
        <p className="mt-1">
          Consulta las condiciones de garantía legal, trazabilidad serial/IMEI y el alcance del
          derecho de retracto (art. 47 Ley 1480 de 2011) en nuestra{" "}
          <Link
            href="/legal/retracto-y-devoluciones"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm font-medium text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            política de retracto y devoluciones
            <span className="sr-only"> (se abre en una nueva pestaña)</span>
          </Link>
          .
        </p>
      </div>

      <FormMessage state={state} />
      {!municipalityCode ? (
        <p id="proposal-submit-hint" className="text-xs text-muted-foreground">
          Selecciona departamento y municipio para habilitar la firma de la propuesta.
        </p>
      ) : null}
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={!hydrated || pending || !municipalityCode}
        aria-busy={pending}
        aria-describedby={
          !municipalityCode ? "proposal-submit-hint proposal-submit-note" : "proposal-submit-note"
        }
      >
        {pending ? "Validando y creando el pedido…" : "Firmar propuesta y crear pedido"}
      </Button>
      <p id="proposal-submit-note" className="text-xs text-muted-foreground">
        La operación vuelve a validar precio, impuestos y existencias. El pedido quedará
        inicialmente pendiente de pago.
      </p>
    </form>
  );
}
