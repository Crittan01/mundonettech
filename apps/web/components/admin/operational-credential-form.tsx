"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from "react";

import { AdminCharacterCount } from "@/components/admin/admin-character-count";
import { IntegrationProviderGuide } from "@/components/admin/integration-provider-guide";
import {
  credentialFormValues,
  validateOperationalCredentialValues,
} from "@/components/admin/integration-credential-validation";
import {
  operationalProviders,
  type OperationalProvider,
} from "@/components/admin/integration-provider-guides";
import { FormMessage } from "@/components/auth/form-message";
import {
  ColombianPhoneInput,
  DaneCombobox,
  FieldHelpHint,
  StrictIntegerInput,
  ValidatedEmailInput,
  type DaneOption,
} from "@/components/forms";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { calculateNitVerificationDigit } from "../forms/identity-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createOperationalCredentialAction,
  rotateOperationalCredentialAction,
} from "@/lib/actions/admin-operational-credentials";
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

const createOperationalCredentialWithReauth = withMfaReauthPrompt(
  createOperationalCredentialAction,
);
const rotateOperationalCredentialWithReauth = withMfaReauthPrompt(
  rotateOperationalCredentialAction,
);

type Field = {
  readonly name: string;
  readonly label: string;
  readonly description?: string;
  readonly secret?: boolean;
  readonly optional?: boolean;
  readonly defaultValue?: string;
  readonly type?: "email" | "date" | "url";
  readonly section?: string;
  readonly multiline?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly min?: number;
  readonly max?: number;
  readonly pattern?: string;
  readonly patternMessage?: string;
  readonly digitsOnly?: boolean;
  readonly counter?: boolean;
};

const fields: Record<OperationalProvider, readonly Field[]> = {
  aveonline: [
    {
      section: "Cuenta y remitente",
      name: "username",
      label: "Usuario Aveonline",
      description: "Usuario operativo entregado para esta cuenta, sin correos de personas.",
      maxLength: 120,
    },
    {
      name: "password",
      label: "Contraseña Aveonline",
      secret: true,
      minLength: 8,
      maxLength: 255,
    },
    { name: "companyId", label: "ID de empresa", maxLength: 30 },
    { name: "companyCode", label: "Código de empresa", maxLength: 60 },
    {
      name: "companyDocument",
      label: "NIT o documento del remitente",
      description: "Copia el documento registrado en el contrato, sin añadir texto adicional.",
      minLength: 3,
      maxLength: 30,
    },
    {
      name: "originLegalName",
      label: "Razón social del remitente",
      minLength: 2,
      maxLength: 200,
      counter: true,
    },
    {
      name: "originEmail",
      label: "Correo operativo del remitente",
      type: "email",
      maxLength: 320,
    },
    { name: "agentId", label: "ID de agente", maxLength: 30 },
    { name: "carrierId", label: "ID de transportador", maxLength: 30 },
    {
      section: "Endpoints documentados",
      name: "authUrl",
      label: "URL de autenticación",
      type: "url",
      maxLength: 2048,
      defaultValue: "https://app.aveonline.co/api/comunes/v1.0/autenticarusuario.php",
    },
    {
      name: "labelsUrl",
      label: "URL de generación de guías",
      type: "url",
      maxLength: 2048,
      defaultValue: "https://app.aveonline.co/api/nal/v1.0/generarGuiaTransporteNacional.php",
    },
    {
      name: "lookupUrl",
      label: "URL de conciliación con {requestKey}",
      description:
        "Conserva literalmente el marcador {requestKey}; el servidor lo reemplaza al conciliar.",
      type: "url",
      maxLength: 2048,
      defaultValue: "https://app.aveonline.co/api/nal/v1.0/guia.php?dsreferencia={requestKey}",
    },
  ],
  resend: [
    {
      section: "Remitente y API",
      name: "apiKey",
      label: "Llave API de Resend",
      secret: true,
      minLength: 20,
      maxLength: 255,
      pattern: "re_.+",
      patternMessage: "La llave API de Resend debe comenzar con re_.",
    },
    { name: "fromEmail", label: "Correo remitente verificado", type: "email", maxLength: 320 },
    {
      name: "fromName",
      label: "Nombre del remitente",
      minLength: 2,
      maxLength: 120,
      counter: true,
    },
    {
      name: "replyTo",
      label: "Respuesta a (opcional)",
      description: "Déjalo vacío si no quieres configurar una dirección de respuesta distinta.",
      type: "email",
      maxLength: 320,
      optional: true,
    },
    {
      name: "apiUrl",
      label: "Endpoint de envío",
      type: "url",
      maxLength: 2048,
      defaultValue: "https://api.resend.com/emails",
    },
    {
      section: "Firmas y baja",
      name: "svixSecret",
      label: "Secreto Svix (whsec_…)",
      secret: true,
      minLength: 28,
      maxLength: 255,
      pattern: "whsec_[A-Za-z0-9+/=_-]{22,249}",
      patternMessage:
        "El secreto de firma Svix debe iniciar con whsec_ y contener entre 16 y 128 bytes en base64.",
    },
    {
      name: "unsubscribeSecret",
      label: "Secreto HMAC de baja (base64, ≥32 bytes)",
      secret: true,
      minLength: 43,
      maxLength: 255,
      pattern: "[A-Za-z0-9+/=_-]{43,255}",
      patternMessage:
        "Usa base64 o base64url válido que decodifique al menos 32 bytes (≥ 43 caracteres), sin espacios.",
    },
  ],
  meta: [
    {
      section: "Meta Conversions API",
      name: "pixelId",
      label: "ID numérico del píxel",
      description: "Contiene entre 5 y 32 dígitos, sin espacios ni guiones.",
      digitsOnly: true,
      pattern: "[0-9]{5,32}",
      patternMessage: "Ingresa entre 5 y 32 dígitos para el píxel.",
      maxLength: 32,
    },
    {
      name: "accessToken",
      label: "Token de acceso del sistema de Meta",
      secret: true,
      minLength: 20,
      maxLength: 4096,
      pattern: "\\S+",
      patternMessage: "El token no puede contener espacios.",
    },
    {
      name: "testEventCode",
      label: "Código de eventos de prueba (opcional; prohibido en PRD)",
      optional: true,
      minLength: 3,
      maxLength: 100,
      pattern: "[A-Za-z0-9_-]{3,100}",
      patternMessage: "Usa entre 3 y 100 letras, números, guiones o guiones bajos.",
    },
  ],
  gemini: [
    {
      section: "Copiloto B2B 0-PII",
      name: "apiKey",
      label: "Llave API de Gemini",
      secret: true,
      minLength: 20,
      maxLength: 500,
      pattern: "\\S+",
      patternMessage: "La llave API no puede contener espacios.",
    },
    {
      name: "model",
      label: "Modelo habilitado (por ejemplo, gemini-2.5-flash)",
      minLength: 2,
      maxLength: 120,
      pattern: "[A-Za-z0-9._-]{2,120}",
      patternMessage: "Usa el nombre exacto del modelo, sin espacios ni barras.",
    },
    {
      name: "apiUrl",
      label: "Base oficial de modelos",
      description: "Debe coincidir exactamente con la URL precargada, sin parámetros.",
      type: "url",
      maxLength: 2048,
      defaultValue: "https://generativelanguage.googleapis.com/v1beta/models",
    },
  ],
  dian: [
    {
      section: "Proveedor autorizado",
      name: "bearerToken",
      label: "Bearer del proveedor DIAN",
      secret: true,
      minLength: 20,
      maxLength: 4096,
    },
    {
      name: "providerUrl",
      label: "URL base del proveedor autorizado",
      type: "url",
      maxLength: 2048,
    },
    {
      section: "Emisor tributario",
      name: "issuerNit",
      label: "NIT del emisor",
      description: "Solo el número base, sin el dígito de verificación ni guiones.",
      digitsOnly: true,
      pattern: "[0-9]{5,15}",
      patternMessage: "Ingresa el NIT base con 5 a 15 dígitos.",
      maxLength: 15,
    },
    {
      name: "issuerDv",
      label: "Dígito de verificación",
      description: "Un solo dígito, separado del NIT base.",
      digitsOnly: true,
      pattern: "[0-9]",
      patternMessage: "Ingresa exactamente un dígito.",
      minLength: 1,
      maxLength: 1,
    },
    {
      name: "issuerLegalName",
      label: "Razón social",
      minLength: 2,
      maxLength: 200,
      counter: true,
    },
    { name: "issuerEmail", label: "Correo tributario", type: "email", maxLength: 320 },
    {
      name: "issuerPhoneE164",
      label: "Teléfono del emisor",
      description: "Se normaliza con indicativo +57 antes de cifrar.",
    },
    { name: "issuerAddress", label: "Dirección registrada", minLength: 5, maxLength: 200 },
    { name: "issuerDepartmentCode", label: "Ubicación DANE del emisor" },
    { name: "issuerDepartmentName", label: "Nombre de departamento" },
    { name: "issuerMunicipalityCode", label: "Código DANE de municipio" },
    { name: "issuerMunicipalityName", label: "Nombre de municipio" },
    {
      name: "issuerPostalCode",
      label: "Código postal",
      digitsOnly: true,
      pattern: "[0-9]{6}",
      patternMessage: "Ingresa los 6 dígitos del código postal.",
      minLength: 6,
      maxLength: 6,
    },
    {
      section: "Software y resolución",
      name: "softwareId",
      label: "ID de software DIAN",
      minLength: 8,
      maxLength: 64,
      pattern: "[A-Za-z0-9-]{8,64}",
      patternMessage: "Usa de 8 a 64 letras, números o guiones.",
    },
    { name: "softwarePin", label: "PIN de software", secret: true, minLength: 5, maxLength: 255 },
    {
      section: "Firma XML-DSig",
      name: "signatureTrustAnchorPem",
      label: "Certificado X.509 del firmante (PEM; obligatorio en PRD)",
      description: "Pega únicamente el certificado público, no una llave privada.",
      multiline: true,
      optional: true,
      minLength: 500,
      maxLength: 16_384,
      counter: true,
    },
    {
      name: "invoicePrefix",
      label: "Prefijo autorizado de factura",
      maxLength: 20,
      pattern: "[A-Z0-9-]{1,20}",
      patternMessage: "Usa mayúsculas, números o guiones, hasta 20 caracteres.",
    },
    { name: "invoiceResolutionNumber", label: "Número de resolución", maxLength: 40 },
    {
      name: "invoiceResolutionStart",
      label: "Inicio del rango autorizado",
      min: 1,
      max: 2_147_483_647,
    },
    {
      name: "invoiceResolutionEnd",
      label: "Fin del rango autorizado",
      min: 1,
      max: 2_147_483_647,
    },
    { name: "invoiceResolutionDate", label: "Fecha de resolución", type: "date", maxLength: 10 },
    { name: "invoiceResolutionValidFrom", label: "Vigencia desde", type: "date", maxLength: 10 },
    { name: "invoiceResolutionValidTo", label: "Vigencia hasta", type: "date", maxLength: 10 },
    {
      name: "creditNotePrefix",
      label: "Prefijo de nota crédito",
      maxLength: 20,
      pattern: "[A-Z0-9-]{1,20}",
      patternMessage: "Usa mayúsculas, números o guiones, hasta 20 caracteres.",
    },
  ],
};

const providerLabels: Record<OperationalProvider, string> = {
  aveonline: "Aveonline",
  resend: "Resend",
  dian: "Proveedor autorizado DIAN",
  gemini: "Gemini para Copiloto B2B",
  meta: "Meta Conversions API",
};

type CredentialControl = HTMLInputElement | HTMLTextAreaElement;

function nativeError(control: CredentialControl, field: Field): string | undefined {
  const validity = control.validity;
  if (validity.valid) return undefined;
  if (validity.valueMissing) return "Completa este campo.";
  if (validity.typeMismatch && field.type === "email") {
    return "Ingresa un correo completo, como usuario@dominio.com.";
  }
  if (validity.typeMismatch && field.type === "url") {
    return "Ingresa una URL absoluta y válida.";
  }
  if (validity.tooShort) return `Usa al menos ${field.minLength ?? 1} caracteres.`;
  if (validity.tooLong) return `Usa máximo ${field.maxLength ?? 0} caracteres.`;
  if (validity.patternMismatch) {
    return field.patternMessage ?? "El valor no tiene el formato esperado.";
  }
  return "Revisa el valor de este campo.";
}

function sanitizeDigits(value: string, maxLength?: number): string {
  const digits = value.replace(/\D/g, "");
  return maxLength !== undefined ? digits.slice(0, maxLength) : digits;
}

function OperationalField({
  field,
  id,
  required,
  defaultValue,
  disabled,
  externalError,
  onEdit,
}: {
  readonly field: Field;
  readonly id: string;
  readonly required: boolean;
  readonly defaultValue: string;
  readonly disabled: boolean;
  readonly externalError?: string | undefined;
  readonly onEdit: (value: string) => void;
}) {
  const [localError, setLocalError] = useState<string>();
  const [length, setLength] = useState(defaultValue.length);
  const [digitValue, setDigitValue] = useState(() =>
    field.digitsOnly ? sanitizeDigits(defaultValue, field.maxLength) : defaultValue,
  );
  const error = externalError ?? localError;
  const describedBy =
    [
      field.description ? `${id}-hint` : null,
      field.counter ? `${id}-count` : null,
      error ? `${id}-error` : null,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" ") || undefined;

  function applyInsertedDigits(input: HTMLInputElement, rawText: string) {
    const digits = rawText.replace(/\D/g, "");
    if (!digits) return;
    const next = sanitizeDigits(valueWithInsertedText(input, digits), field.maxLength);
    setDigitValue(next);
    if (field.counter && !field.secret) setLength(next.length);
    if (localError) setLocalError(undefined);
    onEdit(next);
  }

  const shared = {
    id,
    name: field.name,
    minLength: field.minLength,
    maxLength: field.maxLength,
    disabled,
    required,
    autoComplete: field.secret ? ("new-password" as const) : ("off" as const),
    spellCheck: false,
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": describedBy,
    onInvalid: (event: SyntheticEvent<CredentialControl>) => {
      setLocalError(nativeError(event.currentTarget, field));
    },
    onBlur: (event: FocusEvent<CredentialControl>) => {
      if (!event.currentTarget.checkValidity()) {
        setLocalError(nativeError(event.currentTarget, field));
      } else if (localError) {
        setLocalError(undefined);
      }
    },
  };

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{field.label}</Label>
      {field.multiline ? (
        <Textarea
          {...shared}
          defaultValue={defaultValue}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
            if (field.counter && !field.secret) setLength(event.currentTarget.value.length);
            if (localError) setLocalError(nativeError(event.currentTarget, field));
            onEdit(event.currentTarget.value);
          }}
          rows={8}
          className="min-h-32 max-w-full font-mono text-sm break-all"
        />
      ) : field.digitsOnly ? (
        <Input
          {...shared}
          value={digitValue}
          type="text"
          inputMode="numeric"
          pattern={field.pattern}
          className="tabular-nums"
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => rejectInvalidKey(event, /^[0-9]$/)}
          onBeforeInput={(event) => {
            const native = event.nativeEvent;
            if ("data" in native && typeof native.data === "string" && /\D/.test(native.data)) {
              event.preventDefault();
            }
          }}
          onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedDigits(event.currentTarget, pastedText(event));
          }}
          onDrop={(event: DragEvent<HTMLInputElement>) => {
            event.preventDefault();
            applyInsertedDigits(event.currentTarget, droppedText(event));
          }}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const next = sanitizeDigits(event.currentTarget.value, field.maxLength);
            setDigitValue(next);
            if (field.counter && !field.secret) setLength(next.length);
            if (localError) setLocalError(nativeError(event.currentTarget, field));
            onEdit(next);
          }}
        />
      ) : (
        <Input
          {...shared}
          defaultValue={defaultValue}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            if (field.counter && !field.secret) setLength(event.currentTarget.value.length);
            if (localError) setLocalError(nativeError(event.currentTarget, field));
            onEdit(event.currentTarget.value);
          }}
          type={field.secret ? "password" : (field.type ?? "text")}
          pattern={field.pattern}
        />
      )}
      <FieldHelpHint id={`${id}-hint`} description={field.description} />
      {field.counter && !field.secret && field.maxLength !== undefined ? (
        <AdminCharacterCount id={`${id}-count`} length={length} maximum={field.maxLength} />
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function DianLocationFields({
  id,
  options,
  disabled,
}: {
  readonly id: string;
  readonly options: readonly DaneOption[];
  readonly disabled: boolean;
}) {
  const [selected, setSelected] = useState<DaneOption | null>(null);
  return (
    <div className="min-w-0 space-y-2">
      <DaneCombobox
        id={id}
        name="issuerMunicipalityCode"
        label="Municipio y departamento DANE del emisor"
        description="Busca por municipio, departamento o código. Al seleccionar se completan los cuatro datos oficiales sin escribirlos manualmente."
        impact="Identidad tributaria del emisor en los documentos electrónicos"
        options={options}
        required
        disabled={disabled}
        onValueChange={(code) =>
          setSelected(options.find((option) => option.code === code) ?? null)
        }
      />
      <input
        type="hidden"
        name="issuerDepartmentCode"
        value={selected?.departmentCode ?? ""}
        readOnly
      />
      <input
        type="hidden"
        name="issuerDepartmentName"
        value={selected?.departmentName ?? ""}
        readOnly
      />
      <input type="hidden" name="issuerMunicipalityName" value={selected?.name ?? ""} readOnly />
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

export interface ActiveOperationalProviderSummary {
  readonly id: string;
  readonly count: number;
  readonly keyVersion: number;
  readonly updatedAtLabel: string;
}

export function OperationalCredentialForm({
  environment,
  credential,
  daneOptions,
  activeProviders,
  mfaStale = false,
  initialProvider,
  lockProvider = false,
  guideHeadingLevel,
  idPrefix = "",
}: {
  readonly environment: string;
  readonly credential?: { id: string; provider: OperationalProvider };
  readonly daneOptions: readonly DaneOption[];
  readonly activeProviders?:
    Readonly<Partial<Record<OperationalProvider, ActiveOperationalProviderSummary>>> | undefined;
  readonly mfaStale?: boolean | undefined;
  readonly initialProvider?: OperationalProvider | undefined;
  readonly lockProvider?: boolean | undefined;
  readonly guideHeadingLevel?: "h3" | "h4" | undefined;
  readonly idPrefix?: string | undefined;
}) {
  const hydrated = useHydrated();
  const [provider, setProvider] = useState<OperationalProvider>(
    credential?.provider ?? initialProvider ?? "aveonline",
  );
  const [state, action, pending] = useActionState(
    credential ? rotateOperationalCredentialWithReauth : createOperationalCredentialWithReauth,
    initialActionState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const [dismissedState, setDismissedState] = useState<ActionState | null>(null);
  const [revision, setRevision] = useState(0);
  const [crossErrors, setCrossErrors] = useState<Record<string, string>>({});
  const values = state.values?.provider === provider ? state.values : undefined;
  const [accountName, setAccountName] = useState(values?.accountName ?? "");
  const [dianNit, setDianNit] = useState(values?.issuerNit ?? "");
  const [dianDv, setDianDv] = useState(values?.issuerDv ?? "");
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setRevision((current) => current + 1);
      setCrossErrors({});
      setAccountName("");
      setDianNit("");
      setDianDv("");
    }
  }, [state]);
  if (!pending && state.status === "success" && dismissedState !== state) {
    return (
      <div className="space-y-3 rounded-lg border border-success bg-card p-4">
        <FormMessage state={state} />
        <p className="text-sm text-muted-foreground">
          Los campos secretos se descartaron de esta vista.
        </p>
        <Button type="button" variant="outline" onClick={() => setDismissedState(state)}>
          {credential ? "Rotar nuevamente" : "Conectar otro proveedor"}
        </Button>
      </div>
    );
  }
  const currentFields = fields[provider].filter(
    (field) => !(provider === "meta" && environment === "PRD" && field.name === "testEventCode"),
  );
  const expectedDianDv = provider === "dian" ? calculateNitVerificationDigit(dianNit.trim()) : null;
  const inlineDianDvError =
    expectedDianDv !== null && dianDv.trim().length === 1 && dianDv.trim() !== expectedDianDv
      ? `El dígito de verificación no coincide con el NIT (esperado: ${expectedDianDv}).`
      : undefined;
  const clearError = (field: string) => {
    setCrossErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };
  function submitForm(form: HTMLFormElement) {
    if (!hydrated || pending) return;
    const invalidControls: Array<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement> = [];
    for (const control of form.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea")) {
      if (control.disabled || control.getClientRects().length === 0) continue;
      if (!control.checkValidity()) invalidControls.push(control);
    }
    const formData = new FormData(form);
    const errors = validateOperationalCredentialValues(
      provider,
      credentialFormValues(formData),
      environment,
      !credential,
    );
    const hasCrossErrors = Object.keys(errors).length > 0;
    setCrossErrors(hasCrossErrors ? errors : {});
    if (invalidControls.length > 0 || hasCrossErrors) {
      if (!hasCrossErrors && invalidControls.length > 0) {
        invalidControls[0]?.focus();
      } else {
        focusFirstInvalid(form);
      }
      return;
    }
    startTransition(() => action(formData));
  }
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submitForm(event.currentTarget);
      }}
      className="min-w-0 space-y-5"
      aria-busy={pending}
    >
      {credential ? <input type="hidden" name="credentialId" value={credential.id} /> : null}
      <input type="hidden" name="provider" value={provider} />
      <div className={`grid min-w-0 grid-cols-1 gap-4 ${lockProvider ? "" : "2xl:grid-cols-2"}`}>
        {!credential && !lockProvider ? (
          <div className="min-w-0 space-y-2">
            <Label htmlFor="operational-provider">Proveedor</Label>
            <Select
              id="operational-provider"
              value={provider}
              onChange={(event) => {
                if (operationalProviders.includes(event.target.value as OperationalProvider)) {
                  setProvider(event.target.value as OperationalProvider);
                  setRevision((current) => current + 1);
                  setCrossErrors({});
                  setDianNit("");
                  setDianDv("");
                }
              }}
              disabled={pending}
              aria-describedby="operational-provider-help"
            >
              {operationalProviders.map((option) => (
                <option key={option} value={option}>
                  {activeProviders?.[option]
                    ? `${providerLabels[option]} · Conectado`
                    : providerLabels[option]}
                </option>
              ))}
            </Select>
            <p id="operational-provider-help" className="text-xs text-muted-foreground">
              La guía y los campos cambian según el contrato elegido.
            </p>
          </div>
        ) : null}
        {!credential ? (
          <OperationalField
            key={`account-${revision}`}
            field={{
              name: "accountName",
              label: "Nombre operativo de la integración",
              description: `Ambiente aislado: ${environment}. No incluyas PII ni secretos en este nombre.`,
              minLength: 1,
              maxLength: 120,
              counter: true,
            }}
            id="operational-account-new"
            required
            defaultValue={accountName}
            disabled={pending}
            externalError={crossErrors.accountName}
            onEdit={(value) => {
              setAccountName(value);
              clearError("accountName");
            }}
          />
        ) : null}
      </div>
      {!credential && activeProviders?.[provider] ? (
        <div
          role="status"
          data-testid={`operational-active-banner-${provider}`}
          className="space-y-1.5 rounded-xl border border-success/45 bg-card p-4 text-sm"
        >
          <p className="font-semibold text-foreground">
            {providerLabels[provider]} ya está conectado en {environment} (clave v
            {activeProviders[provider].keyVersion} · act. {activeProviders[provider].updatedAtLabel}
            {activeProviders[provider].count > 1
              ? ` · ${activeProviders[provider].count} cuentas activas`
              : ""}
            )
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            Por seguridad de la bóveda AES-256-GCM, los campos del formulario siempre aparecen
            vacíos y nunca muestran secretos guardados. Usa «Probar conexión» en el resumen superior
            o rota esta credencial en{" "}
            <a
              href="/admin/integraciones?tab=credenciales"
              className="font-medium text-primary underline underline-offset-4"
            >
              Credenciales registradas
            </a>
            .
          </p>
        </div>
      ) : !credential && mfaStale ? (
        <div
          role="status"
          data-testid="operational-mfa-stale-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/45 bg-card p-4 text-sm"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-foreground">
              Confirma tu autenticador para ver si {providerLabels[provider]} ya está conectado en{" "}
              {environment}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              Por seguridad de la bóveda AES-256-GCM, los campos siempre aparecen vacíos y el estado
              activo se oculta cuando vence la verificación de 10 minutos.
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
      <IntegrationProviderGuide
        provider={provider}
        environment={environment}
        compact
        headingLevel={guideHeadingLevel ?? (credential ? "h4" : "h3")}
      />
      <div key={`${provider}-${revision}`} className="min-w-0 space-y-5">
        {currentFields.map((field, index) => {
          const heading = field.section && field.section !== currentFields[index - 1]?.section;
          const id = `${idPrefix}${provider}-${field.name}-${credential?.id ?? "new"}`;
          const required =
            field.name === "signatureTrustAnchorPem"
              ? environment === "PRD"
              : !field.optional && field.name !== "replyTo";
          const defaultValue = field.secret
            ? ""
            : (values?.[field.name] ?? field.defaultValue ?? "");
          if (provider === "dian" && field.name === "issuerDepartmentCode") {
            return (
              <DianLocationFields
                key={`${provider}-dane-location`}
                id={`${idPrefix}${provider}-location-${credential?.id ?? "new"}`}
                options={daneOptions}
                disabled={pending}
              />
            );
          }
          if (
            provider === "dian" &&
            ["issuerDepartmentName", "issuerMunicipalityCode", "issuerMunicipalityName"].includes(
              field.name,
            )
          ) {
            return null;
          }
          if (provider === "dian" && field.name === "issuerPhoneE164") {
            return (
              <ColombianPhoneInput
                key={`${provider}-${field.name}`}
                id={id}
                name={field.name}
                label={field.label}
                description={field.description}
                required
                disabled={pending}
              />
            );
          }
          const fieldError =
            provider === "dian" && field.name === "issuerDv"
              ? (crossErrors.issuerDv ?? inlineDianDvError)
              : crossErrors[field.name];
          return (
            <div key={`${provider}-${field.name}`} className="min-w-0">
              {heading ? (
                credential ? (
                  <h4 className="border-t border-border pt-4 font-semibold">{field.section}</h4>
                ) : (
                  <h3 className="border-t border-border pt-4 font-semibold">{field.section}</h3>
                )
              ) : null}
              <div className="mt-3">
                {field.type === "email" ? (
                  <ValidatedEmailInput
                    id={id}
                    name={field.name}
                    label={field.label}
                    description={field.description}
                    defaultValue={defaultValue}
                    required={required}
                    optional={!required}
                    disabled={pending}
                    error={fieldError}
                    onValueChange={() => clearError(field.name)}
                  />
                ) : provider === "dian" &&
                  (field.name === "invoiceResolutionStart" ||
                    field.name === "invoiceResolutionEnd") ? (
                  <StrictIntegerInput
                    id={id}
                    name={field.name}
                    label={field.label}
                    description={field.description}
                    defaultValue={defaultValue}
                    required={required}
                    optional={!required}
                    min={field.min}
                    max={field.max}
                    disabled={pending}
                    error={fieldError}
                    onValueChange={() => {
                      clearError(field.name);
                      clearError("invoiceResolutionEnd");
                    }}
                  />
                ) : (
                  <OperationalField
                    field={field}
                    id={id}
                    required={required}
                    defaultValue={defaultValue}
                    disabled={pending}
                    externalError={fieldError}
                    onEdit={(value) => {
                      clearError(field.name);
                      if (provider === "dian" && field.name === "issuerNit") {
                        setDianNit(value);
                        clearError("issuerDv");
                      } else if (provider === "dian" && field.name === "issuerDv") {
                        setDianDv(value);
                      } else if (
                        provider === "dian" &&
                        (field.name === "invoiceResolutionDate" ||
                          field.name === "invoiceResolutionValidFrom" ||
                          field.name === "invoiceResolutionValidTo")
                      ) {
                        clearError("invoiceResolutionValidTo");
                      }
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <FormMessage state={state} />
      <Button
        type="button"
        disabled={!hydrated || pending}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (formRef.current) submitForm(formRef.current);
        }}
      >
        {pending
          ? "Validando y cifrando…"
          : credential
            ? "Rotar y cifrar credencial"
            : "Cifrar y guardar credencial"}
      </Button>
    </form>
  );
}
