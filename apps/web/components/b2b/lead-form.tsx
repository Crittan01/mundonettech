"use client";

import { Building2, CheckCircle2, ClipboardList, UserCheck } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import { TurnstileField } from "@/components/auth/turnstile-field";
import {
  ColombianNitInput,
  ColombianPhoneInput,
  TitleCaseInput,
  ValidatedEmailInput,
} from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { captureB2bOpportunityAction } from "@/lib/actions/b2b-public";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

const initialTextValues = {
  legalName: "",
  commercialName: "",
  taxId: "",
  givenName: "",
  familyName: "",
  email: "",
  phoneE164: "",
  requirements: "",
};
type PlainTextField = Exclude<keyof typeof initialTextValues, "taxId" | "email" | "phoneE164">;

export function b2bLeadTextError(field: PlainTextField, value: string): string | undefined {
  const length = value.trim().length;
  const rules = {
    legalName: { label: "la razón social", minimum: 2, maximum: 200, required: true },
    commercialName: { label: "el nombre comercial", minimum: 0, maximum: 200, required: false },
    givenName: { label: "tus nombres", minimum: 2, maximum: 100, required: true },
    familyName: { label: "tus apellidos", minimum: 2, maximum: 100, required: true },
    requirements: {
      label: "la necesidad de compra",
      minimum: 10,
      maximum: 5000,
      required: true,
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

export function B2bLeadForm({ siteKey, nonce }: { siteKey: string; nonce: string }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(captureB2bOpportunityAction, initialActionState);
  const submissionIdRef = useRef<string | null>(null);
  const [values, setValues] = useState(initialTextValues);
  const [touched, setTouched] = useState<Partial<Record<PlainTextField, boolean>>>({});
  const [editedSinceError, setEditedSinceError] = useState<
    Partial<Record<keyof typeof initialTextValues, boolean>>
  >({});
  const [dataProcessingAccepted, setDataProcessingAccepted] = useState(false);
  const [dataProcessingTouched, setDataProcessingTouched] = useState(false);

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    setEditedSinceError({});
  }

  function serverFieldError(name: keyof typeof initialTextValues): string | undefined {
    if (editedSinceError[name]) return undefined;
    return state.fieldErrors?.[name]?.[0];
  }

  function markEdited(name: keyof typeof initialTextValues): void {
    setEditedSinceError((current) => (current[name] ? current : { ...current, [name]: true }));
  }

  function textError(name: PlainTextField): string | undefined {
    return touched[name] ? b2bLeadTextError(name, values[name]) : serverFieldError(name);
  }

  const dataProcessingError = dataProcessingTouched
    ? dataProcessingAccepted
      ? undefined
      : "Autoriza el tratamiento de datos para enviar la solicitud."
    : state.fieldErrors?.dataProcessingAccepted?.[0];

  if (state.status === "success") {
    return (
      <section className="rounded-2xl border border-success bg-card p-6 sm:p-8" aria-live="polite">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-success/40 bg-secondary text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-xl font-semibold">Solicitud registrada</h2>
            <p className="mt-2 leading-6 text-muted-foreground">{state.message}</p>
            <Link
              href="/productos"
              className="mt-5 inline-flex min-h-11 items-center rounded-md border border-border bg-secondary px-4 font-medium text-primary underline underline-offset-4 outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Seguir explorando el catálogo
            </Link>
          </div>
        </div>
      </section>
    );
  }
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
          ["b2b-legal-name", b2bLeadTextError("legalName", values.legalName)],
          ["b2b-commercial-name", b2bLeadTextError("commercialName", values.commercialName)],
          ["b2b-given-name", b2bLeadTextError("givenName", values.givenName)],
          ["b2b-family-name", b2bLeadTextError("familyName", values.familyName)],
          ["b2b-requirements", b2bLeadTextError("requirements", values.requirements)],
          [
            "b2b-data-processing",
            dataProcessingAccepted
              ? undefined
              : "Autoriza el tratamiento de datos para enviar la solicitud.",
          ],
        ];
        const firstCustomError = customErrors.find(([, message]) => Boolean(message));
        if (!nativeValid || firstCustomError) {
          setTouched({
            legalName: true,
            commercialName: true,
            givenName: true,
            familyName: true,
            requirements: true,
          });
          setDataProcessingTouched(true);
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
        const formData = new FormData(form);
        submissionIdRef.current ??= crypto.randomUUID();
        formData.set("submissionId", submissionIdRef.current);
        startTransition(() => action(formData));
      }}
      className="min-w-0 space-y-6"
      aria-busy={pending}
    >
      <div aria-hidden="true" className="absolute -left-[10000px]">
        <label htmlFor="b2b-website">No completes este campo</label>
        <input id="b2b-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <fieldset
        className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <Building2 className="size-4 text-primary" aria-hidden="true" />
          <span>Datos de la empresa</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TitleCaseInput
            id="b2b-legal-name"
            name="legalName"
            label="Razón social"
            defaultValue={values.legalName}
            minLength={2}
            maxLength={200}
            autoComplete="organization"
            required
            disabled={pending}
            error={textError("legalName")}
            onValueChange={(legalName) => {
              setValues((current) => ({ ...current, legalName }));
              markEdited("legalName");
            }}
          />
          <TitleCaseInput
            id="b2b-commercial-name"
            name="commercialName"
            label="Nombre comercial (opcional)"
            defaultValue={values.commercialName}
            maxLength={200}
            optional
            disabled={pending}
            error={textError("commercialName")}
            onValueChange={(commercialName) => {
              setValues((current) => ({ ...current, commercialName }));
              markEdited("commercialName");
            }}
          />
          <ColombianNitInput
            id="b2b-tax-id"
            name="taxId"
            label="NIT con dígito de verificación"
            defaultValue={values.taxId}
            description="Escribe el NIT y valida el dígito de verificación calculado con el módulo 11 de la DIAN."
            impact="Identificación tributaria de la organización"
            required
            disabled={pending}
            error={serverFieldError("taxId")}
            onValueChange={(taxId) => {
              setValues((current) => ({ ...current, taxId }));
              markEdited("taxId");
            }}
          />
        </div>
      </fieldset>

      <fieldset
        className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5"
        disabled={pending}
      >
        <legend className="flex items-center gap-2 px-1 text-base font-semibold text-foreground">
          <UserCheck className="size-4 text-primary" aria-hidden="true" />
          <span>Contacto comercial</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TitleCaseInput
            id="b2b-given-name"
            name="givenName"
            label="Nombres"
            defaultValue={values.givenName}
            minLength={2}
            maxLength={100}
            autoComplete="given-name"
            required
            disabled={pending}
            error={textError("givenName")}
            onValueChange={(givenName) => {
              setValues((current) => ({ ...current, givenName }));
              markEdited("givenName");
            }}
          />
          <TitleCaseInput
            id="b2b-family-name"
            name="familyName"
            label="Apellidos"
            defaultValue={values.familyName}
            minLength={2}
            maxLength={100}
            autoComplete="family-name"
            required
            disabled={pending}
            error={textError("familyName")}
            onValueChange={(familyName) => {
              setValues((current) => ({ ...current, familyName }));
              markEdited("familyName");
            }}
          />
          <ValidatedEmailInput
            id="b2b-email"
            name="email"
            label="Correo de trabajo"
            defaultValue={values.email}
            description="Usa un correo completo; se normaliza a minúsculas y sin espacios."
            required
            disabled={pending}
            error={serverFieldError("email")}
            onValueChange={(email) => {
              setValues((current) => ({ ...current, email }));
              markEdited("email");
            }}
          />
          <ColombianPhoneInput
            id="b2b-phone"
            name="phoneE164"
            label="Teléfono"
            defaultValue={values.phoneE164}
            description="Ingresa 10 dígitos de un móvil que inicie en 3 o un fijo colombiano que inicie en 60."
            required
            disabled={pending}
            error={serverFieldError("phoneE164")}
            onValueChange={(phoneE164) => {
              setValues((current) => ({ ...current, phoneE164 }));
              markEdited("phoneE164");
            }}
          />
        </div>
      </fieldset>

      <div className="min-w-0 space-y-2 rounded-xl border border-border bg-secondary/25 p-4 sm:p-5">
        <Label
          htmlFor="b2b-requirements"
          className="flex items-center gap-2 text-base font-semibold"
        >
          <ClipboardList className="size-4 text-primary" aria-hidden="true" />
          <span>
            ¿Qué necesita tu empresa?
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          </span>
        </Label>
        <Textarea
          id="b2b-requirements"
          name="requirements"
          value={values.requirements}
          onChange={(event) => {
            setValues((current) => ({ ...current, requirements: event.target.value }));
            markEdited("requirements");
          }}
          onBlur={() => setTouched((current) => ({ ...current, requirements: true }))}
          onInvalid={() => setTouched((current) => ({ ...current, requirements: true }))}
          minLength={10}
          maxLength={5000}
          rows={5}
          placeholder="Cuéntanos productos, cantidades, referencias y fecha estimada de compra."
          disabled={pending}
          required
          aria-invalid={textError("requirements") ? true : undefined}
          aria-describedby={`b2b-requirements-help b2b-requirements-count${
            textError("requirements") ? " b2b-requirements-error" : ""
          }`}
        />
        <FieldErrors
          id="b2b-requirements-error"
          messages={textError("requirements") ? [textError("requirements")!] : undefined}
        />
        <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
          <p id="b2b-requirements-help">
            No incluyas contraseñas, datos de tarjetas ni información sensible innecesaria.
          </p>
          <span id="b2b-requirements-count" className="shrink-0 tabular-nums">
            {values.requirements.length}/5000<span className="sr-only"> caracteres</span>
          </span>
        </div>
      </div>

      <div className="space-y-2">
        <label className="flex items-start gap-3 rounded-xl border border-border bg-secondary/30 p-4 text-sm">
          <input
            id="b2b-data-processing"
            type="checkbox"
            name="dataProcessingAccepted"
            value="true"
            checked={dataProcessingAccepted}
            onChange={(event) => {
              setDataProcessingAccepted(event.target.checked);
              setDataProcessingTouched(true);
            }}
            onInvalid={() => setDataProcessingTouched(true)}
            className="mt-1 size-4 shrink-0 accent-primary"
            disabled={pending}
            required
            aria-invalid={dataProcessingError ? true : undefined}
            aria-describedby={dataProcessingError ? "b2b-data-processing-error" : undefined}
          />
          <span>
            Autorizo el tratamiento de datos para gestionar esta solicitud según la{" "}
            <Link
              href="/legal/tratamiento-datos-personales"
              className="rounded-sm text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              target="_blank"
              rel="noopener noreferrer"
            >
              política de tratamiento de datos
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </Link>{" "}
            y la{" "}
            <Link
              href="/legal/privacidad"
              className="rounded-sm text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              target="_blank"
              rel="noopener noreferrer"
            >
              política de privacidad
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </Link>
            .
          </span>
        </label>
        <FieldErrors
          id="b2b-data-processing-error"
          messages={dataProcessingError ? [dataProcessingError] : undefined}
        />
      </div>

      <TurnstileField siteKey={siteKey} nonce={nonce} action="b2b_lead" state={state} />
      <FormMessage state={state} />
      <Button
        type="submit"
        size="lg"
        className="w-full sm:w-auto"
        disabled={!hydrated || pending}
        aria-busy={pending}
      >
        {pending ? "Registrando solicitud…" : "Solicitar propuesta comercial"}
      </Button>
    </form>
  );
}
