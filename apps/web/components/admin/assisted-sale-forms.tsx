"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { InlineField, submitValidatedForm } from "@/components/admin/crm-b2b-fields";
import { FormMessage } from "@/components/auth/form-message";
import { StrictIntegerInput, ValidatedEmailInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  cancelAssistedSaleAction,
  createAssistedSaleAction,
  issueAssistedLinkAction,
  mutateAssistedCartAction,
  type AssistedLinkState,
} from "@/lib/actions/admin-assisted";
import {
  bundleSlugFieldError,
  couponCodeFieldError,
  skuFieldError,
} from "@/lib/crm-b2b-validation";
import { useHydrated } from "@/lib/use-hydrated";

export function AssistedSaleCreateForm() {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createAssistedSaleAction, initialActionState);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <ValidatedEmailInput
          id="assisted-customer"
          name="customerEmail"
          label="Correo exacto del cliente (opcional)"
          description="Debe corresponder a un cliente registrado. Se normaliza a minúsculas antes de buscarlo."
          optional
          disabled={pending}
        />
        <StrictIntegerInput
          id="assisted-hours"
          name="expirationHours"
          label="Vigencia de la venta"
          defaultValue={state.values?.expirationHours ?? "72"}
          min={1}
          max={720}
          suffix="horas"
          disabled={pending}
          required
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Sin correo, la venta queda como invitado. Podrás añadir productos antes de emitir el enlace
        de una sola entrega.
      </p>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Creando…" : "Crear venta asistida"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

function MutationForm({
  cartId,
  operation,
  children,
  submit,
  srSuffix,
  destructive = false,
  resetOnSuccess = false,
  className = "",
}: {
  cartId: string;
  operation: string;
  children?:
    | React.ReactNode
    | ((context: { readonly state: ActionState; readonly pending: boolean }) => React.ReactNode);
  submit: string;
  srSuffix?: string | undefined;
  destructive?: boolean;
  resetOnSuccess?: boolean;
  className?: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(mutateAssistedCartAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (resetOnSuccess && state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [resetOnSuccess, state]);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      aria-busy={pending}
      className={`space-y-3 ${className}`}
    >
      <input type="hidden" name="cartId" value={cartId} />
      <input type="hidden" name="operation" value={operation} />
      {typeof children === "function" ? children({ state, pending }) : children}
      <Button
        type="submit"
        variant={destructive ? "destructive" : "outline"}
        disabled={!hydrated || pending}
      >
        {pending ? "Procesando…" : submit}
        {srSuffix ? <span className="sr-only"> ({srSuffix})</span> : null}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function AssistedAddVariantForm({ cartId }: { cartId: string }) {
  return (
    <MutationForm cartId={cartId} operation="add_variant" submit="Añadir variante" resetOnSuccess>
      {({ state, pending }) => (
        <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <InlineField
            id="assisted-sku"
            name="sku"
            label="SKU"
            defaultValue={state.values?.sku ?? ""}
            maxLength={64}
            disabled={pending}
            required
            validator={skuFieldError}
            normalizeOnBlur={(value) => value.trim().toUpperCase()}
          />
          <StrictIntegerInput
            id="assisted-variant-quantity"
            name="quantity"
            label="Cantidad"
            defaultValue={state.values?.quantity ?? "1"}
            min={1}
            max={1000000}
            suffix="unidades"
            disabled={pending}
            required
          />
        </div>
      )}
    </MutationForm>
  );
}

export function AssistedAddBundleForm({ cartId }: { cartId: string }) {
  return (
    <MutationForm cartId={cartId} operation="add_bundle" submit="Añadir paquete" resetOnSuccess>
      {({ state, pending }) => (
        <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <InlineField
            id="assisted-bundle-slug"
            name="slug"
            label="Identificador del paquete"
            defaultValue={state.values?.slug ?? ""}
            maxLength={160}
            disabled={pending}
            required
            validator={bundleSlugFieldError}
            normalizeOnBlur={(value) => value.trim().toLowerCase()}
          />
          <StrictIntegerInput
            id="assisted-bundle-quantity"
            name="quantity"
            label="Cantidad"
            defaultValue={state.values?.quantity ?? "1"}
            min={1}
            max={1000000}
            suffix="paquetes"
            disabled={pending}
            required
          />
        </div>
      )}
    </MutationForm>
  );
}

export function AssistedQuantityForm({
  cartId,
  itemId,
  bundleId,
  quantity,
  itemLabel,
}: {
  cartId: string;
  itemId: string;
  bundleId?: string;
  quantity: number;
  itemLabel?: string;
}) {
  const id = bundleId ?? itemId;
  return (
    <MutationForm cartId={cartId} operation="set_quantity" submit="Actualizar" srSuffix={itemLabel}>
      {({ state, pending }) => (
        <>
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="bundleId" value={bundleId ?? ""} />
          <StrictIntegerInput
            key={`${id}-${quantity}`}
            id={`assisted-quantity-${id}`}
            name="quantity"
            label={`${bundleId ? "Paquetes" : "Cantidad"}${itemLabel ? ` de ${itemLabel}` : ""}`}
            defaultValue={state.values?.quantity ?? String(quantity)}
            min={0}
            max={1000000}
            disabled={pending}
            required
          />
        </>
      )}
    </MutationForm>
  );
}

export function AssistedRemoveItemForm({
  cartId,
  itemId,
  itemLabel,
}: {
  cartId: string;
  itemId: string;
  itemLabel?: string;
}) {
  return (
    <MutationForm cartId={cartId} operation="remove_item" submit="Eliminar" srSuffix={itemLabel}>
      <input type="hidden" name="itemId" value={itemId} />
    </MutationForm>
  );
}

export function AssistedClearForm({ cartId }: { cartId: string }) {
  return <MutationForm cartId={cartId} operation="clear" submit="Vaciar venta" destructive />;
}

export function AssistedCouponForm({ cartId, code }: { cartId: string; code: string | null }) {
  if (code)
    return <MutationForm cartId={cartId} operation="remove_coupon" submit={`Retirar ${code}`} />;
  return (
    <MutationForm cartId={cartId} operation="apply_coupon" submit="Aplicar cupón" resetOnSuccess>
      {({ state, pending }) => (
        <InlineField
          id="assisted-coupon"
          name="code"
          label="Cupón"
          defaultValue={state.values?.code ?? ""}
          minLength={2}
          maxLength={64}
          disabled={pending}
          required
          validator={couponCodeFieldError}
          normalizeOnBlur={(value) => value.trim().toUpperCase()}
        />
      )}
    </MutationForm>
  );
}

export function AssistedIssueLinkForm({ cartId, hasLink }: { cartId: string; hasLink: boolean }) {
  const hydrated = useHydrated();
  const initial: AssistedLinkState = initialActionState;
  const [copyMessage, setCopyMessage] = useState("");
  const [state, action, pending] = useActionState(
    async (prev: AssistedLinkState, formData: FormData) => {
      setCopyMessage("");
      return issueAssistedLinkAction(prev, formData);
    },
    initial,
  );
  async function copyPaymentUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyMessage("Enlace copiado al portapapeles.");
    } catch {
      setCopyMessage("No pudimos copiarlo automáticamente. Selecciona el enlace y cópialo.");
    }
  }
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <input type="hidden" name="cartId" value={cartId} />
      <StrictIntegerInput
        id="issue-expiration"
        name="expirationHours"
        label="Vigencia del enlace"
        defaultValue={state.values?.expirationHours ?? "72"}
        min={1}
        max={720}
        suffix="horas"
        required
        disabled={pending}
      />
      <Button type="submit" disabled={!hydrated || pending}>
        {pending
          ? "Emitiendo…"
          : hasLink
            ? "Rotar enlace e invalidar el anterior"
            : "Emitir enlace de venta"}
      </Button>
      <FormMessage state={state} />
      {state.paymentUrl ? (
        <div className="space-y-3 rounded-lg border border-warning bg-background p-4">
          <Label htmlFor="assisted-payment-url">Enlace visible solo esta vez</Label>
          <Input
            id="assisted-payment-url"
            readOnly
            value={state.paymentUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
          <p className="text-sm text-muted-foreground">
            Guárdalo en un canal seguro con el cliente. Cualquier rotación o aceptación invalida
            este enlace.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copyPaymentUrl(state.paymentUrl!)}
            >
              Copiar enlace
            </Button>
            <a
              href={state.paymentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex text-sm font-medium text-primary hover:underline"
            >
              Abrir enlace emitido
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
          </div>
          {copyMessage ? (
            <p role="status" className="text-sm font-medium">
              {copyMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

export function AssistedCancelForm({ cartId }: { cartId: string }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(cancelAssistedSaleAction, initialActionState);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="cartId" value={cartId} />
      <Button type="submit" variant="destructive" disabled={!hydrated || pending}>
        {pending ? "Cancelando…" : "Cancelar venta e invalidar enlace"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
