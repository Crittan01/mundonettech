"use client";

import type { CatalogProductBaseInput, CatalogVariantInput } from "@mundonettech/db";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, StrictIntegerInput } from "@/components/forms";
import { FieldShell, fieldDescribedBy } from "@/components/forms/field-shell";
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
import { useHydrated } from "@/lib/use-hydrated";
import {
  createCatalogProductAction,
  removeCatalogAttributeAction,
  removeCatalogCompatibilityAction,
  updateCatalogProductAction,
  upsertCatalogAttributeAction,
  upsertCatalogCompatibilityAction,
  upsertCatalogVariantAction,
} from "@/lib/actions/admin-catalog";

import {
  calculateCatalogCommercialMetrics,
  catalogGs1Error,
  dimensionPartsToMillimeters,
  formatCatalogCopCents,
  formatCatalogMarginPercentage,
  MAX_CATALOG_DIMENSION_CENTIMETERS,
  millimetersToDimensionParts,
  normalizeCatalogGs1Input,
  type CatalogGs1Kind,
} from "./catalog-form-utils";

interface References {
  brands: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string; depth: number }>;
  taxGroups: Array<{ id: string; code: string; name: string }>;
  attributes?: Array<{
    id: string;
    key: string;
    name: string;
    valueType: string;
    unit: string | null;
  }>;
  compatibilityDevices?: Array<{
    id: string;
    model: string;
    generation: string | null;
    brand: { name: string };
  }>;
}

type ProductDefaults = Omit<CatalogProductBaseInput, "trackSerial"> & {
  id: string;
  trackSerial: boolean;
  hasInventoryHistory?: boolean;
};

const attributeValueTypeLabels: Record<string, string> = {
  TEXT: "Texto",
  INTEGER: "Entero",
  DECIMAL: "Decimal",
  BOOLEAN: "Sí / No",
  URL: "Enlace URL",
  JSON: "Estructura JSON",
};

const textareaClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function TextField({
  id,
  name,
  label,
  defaultValue = "",
  required = false,
  disabled = false,
  maxLength,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue?: string | undefined;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        key={`${id}-${defaultValue}`}
        id={id}
        name={name}
        defaultValue={defaultValue}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
      />
    </div>
  );
}

function Gs1Field({
  id,
  name,
  label,
  kind,
  defaultValue = "",
  disabled = false,
}: {
  id: string;
  name: string;
  label: string;
  kind: CatalogGs1Kind;
  defaultValue?: string | undefined;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(() => normalizeCatalogGs1Input(defaultValue));
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const validationError = catalogGs1Error(value, kind);
  const error = value || touched ? validationError : undefined;
  const validMessage = value && !validationError ? "Dígito de control GS1 válido." : undefined;
  const description =
    kind === "ean"
      ? "Ingresa un EAN de 8 o 13 dígitos."
      : "Admite GTIN de 8, 12, 13, 14 o 18 dígitos.";
  const describedBy = fieldDescribedBy(id, true, error, validMessage);
  useNativeValidity(inputRef, validationError);

  function applyInsertedGs1(input: HTMLInputElement, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || !/^[0-9\s-]+$/.test(trimmed)) return;
    const digits = normalizeCatalogGs1Input(trimmed);
    if (!digits) return;
    setValue(normalizeCatalogGs1Input(valueWithInsertedText(input, digits)));
  }

  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={error}
      validMessage={validMessage}
    >
      <Input
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        pattern="[0-9]*"
        placeholder={kind === "ean" ? "5901234123457" : "00123456789012"}
        className="tabular-nums"
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onInvalid={() => setTouched(true)}
        onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
        onBeforeInput={(event: FormEvent<HTMLInputElement>) => {
          const native = event.nativeEvent;
          const data = "data" in native && typeof native.data === "string" ? native.data : null;
          if (data && !/^[0-9\s-]+$/.test(data)) {
            event.preventDefault();
          }
        }}
        onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
          event.preventDefault();
          applyInsertedGs1(event.currentTarget, pastedText(event));
        }}
        onDrop={(event: DragEvent<HTMLInputElement>) => {
          event.preventDefault();
          applyInsertedGs1(event.currentTarget, droppedText(event));
        }}
        onChange={(event) => {
          const raw = event.target.value;
          const normalized = normalizeCatalogGs1Input(raw);
          setValue(normalized);
        }}
        onBlur={() => setTouched(true)}
      />
    </FieldShell>
  );
}

function DimensionCentimetersField({
  id,
  serializedName,
  label,
  defaultValue = "",
  disabled = false,
}: {
  id: string;
  serializedName: string;
  label: string;
  defaultValue?: string | undefined;
  disabled?: boolean;
}) {
  const [initial] = useState(() => {
    if (!defaultValue.trim()) {
      return {
        parts: { centimeters: "", millimeterRemainder: "0" },
        millimeters: "",
        invalid: false,
      };
    }
    const parts = millimetersToDimensionParts(defaultValue);
    return {
      parts: parts ?? { centimeters: defaultValue, millimeterRemainder: "0" },
      millimeters: parts === null ? "" : defaultValue,
      invalid: parts === null,
    };
  });
  const [parts, setParts] = useState(initial.parts);
  const [changed, setChanged] = useState(false);
  const converted = dimensionPartsToMillimeters(parts.centimeters, parts.millimeterRemainder);
  const millimeters = changed ? (converted ?? "") : initial.millimeters;
  const bothPresent = parts.centimeters !== "" && parts.millimeterRemainder !== "";
  const isZeroMeasure = parts.centimeters === "0" && parts.millimeterRemainder === "0";
  const conversionError =
    !changed && initial.invalid
      ? "La medida inicial no es válida. Ingresa centímetros y milímetros enteros para corregirla."
      : changed && isZeroMeasure
        ? "La medida debe ser de al menos 1 mm (por ejemplo, 0 cm y 1 mm o 1 cm y 0 mm)."
        : changed && bothPresent && converted === null
          ? "Revisa la medida: supera el máximo permitido o no es una cantidad válida."
          : undefined;

  return (
    <div
      className="grid min-w-0 gap-3 rounded-xl border border-border/70 bg-secondary/20 p-3 sm:grid-cols-2"
      role="group"
      aria-label={`${label} exacto`}
    >
      <StrictIntegerInput
        id={id}
        label={label}
        defaultValue={initial.parts.centimeters}
        description="Centímetros enteros."
        required
        disabled={disabled}
        min={0}
        max={MAX_CATALOG_DIMENSION_CENTIMETERS}
        suffix="cm"
        error={conversionError}
        onValueChange={(centimeters) => {
          setChanged(true);
          setParts((current) => ({ ...current, centimeters }));
        }}
      />
      <StrictIntegerInput
        id={`${id}-remainder`}
        label={`${label}: precisión adicional`}
        defaultValue={initial.parts.millimeterRemainder}
        description="Milímetros adicionales (0 a 9)."
        required
        disabled={disabled}
        min={0}
        max={parts.centimeters === String(MAX_CATALOG_DIMENSION_CENTIMETERS) ? 7 : 9}
        suffix="mm"
        onValueChange={(millimeterRemainder) => {
          setChanged(true);
          setParts((current) => ({ ...current, millimeterRemainder }));
        }}
      />
      <input type="hidden" name={serializedName} value={millimeters} disabled={disabled} readOnly />
    </div>
  );
}

function CommercialMarginPreview({
  priceCents,
  costCents,
}: {
  priceCents: string;
  costCents: string;
}) {
  const metrics = calculateCatalogCommercialMetrics(priceCents, costCents);
  const incomplete = metrics.grossProfitCents === null;
  const negative = metrics.grossProfitCents !== null && metrics.grossProfitCents < 0n;
  const valueTone = incomplete
    ? "text-muted-foreground"
    : negative
      ? "text-destructive"
      : "text-success";

  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2 lg:col-span-3"
      aria-label="Rentabilidad en vivo"
      aria-live="polite"
      aria-atomic="true"
    >
      <h4 className="text-sm font-semibold text-foreground">Rentabilidad en vivo</h4>
      {incomplete ? (
        <p className="text-sm text-muted-foreground">
          Ingresa un precio y un costo válidos para calcular la rentabilidad.
        </p>
      ) : (
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Margen bruto (%)</dt>
            <dd className={`text-lg font-semibold tabular-nums ${valueTone}`}>
              {metrics.grossMarginBps === null
                ? "No definido con precio $ 0"
                : formatCatalogMarginPercentage(metrics.grossMarginBps)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Ganancia (COP)</dt>
            <dd className={`text-lg font-semibold tabular-nums ${valueTone}`}>
              {formatCatalogCopCents(metrics.grossProfitCents ?? 0n)}
            </dd>
          </div>
        </dl>
      )}
      <p className={`text-xs ${negative ? "text-destructive" : "text-muted-foreground"}`}>
        {negative
          ? "El costo supera el precio de venta. Revisa los valores antes de guardar."
          : "Cálculo unitario antes de gastos de envío, comisiones y otros costos operativos."}
      </p>
    </section>
  );
}

function VariantFields({
  variant,
  values,
  idPrefix,
  statusName = "status",
  defaultIsDefault = false,
  disabled = false,
}: {
  variant?: Partial<CatalogVariantInput> | undefined;
  values?: Record<string, string> | undefined;
  idPrefix: string;
  statusName?: string;
  defaultIsDefault?: boolean;
  disabled?: boolean;
}) {
  const priceDefault = values?.priceCents ?? variant?.priceCents ?? "";
  const costDefault = variant?.costCents ?? "";
  const [priceCents, setPriceCents] = useState(priceDefault);
  const [costCents, setCostCents] = useState(costDefault);
  const currentPrice = calculateCatalogCommercialMetrics(priceCents, "0").priceCents;
  const defaultChecked = values
    ? ["on", "true"].includes(values.isDefault ?? "")
    : (variant?.isDefault ?? defaultIsDefault);
  const statusDefault = values?.[statusName] ?? variant?.status ?? "ACTIVE";
  return (
    <fieldset className="space-y-6 rounded-xl border border-border p-4">
      <legend className="px-2 font-semibold">Datos de la variante</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="text-sm font-semibold text-foreground sm:col-span-2 lg:col-span-3">
          Identificación comercial
        </h3>
        <TextField
          id={`${idPrefix}-sku`}
          name="sku"
          label="SKU"
          defaultValue={values?.sku ?? variant?.sku}
          required
          disabled={disabled}
          maxLength={64}
        />
        <Gs1Field
          id={`${idPrefix}-gtin`}
          name="gtin"
          label="GTIN"
          kind="gtin"
          defaultValue={values?.gtin ?? variant?.gtin ?? ""}
          disabled={disabled}
        />
        <Gs1Field
          id={`${idPrefix}-ean`}
          name="ean"
          label="EAN-8/13"
          kind="ean"
          defaultValue={values?.ean ?? variant?.ean ?? ""}
          disabled={disabled}
        />
        <TextField
          id={`${idPrefix}-mpn`}
          name="mpn"
          label="MPN"
          defaultValue={values?.mpn ?? variant?.mpn ?? ""}
          maxLength={64}
          disabled={disabled}
        />
      </div>

      <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="text-sm font-semibold text-foreground sm:col-span-2 lg:col-span-3">
          Precios y rentabilidad
        </h3>
        <CopCurrencyInput
          id={`${idPrefix}-price`}
          name="priceCents"
          label="Precio de venta (COP)"
          defaultValue={priceDefault}
          description="Valor vigente para la tienda y el checkout."
          required
          disabled={disabled}
          onValueChange={setPriceCents}
        />
        <CopCurrencyInput
          id={`${idPrefix}-cost`}
          name="costCents"
          label="Costo unitario (COP)"
          defaultValue={costDefault}
          description="Se usa para calcular la rentabilidad y no se publica en la tienda."
          required
          disabled={disabled}
          onValueChange={setCostCents}
        />
        <CopCurrencyInput
          id={`${idPrefix}-compare`}
          name="compareAtPriceCents"
          label="Precio anterior (COP)"
          defaultValue={values?.compareAtPriceCents ?? variant?.compareAtPriceCents ?? ""}
          description="Opcional. No puede ser menor que el precio de venta."
          optional
          disabled={disabled}
          minCents={currentPrice ?? 0n}
          minCentsMessage="El precio anterior no puede ser menor que el precio de venta."
        />
        <CommercialMarginPreview priceCents={priceCents} costCents={costCents} />
      </div>

      <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="text-sm font-semibold text-foreground sm:col-span-2 lg:col-span-3">
          Peso, dimensiones y estado
        </h3>
        <StrictIntegerInput
          id={`${idPrefix}-weight`}
          name="weightGrams"
          label="Peso"
          defaultValue={values?.weightGrams ?? (variant ? String(variant.weightGrams) : "")}
          required
          disabled={disabled}
          min={1}
          max={2_147_483_647}
          suffix="g"
        />
        <div className="grid min-w-0 gap-4 sm:col-span-2 lg:col-span-3 xl:grid-cols-3">
          <DimensionCentimetersField
            id={`${idPrefix}-length`}
            serializedName="lengthMillimeters"
            label="Largo"
            defaultValue={
              values?.lengthMillimeters ?? (variant ? String(variant.lengthMillimeters) : "")
            }
            disabled={disabled}
          />
          <DimensionCentimetersField
            id={`${idPrefix}-width`}
            serializedName="widthMillimeters"
            label="Ancho"
            defaultValue={
              values?.widthMillimeters ?? (variant ? String(variant.widthMillimeters) : "")
            }
            disabled={disabled}
          />
          <DimensionCentimetersField
            id={`${idPrefix}-height`}
            serializedName="heightMillimeters"
            label="Alto"
            defaultValue={
              values?.heightMillimeters ?? (variant ? String(variant.heightMillimeters) : "")
            }
            disabled={disabled}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-status`}>Estado</Label>
          <Select
            key={`${idPrefix}-status-${statusDefault}`}
            id={`${idPrefix}-status`}
            name={statusName}
            defaultValue={statusDefault}
            disabled={disabled}
          >
            <option value="ACTIVE">Activa</option>
            <option value="INACTIVE">Inactiva</option>
          </Select>
        </div>
        <label className="flex min-h-11 items-center gap-3 self-end text-sm font-medium">
          <input
            key={`${idPrefix}-default-${String(defaultChecked)}`}
            type="checkbox"
            name="isDefault"
            value="true"
            defaultChecked={defaultChecked}
            disabled={disabled}
            className="size-4 accent-primary"
          />
          Variante principal
        </label>
      </div>
    </fieldset>
  );
}

export function CatalogProductForm({
  references,
  product,
}: {
  references: References;
  product?: ProductDefaults | undefined;
}) {
  const mode = product ? "update" : "create";
  const [state, action, pending] = useActionState(
    mode === "create" ? createCatalogProductAction : updateCatalogProductAction,
    initialActionState,
  );
  const hydrated = useHydrated();
  const values = state.status === "error" ? state.values : undefined;
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-6 rounded-xl border border-border bg-card p-5"
    >
      {product ? <input type="hidden" name="productId" value={product.id} /> : null}
      <ProductBaseFields
        references={references}
        product={product}
        values={values}
        disabled={pending}
      />
      {mode === "create" ? (
        <VariantFields
          idPrefix="initial-variant"
          values={values}
          statusName="variantStatus"
          defaultIsDefault
          disabled={pending}
        />
      ) : null}
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : mode === "create" ? "Crear producto" : "Guardar producto"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

function ProductBaseFields({
  references,
  product,
  values,
  disabled = false,
}: {
  references: References;
  product?: ProductDefaults | undefined;
  values?: Record<string, string> | undefined;
  disabled?: boolean;
}) {
  const brandDefault = values?.brandId ?? product?.brandId ?? "";
  const categoryDefault = values?.categoryId ?? product?.categoryId ?? "";
  const taxDefault = values?.taxGroupId ?? product?.taxGroupId ?? "";
  const statusDefault = values?.status ?? product?.status ?? "DRAFT";
  const authenticityDefault = values?.authenticity ?? product?.authenticity ?? "ORIGINAL";
  const retractDefault = values?.retractPolicy ?? product?.retractPolicy ?? "STANDARD";
  const shortDefault = values?.shortDescription ?? product?.shortDescription ?? "";
  const descriptionDefault = values?.description ?? product?.description ?? "";
  const trackSerialChecked = values
    ? ["on", "true"].includes(values.trackSerial ?? "")
    : (product?.trackSerial ?? false);
  const serialLocked = product?.hasInventoryHistory === true;

  return (
    <fieldset className="grid gap-4 sm:grid-cols-2">
      <legend className="sr-only">Datos del producto</legend>
      <TextField
        id="product-slug"
        name="slug"
        label="Slug"
        defaultValue={values?.slug ?? product?.slug}
        required
        disabled={disabled}
        maxLength={160}
      />
      <TextField
        id="product-name"
        name="name"
        label="Nombre"
        defaultValue={values?.name ?? product?.name}
        required
        disabled={disabled}
        maxLength={200}
      />
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="product-short">Descripción corta</Label>
        <textarea
          key={`product-short-${shortDefault}`}
          id="product-short"
          name="shortDescription"
          defaultValue={shortDefault}
          maxLength={500}
          rows={3}
          disabled={disabled}
          className={textareaClass}
        />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="product-description">Descripción</Label>
        <textarea
          key={`product-description-${descriptionDefault}`}
          id="product-description"
          name="description"
          defaultValue={descriptionDefault}
          maxLength={50_000}
          rows={5}
          disabled={disabled}
          className={textareaClass}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-brand">Marca</Label>
        <Select
          key={`product-brand-${brandDefault}`}
          id="product-brand"
          name="brandId"
          defaultValue={brandDefault}
          disabled={disabled}
          required
        >
          <option value="" disabled>
            Selecciona una marca
          </option>
          {references.brands.map((brand) => (
            <option key={brand.id} value={brand.id}>
              {brand.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-category">Categoría</Label>
        <Select
          key={`product-category-${categoryDefault}`}
          id="product-category"
          name="categoryId"
          defaultValue={categoryDefault}
          disabled={disabled}
          required
        >
          <option value="" disabled>
            Selecciona una categoría
          </option>
          {references.categories.map((category) => (
            <option key={category.id} value={category.id}>
              {"— ".repeat(category.depth)}
              {category.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-tax">Grupo tributario</Label>
        <Select
          key={`product-tax-${taxDefault}`}
          id="product-tax"
          name="taxGroupId"
          defaultValue={taxDefault}
          disabled={disabled}
          required
        >
          <option value="" disabled>
            Selecciona un grupo
          </option>
          {references.taxGroups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-status">Estado</Label>
        <Select
          key={`product-status-${statusDefault}`}
          id="product-status"
          name="status"
          defaultValue={statusDefault}
          disabled={disabled}
        >
          <option value="DRAFT">Borrador</option>
          <option value="ACTIVE">Activo</option>
          <option value="ARCHIVED">Archivado</option>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-authenticity">Autenticidad</Label>
        <Select
          key={`product-authenticity-${authenticityDefault}`}
          id="product-authenticity"
          name="authenticity"
          defaultValue={authenticityDefault}
          disabled={disabled}
        >
          <option value="ORIGINAL">Original</option>
          <option value="CERTIFIED_COMPATIBLE">Compatible certificado</option>
          <option value="OEM">OEM</option>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="product-retract">Política de retracto</Label>
        <Select
          key={`product-retract-${retractDefault}`}
          id="product-retract"
          name="retractPolicy"
          defaultValue={retractDefault}
          disabled={disabled}
        >
          <option value="STANDARD">Estándar</option>
          <option value="LEGAL_EXCEPTION_REVIEW">Revisión de excepción legal</option>
        </Select>
      </div>
      <StrictIntegerInput
        id="product-warranty"
        name="warrantyMonths"
        label="Garantía"
        defaultValue={values?.warrantyMonths ?? String(product?.warrantyMonths ?? 12)}
        description="Duración de la garantía legal o comercial del producto."
        required
        disabled={disabled}
        min={0}
        max={1200}
        suffix="meses"
      />
      <div className="space-y-1 self-end">
        {serialLocked ? (
          <input type="hidden" name="trackSerial" value={product?.trackSerial ? "true" : "false"} />
        ) : null}
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            key={`product-serial-${String(trackSerialChecked)}`}
            type="checkbox"
            {...(serialLocked ? {} : { name: "trackSerial" })}
            disabled={serialLocked || disabled}
            defaultChecked={trackSerialChecked}
            className="size-4 accent-primary"
          />
          Controlar por serial/IMEI
        </label>
        {serialLocked ? (
          <p className="text-xs text-muted-foreground">
            Bloqueado porque este producto ya registra inventario o kardex.
          </p>
        ) : null}
      </div>
      <TextField
        id="product-seo-title"
        name="seoTitle"
        label="Título SEO"
        defaultValue={values?.seoTitle ?? product?.seoTitle ?? ""}
        maxLength={200}
        disabled={disabled}
      />
      <TextField
        id="product-seo-description"
        name="seoDescription"
        label="Descripción SEO"
        defaultValue={values?.seoDescription ?? product?.seoDescription ?? ""}
        maxLength={300}
        disabled={disabled}
      />
    </fieldset>
  );
}

export function CatalogVariantForm({
  productId,
  variant,
}: {
  productId: string;
  variant?: CatalogVariantInput;
}) {
  const [state, action, pending] = useActionState(upsertCatalogVariantAction, initialActionState);
  const hydrated = useHydrated();
  const [resetRevision, setResetRevision] = useState(0);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (!variant && state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      setResetRevision((revision) => revision + 1);
    }
  }, [state, variant]);
  const values = state.status === "error" ? state.values : undefined;
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <input type="hidden" name="productId" value={productId} />
      {variant?.id ? <input type="hidden" name="variantId" value={variant.id} /> : null}
      <VariantFields
        key={`${variant?.id ?? "new-variant"}-${resetRevision}`}
        variant={variant}
        values={values}
        idPrefix={variant?.id ?? "new-variant"}
        disabled={pending}
      />
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : variant ? "Guardar variante" : "Crear variante"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CatalogAttributeForm({
  productId,
  attributes,
  entry,
}: {
  productId: string;
  attributes: NonNullable<References["attributes"]>;
  entry?: { id: string; attributeId: string; rawValue: string };
}) {
  const [state, action, pending] = useActionState(upsertCatalogAttributeAction, initialActionState);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (!entry && state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [entry, state]);
  const values = state.status === "error" ? state.values : undefined;
  const idPrefix = entry?.id ?? "new-attr";
  const selectedAttribute = values?.attributeId ?? entry?.attributeId ?? "";
  const valueDefault = values?.value ?? entry?.rawValue ?? "";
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
      aria-busy={pending}
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <input type="hidden" name="productId" value={productId} />
      {entry?.id ? <input type="hidden" name="attributeValueId" value={entry.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-attribute`}>Atributo</Label>
          <Select
            id={`${idPrefix}-attribute`}
            name="attributeId"
            defaultValue={selectedAttribute}
            disabled={pending}
            required
          >
            <option value="" disabled>
              Selecciona un atributo
            </option>
            {attributes.map((attribute) => (
              <option key={attribute.id} value={attribute.id}>
                {attribute.name}
                {attribute.unit ? ` (${attribute.unit})` : ""} ·{" "}
                {attributeValueTypeLabels[attribute.valueType] ?? attribute.valueType}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-value`}>Valor</Label>
          <Input
            id={`${idPrefix}-value`}
            name="value"
            defaultValue={valueDefault}
            disabled={pending}
            required
            placeholder="Ej.: Apple M3, 256, true o https://..."
          />
        </div>
        <div className="flex items-end">
          <Button type="submit" variant="outline" disabled={!hydrated || pending}>
            {pending ? "Guardando…" : entry ? "Actualizar" : "Añadir atributo"}
          </Button>
        </div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function CatalogAttributeRemoveForm({
  productId,
  attributeValueId,
  label,
}: {
  productId: string;
  attributeValueId: string;
  label: string;
}) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await removeCatalogAttributeAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);
  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => event.preventDefault()}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="attributeValueId" value={attributeValueId} />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hydrated || pending}
        aria-label={`Eliminar atributo ${label}`}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Eliminando…" : "Eliminar"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Eliminar especificación técnica"
        description={`¿Deseas retirar «${label}» de la ficha técnica de este producto? Este cambio quedará registrado en auditoría.`}
        confirmLabel="Eliminar atributo"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !formRef.current) return;
          const formData = new FormData(formRef.current);
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}

export function CatalogCompatibilityForm({
  productId,
  devices,
}: {
  productId: string;
  devices: NonNullable<References["compatibilityDevices"]>;
}) {
  const [state, action, pending] = useActionState(
    upsertCatalogCompatibilityAction,
    initialActionState,
  );
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [state]);
  const values = state.status === "error" ? state.values : undefined;
  const deviceDefault = values?.deviceId ?? "";
  const fitDefault = values?.fit ?? "EXACT";
  const notesDefault = values?.notes ?? "";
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
      aria-busy={pending}
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <input type="hidden" name="productId" value={productId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="compat-device">Dispositivo</Label>
          <Select
            id="compat-device"
            name="deviceId"
            defaultValue={deviceDefault}
            disabled={pending}
            required
          >
            <option value="" disabled>
              Selecciona un dispositivo
            </option>
            {devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.brand.name} {device.model}
                {device.generation ? ` (${device.generation})` : ""}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="compat-fit">Ajuste</Label>
          <Select id="compat-fit" name="fit" defaultValue={fitDefault} disabled={pending}>
            <option value="EXACT">Compatibilidad directa</option>
            <option value="ADAPTER">Requiere adaptador</option>
            <option value="NOT_COMPATIBLE">No compatible</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="compat-notes">Notas (opcional)</Label>
          <Input
            id="compat-notes"
            name="notes"
            defaultValue={notesDefault}
            maxLength={500}
            disabled={pending}
            placeholder="Ej.: Conector USB-C directo"
          />
        </div>
      </div>
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : "Guardar compatibilidad"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CatalogCompatibilityRemoveForm({
  productId,
  compatibilityId,
  label,
}: {
  productId: string;
  compatibilityId: string;
  label: string;
}) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await removeCatalogCompatibilityAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);
  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => event.preventDefault()}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="compatibilityId" value={compatibilityId} />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hydrated || pending}
        aria-label={`Eliminar compatibilidad con ${label}`}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Eliminando…" : "Eliminar"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Eliminar vínculo de compatibilidad"
        description={`Se quitará la compatibilidad con ${label} de la ficha técnica pública.`}
        confirmLabel="Eliminar compatibilidad"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !formRef.current) return;
          const formData = new FormData(formRef.current);
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}
