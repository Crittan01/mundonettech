"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { addCartBundleAction, addCartVariantAction } from "@/lib/actions/cart";
import { useHydrated } from "@/lib/use-hydrated";

function useCartMetric(state: ActionState) {
  useEffect(() => {
    if (state.status === "success") window.dispatchEvent(new Event("store:cart-add"));
  }, [state]);
}

function CartFeedback({ state }: { state: ActionState }) {
  if (state.status === "success") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <FormMessage state={state} />
        <Link
          href="/carrito"
          prefetch={false}
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ver carrito
        </Link>
      </div>
    );
  }
  return <FormMessage state={state} />;
}

export function AddToCartForm({
  variantId,
  available,
  showTopBorder = true,
  defaultQuantity = 1,
  quantityResetKey = 0,
}: {
  variantId: string;
  available: number;
  showTopBorder?: boolean;
  defaultQuantity?: number;
  quantityResetKey?: number;
}) {
  const [state, action, pending] = useActionState(addCartVariantAction, initialActionState);
  const hydrated = useHydrated();
  useCartMetric(state);
  const maxQuantity = Math.max(1, Math.min(available, 1_000_000));
  const clampedDefaultQuantity = Math.max(1, Math.min(defaultQuantity, maxQuantity));
  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => {
        const form = event.currentTarget;
        if (form.checkValidity()) return;
        event.preventDefault();
        form.querySelector<HTMLElement>(":invalid")?.focus();
      }}
      aria-busy={pending}
      className={showTopBorder ? "space-y-3 border-t border-border pt-4" : "space-y-3"}
    >
      <input type="hidden" name="variantId" value={variantId} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:w-32 sm:shrink-0">
          <StrictIntegerInput
            key={`${variantId}-${quantityResetKey}`}
            id={`quantity-${variantId}`}
            name="quantity"
            label="Cantidad"
            defaultValue={String(clampedDefaultQuantity)}
            min={1}
            max={maxQuantity}
            required
            disabled={available < 1 || pending}
          />
        </div>
        <Button
          type="submit"
          size="lg"
          disabled={!hydrated || pending || available < 1}
          className="min-h-12 w-full sm:flex-1"
        >
          {pending ? "Añadiendo…" : "Añadir al carrito"}
        </Button>
      </div>
      <CartFeedback state={state} />
    </form>
  );
}

export function AddBundleToCartForm({
  bundleId,
  bundleName,
}: {
  bundleId: string;
  bundleName?: string;
}) {
  const [state, action, pending] = useActionState(addCartBundleAction, initialActionState);
  const hydrated = useHydrated();
  useCartMetric(state);
  return (
    <form action={action} aria-busy={pending} className="mt-4 space-y-2">
      <input type="hidden" name="bundleId" value={bundleId} />
      <input type="hidden" name="quantity" value="1" />
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? (
          "Añadiendo…"
        ) : (
          <>
            Añadir paquete
            {bundleName ? <span className="sr-only">: {bundleName}</span> : null}
          </>
        )}
      </Button>
      <CartFeedback state={state} />
    </form>
  );
}
