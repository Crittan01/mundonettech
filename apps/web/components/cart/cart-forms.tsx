"use client";

import { Minus, Plus, ShoppingCart } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { StrictIntegerInput } from "@/components/forms";
import { rejectInvalidKey } from "../forms/input-guards";
import { dispatchCartUpdated } from "@/components/layout/header-cart-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  addCartVariantAction,
  applyCartCouponAction,
  clearCartAction,
  claimAssistedCartAction,
  removeCartCouponAction,
  removeCartItemAction,
  updateCartQuantityAction,
} from "@/lib/actions/cart";
import { useHydrated } from "@/lib/use-hydrated";

export function CartBadgeServerSync({ itemCount }: { readonly itemCount: number }) {
  useEffect(() => {
    dispatchCartUpdated(itemCount);
  }, [itemCount]);
  return null;
}

function wrapCartAction(
  serverAction: (previous: ActionState, formData: FormData) => Promise<ActionState>,
) {
  return async (previous: ActionState, formData: FormData): Promise<ActionState> => {
    const result = await serverAction(previous, formData);
    if (result.status === "success") {
      dispatchCartUpdated();
    }
    return result;
  };
}

const wrappedUpdateCartQuantityAction = wrapCartAction(updateCartQuantityAction);
const wrappedAddCartVariantAction = wrapCartAction(addCartVariantAction);
const wrappedRemoveCartItemAction = wrapCartAction(removeCartItemAction);
const wrappedClearCartAction = wrapCartAction(clearCartAction);

export function CartQuantityForm({
  itemId,
  bundleId,
  quantity,
  available,
  itemName,
}: {
  itemId: string;
  bundleId?: string | undefined;
  quantity: number;
  available?: number | undefined;
  itemName: string;
}) {
  const [state, action, pending] = useActionState(
    wrappedUpdateCartQuantityAction,
    initialActionState,
  );
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const queuedStepRef = useRef(false);
  const [draftValue, setDraftValue] = useState(String(quantity));
  const [stepRevision, setStepRevision] = useState(0);
  const [prevQuantity, setPrevQuantity] = useState(quantity);
  if (prevQuantity !== quantity) {
    setPrevQuantity(quantity);
    setDraftValue(String(quantity));
    setStepRevision((current) => current + 1);
  }
  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "error") {
      setDraftValue(String(quantity));
      setStepRevision((current) => current + 1);
    }
  }
  useEffect(() => {
    if (!pending) {
      submittingRef.current = false;
    }
  }, [pending]);
  useEffect(() => {
    if (!queuedStepRef.current) return;
    queuedStepRef.current = false;
    const form = formRef.current;
    if (!form) {
      submittingRef.current = false;
      return;
    }
    try {
      form.requestSubmit();
    } catch {
      submittingRef.current = false;
    }
  }, [stepRevision]);

  const id = bundleId ? `bundle-${bundleId}` : `item-${itemId}`;
  const contextId = `context-${id}`;
  const parsedDraft = /^\d{1,7}$/.test(draftValue) ? Number(draftValue) : Number.NaN;
  const currentNumeric = Number.isSafeInteger(parsedDraft) ? parsedDraft : quantity;
  const maxStock = available !== undefined ? Math.max(0, available) : undefined;
  const quantityMax = maxStock !== undefined ? Math.min(maxStock, 1_000_000) : 1_000_000;
  const canDecrement =
    hydrated && !pending && currentNumeric > 1 && (maxStock === undefined || maxStock > 0);
  const canIncrement =
    hydrated && !pending && (maxStock === undefined || currentNumeric < maxStock);
  const stockHint =
    maxStock === undefined
      ? undefined
      : maxStock === 0
        ? "Sin inventario disponible actualmente."
        : maxStock === 1
          ? bundleId
            ? "1 paquete disponible."
            : "1 unidad disponible."
          : `Máx. ${maxStock} ${bundleId ? "paquetes" : "unidades"} disponibles.`;

  function submitSteppedQuantity(nextQty: number) {
    if (!hydrated || pending || submittingRef.current) return;
    if (maxStock === 0) return;
    submittingRef.current = true;
    const bounded = Math.max(1, maxStock !== undefined ? Math.min(nextQty, maxStock) : nextQty);
    queuedStepRef.current = true;
    setDraftValue(String(bounded));
    setStepRevision((current) => current + 1);
  }

  return (
    <form
      ref={formRef}
      action={action}
      onInvalid={() => {
        submittingRef.current = false;
      }}
      className="space-y-2"
      aria-busy={pending}
    >
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="bundleId" value={bundleId ?? ""} />
      <span id={contextId} className="sr-only">
        {bundleId ? `Paquete ${itemName}` : `Producto ${itemName}`}
      </span>
      <div className="space-y-2">
        <div className="flex min-w-0 flex-wrap items-start gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canDecrement}
            aria-label={`Disminuir cantidad de ${itemName}`}
            onClick={() => submitSteppedQuantity(currentNumeric - 1)}
            className="mt-7 size-11 shrink-0 px-0"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </Button>
          <div className="min-w-28 flex-1 text-left sm:min-w-36">
            <StrictIntegerInput
              key={stepRevision}
              id={`quantity-${id}`}
              name="quantity"
              label={bundleId ? "Cantidad de paquetes" : "Cantidad"}
              defaultValue={draftValue}
              description={stockHint}
              min={0}
              max={quantityMax}
              required
              disabled={pending}
              onValueChange={setDraftValue}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canIncrement}
            aria-label={`Aumentar cantidad de ${itemName}`}
            onClick={() => submitSteppedQuantity(currentNumeric + 1)}
            className="mt-7 size-11 shrink-0 px-0"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={pending}
            aria-busy={pending}
            aria-describedby={contextId}
            className="min-h-11 w-full shrink-0 sm:mt-7 sm:w-auto"
          >
            {pending ? "Actualizando…" : "Actualizar"}
          </Button>
        </div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function CartCrossSellAddButton({
  variantId,
  productName,
  disabled,
}: {
  variantId: string;
  productName: string;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(wrappedAddCartVariantAction, initialActionState);
  const hydrated = useHydrated();
  useEffect(() => {
    if (state.status === "success" && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("store:cart-add", { detail: { variantId, quantity: 1 } }),
      );
    }
  }, [state, variantId]);
  return (
    <form action={action} className="space-y-2" aria-busy={pending}>
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="quantity" value="1" />
      <Button
        type="submit"
        size="sm"
        className="w-full gap-1.5"
        disabled={!hydrated || pending || disabled}
        aria-busy={pending}
        aria-label={`Agregar ${productName} al carrito`}
        data-testid={`cart-cross-sell-add-${variantId}`}
      >
        <ShoppingCart className="size-3.5" aria-hidden="true" />
        <span>{pending ? "Agregando…" : "Agregar"}</span>
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveCartItemForm({
  itemId,
  bundle = false,
  itemName,
}: {
  itemId: string;
  bundle?: boolean;
  itemName: string;
}) {
  const [state, action, pending] = useActionState(wrappedRemoveCartItemAction, initialActionState);
  return (
    <form action={action} className="space-y-1" aria-busy={pending}>
      <input type="hidden" name="itemId" value={itemId} />
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-busy={pending}
        aria-label={
          pending
            ? `Eliminando ${itemName}`
            : bundle
              ? `Eliminar paquete ${itemName}`
              : `Eliminar ${itemName}`
        }
      >
        {pending ? "Eliminando…" : bundle ? "Eliminar paquete" : "Eliminar"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function ClearCartForm() {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await wrappedClearCartAction(previous, formData);
      if (result.status === "success") {
        setConfirming(false);
      }
      return result;
    },
    initialActionState,
  );
  const hydrated = useHydrated();

  if (confirming) {
    return (
      <form
        action={action}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !pending) setConfirming(false);
        }}
        className="flex flex-wrap items-center gap-2"
        aria-busy={pending}
      >
        <span className="text-xs font-medium text-muted-foreground">¿Vaciar todo?</span>
        <Button
          type="submit"
          variant="destructive"
          size="sm"
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? "Vaciando…" : "Sí, vaciar"}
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
        <FormMessage state={state} />
      </form>
    );
  }

  return (
    <form action={action} className="space-y-2" aria-busy={pending}>
      <Button
        type={hydrated ? "button" : "submit"}
        variant="outline"
        disabled={pending}
        aria-busy={pending}
        onClick={hydrated ? () => setConfirming(true) : undefined}
      >
        {pending ? "Vaciando…" : "Vaciar carrito"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function cartCouponCodeError(value: string): string | undefined {
  const normalized = value.trim().toUpperCase();
  if (!normalized) return "Ingresa el código de tu cupón.";
  if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(normalized)) {
    return "Usa de 2 a 64 letras, números, guiones o guiones bajos, sin espacios.";
  }
  return undefined;
}

export function CouponForm({ appliedCode }: { appliedCode: string | null }) {
  const [applyState, applyAction, applying] = useActionState(
    applyCartCouponAction,
    initialActionState,
  );
  const [removeState, removeAction, removing] = useActionState(
    removeCartCouponAction,
    initialActionState,
  );
  const [code, setCode] = useState(applyState.values?.code ?? "");
  const [couponTouched, setCouponTouched] = useState(false);
  const [lastAction, setLastAction] = useState<"apply" | "remove" | null>(null);
  const [prevApplyState, setPrevApplyState] = useState(applyState);
  const [prevRemoveState, setPrevRemoveState] = useState(removeState);
  const [prevAppliedCode, setPrevAppliedCode] = useState(appliedCode);

  if (prevApplyState !== applyState) {
    setPrevApplyState(applyState);
    setLastAction("apply");
  }
  if (prevRemoveState !== removeState) {
    setPrevRemoveState(removeState);
    setLastAction("remove");
    if (removeState.status === "success") {
      setCode("");
      setCouponTouched(false);
    }
  }
  if (prevAppliedCode !== appliedCode) {
    setPrevAppliedCode(appliedCode);
    if (appliedCode === null) {
      setCode("");
      setCouponTouched(false);
    }
  }

  const activeMessageState =
    lastAction === "remove"
      ? removeState
      : lastAction === "apply"
        ? applyState
        : initialActionState;
  const couponError = cartCouponCodeError(code);
  const visibleCouponError = couponTouched || code ? couponError : undefined;

  return (
    <div className="space-y-3">
      {appliedCode ? (
        <form action={removeAction} className="space-y-2" aria-busy={removing}>
          <p className="text-sm break-words">
            Cupón aplicado: <span className="font-mono font-semibold">{appliedCode}</span>
          </p>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={removing}
            aria-busy={removing}
          >
            {removing ? "Retirando…" : "Retirar cupón"}
          </Button>
          <FormMessage state={activeMessageState} />
        </form>
      ) : (
        <form
          action={applyAction}
          noValidate
          onSubmit={(event) => {
            setCouponTouched(true);
            if (couponError) {
              event.preventDefault();
              document.getElementById("coupon-code")?.focus();
            }
          }}
          className="space-y-2"
          aria-busy={applying}
        >
          <Label htmlFor="coupon-code">Código de descuento</Label>
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Input
                id="coupon-code"
                name="code"
                value={code}
                onKeyDown={(event) => rejectInvalidKey(event, /^[A-Za-z0-9_-]$/)}
                onChange={(event) => {
                  setCode(event.target.value.toUpperCase());
                  setCouponTouched(true);
                }}
                onBlur={() => setCode((current) => current.trim())}
                minLength={2}
                maxLength={64}
                autoCapitalize="characters"
                autoComplete="off"
                required
                disabled={applying}
                placeholder="Ingresa tu cupón"
                aria-invalid={visibleCouponError ? true : undefined}
                aria-describedby={`coupon-code-count${visibleCouponError ? " coupon-code-error" : ""}`}
              />
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <p id="coupon-code-count" className="text-xs text-muted-foreground tabular-nums">
                  {code.trim().length}/64 caracteres
                </p>
                {visibleCouponError ? (
                  <p
                    id="coupon-code-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {visibleCouponError}
                  </p>
                ) : null}
              </div>
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={applying}
              aria-busy={applying}
              className="w-full sm:w-auto"
            >
              {applying ? "Validando…" : "Aplicar"}
            </Button>
          </div>
          <FormMessage state={activeMessageState} />
        </form>
      )}
    </div>
  );
}

export function ClaimAssistedCartForm({ token, disabled }: { token: string; disabled: boolean }) {
  const [state, action, pending] = useActionState(claimAssistedCartAction, initialActionState);
  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <input type="hidden" name="token" value={token} />
      <Button type="submit" size="lg" disabled={pending || disabled} aria-busy={pending}>
        {pending ? "Validando venta…" : "Aceptar y llevar al carrito"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
