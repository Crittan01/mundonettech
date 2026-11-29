"use client";

import { MapPin, PenTool, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState, type ChangeEvent } from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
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
  signerDocumentType: "13",
  signerDocumentNumber: "",
  buyerDocumentType: "31",
  buyerTaxRegime: "NO_RESPONSABLE_IVA",
  addressLine1: "",
  addressLine2: "",
  neighborhood: "",
  postalCode: "",
  deliveryNotes: "",
};
type TextField = keyof typeof initialTextValues;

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
  const [departmentCode, setDepartmentCode] = useState("");
  const [municipalityCode, setMunicipalityCode] = useState("");
  const [acceptances, setAcceptances] = useState({
    termsAccepted: false,
    dataProcessingAccepted: false,
    signatureAccepted: false,
  });
  const municipalitiesForDepartment = useMemo(
    () => municipalities.filter((municipality) => municipality.departmentCode === departmentCode),
    [departmentCode, municipalities],
  );

  function field(name: TextField) {
    return {
      value: values[name],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
        setValues((current) => ({ ...current, [name]: event.target.value })),
    };
  }

  return (
    <form action={action} className="space-y-6" aria-busy={pending}>
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="reviewFingerprint" value={reviewFingerprint} />
      <input type="hidden" name="submissionId" value={submissionId} />

      <fieldset
        className="space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <PenTool className="size-4 text-primary" aria-hidden="true" />
          <span>Recepción y firma</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="proposal-recipient">Quien recibe el pedido</Label>
            <Input
              {...field("recipientName")}
              id="proposal-recipient"
              name="recipientName"
              minLength={2}
              maxLength={200}
              autoComplete="name"
              required
              aria-invalid={state.fieldErrors?.recipientName ? true : undefined}
              aria-describedby={
                state.fieldErrors?.recipientName ? "proposal-recipient-error" : undefined
              }
            />
            <FieldErrors
              id="proposal-recipient-error"
              messages={state.fieldErrors?.recipientName}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-signer">Quien acepta y firma</Label>
            <Input
              {...field("signerName")}
              id="proposal-signer"
              name="signerName"
              minLength={2}
              maxLength={200}
              required
              aria-invalid={state.fieldErrors?.signerName ? true : undefined}
              aria-describedby={state.fieldErrors?.signerName ? "proposal-signer-error" : undefined}
            />
            <FieldErrors id="proposal-signer-error" messages={state.fieldErrors?.signerName} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-document-type">Documento del firmante</Label>
            <Select
              {...field("signerDocumentType")}
              id="proposal-document-type"
              name="signerDocumentType"
              required
              aria-invalid={state.fieldErrors?.signerDocumentType ? true : undefined}
              aria-describedby={
                state.fieldErrors?.signerDocumentType ? "proposal-document-type-error" : undefined
              }
            >
              <option value="13">Cédula de ciudadanía</option>
              <option value="12">Tarjeta de identidad</option>
              <option value="11">Registro civil</option>
              <option value="21">Tarjeta de extranjería</option>
              <option value="22">Cédula de extranjería</option>
              <option value="31">NIT</option>
              <option value="41">Pasaporte</option>
              <option value="42">Documento de identificación extranjero</option>
              <option value="50">NIT de otro país</option>
              <option value="91">Otro documento</option>
            </Select>
            <FieldErrors
              id="proposal-document-type-error"
              messages={state.fieldErrors?.signerDocumentType}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-document-number">Número de documento</Label>
            <Input
              {...field("signerDocumentNumber")}
              id="proposal-document-number"
              name="signerDocumentNumber"
              minLength={3}
              maxLength={30}
              pattern="[A-Za-z0-9.\-]{3,30}"
              required
              aria-invalid={state.fieldErrors?.signerDocumentNumber ? true : undefined}
              aria-describedby={
                state.fieldErrors?.signerDocumentNumber
                  ? "proposal-document-number-error"
                  : undefined
              }
            />
            <FieldErrors
              id="proposal-document-number-error"
              messages={state.fieldErrors?.signerDocumentNumber}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-buyer-document-type">
              Tipo de documento fiscal de la empresa
            </Label>
            <Select
              {...field("buyerDocumentType")}
              id="proposal-buyer-document-type"
              name="buyerDocumentType"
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
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-tax-regime">Régimen de IVA del comprador</Label>
            <Select
              {...field("buyerTaxRegime")}
              id="proposal-tax-regime"
              name="buyerTaxRegime"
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
        className="space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          <span>Dirección de entrega</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="proposal-department">Departamento</Label>
            <Select
              id="proposal-department"
              name="departmentCode"
              value={departmentCode}
              onChange={(event) => {
                setDepartmentCode(event.target.value);
                setMunicipalityCode("");
              }}
              required
              aria-invalid={state.fieldErrors?.departmentCode ? true : undefined}
              aria-describedby={
                state.fieldErrors?.departmentCode ? "proposal-department-error" : undefined
              }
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
              messages={state.fieldErrors?.departmentCode}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-municipality">Municipio</Label>
            <Select
              id="proposal-municipality"
              name="municipalityCode"
              value={municipalityCode}
              onChange={(event) => setMunicipalityCode(event.target.value)}
              disabled={!departmentCode}
              required
              aria-invalid={state.fieldErrors?.municipalityCode ? true : undefined}
              aria-describedby={
                state.fieldErrors?.municipalityCode ? "proposal-municipality-error" : undefined
              }
            >
              <option value="">Selecciona un municipio</option>
              {municipalitiesForDepartment.map((municipality) => (
                <option key={municipality.code} value={municipality.code}>
                  {municipality.name}
                </option>
              ))}
            </Select>
            <FieldErrors
              id="proposal-municipality-error"
              messages={state.fieldErrors?.municipalityCode}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-address">Dirección</Label>
            <Input
              {...field("addressLine1")}
              id="proposal-address"
              name="addressLine1"
              minLength={5}
              maxLength={200}
              autoComplete="street-address"
              required
              aria-invalid={state.fieldErrors?.addressLine1 ? true : undefined}
              aria-describedby={
                state.fieldErrors?.addressLine1 ? "proposal-address-error" : undefined
              }
            />
            <FieldErrors id="proposal-address-error" messages={state.fieldErrors?.addressLine1} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-address-2">Complemento (opcional)</Label>
            <Input
              {...field("addressLine2")}
              id="proposal-address-2"
              name="addressLine2"
              maxLength={200}
              aria-invalid={state.fieldErrors?.addressLine2 ? true : undefined}
              aria-describedby={
                state.fieldErrors?.addressLine2 ? "proposal-address-2-error" : undefined
              }
            />
            <FieldErrors id="proposal-address-2-error" messages={state.fieldErrors?.addressLine2} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-neighborhood">Barrio (opcional)</Label>
            <Input
              {...field("neighborhood")}
              id="proposal-neighborhood"
              name="neighborhood"
              maxLength={120}
              aria-invalid={state.fieldErrors?.neighborhood ? true : undefined}
              aria-describedby={
                state.fieldErrors?.neighborhood ? "proposal-neighborhood-error" : undefined
              }
            />
            <FieldErrors
              id="proposal-neighborhood-error"
              messages={state.fieldErrors?.neighborhood}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="proposal-postal">Código postal (opcional)</Label>
            <Input
              {...field("postalCode")}
              id="proposal-postal"
              name="postalCode"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              aria-invalid={state.fieldErrors?.postalCode ? true : undefined}
              aria-describedby={state.fieldErrors?.postalCode ? "proposal-postal-error" : undefined}
            />
            <FieldErrors id="proposal-postal-error" messages={state.fieldErrors?.postalCode} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="proposal-notes">Indicaciones de entrega (opcional)</Label>
            <Textarea
              {...field("deliveryNotes")}
              id="proposal-notes"
              name="deliveryNotes"
              maxLength={500}
              rows={3}
              aria-invalid={state.fieldErrors?.deliveryNotes ? true : undefined}
              aria-describedby={
                state.fieldErrors?.deliveryNotes ? "proposal-notes-error" : undefined
              }
            />
            <FieldErrors id="proposal-notes-error" messages={state.fieldErrors?.deliveryNotes} />
          </div>
        </div>
      </fieldset>

      <fieldset
        className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4 text-sm sm:p-5"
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
              onChange={(event) =>
                setAcceptances((current) => ({ ...current, termsAccepted: event.target.checked }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={state.fieldErrors?.termsAccepted ? true : undefined}
              aria-describedby={
                state.fieldErrors?.termsAccepted ? "proposal-terms-error" : undefined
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
          <FieldErrors id="proposal-terms-error" messages={state.fieldErrors?.termsAccepted} />
        </div>
        <div className="space-y-1">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="dataProcessingAccepted"
              value="true"
              checked={acceptances.dataProcessingAccepted}
              onChange={(event) =>
                setAcceptances((current) => ({
                  ...current,
                  dataProcessingAccepted: event.target.checked,
                }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={state.fieldErrors?.dataProcessingAccepted ? true : undefined}
              aria-describedby={
                state.fieldErrors?.dataProcessingAccepted ? "proposal-data-error" : undefined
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
            messages={state.fieldErrors?.dataProcessingAccepted}
          />
        </div>
        <div className="space-y-1">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              name="signatureAccepted"
              value="true"
              checked={acceptances.signatureAccepted}
              onChange={(event) =>
                setAcceptances((current) => ({
                  ...current,
                  signatureAccepted: event.target.checked,
                }))
              }
              className="mt-1 size-4 shrink-0 accent-primary"
              required
              aria-invalid={state.fieldErrors?.signatureAccepted ? true : undefined}
              aria-describedby={
                state.fieldErrors?.signatureAccepted ? "proposal-signature-error" : undefined
              }
            />
            <span>
              Declaro que estoy autorizado para aceptar esta propuesta a nombre de la empresa y que
              la firma registrada es veraz.
            </span>
          </label>
          <FieldErrors
            id="proposal-signature-error"
            messages={state.fieldErrors?.signatureAccepted}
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
