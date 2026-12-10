"use client";

import type { StoreSettingsInput } from "@mundonettech/cms";
import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { FormMessage } from "@/components/auth/form-message";
import {
  BusinessHoursBuilder,
  ColombianNitInput,
  ColombianPhoneInput,
  CopCurrencyInput,
  DaneCombobox,
  DurationInput,
  FieldHelpHint,
  SocialUrlInput,
  StrictIntegerInput,
  TitleCaseInput,
  ValidatedEmailInput,
  type DaneOption,
} from "@/components/forms";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { initialActionState } from "@/lib/action-state";
import { saveStoreSettingsAction } from "@/lib/actions/admin-cms";
import { useHydrated } from "@/lib/use-hydrated";

import { AdminCard } from "./ui/admin-card";
import { AdminConfirmDialog } from "./ui/admin-confirm-dialog";
import { AdminTabs } from "./ui/admin-tabs";
import {
  buildOrderNumberPreview,
  buildUvtYearOptions,
  calculateAnnualRevenueEquivalence,
  hasUnsafeHtmlTag,
  isSafeStorefrontHref,
  normalizeOrderNumberPrefix,
} from "./store-settings-utils";

type ReturnedValues = Record<string, string> | undefined;

interface SettingsPanelProps {
  readonly settings: StoreSettingsInput;
  readonly values: ReturnedValues;
  readonly pending: boolean;
}

function fieldDefault(values: ReturnedValues, name: string, fallback: string): string {
  return values?.[name] ?? fallback;
}

function checkboxDefault(values: ReturnedValues, name: string, fallback: boolean): boolean {
  return values ? ["on", "true"].includes(values[name] ?? "") : fallback;
}

interface SettingsTextFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly defaultValue: string;
  readonly disabled: boolean;
  readonly description?: string | undefined;
  readonly impact?: string | undefined;
  readonly impactHref?: string | undefined;
  readonly required?: boolean | undefined;
  readonly maxLength?: number | undefined;
  readonly pattern?: string | undefined;
  readonly patternError?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly inputMode?: ComponentProps<"input">["inputMode"] | undefined;
  readonly autoComplete?: string | undefined;
  readonly autoCapitalize?: string | undefined;
  readonly normalize?: ((value: string) => string) | undefined;
  readonly onValueChange?: ((value: string) => void) | undefined;
  readonly showCounter?: boolean | undefined;
  readonly error?: string | undefined;
}

function SettingsTextField({
  id,
  name,
  label,
  defaultValue,
  disabled,
  description,
  impact,
  impactHref,
  required = false,
  maxLength,
  pattern,
  patternError,
  placeholder,
  inputMode,
  autoComplete = "off",
  autoCapitalize,
  normalize,
  onValueChange,
  showCounter = false,
  error,
}: SettingsTextFieldProps) {
  const [value, setValue] = useState(defaultValue);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = value.trim();
  const patternRegex = pattern ? new RegExp(`^(?:${pattern})$`) : null;
  const localValidationError = /[\u0000-\u001f\u007f]/.test(value)
    ? "Usa texto en una sola línea, sin caracteres de control."
    : hasUnsafeHtmlTag(value)
      ? "No uses etiquetas HTML en este campo."
      : required && !trimmed
        ? "Este campo es obligatorio."
        : trimmed && patternRegex && !patternRegex.test(trimmed)
          ? (patternError ?? "El formato ingresado no es válido.")
          : undefined;
  const effectiveError = error ?? localValidationError;
  const visibleError = error ?? (value || touched ? localValidationError : undefined);
  useNativeValidity(inputRef, effectiveError);
  const hasHelp = Boolean(description || impact);
  const describedBy =
    [
      hasHelp ? `${id}-hint` : null,
      showCounter && maxLength ? `${id}-counter` : null,
      visibleError ? `${id}-error` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" ") || undefined;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <Label htmlFor={id} className="min-w-0 leading-5">
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </Label>
        {showCounter && maxLength ? (
          <span
            id={`${id}-counter`}
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {value.length}/{maxLength}
          </span>
        ) : null}
      </div>
      <Input
        ref={inputRef}
        id={id}
        name={name}
        type="text"
        value={value}
        disabled={disabled}
        required={required}
        maxLength={maxLength}
        pattern={pattern}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        spellCheck={false}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        onChange={(event) => {
          const nextValue = normalize ? normalize(event.target.value) : event.target.value;
          setValue(nextValue);
          onValueChange?.(nextValue);
        }}
      />
      <FieldHelpHint
        id={hasHelp ? `${id}-hint` : undefined}
        description={description}
        impact={impact}
        impactHref={impactHref}
      />
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

interface SettingsTextAreaProps extends Omit<
  SettingsTextFieldProps,
  "pattern" | "patternError" | "inputMode" | "autoComplete" | "autoCapitalize" | "normalize"
> {
  readonly maxLength: number;
  readonly rows?: number | undefined;
}

function SettingsTextArea({
  id,
  name,
  label,
  defaultValue,
  disabled,
  description,
  impact,
  impactHref,
  required = false,
  maxLength,
  placeholder,
  onValueChange,
  showCounter = true,
  error,
  rows = 3,
}: SettingsTextAreaProps) {
  const [value, setValue] = useState(defaultValue);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const localError = /[\u0000-\u001f\u007f]/.test(value)
    ? "Usa un solo párrafo, sin saltos de línea ni otros caracteres de control."
    : hasUnsafeHtmlTag(value)
      ? "No uses etiquetas HTML en este campo."
      : required && !value.trim()
        ? "Este campo es obligatorio."
        : undefined;
  const effectiveError = error ?? localError;
  const combinedError = error ?? (value || touched ? localError : undefined);
  useNativeValidity(inputRef, effectiveError);
  const hasHelp = Boolean(description || impact);
  const describedBy =
    [
      hasHelp ? `${id}-hint` : null,
      showCounter ? `${id}-counter` : null,
      combinedError ? `${id}-error` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" ") || undefined;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <Label htmlFor={id} className="min-w-0 leading-5">
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </Label>
        {showCounter ? (
          <span
            id={`${id}-counter`}
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {value.length}/{maxLength}
          </span>
        ) : null}
      </div>
      <Textarea
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        disabled={disabled}
        required={required}
        maxLength={maxLength}
        placeholder={placeholder}
        rows={rows}
        aria-invalid={combinedError ? true : undefined}
        aria-describedby={describedBy}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        onChange={(event) => {
          setValue(event.target.value);
          onValueChange?.(event.target.value);
        }}
      />
      <FieldHelpHint
        id={hasHelp ? `${id}-hint` : undefined}
        description={description}
        impact={impact}
        impactHref={impactHref}
      />
      {combinedError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {combinedError}
        </p>
      ) : null}
    </div>
  );
}

function SettingsCheckbox({
  id,
  name,
  label,
  description,
  defaultChecked,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly description?: ReactNode | undefined;
  readonly defaultChecked: boolean;
  readonly disabled: boolean;
  readonly onChange?: ((checked: boolean) => void) | undefined;
}) {
  const [checked, setChecked] = useState(defaultChecked);
  const descriptionId = description ? `${id}-description` : undefined;
  return (
    <div
      className={`min-w-0 rounded-xl border border-border bg-background p-3.5 ${disabled ? "opacity-60" : ""}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-describedby={descriptionId}
          className="peer mt-0.5 size-4 shrink-0 accent-primary outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(event) => {
            setChecked(event.target.checked);
            onChange?.(event.target.checked);
          }}
        />
        <Label htmlFor={id} className="min-w-0 leading-5">
          {label}
        </Label>
      </div>
      {description ? (
        <div
          id={descriptionId}
          className="mt-1.5 ml-7 text-xs leading-relaxed break-words text-muted-foreground"
        >
          {description}
        </div>
      ) : null}
    </div>
  );
}

function CompactPreview({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-muted/40 p-3.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <output aria-live="polite" className="mt-2 block max-w-full min-w-0 text-sm break-words">
        {children}
      </output>
    </div>
  );
}

function FiscalOperationsPanel({
  settings,
  values,
  pending,
  referenceYear,
}: SettingsPanelProps & {
  readonly referenceYear: number;
}) {
  const thresholdDefault = fieldDefault(
    values,
    "annualRevenueAlertUvt",
    String(settings.annualRevenueAlertUvt),
  );
  const uvtValueDefault = fieldDefault(values, "uvtValueCents", settings.uvtValueCents);
  const uvtYearDefault = fieldDefault(values, "uvtYear", String(settings.uvtYear));
  const prefixDefault = fieldDefault(values, "orderNumberPrefix", settings.orderNumberPrefix);
  const paddingDefault = fieldDefault(
    values,
    "orderNumberPadding",
    String(settings.orderNumberPadding),
  );
  const [threshold, setThreshold] = useState(thresholdDefault);
  const [uvtValueCents, setUvtValueCents] = useState(uvtValueDefault);
  const [prefix, setPrefix] = useState(prefixDefault);
  const [padding, setPadding] = useState(paddingDefault);
  const parsedYear = Number(uvtYearDefault);
  const yearOptions = buildUvtYearOptions(
    Number.isInteger(parsedYear) ? parsedYear : settings.uvtYear,
    referenceYear,
  );
  const equivalence = calculateAnnualRevenueEquivalence(threshold, uvtValueCents);
  const orderPreview = buildOrderNumberPreview(prefix, String(referenceYear), padding);

  return (
    <div className="min-w-0 space-y-4">
      <AdminCard
        title="Parámetros fiscales y regionales"
        description="Define la referencia tributaria, la moneda y la zona horaria de toda la operación."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="settings-regime">Régimen tributario</Label>
            <Select
              id="settings-regime"
              name="taxRegime"
              defaultValue={fieldDefault(values, "taxRegime", settings.taxRegime)}
              disabled={pending}
              required
              aria-describedby="settings-regime-hint"
            >
              <option value="NO_RESPONSABLE_IVA">No responsable de IVA</option>
              <option value="RESPONSABLE_IVA">Responsable de IVA</option>
            </Select>
            <FieldHelpHint
              id="settings-regime-hint"
              description="Determina el tratamiento tributario usado en la operación y los documentos comerciales."
              impact="Checkout, facturación y textos legales"
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="settings-uvt-year">Año de la UVT</Label>
            <Select
              id="settings-uvt-year"
              name="uvtYear"
              defaultValue={uvtYearDefault}
              disabled={pending}
              required
              aria-describedby="settings-uvt-year-hint"
            >
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </Select>
            <FieldHelpHint
              id="settings-uvt-year-hint"
              description="Selecciona la vigencia oficial que corresponde al valor configurado."
              impact="Cálculo de la alerta de ingresos anuales y topes tributarios"
            />
          </div>
          <CopCurrencyInput
            id="settings-uvt-value"
            name="uvtValueCents"
            label="Valor de la UVT en pesos colombianos"
            defaultValue={uvtValueDefault}
            description="Ingresa el valor oficial de una Unidad de Valor Tributario para el año elegido."
            impact="Cálculo de la alerta de ingresos anuales"
            disabled={pending}
            required
            minCents={1n}
            minCentsMessage="La UVT debe ser mayor que $ 0."
            onValueChange={setUvtValueCents}
          />
          <StrictIntegerInput
            id="settings-threshold"
            name="annualRevenueAlertUvt"
            label="Alerta de ingresos anuales"
            defaultValue={thresholdDefault}
            description="Umbral que activa la alerta operativa de ingresos acumulados."
            impact="Seguimiento fiscal y alertas de administración"
            min={1}
            max={2_147_483_647}
            suffix="UVT"
            disabled={pending}
            required
            onValueChange={setThreshold}
          />
          <div className="min-w-0 md:col-span-2">
            <output
              aria-live="polite"
              className="block min-w-0 rounded-xl border border-border bg-muted/40 p-3.5 text-sm break-words"
            >
              <span className="font-medium">Equivalencia de la alerta: </span>
              {equivalence
                ? `${/^\d+$/.test(threshold.trim()) ? Number(threshold.trim()).toLocaleString("es-CO") : threshold} UVT equivalen a ${equivalence.formattedCop}.`
                : "Ingresa una alerta y una UVT válidas para calcular la equivalencia en COP."}
            </output>
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="settings-currency">Moneda ISO</Label>
            <Select
              id="settings-currency"
              name="currency"
              defaultValue={fieldDefault(values, "currency", settings.currency)}
              disabled={pending}
              required
              aria-describedby="settings-currency-hint"
            >
              <option value="COP">COP — Peso colombiano</option>
            </Select>
            <FieldHelpHint
              id="settings-currency-hint"
              description="La tienda opera exclusivamente en pesos colombianos."
              impact="Precios, Checkout, pagos y reportes"
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="settings-timezone">Zona horaria IANA</Label>
            <Select
              id="settings-timezone"
              name="timeZone"
              defaultValue={fieldDefault(values, "timeZone", settings.timeZone)}
              disabled={pending}
              required
              aria-describedby="settings-timezone-hint"
            >
              <option value="America/Bogota">America/Bogota — Hora de Colombia</option>
            </Select>
            <FieldHelpHint
              id="settings-timezone-hint"
              description="Todas las operaciones usan la hora de Colombia (UTC-5)."
              impact="Pedidos, reservas, campañas y registros de auditoría"
            />
          </div>
        </div>
      </AdminCard>

      <AdminCard
        title="Consecutivo de órdenes"
        description="Configura el prefijo y la cantidad de dígitos sin alterar la trazabilidad de las órdenes."
      >
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <SettingsTextField
            id="settings-prefix"
            name="orderNumberPrefix"
            label="Prefijo de orden"
            defaultValue={prefixDefault}
            description="Comienza con una letra y usa hasta 12 letras, números o guiones. Se normaliza en mayúsculas."
            impact="Nuevas órdenes, comprobantes y seguimiento"
            maxLength={12}
            pattern="[A-Z][A-Z0-9-]{0,11}"
            patternError="Comienza con una letra y usa solo letras mayúsculas, números o guiones (máximo 12)."
            autoCapitalize="characters"
            normalize={normalizeOrderNumberPrefix}
            onValueChange={setPrefix}
            disabled={pending}
            required
          />
          <StrictIntegerInput
            id="settings-padding"
            name="orderNumberPadding"
            label="Dígitos del consecutivo"
            defaultValue={paddingDefault}
            description="Define entre 1 y 12 posiciones; el sistema agrega ceros a la izquierda."
            impact="Formato de las nuevas órdenes"
            min={1}
            max={12}
            suffix="dígitos"
            disabled={pending}
            required
            onValueChange={setPadding}
          />
          <div className="min-w-0 sm:col-span-2">
            <CompactPreview label="Vista previa del próximo formato">
              {orderPreview ? (
                <code className="font-mono font-semibold">{orderPreview}</code>
              ) : (
                "Completa un año, un prefijo y una cantidad de dígitos válidos para ver el formato."
              )}
            </CompactPreview>
          </div>
        </div>
      </AdminCard>
    </div>
  );
}

function LogisticsPaymentsPanel({ settings, values, pending }: SettingsPanelProps) {
  const paymentMethods = settings.storefrontConfig?.paymentMethods;
  const paymentOptions = [
    { name: "payWompi", label: "Wompi", checked: paymentMethods?.wompi ?? true },
    { name: "payVisa", label: "Visa", checked: paymentMethods?.visa ?? true },
    { name: "payMastercard", label: "Mastercard", checked: paymentMethods?.mastercard ?? true },
    { name: "payPse", label: "PSE", checked: paymentMethods?.pse ?? true },
    { name: "payNequi", label: "Nequi", checked: paymentMethods?.nequi ?? true },
    {
      name: "payBancolombia",
      label: "Bancolombia",
      checked: paymentMethods?.bancolombia ?? true,
    },
    { name: "payDaviplata", label: "Daviplata", checked: paymentMethods?.daviplata ?? true },
  ] as const;

  return (
    <div className="min-w-0 space-y-4">
      <AdminCard
        title="Entregas e inventario"
        description="Establece las reglas que verán tus clientes y las reservas de unidades durante el pago."
      >
        <div className="grid min-w-0 gap-4 lg:grid-cols-3">
          <CopCurrencyInput
            id="settings-shipping"
            name="standardShippingCents"
            label="Tarifa estándar de envío"
            defaultValue={fieldDefault(
              values,
              "standardShippingCents",
              settings.standardShippingCents,
            )}
            description="Tarifa de respaldo cuando una zona o regla logística no define un valor específico."
            impact="Resumen del Checkout y órdenes nuevas"
            disabled={pending}
            required
          />
          <StrictIntegerInput
            id="settings-promise"
            name="deliveryPromiseDays"
            label="Promesa máxima de entrega"
            defaultValue={fieldDefault(
              values,
              "deliveryPromiseDays",
              String(settings.deliveryPromiseDays),
            )}
            description="Cantidad de días calendario usada como límite general de entrega."
            impact="Checkout, órdenes y /legal/envios-y-entregas"
            impactHref="/legal/envios-y-entregas"
            min={1}
            max={365}
            suffix="días"
            disabled={pending}
            required
          />
          <DurationInput
            id="settings-reservation"
            name="reservationMinutes"
            label="Reserva de inventario"
            defaultValue={fieldDefault(
              values,
              "reservationMinutes",
              String(settings.reservationMinutes),
            )}
            description="Tiempo durante el cual se apartan las unidades de un pedido pendiente de pago."
            impact="Bloqueo de stock de pedidos sin pagar"
            minMinutes={5}
            maxMinutes={10_080}
            disabled={pending}
            required
          />
        </div>
      </AdminCard>

      <AdminCard
        title="Opciones de entrega y recaudo"
        description="Activa solamente los canales que tu operación puede cumplir y conciliar."
      >
        <div className="grid min-w-0 gap-3 lg:grid-cols-3">
          <SettingsCheckbox
            id="settings-local-delivery"
            name="localDeliveryEnabled"
            label="Habilitar entrega propia en Bogotá (zonas locales)"
            defaultChecked={checkboxDefault(
              values,
              "localDeliveryEnabled",
              settings.localDeliveryEnabled,
            )}
            disabled={pending}
            description={
              <>
                Las coberturas y tarifas se administran en{" "}
                <Link
                  href="/admin/logistica"
                  className="font-medium text-primary underline underline-offset-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Logística y zonas locales
                </Link>
                .
              </>
            }
          />
          <SettingsCheckbox
            id="settings-click-collect"
            name="clickAndCollectEnabled"
            label="Habilitar recogida en sede"
            defaultChecked={checkboxDefault(
              values,
              "clickAndCollectEnabled",
              settings.clickAndCollectEnabled,
            )}
            disabled={pending}
            description="Muestra esta alternativa en el Checkout para quienes puedan recoger su pedido."
          />
          <SettingsCheckbox
            id="settings-cod"
            name="codEnabled"
            label="Habilitar pago contraentrega (COD)"
            defaultChecked={checkboxDefault(values, "codEnabled", settings.codEnabled ?? true)}
            disabled={pending}
            description="Permite recaudar al entregar y muestra el medio en el Footer, la ficha de producto y el Checkout."
          />
        </div>
      </AdminCard>

      <AdminCard
        title="Medios de pago visibles"
        description="Estas opciones se presentan en el Footer, la ficha de producto y el Checkout según corresponda."
      >
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {paymentOptions.map((item) => (
            <SettingsCheckbox
              key={item.name}
              id={`settings-${item.name}`}
              name={item.name}
              label={item.label}
              defaultChecked={checkboxDefault(values, item.name, item.checked)}
              disabled={pending}
            />
          ))}
        </div>
      </AdminCard>
    </div>
  );
}

function LegalIdentityPanel({
  settings,
  values,
  pending,
  daneOptions,
}: SettingsPanelProps & {
  readonly daneOptions: readonly DaneOption[];
}) {
  const legalIdentity = settings.storefrontConfig?.legalIdentity;
  const holderDefault = fieldDefault(values, "legalHolderName", legalIdentity?.holderName ?? "");

  return (
    <div className="min-w-0 space-y-4">
      <AdminCard
        title="Identidad legal del operador"
        description="Estos datos alimentan los documentos legales y se almacenan en la base de datos, nunca en el código fuente."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="settings-legal-entity-type">Tipo de operador</Label>
            <Select
              id="settings-legal-entity-type"
              name="legalEntityType"
              defaultValue={fieldDefault(
                values,
                "legalEntityType",
                legalIdentity?.entityType ?? "NATURAL_PERSON",
              )}
              disabled={pending}
              required
              aria-describedby="settings-legal-entity-type-hint"
            >
              <option value="NATURAL_PERSON">Persona natural comerciante</option>
              <option value="LEGAL_ENTITY">Persona jurídica (S.A.S. / sociedad)</option>
            </Select>
            <FieldHelpHint
              id="settings-legal-entity-type-hint"
              description="Selecciona la figura jurídica que aparece en el Registro Único Tributario."
              impact="Información del operador en /legal y documentos comerciales"
            />
          </div>
          <TitleCaseInput
            id="settings-legal-holder-name"
            name="legalHolderName"
            label="Titular legal o razón social"
            defaultValue={holderDefault}
            description="Escribe el nombre completo o la razón social como aparece en el RUT. La capitalización se ajusta al salir del campo."
            impact="Titular legal en documentos y comunicaciones"
            optional
            maxLength={200}
            disabled={pending}
          />
          <ColombianNitInput
            id="settings-legal-tax-id"
            name="legalTaxId"
            label="NIT / RUT con dígito de verificación"
            defaultValue={fieldDefault(values, "legalTaxId", legalIdentity?.taxId ?? "")}
            description="Incluye el dígito de verificación; el control calcula y valida el módulo 11 de la DIAN."
            impact="Identidad tributaria en /legal y documentos comerciales"
            optional
            disabled={pending}
          />
          <DaneCombobox
            id="settings-legal-city"
            name="legalCity"
            label="Ciudad de domicilio y despacho"
            defaultValue={fieldDefault(values, "legalCity", legalIdentity?.city ?? "Bogotá D.C.")}
            description="Busca por municipio, departamento o código y selecciona una opción del catálogo oficial."
            impact="Domicilio legal y origen de despachos"
            options={daneOptions}
            valueMode="name"
            disabled={pending}
            required
          />
          <div className="min-w-0 md:col-span-2">
            <SettingsTextField
              id="settings-legal-address"
              name="legalNotificationAddress"
              label="Dirección física de notificación judicial"
              defaultValue={fieldDefault(
                values,
                "legalNotificationAddress",
                legalIdentity?.notificationAddress ?? "",
              )}
              description="Registra una dirección real en Colombia para notificaciones conforme al artículo 50 de la Ley 1480."
              impact="Información de contacto en /legal"
              maxLength={240}
              placeholder="Dirección física para notificaciones"
              disabled={pending}
            />
          </div>
        </div>
      </AdminCard>

      <AdminCard
        title="Correos operativos y privacidad"
        description="Separa las consultas según su finalidad para dirigir cada solicitud al canal correcto."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <ValidatedEmailInput
            id="settings-footer-email"
            name="footerSupportEmail"
            label="Correo visible de atención al cliente"
            defaultValue={fieldDefault(
              values,
              "footerSupportEmail",
              settings.storefrontConfig?.footer?.supportEmail ?? "",
            )}
            description="Recibe las consultas generales de clientes y se normaliza en minúsculas."
            impact="Footer, ayuda y comunicaciones de soporte"
            disabled={pending}
            required
          />
          <ValidatedEmailInput
            id="settings-legal-privacy-email"
            name="legalPrivacyEmail"
            label="Correo de privacidad y datos personales"
            defaultValue={fieldDefault(
              values,
              "legalPrivacyEmail",
              legalIdentity?.privacyEmail ?? "",
            )}
            description="Canal para consultas, quejas y reclamos sobre tratamiento de datos."
            impact="Ley 1581, política de privacidad y solicitudes de titulares"
            disabled={pending}
            required
          />
          <ValidatedEmailInput
            id="settings-legal-b2b-email"
            name="legalB2bEmail"
            label="Correo para empresas y ventas mayoristas"
            defaultValue={fieldDefault(values, "legalB2bEmail", legalIdentity?.b2bEmail ?? "")}
            description="Recibe solicitudes de cotización y comunicaciones del canal empresarial."
            impact="Portal B2B, propuestas y textos legales"
            disabled={pending}
            required
          />
          <ValidatedEmailInput
            id="settings-legal-orders-email"
            name="legalOrdersEmail"
            label="Correo de pedidos y envíos automáticos"
            defaultValue={fieldDefault(
              values,
              "legalOrdersEmail",
              legalIdentity?.ordersEmail ?? "",
            )}
            description="Dirección usada como contacto en comunicaciones transaccionales de pedidos."
            impact="Confirmaciones, despachos y posventa"
            disabled={pending}
            required
          />
        </div>
        <div
          id="privacyPolicyVersion"
          className="mt-5 min-w-0 scroll-mt-28 rounded-xl border border-warning/40 bg-warning/10 p-4"
        >
          <SettingsTextField
            id="settings-privacy-version"
            name="privacyPolicyVersion"
            label="Versión de la política de privacidad"
            defaultValue={fieldDefault(
              values,
              "privacyPolicyVersion",
              settings.privacyPolicyVersion ?? "1.1.0",
            )}
            description="Usa tres números separados por puntos: versión principal, cambios y correcciones; por ejemplo, 1.2.0."
            impact="Consentimiento y trazabilidad de la política de privacidad"
            maxLength={20}
            pattern="[0-9]+\.[0-9]+\.[0-9]+"
            patternError="Usa el formato numérico de tres partes, por ejemplo 1.2.0."
            placeholder="1.2.0"
            disabled={pending}
            required
          />
          <p className="mt-3 text-xs leading-relaxed font-medium text-foreground">
            Aviso Ley 1581: incrementa esta versión cada vez que modifiques textos de privacidad,
            tratamiento de datos o cookies para exigir un nuevo consentimiento.
          </p>
        </div>
      </AdminCard>

      <AdminCard
        title="Compromisos comerciales y garantías"
        description="Redacta textos claros y verificables; se reutilizan en la tienda y en los documentos legales."
      >
        <div className="grid min-w-0 gap-4">
          <SettingsTextArea
            id="settings-delivery-promise-text"
            name="deliveryPromiseText"
            label="Texto visible de promesa de entrega"
            defaultValue={fieldDefault(
              values,
              "deliveryPromiseText",
              settings.storefrontConfig?.policies?.deliveryPromiseText ?? "",
            )}
            description="Explica tiempos, cobertura y condiciones sin prometer lo que la operación no puede cumplir."
            impact="Ficha de producto y token {{promesa_entrega}} en contenidos"
            maxLength={360}
            placeholder="Despachos desde Bogotá D.C. con entrega propia y Aveonline nacional."
            disabled={pending}
          />
          <SettingsTextArea
            id="settings-warranty-summary"
            name="warrantySummary"
            label="Resumen legal de garantía"
            defaultValue={fieldDefault(
              values,
              "warrantySummary",
              settings.storefrontConfig?.policies?.warrantySummary ?? "",
            )}
            description="Resume el plazo y las condiciones principales de la garantía legal aplicable en Colombia."
            impact="Token {{garantia}} en CMS, garantías y documentos legales"
            maxLength={360}
            placeholder="Garantía legal mínima de 12 meses en Colombia para productos nuevos (Ley 1480 de 2011)."
            disabled={pending}
          />
        </div>
      </AdminCard>
    </div>
  );
}

function MessagePreview({ message }: { readonly message: string }) {
  return (
    <CompactPreview label="Vista previa del mensaje">
      {message.trim() || "Escribe un mensaje para ver aquí el texto que recibirá tu cliente."}
    </CompactPreview>
  );
}

function StoreCampaignsPanel({ settings, values, pending }: SettingsPanelProps) {
  const whatsapp = settings.storefrontConfig?.whatsapp;
  const footer = settings.storefrontConfig?.footer;
  const announcement = settings.storefrontConfig?.announcementBar;
  const promo = settings.storefrontConfig?.promoBanner;
  const whatsappDefault = fieldDefault(
    values,
    "whatsappDefaultMessage",
    whatsapp?.defaultMessage ?? "",
  );
  const whatsappProductDefault = fieldDefault(
    values,
    "whatsappProductMessageTemplate",
    whatsapp?.productMessageTemplate ?? "",
  );
  const whatsappB2bDefault = fieldDefault(values, "whatsappB2bMessage", whatsapp?.b2bMessage ?? "");
  const whatsappSupportDefault = fieldDefault(
    values,
    "whatsappSupportMessage",
    whatsapp?.supportMessage ?? "",
  );
  const [defaultMessage, setDefaultMessage] = useState(whatsappDefault);
  const [productMessage, setProductMessage] = useState(whatsappProductDefault);
  const [b2bMessage, setB2bMessage] = useState(whatsappB2bDefault);
  const [supportMessage, setSupportMessage] = useState(whatsappSupportDefault);
  const announcementEnabledDefault = checkboxDefault(
    values,
    "announcementEnabled",
    announcement?.enabled ?? true,
  );
  const announcementMessageDefault = fieldDefault(
    values,
    "announcementMessage",
    announcement?.message ?? "",
  );
  const announcementCtaLabelDefault = fieldDefault(
    values,
    "announcementCtaLabel",
    announcement?.ctaLabel ?? "",
  );
  const announcementCtaHrefDefault = fieldDefault(
    values,
    "announcementCtaHref",
    announcement?.ctaHref ?? "",
  );
  const [announcementEnabled, setAnnouncementEnabled] = useState(announcementEnabledDefault);
  const [announcementMessage, setAnnouncementMessage] = useState(announcementMessageDefault);
  const [announcementCtaLabel, setAnnouncementCtaLabel] = useState(announcementCtaLabelDefault);
  const [announcementCtaHref, setAnnouncementCtaHref] = useState(announcementCtaHrefDefault);
  const promoEnabledDefault = checkboxDefault(values, "promoEnabled", promo?.enabled ?? false);
  const promoCmsSlugDefault = fieldDefault(values, "promoCmsPageSlug", promo?.cmsPageSlug ?? "");
  const promoBadgeDefault = fieldDefault(values, "promoBadge", promo?.badge ?? "");
  const promoTitleDefault = fieldDefault(values, "promoTitle", promo?.title ?? "");
  const promoBodyDefault = fieldDefault(values, "promoBody", promo?.body ?? "");
  const promoCtaLabelDefault = fieldDefault(values, "promoCtaLabel", promo?.ctaLabel ?? "");
  const promoCtaHrefDefault = fieldDefault(values, "promoCtaHref", promo?.ctaHref ?? "");
  const [promoEnabled, setPromoEnabled] = useState(promoEnabledDefault);
  const [promoCmsSlug, setPromoCmsSlug] = useState(promoCmsSlugDefault);
  const [promoBadge, setPromoBadge] = useState(promoBadgeDefault);
  const [promoTitle, setPromoTitle] = useState(promoTitleDefault);
  const [promoBody, setPromoBody] = useState(promoBodyDefault);
  const [promoCtaLabel, setPromoCtaLabel] = useState(promoCtaLabelDefault);
  const [promoCtaHref, setPromoCtaHref] = useState(promoCtaHrefDefault);
  const announcementMessageError =
    announcementEnabled && !announcementMessage.trim()
      ? "Escribe el mensaje del anuncio o desactiva la barra."
      : undefined;
  const announcementCtaLabelError =
    announcementCtaHref.trim() && !announcementCtaLabel.trim()
      ? "Escribe el texto del enlace o borra su destino."
      : undefined;
  const announcementCtaHrefError =
    announcementCtaLabel.trim() && !announcementCtaHref.trim()
      ? "Escribe el destino del enlace o borra su texto."
      : announcementCtaHref.trim() && !isSafeStorefrontHref(announcementCtaHref)
        ? "Usa una ruta local que inicie con / (sin //) o una URL https:// válida."
        : undefined;
  const promoContentError =
    promoEnabled && !promoCmsSlug.trim() && !promoTitle.trim()
      ? "Agrega un título o una página CMS para activar el banner promocional."
      : undefined;
  const promoCtaLabelError =
    promoCtaHref.trim() && !promoCtaLabel.trim()
      ? "Escribe el texto del enlace o borra su destino."
      : undefined;
  const promoCtaHrefError =
    promoCtaLabel.trim() && !promoCtaHref.trim()
      ? "Escribe el destino del enlace o borra su texto."
      : promoCtaHref.trim() && !isSafeStorefrontHref(promoCtaHref)
        ? "Usa una ruta local que inicie con / (sin //) o una URL https:// válida."
        : undefined;

  return (
    <div className="min-w-0 space-y-4">
      <AdminCard
        title="WhatsApp comercial"
        description="Configura el número y los mensajes que tus clientes pueden completar antes de iniciar una conversación."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <ColombianPhoneInput
            id="settings-whatsapp-e164"
            name="whatsappE164"
            label="Número de WhatsApp"
            defaultValue={fieldDefault(values, "whatsappE164", settings.whatsappE164 ?? "")}
            description="Ingresa un móvil colombiano de 10 dígitos o un fijo válido; el indicativo +57 se agrega automáticamente."
            impact="Footer, catálogo, ficha de producto, ayuda y canal B2B"
            optional
            disabled={pending}
          />
          <SettingsCheckbox
            id="settings-whatsapp-floating"
            name="whatsappFloatingEnabled"
            label="Mostrar botón flotante de WhatsApp"
            defaultChecked={checkboxDefault(
              values,
              "whatsappFloatingEnabled",
              whatsapp?.floatingEnabled ?? true,
            )}
            description="Hace visible el acceso rápido en el catálogo y la ficha de producto cuando hay un número configurado."
            disabled={pending}
          />
        </div>
        <div className="mt-5 grid min-w-0 gap-5 md:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <SettingsTextArea
              id="settings-whatsapp-default"
              name="whatsappDefaultMessage"
              label="Mensaje general"
              defaultValue={whatsappDefault}
              description="Se usa en los accesos generales del Footer y el catálogo."
              impact="Footer y catálogo"
              maxLength={300}
              onValueChange={setDefaultMessage}
              disabled={pending}
            />
            <MessagePreview message={defaultMessage} />
          </div>
          <div className="min-w-0 space-y-3">
            <SettingsTextArea
              id="settings-whatsapp-product"
              name="whatsappProductMessageTemplate"
              label="Plantilla para productos"
              defaultValue={whatsappProductDefault}
              description="Incluye {{productName}} donde quieras insertar el nombre del producto consultado."
              impact="Ficha de producto"
              maxLength={300}
              onValueChange={setProductMessage}
              disabled={pending}
            />
            <MessagePreview message={productMessage} />
          </div>
          <div className="min-w-0 space-y-3">
            <SettingsTextArea
              id="settings-whatsapp-b2b"
              name="whatsappB2bMessage"
              label="Mensaje para empresas"
              defaultValue={whatsappB2bDefault}
              description="Orienta la primera consulta de clientes corporativos y mayoristas."
              impact="Canal B2B y solicitudes de cotización"
              maxLength={300}
              onValueChange={setB2bMessage}
              disabled={pending}
            />
            <MessagePreview message={b2bMessage} />
          </div>
          <div className="min-w-0 space-y-3">
            <SettingsTextArea
              id="settings-whatsapp-support"
              name="whatsappSupportMessage"
              label="Mensaje de soporte y ayuda"
              defaultValue={whatsappSupportDefault}
              description="Facilita que el cliente indique si necesita ayuda con un pedido, envío o garantía."
              impact="Ayuda, soporte y posventa"
              maxLength={300}
              onValueChange={setSupportMessage}
              disabled={pending}
            />
            <MessagePreview message={supportMessage} />
          </div>
        </div>
      </AdminCard>

      <AdminCard
        title="Horarios y cobertura en el Footer"
        description="Publica horarios estructurados y una cobertura comprensible para las personas que compran."
      >
        <div className="grid min-w-0 gap-5">
          <BusinessHoursBuilder
            id="settings-footer-hours"
            name="footerBusinessHours"
            label="Horarios de atención"
            defaultValue={fieldDefault(values, "footerBusinessHours", footer?.businessHours ?? "")}
            description="Configura cada bloque y revisa las alertas preventivas de la Ley 2300 de 2023 antes de publicar."
            impact="Footer, ayuda y expectativas de atención comercial"
            disabled={pending}
            required
          />
          <SettingsTextArea
            id="settings-footer-dane"
            name="footerDaneCoverageText"
            label="Texto de cobertura geográfica"
            defaultValue={fieldDefault(
              values,
              "footerDaneCoverageText",
              footer?.daneCoverageText ?? "",
            )}
            description="Resume la cobertura real de despachos con lenguaje claro, sin listas de códigos."
            impact="Footer y expectativas de entrega"
            maxLength={200}
            disabled={pending}
          />
        </div>
      </AdminCard>

      <AdminCard
        title="Redes sociales oficiales"
        description="Puedes escribir @usuario o pegar la URL de la plataforma; al salir del campo se normaliza el enlace seguro."
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <SocialUrlInput
            id="settings-social-instagram"
            name="socialInstagram"
            label="Instagram"
            platform="instagram"
            defaultValue={fieldDefault(
              values,
              "socialInstagram",
              footer?.socialLinks?.instagram ?? "",
            )}
            optional
            disabled={pending}
          />
          <SocialUrlInput
            id="settings-social-facebook"
            name="socialFacebook"
            label="Facebook"
            platform="facebook"
            defaultValue={fieldDefault(
              values,
              "socialFacebook",
              footer?.socialLinks?.facebook ?? "",
            )}
            optional
            disabled={pending}
          />
          <SocialUrlInput
            id="settings-social-youtube"
            name="socialYoutube"
            label="YouTube"
            platform="youtube"
            defaultValue={fieldDefault(values, "socialYoutube", footer?.socialLinks?.youtube ?? "")}
            optional
            disabled={pending}
          />
          <SocialUrlInput
            id="settings-social-tiktok"
            name="socialTiktok"
            label="TikTok"
            platform="tiktok"
            defaultValue={fieldDefault(values, "socialTiktok", footer?.socialLinks?.tiktok ?? "")}
            optional
            disabled={pending}
          />
          <SocialUrlInput
            id="settings-social-linkedin"
            name="socialLinkedin"
            label="LinkedIn"
            platform="linkedin"
            defaultValue={fieldDefault(
              values,
              "socialLinkedin",
              footer?.socialLinks?.linkedin ?? "",
            )}
            optional
            disabled={pending}
          />
        </div>
      </AdminCard>

      <AdminCard
        title="Barra superior de anuncios"
        description="Comunica una sola prioridad comercial en la parte superior de la tienda."
      >
        <div className="grid min-w-0 gap-4">
          <SettingsCheckbox
            id="settings-announcement-enabled"
            name="announcementEnabled"
            label="Mostrar barra de anuncios"
            defaultChecked={announcementEnabledDefault}
            onChange={setAnnouncementEnabled}
            disabled={pending}
          />
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            <SettingsTextField
              id="settings-announcement-id"
              name="announcementId"
              label="Identificador del anuncio"
              defaultValue={fieldDefault(values, "announcementId", announcement?.id ?? "anuncio-1")}
              description="Usa letras, números, guiones o guiones bajos para distinguir esta campaña."
              maxLength={64}
              pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
              patternError="Inicia con letra o número y usa solo letras, números, guiones o guiones bajos."
              disabled={pending}
            />
            <SettingsTextField
              id="settings-announcement-message"
              name="announcementMessage"
              label="Mensaje principal"
              defaultValue={announcementMessageDefault}
              maxLength={200}
              showCounter
              required={announcementEnabled}
              error={announcementMessageError}
              onValueChange={setAnnouncementMessage}
              disabled={pending}
            />
            <SettingsTextField
              id="settings-announcement-cta-label"
              name="announcementCtaLabel"
              label="Texto del enlace (opcional)"
              defaultValue={announcementCtaLabelDefault}
              maxLength={48}
              error={announcementCtaLabelError}
              onValueChange={setAnnouncementCtaLabel}
              disabled={pending}
            />
            <SettingsTextField
              id="settings-announcement-cta-href"
              name="announcementCtaHref"
              label="Destino del enlace (opcional)"
              defaultValue={announcementCtaHrefDefault}
              description="Usa una ruta local como /productos o una URL HTTPS completa."
              maxLength={300}
              placeholder="/productos"
              inputMode="url"
              autoCapitalize="none"
              error={announcementCtaHrefError}
              onValueChange={setAnnouncementCtaHref}
              disabled={pending}
            />
          </div>
          <CompactPreview label="Vista previa compacta de la barra">
            {!announcementEnabled ? (
              "La barra está desactivada y no se mostrará en la tienda."
            ) : announcementMessage.trim() ? (
              <span className="block rounded-lg bg-secondary p-3 text-secondary-foreground">
                <span className="block">{announcementMessage}</span>
                {announcementCtaLabel.trim() && announcementCtaHref.trim() ? (
                  <span className="mt-1 block font-medium break-words text-primary underline underline-offset-2">
                    {announcementCtaLabel} · {announcementCtaHref}
                  </span>
                ) : null}
              </span>
            ) : (
              "Escribe el mensaje principal para completar la vista previa."
            )}
          </CompactPreview>
        </div>
      </AdminCard>

      <AdminCard
        title="Banner promocional de la página principal"
        description="Configura una campaña posterior al consentimiento de cookies, con aparición máxima de una vez por sesión."
      >
        <div className="grid min-w-0 gap-4">
          <SettingsCheckbox
            id="settings-promo-enabled"
            name="promoEnabled"
            label="Habilitar banner promocional en la página principal"
            defaultChecked={promoEnabledDefault}
            onChange={setPromoEnabled}
            disabled={pending}
          />
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            <SettingsTextField
              id="settings-promo-id"
              name="promoId"
              label="Identificador de campaña"
              defaultValue={fieldDefault(values, "promoId", promo?.id ?? "promo-colombia-2026")}
              description="Distingue esta campaña para controlar su presentación durante la sesión."
              maxLength={64}
              pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
              patternError="Inicia con letra o número y usa solo letras, números, guiones o guiones bajos."
              disabled={pending}
            />
            <SettingsTextField
              id="settings-promo-cms-slug"
              name="promoCmsPageSlug"
              label="Página CMS de la campaña"
              defaultValue={promoCmsSlugDefault}
              description="Si está publicada, esta página tiene prioridad sobre el contenido de respaldo."
              maxLength={160}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              patternError="Usa solo minúsculas, números y guiones simples, por ejemplo promo-home."
              placeholder="promo-home"
              autoCapitalize="none"
              onValueChange={setPromoCmsSlug}
              disabled={pending}
            />
            <SettingsTextField
              id="settings-promo-badge"
              name="promoBadge"
              label="Etiqueta superior (opcional)"
              defaultValue={promoBadgeDefault}
              maxLength={48}
              showCounter
              onValueChange={setPromoBadge}
              disabled={pending}
            />
            <SettingsTextField
              id="settings-promo-title"
              name="promoTitle"
              label="Título de respaldo"
              defaultValue={promoTitleDefault}
              maxLength={120}
              showCounter
              error={promoContentError}
              onValueChange={setPromoTitle}
              disabled={pending}
            />
            <div className="min-w-0 md:col-span-2">
              <SettingsTextArea
                id="settings-promo-body"
                name="promoBody"
                label="Descripción de respaldo"
                defaultValue={promoBodyDefault}
                maxLength={300}
                onValueChange={setPromoBody}
                disabled={pending}
              />
            </div>
            <SettingsTextField
              id="settings-promo-cta-label"
              name="promoCtaLabel"
              label="Texto del enlace (opcional)"
              defaultValue={promoCtaLabelDefault}
              maxLength={48}
              error={promoCtaLabelError}
              onValueChange={setPromoCtaLabel}
              disabled={pending}
            />
            <SettingsTextField
              id="settings-promo-cta-href"
              name="promoCtaHref"
              label="Destino del enlace (opcional)"
              defaultValue={promoCtaHrefDefault}
              description="Usa una ruta local como /productos o una URL HTTPS completa."
              maxLength={300}
              placeholder="/productos"
              inputMode="url"
              autoCapitalize="none"
              error={promoCtaHrefError}
              onValueChange={setPromoCtaHref}
              disabled={pending}
            />
          </div>
          <CompactPreview label="Vista previa compacta del banner">
            {!promoEnabled ? (
              "El banner está desactivado y no se mostrará en la página principal."
            ) : promoCmsSlug.trim() || promoTitle.trim() || promoBody.trim() ? (
              <span className="block space-y-2 rounded-lg border border-border bg-card p-3.5">
                {promoCmsSlug.trim() ? (
                  <span className="block text-xs break-words text-muted-foreground">
                    Página CMS prioritaria: {promoCmsSlug}
                  </span>
                ) : null}
                {promoBadge.trim() ? (
                  <span className="block w-fit rounded-full bg-secondary px-2.5 py-1 text-xs font-medium break-words text-secondary-foreground">
                    {promoBadge}
                  </span>
                ) : null}
                {promoTitle.trim() ? (
                  <span className="block font-semibold">{promoTitle}</span>
                ) : null}
                {promoBody.trim() ? (
                  <span className="block text-sm break-words text-muted-foreground">
                    {promoBody}
                  </span>
                ) : null}
                {promoCtaLabel.trim() && promoCtaHref.trim() ? (
                  <span className="block text-sm font-medium break-words text-primary underline underline-offset-2">
                    {promoCtaLabel} · {promoCtaHref}
                  </span>
                ) : null}
              </span>
            ) : (
              "Agrega una página CMS, un título o una descripción para completar la vista previa."
            )}
          </CompactPreview>
        </div>
      </AdminCard>
    </div>
  );
}

export function StoreSettingsForm({
  settings,
  daneOptions,
  referenceYear,
}: {
  readonly settings: StoreSettingsInput;
  readonly daneOptions: readonly DaneOption[];
  readonly referenceYear: number;
}) {
  const [state, run, pending] = useActionState(saveStoreSettingsAction, initialActionState);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const submissionLock = useRef(false);
  const [pendingRegimeChange, setPendingRegimeChange] = useState<{
    readonly formData: FormData;
    readonly nextRegime: string;
  } | null>(null);
  const [revisionState, setRevisionState] = useState({
    actionState: state,
    valuesRevision: "initial",
  });

  if (revisionState.actionState !== state) {
    setRevisionState({
      actionState: state,
      valuesRevision:
        state.status === "error" && state.values
          ? JSON.stringify(state.values)
          : revisionState.valuesRevision,
    });
  }

  useEffect(() => {
    if (!pending) submissionLock.current = false;
  }, [pending]);

  useEffect(() => {
    const tabByHash: Readonly<Record<string, string>> = {
      "#settings-announcement-message": "tienda-campanas",
      "#settings-promo-title": "tienda-campanas",
      "#settings-footer-email": "identidad-correos",
      "#privacyPolicyVersion": "identidad-correos",
    };
    const hash = window.location.hash;
    const tabId = tabByHash[hash];
    const form = formRef.current;
    if (!tabId || !form) return;
    const tab = Array.from(form.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (candidate) => candidate.getAttribute("aria-controls")?.endsWith(`-panel-${tabId}`),
    );
    tab?.click();
    window.requestAnimationFrame(() => {
      const target = form.querySelector<HTMLElement>(hash);
      target?.scrollIntoView({ block: "center" });
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        target.focus();
      }
    });
  }, []);

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      aria-busy={pending}
      className="min-w-0 space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending || submissionLock.current) return;
        const form = event.currentTarget;
        if (!form.checkValidity()) {
          const invalidControl = form.querySelector<HTMLElement>(
            "input:invalid, select:invalid, textarea:invalid",
          );
          const hiddenPanel = invalidControl?.closest<HTMLElement>('[role="tabpanel"][hidden]');
          if (hiddenPanel) {
            const tab = Array.from(form.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
              (candidate) => candidate.getAttribute("aria-controls") === hiddenPanel.id,
            );
            tab?.click();
            window.requestAnimationFrame(() => form.reportValidity());
          } else {
            form.reportValidity();
          }
          return;
        }
        const formData = new FormData(form);
        const nextRegime = String(formData.get("taxRegime") ?? settings.taxRegime);
        if (nextRegime !== settings.taxRegime) {
          setPendingRegimeChange({ formData, nextRegime });
          return;
        }
        submissionLock.current = true;
        startTransition(() => run(formData));
      }}
    >
      <AdminTabs
        ariaLabel="Secciones de configuración de tienda"
        defaultTabId="fiscal-operacion"
        tabs={[
          {
            id: "fiscal-operacion",
            label: "Fiscal y Operación",
            content: (
              <FiscalOperationsPanel
                key={revisionState.valuesRevision}
                settings={settings}
                values={state.values}
                pending={pending}
                referenceYear={referenceYear}
              />
            ),
          },
          {
            id: "logistica-pagos",
            label: "Logística y Pagos",
            content: (
              <LogisticsPaymentsPanel
                key={revisionState.valuesRevision}
                settings={settings}
                values={state.values}
                pending={pending}
              />
            ),
          },
          {
            id: "identidad-correos",
            label: "Identidad Legal y Correos",
            content: (
              <LegalIdentityPanel
                key={revisionState.valuesRevision}
                settings={settings}
                values={state.values}
                pending={pending}
                daneOptions={daneOptions}
              />
            ),
          },
          {
            id: "tienda-campanas",
            label: "Tienda, WhatsApp y Campañas",
            content: (
              <StoreCampaignsPanel
                key={revisionState.valuesRevision}
                settings={settings}
                values={state.values}
                pending={pending}
              />
            ),
          },
        ]}
      />
      <div className="mnt-admin-surface flex min-w-0 flex-col gap-3 rounded-xl border border-border/80 bg-card/95 p-4 shadow-sm backdrop-blur-xs sm:flex-row sm:items-center sm:justify-between lg:sticky lg:bottom-3 lg:z-10">
        <p aria-live="polite" className="text-xs leading-relaxed text-muted-foreground">
          {pending
            ? "Guardando la configuración completa. No cierres esta página."
            : "Los cuatro apartados se guardan juntos. Revisa los campos antes de confirmar."}
        </p>
        <Button type="submit" className="w-full shrink-0 sm:w-auto" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : "Guardar configuración"}
        </Button>
      </div>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={pendingRegimeChange !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingRegimeChange(null);
        }}
        title="Confirmar cambio de régimen tributario"
        description={
          pendingRegimeChange?.nextRegime === "RESPONSABLE_IVA"
            ? "Vas a cambiar la tienda a Responsable de IVA. Esto afecta el cálculo de impuestos en checkout, propuestas B2B, facturación electrónica DIAN y documentos legales."
            : "Vas a cambiar la tienda a No responsable de IVA. Verifica que cumples el tope legal de ingresos (3.500 UVT) antes de confirmar."
        }
        confirmLabel="Confirmar cambio y guardar"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!pendingRegimeChange || pending || submissionLock.current) return;
          const nextFormData = pendingRegimeChange.formData;
          setPendingRegimeChange(null);
          submissionLock.current = true;
          startTransition(() => run(nextFormData));
        }}
      />
    </form>
  );
}
