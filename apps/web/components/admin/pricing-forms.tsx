"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui/admin-confirm-dialog";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, PercentageBpsInput, StrictIntegerInput } from "@/components/forms";
import { useNativeValidity } from "@/components/forms/use-native-validity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  archivePricingAction,
  saveBundleAction,
  saveCouponAction,
  saveWholesaleTierAction,
} from "@/lib/actions/admin-pricing";
import { bundleDiscountError, couponValidityError } from "@/lib/admin-pricing-validation";
import { useHydrated } from "@/lib/use-hydrated";

interface WholesaleDefaults {
  id?: string;
  scope: string;
  target: string;
  minimumQuantity: string;
  unitPriceCents: string;
  active: boolean;
}

interface CouponDefaults {
  id?: string;
  code: string;
  name: string;
  discountType: string;
  status: string;
  percentageBps: string;
  amountCents: string;
  maximumDiscountCents: string;
  minimumSubtotalCents: string;
  startsAt: string;
  endsAt: string;
  maximumUsages: string;
  perCustomerUsages: string;
  productSlugs: string;
  categorySlugs: string;
}

interface BundleDefaults {
  id?: string;
  slug: string;
  name: string;
  description: string;
  status: string;
  priceCents: string;
  discountCents: string;
  items: string;
}

const textareaClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function Field({
  id,
  name,
  label,
  value,
  required = false,
  disabled = false,
  maxLength,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        key={`${id}-${value}`}
        id={id}
        name={name}
        type="text"
        defaultValue={value}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
      />
    </div>
  );
}

function CouponValidityFields({
  startsAt,
  endsAt,
  disabled,
  onStartsAtChange,
  onEndsAtChange,
}: {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly disabled: boolean;
  readonly onStartsAtChange: (value: string) => void;
  readonly onEndsAtChange: (value: string) => void;
}) {
  const endInputReference = useRef<HTMLInputElement>(null);
  const validityError = couponValidityError(startsAt, endsAt);
  useNativeValidity(endInputReference, validityError ?? undefined);

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="coupon-start">Inicio (hora de Colombia)</Label>
        <Input
          id="coupon-start"
          name="startsAt"
          type="datetime-local"
          value={startsAt}
          disabled={disabled}
          onChange={(event) => onStartsAtChange(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="coupon-end">Fin (hora de Colombia)</Label>
        <Input
          ref={endInputReference}
          id="coupon-end"
          name="endsAt"
          type="datetime-local"
          value={endsAt}
          min={startsAt || undefined}
          disabled={disabled}
          aria-invalid={validityError ? true : undefined}
          aria-describedby={validityError ? "coupon-end-error" : "coupon-end-hint"}
          onChange={(event) => onEndsAtChange(event.target.value)}
        />
        {validityError ? (
          <p id="coupon-end-error" role="alert" className="text-xs font-medium text-destructive">
            {validityError}
          </p>
        ) : (
          <p id="coupon-end-hint" className="text-xs text-muted-foreground">
            Déjalo vacío para que el cupón no tenga fecha de fin.
          </p>
        )}
      </div>
    </>
  );
}

export function WholesaleTierForm({ defaults }: { defaults: WholesaleDefaults }) {
  const hydrated = useHydrated();
  const [scopeOverride, setScopeOverride] = useState<string | null>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await saveWholesaleTierAction(prev, formData);
    if (result.status === "success") {
      setScopeOverride(null);
    }
    return result;
  }, initialActionState);
  const values = state.status === "error" ? state.values : undefined;
  const scope = scopeOverride ?? values?.scope ?? defaults.scope;
  const active = values ? ["on", "true"].includes(values.active ?? "") : defaults.active;
  const isGlobal = scope === "GLOBAL";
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
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="wholesale-scope">Alcance</Label>
          <Select
            id="wholesale-scope"
            name="scope"
            value={scope}
            onChange={(event) => setScopeOverride(event.target.value)}
            disabled={pending}
          >
            <option value="VARIANT">Variante (SKU)</option>
            <option value="PRODUCT">Producto (slug)</option>
            <option value="CATEGORY">Categoría (slug)</option>
            <option value="GLOBAL">Global</option>
          </Select>
        </div>
        <Field
          id="wholesale-target"
          name="target"
          label="SKU o slug; vacío para global"
          value={isGlobal ? "" : (values?.target ?? defaults.target)}
          required={!isGlobal}
          disabled={pending || isGlobal}
          maxLength={160}
        />
        <StrictIntegerInput
          key={`wholesale-minimum-${values?.minimumQuantity ?? defaults.minimumQuantity}`}
          id="wholesale-minimum"
          name="minimumQuantity"
          label="Cantidad mínima por producto"
          defaultValue={values?.minimumQuantity ?? defaults.minimumQuantity}
          description="Cantidad entera de unidades del mismo producto necesaria para activar el precio."
          required
          disabled={pending}
          min={1}
          max={1_000_000}
          suffix="unidades"
        />
        <CopCurrencyInput
          key={`wholesale-price-${values?.unitPriceCents ?? defaults.unitPriceCents}`}
          id="wholesale-price"
          name="unitPriceCents"
          label="Precio unitario"
          defaultValue={values?.unitPriceCents ?? defaults.unitPriceCents}
          description="Valor por unidad en pesos colombianos al alcanzar la cantidad mínima."
          impact="Precio mayorista en el catálogo, el carrito y el Checkout"
          required
          disabled={pending}
        />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          key={String(active)}
          type="checkbox"
          name="active"
          defaultChecked={active}
          disabled={pending}
          className="size-4 accent-primary"
        />
        Escala activa
      </label>
      <p className="text-sm text-muted-foreground">
        Precedencia: variante, producto, categoría y global. Las cantidades se suman entre variantes
        del mismo producto, excepto para una escala específica de variante.
      </p>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : defaults.id ? "Guardar escala" : "Crear escala"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CouponForm({ defaults }: { defaults: CouponDefaults }) {
  const hydrated = useHydrated();
  const [discountTypeOverride, setDiscountTypeOverride] = useState<string | null>(null);
  const [discountValueOverrides, setDiscountValueOverrides] = useState<{
    readonly percentageBps: string | null;
    readonly amountCents: string | null;
  }>({ percentageBps: null, amountCents: null });
  const [validityOverride, setValidityOverride] = useState<{
    readonly startsAt: string;
    readonly endsAt: string;
  } | null>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await saveCouponAction(prev, formData);
    if (result.status === "success") {
      setDiscountTypeOverride(null);
      setDiscountValueOverrides({ percentageBps: null, amountCents: null });
      setValidityOverride(null);
    }
    return result;
  }, initialActionState);
  const values = state.status === "error" ? state.values : undefined;
  const get = (key: Exclude<keyof CouponDefaults, "id">): string => values?.[key] ?? defaults[key];
  const discountType = discountTypeOverride ?? get("discountType");
  const status = get("status");
  const isPercentage = discountType === "PERCENTAGE";
  const percentageBps = discountValueOverrides.percentageBps ?? get("percentageBps");
  const amountCents = discountValueOverrides.amountCents ?? get("amountCents");
  const startsAt = validityOverride?.startsAt ?? get("startsAt");
  const endsAt = validityOverride?.endsAt ?? get("endsAt");
  const validityError = couponValidityError(startsAt, endsAt);
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if (validityError) {
          document.getElementById("coupon-end")?.focus();
          return;
        }
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-6 rounded-xl border border-border bg-card p-5"
    >
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Identidad y vigencia</legend>
        <Field
          id="coupon-code"
          name="code"
          label="Código"
          value={get("code")}
          required
          disabled={pending}
          maxLength={64}
        />
        <Field
          id="coupon-name"
          name="name"
          label="Nombre interno"
          value={get("name")}
          required
          disabled={pending}
          maxLength={160}
        />
        <div className="space-y-2">
          <Label htmlFor="coupon-type">Tipo de descuento</Label>
          <Select
            id="coupon-type"
            name="discountType"
            value={discountType}
            onChange={(event) => setDiscountTypeOverride(event.target.value)}
            disabled={pending}
          >
            <option value="PERCENTAGE">Porcentaje</option>
            <option value="FIXED_AMOUNT">Monto fijo</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="coupon-status">Estado</Label>
          <Select
            key={status}
            id="coupon-status"
            name="status"
            defaultValue={status}
            disabled={pending}
          >
            <option value="DRAFT">Borrador</option>
            <option value="ACTIVE">Activo</option>
          </Select>
        </div>
        <CouponValidityFields
          startsAt={startsAt}
          endsAt={endsAt}
          disabled={pending}
          onStartsAtChange={(value) =>
            setValidityOverride((current) => ({
              startsAt: value,
              endsAt: current?.endsAt ?? get("endsAt"),
            }))
          }
          onEndsAtChange={(value) =>
            setValidityOverride((current) => ({
              startsAt: current?.startsAt ?? get("startsAt"),
              endsAt: value,
            }))
          }
        />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Cálculo exacto y límites</legend>
        {isPercentage ? (
          <PercentageBpsInput
            key="coupon-percentage"
            id="coupon-percentage"
            name="percentageBps"
            label="Porcentaje de descuento"
            defaultValue={percentageBps}
            description="Porcentaje que se aplica sobre el subtotal elegible."
            impact="Descuento del cupón en el Checkout"
            required
            minBps={1n}
            minBpsMessage="El porcentaje debe ser mayor que 0 %."
            disabled={pending}
            onValueChange={(value) =>
              setDiscountValueOverrides((current) => ({ ...current, percentageBps: value }))
            }
          />
        ) : (
          <CopCurrencyInput
            key="coupon-amount"
            id="coupon-amount"
            name="amountCents"
            label="Monto fijo del cupón"
            defaultValue={amountCents}
            description="Valor en pesos colombianos que se descuenta del subtotal elegible."
            impact="Descuento del cupón en el Checkout"
            required
            disabled={pending}
            minCents={1n}
            minCentsMessage="El monto fijo debe ser mayor que $ 0."
            onValueChange={(value) =>
              setDiscountValueOverrides((current) => ({ ...current, amountCents: value }))
            }
          />
        )}
        <CopCurrencyInput
          key={`coupon-cap-${get("maximumDiscountCents")}`}
          id="coupon-cap"
          name="maximumDiscountCents"
          label="Tope de descuento"
          defaultValue={get("maximumDiscountCents")}
          description="Valor máximo en pesos colombianos que puede descontar el cupón."
          impact="Total del beneficio en el Checkout"
          optional
          disabled={pending}
          minCents={1n}
          minCentsMessage="El tope debe ser mayor que $ 0 o quedar vacío."
        />
        <CopCurrencyInput
          key={`coupon-minimum-${get("minimumSubtotalCents")}`}
          id="coupon-minimum"
          name="minimumSubtotalCents"
          label="Subtotal mínimo"
          defaultValue={get("minimumSubtotalCents")}
          description="Compra mínima en pesos colombianos para habilitar el cupón."
          impact="Elegibilidad del carrito en el Checkout"
          optional
          disabled={pending}
        />
        <StrictIntegerInput
          key={`coupon-total-limit-${get("maximumUsages")}`}
          id="coupon-total-limit"
          name="maximumUsages"
          label="Límite total de usos"
          defaultValue={get("maximumUsages")}
          description="Déjalo vacío para no limitar la cantidad total de redenciones."
          optional
          disabled={pending}
          min={1}
          suffix="usos"
        />
        <StrictIntegerInput
          key={`coupon-customer-limit-${get("perCustomerUsages")}`}
          id="coupon-customer-limit"
          name="perCustomerUsages"
          label="Límite por cliente"
          defaultValue={get("perCustomerUsages")}
          description="Déjalo vacío para no limitar las redenciones por cliente."
          optional
          disabled={pending}
          min={1}
          suffix="usos"
        />
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="coupon-products">Slugs de productos elegibles</Label>
          <textarea
            key={get("productSlugs")}
            id="coupon-products"
            name="productSlugs"
            defaultValue={get("productSlugs")}
            rows={4}
            disabled={pending}
            className={textareaClass}
            placeholder="uno-por-linea"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="coupon-categories">Slugs de categorías elegibles</Label>
          <textarea
            key={get("categorySlugs")}
            id="coupon-categories"
            name="categorySlugs"
            defaultValue={get("categorySlugs")}
            rows={4}
            disabled={pending}
            className={textareaClass}
            placeholder="opcional"
          />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Si no hay restricciones, el cupón aplica a todo el carrito. Si las hay, productos y
        categorías forman una unión. El porcentaje se calcula después de descuentos mayoristas y de
        paquetes.
      </p>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Guardando…" : defaults.id ? "Guardar cupón" : "Crear cupón"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function BundleForm({ defaults }: { defaults: BundleDefaults }) {
  const hydrated = useHydrated();
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [discountOverride, setDiscountOverride] = useState<string | null>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await saveBundleAction(prev, formData);
    if (result.status === "success" || result.status === "error") {
      setPriceOverride(null);
      setDiscountOverride(null);
    }
    return result;
  }, initialActionState);
  const values = state.status === "error" ? state.values : undefined;
  const get = (key: Exclude<keyof BundleDefaults, "id">): string => values?.[key] ?? defaults[key];
  const status = get("status");
  const currentPriceCents = priceOverride ?? get("priceCents");
  const currentDiscountCents = discountOverride ?? get("discountCents");
  const discountValidationError = bundleDiscountError(currentPriceCents, currentDiscountCents);
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || discountValidationError) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="bundle-slug"
          name="slug"
          label="Slug"
          value={get("slug")}
          required
          disabled={pending}
          maxLength={160}
        />
        <Field
          id="bundle-name"
          name="name"
          label="Nombre"
          value={get("name")}
          required
          disabled={pending}
          maxLength={200}
        />
        <div className="space-y-2">
          <Label htmlFor="bundle-status">Estado</Label>
          <Select
            key={status}
            id="bundle-status"
            name="status"
            defaultValue={status}
            disabled={pending}
          >
            <option value="DRAFT">Borrador</option>
            <option value="ACTIVE">Activo</option>
          </Select>
        </div>
        <CopCurrencyInput
          key={`bundle-price-${get("priceCents")}`}
          id="bundle-price"
          name="priceCents"
          label="Precio base del paquete"
          defaultValue={get("priceCents")}
          description="Déjalo vacío para usar la suma de los componentes; en ese caso el descuento debe ser $ 0."
          impact="Precio del paquete en el catálogo y el Checkout"
          optional
          disabled={pending}
          onValueChange={setPriceOverride}
        />
        <CopCurrencyInput
          key={`bundle-discount-${get("discountCents")}`}
          id="bundle-discount"
          name="discountCents"
          label="Descuento sobre el precio base"
          defaultValue={get("discountCents")}
          description="Valor en pesos colombianos que se descuenta; requiere un precio base y no puede superarlo."
          impact="Precio final del paquete en el Checkout"
          optional
          disabled={pending}
          error={discountValidationError}
          onValueChange={setDiscountOverride}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="bundle-description">Descripción</Label>
        <textarea
          key={get("description")}
          id="bundle-description"
          name="description"
          defaultValue={get("description")}
          maxLength={1000}
          rows={3}
          disabled={pending}
          className={textareaClass}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="bundle-items">Componentes: SKU | cantidad, uno por línea</Label>
        <textarea
          key={get("items")}
          id="bundle-items"
          name="items"
          defaultValue={get("items")}
          rows={7}
          required
          disabled={pending}
          className={textareaClass}
          placeholder={"SKU-001 | 1\nSKU-002 | 2"}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        La composición queda bloqueada frente a cambios cuando hay carritos activos. Para sustituir
        componentes, archiva este paquete y crea uno nuevo.
      </p>
      <Button type="submit" disabled={!hydrated || pending || Boolean(discountValidationError)}>
        {pending ? "Guardando…" : defaults.id ? "Guardar bundle" : "Crear bundle"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function ArchivePricingForm({ id, kind }: { id: string; kind: string }) {
  const [state, action, pending] = useActionState(archivePricingAction, initialActionState);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);

  function executeArchive() {
    if (pending || !formRef.current) return;
    const formData = new FormData(formRef.current);
    setConfirmOpen(false);
    startTransition(() => action(formData));
  }

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setConfirmOpen(true);
      }}
      aria-busy={pending}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kind" value={kind} />
      <p className="text-sm text-muted-foreground">
        Se retira de nuevas ventas sin borrar historial, carritos ni usos de cupones. El código o
        slug podrá reutilizarse en un registro nuevo.
      </p>
      <Button type="submit" variant="destructive" disabled={!hydrated || pending}>
        {pending ? "Archivando…" : "Archivar definitivamente"}
      </Button>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="¿Archivar este registro?"
        description="Esta acción lo retira de futuras evaluaciones en carrito y finalizar compra sin alterar pedidos ni auditoría histórica."
        confirmLabel="Sí, archivar"
        tone="destructive"
        busy={pending}
        onConfirm={executeArchive}
      />
      <FormMessage state={state} />
    </form>
  );
}
