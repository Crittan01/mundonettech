"use client";

import { Minus, Plus, ShoppingCart } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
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
  const [draftValue, setDraftValue] = useState(String(quantity));
  const [prevQuantity, setPrevQuantity] = useState(quantity);
  if (prevQuantity !== quantity) {
    setPrevQuantity(quantity);
    setDraftValue(String(quantity));
  }
  useEffect(() => {
    if (!pending) {
      submittingRef.current = false;
    }
  }, [pending]);

  const id = bundleId ? `bundle-${bundleId}` : `item-${itemId}`;
  const contextId = `context-${id}`;
  const stockHintId = available !== undefined ? `stock-hint-${id}` : undefined;
  const parsedDraft = Number.parseInt(draftValue, 10);
  const currentNumeric = Number.isFinite(parsedDraft) ? parsedDraft : quantity;
  const maxStock = available !== undefined ? Math.max(0, available) : undefined;
  const canDecrement =
    hydrated && !pending && currentNumeric > 1 && (maxStock === undefined || maxStock > 0);
  const canIncrement =
    hydrated && !pending && (maxStock === undefined || currentNumeric < maxStock);

  function submitSteppedQuantity(nextQty: number) {
    if (!hydrated || pending || submittingRef.current) return;
    if (maxStock === 0) return;
    submittingRef.current = true;
    const bounded = Math.max(1, maxStock !== undefined ? Math.min(nextQty, maxStock) : nextQty);
    const input = formRef.current?.elements.namedItem("quantity") as HTMLInputElement | null;
    if (input) input.value = String(bounded);
    setDraftValue(String(bounded));
    formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} action={action} noValidate className="space-y-2" aria-busy={pending}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="bundleId" value={bundleId ?? ""} />
      <span id={contextId} className="sr-only">
        {bundleId ? `Paquete ${itemName}` : `Producto ${itemName}`}
      </span>
      <Label htmlFor={`quantity-${id}`}>{bundleId ? "Cantidad de paquetes" : "Cantidad"}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-lg border border-input bg-background">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canDecrement}
            aria-label={`Disminuir cantidad de ${itemName}`}
            onClick={() => submitSteppedQuantity(currentNumeric - 1)}
            className="size-9 rounded-r-none px-0"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </Button>
          <Input
            id={`quantity-${id}`}
            name="quantity"
            type="number"
            inputMode="numeric"
            min="0"
            max="1000000"
            step="1"
            value={draftValue}
            onChange={(event) => setDraftValue(event.target.value)}
            required
            disabled={pending}
            aria-describedby={stockHintId ? `${contextId} ${stockHintId}` : contextId}
            className="h-9 w-16 rounded-none border-0 text-center tabular-nums shadow-none focus-visible:ring-inset"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canIncrement}
            aria-label={`Aumentar cantidad de ${itemName}`}
            onClick={() => submitSteppedQuantity(currentNumeric + 1)}
            className="size-9 rounded-l-none px-0"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={pending}
          aria-busy={pending}
          aria-describedby={contextId}
        >
          {pending ? "Actualizando…" : "Actualizar"}
        </Button>
      </div>
      {maxStock !== undefined ? (
        <p id={stockHintId} className="text-xs text-muted-foreground tabular-nums">
          {maxStock === 0
            ? "Sin inventario disponible actualmente."
            : maxStock === 1
              ? bundleId
                ? "1 paquete disponible."
                : "1 unidad disponible."
              : `Máx. ${maxStock} ${bundleId ? "paquetes" : "unidades"} disponibles.`}
        </p>
      ) : null}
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
  const [state, action, pending] = useActionState(wrappedClearCartAction, initialActionState);
  return (
    <form action={action} className="space-y-2" aria-busy={pending}>
      <Button type="submit" variant="outline" disabled={pending} aria-busy={pending}>
        {pending ? "Vaciando…" : "Vaciar carrito"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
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
    }
  }
  if (prevAppliedCode !== appliedCode) {
    setPrevAppliedCode(appliedCode);
    if (appliedCode === null) {
      setCode("");
    }
  }

  const activeMessageState =
    lastAction === "remove"
      ? removeState
      : lastAction === "apply"
        ? applyState
        : initialActionState;

  return (
    <div className="space-y-3">
      {appliedCode ? (
        <form action={removeAction} className="space-y-2" aria-busy={removing}>
          <p className="text-sm">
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
        <form action={applyAction} className="space-y-2" aria-busy={applying}>
          <Label htmlFor="coupon-code">Código de descuento</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="coupon-code"
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              minLength={2}
              maxLength={64}
              autoCapitalize="characters"
              autoComplete="off"
              required
              disabled={applying}
              placeholder="Ingresa tu cupón"
            />
            <Button type="submit" variant="outline" disabled={applying} aria-busy={applying}>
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
