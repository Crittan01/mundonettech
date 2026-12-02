"use client";

import { MapPin, PenTool, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useMemo, useState, type ChangeEvent } from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import {
  ColombianDocumentInput,
  DaneCombobox,
  type ColombianDocumentType,
  type DaneOption,
} from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { acceptB2bProposalAction } from "@/lib/actions/b2b-public";
import { initialActionState } from "@/lib/action-state";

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
  const [state, action, pending] = useActionState(acceptB2bProposalAction, initialActionState);
  const [values, setValues] = useState(initialTextValues);
  const [touched, setTouched] = useState<Partial<Record<PlainTextField, boolean>>>({});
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
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setValues((current) => ({ ...current, [name]: event.target.value })),
      onBlur: () => setTouched((current) => ({ ...current, [name]: true })),
      onInvalid: () => setTouched((current) => ({ ...current, [name]: true })),
    };
  }

  function textError(name: PlainTextField): string | undefined {
    return touched[name]
      ? proposalAcceptanceTextError(name, values[name])
      : state.fieldErrors?.[name]?.[0];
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
    return state.fieldErrors?.[name]?.[0];
  }

  function updateAcceptance(name: AcceptanceField, checked: boolean) {
    setAcceptances((current) => ({ ...current, [name]: checked }));
    setAcceptanceTouched((current) => ({ ...current, [name]: true }));
  }

  const departmentError = departmentTouched
    ? departmentCode
      ? undefined
      : "Selecciona un departamento."
    : state.fieldErrors?.departmentCode?.[0];

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = serializeProposalAcceptanceFormData(new FormData(event.currentTarget));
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
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-recipient">Quien recibe el pedido</Label>
            <Input
              {...field("recipientName")}
              id="proposal-recipient"
              name="recipientName"
              minLength={2}
              maxLength={200}
              autoComplete="name"
              required
              aria-invalid={textError("recipientName") ? true : undefined}
              aria-describedby={textError("recipientName") ? "proposal-recipient-error" : undefined}
            />
            <FieldErrors
              id="proposal-recipient-error"
              messages={textError("recipientName") ? [textError("recipientName")!] : undefined}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="proposal-signer">Quien acepta y firma</Label>
            <Input
              {...field("signerName")}
              id="proposal-signer"
              name="signerName"
              minLength={2}
              maxLength={200}
              required
              aria-invalid={textError("signerName") ? true : undefined}
              aria-describedby={textError("signerName") ? "proposal-signer-error" : undefined}
            />
            <FieldErrors
              id="proposal-signer-error"
              messages={textError("signerName") ? [textError("signerName")!] : undefined}
            />
          </div>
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
                state.fieldErrors?.signerDocumentNumber?.[0] ??
                state.fieldErrors?.signerDocumentType?.[0]
              }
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
              onChange={(event) =>
                setValues((current) => ({ ...current, buyerDocumentType: event.target.value }))
              }
              required
              aria-invalid={state.fieldErrors?.buyerDocumentType ? true : undefined}
              aria-describedby={
                state.fieldErrors?.buyerDocumentType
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
              messages={state.fieldErrors?.buyerDocumentType}
            />
          </div>
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-tax-regime">Régimen de IVA del comprador</Label>
            <Select
              id="proposal-tax-regime"
              name="buyerTaxRegime"
              value={values.buyerTaxRegime}
              onChange={(event) =>
                setValues((current) => ({ ...current, buyerTaxRegime: event.target.value }))
              }
              required
              aria-invalid={state.fieldErrors?.buyerTaxRegime ? true : undefined}
              aria-describedby={
                state.fieldErrors?.buyerTaxRegime ? "proposal-tax-regime-error" : undefined
              }
            >
              <option value="NO_RESPONSABLE_IVA">No responsable de IVA</option>
              <option value="RESPONSABLE_IVA">Responsable de IVA</option>
            </Select>
            <FieldErrors
              id="proposal-tax-regime-error"
              messages={state.fieldErrors?.buyerTaxRegime}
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
            <Label htmlFor="proposal-department">Departamento</Label>
            <Select
              id="proposal-department"
              name="departmentCode"
              value={departmentCode}
              onChange={(event) => {
                setDepartmentCode(event.target.value);
                setDepartmentTouched(true);
                setMunicipalityCode("");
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
            id="proposal-municipality"
            name="municipalityCode"
            label="Municipio"
            description="Busca sin acentos por municipio, departamento o código DANE y selecciona una opción de la lista."
            options={daneOptions}
            departmentCode={departmentCode}
            defaultValue={municipalityCode}
            required
            disabled={pending || !departmentCode}
            error={state.fieldErrors?.municipalityCode?.[0]}
            onValueChange={setMunicipalityCode}
          />
          <div className="min-w-0 space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-address">Dirección</Label>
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
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  postalCode: event.target.value.replace(/\D/g, "").slice(0, 6),
                }))
              }
              id="proposal-postal"
              name="postalCode"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoComplete="postal-code"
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
        disabled={pending || !municipalityCode}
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
