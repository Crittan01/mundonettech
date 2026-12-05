"use client";

import { Check, Plus } from "lucide-react";
import { useActionState, useEffect } from "react";

import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { addCartVariantAction } from "@/lib/actions/cart";
import { useHydrated } from "@/lib/use-hydrated";

export function QuickAddToCartButton({
  variantId,
  productName,
  available,
}: {
  readonly variantId: string;
  readonly productName: string;
  readonly available: number;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(addCartVariantAction, initialActionState);

  useEffect(() => {
    if (state.status === "success") {
      window.dispatchEvent(new Event("store:cart-add"));
    }
  }, [state]);

  if (available <= 0) {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled
        className="min-h-11 w-full rounded-full px-3 text-xs font-semibold lg:min-h-9"
      >
        Agotado
      </Button>
    );
  }

  return (
    <form action={action} aria-busy={pending} className="space-y-1">
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="quantity" value="1" />
      <Button
        type="submit"
        variant={state.status === "success" ? "default" : "secondary"}
        size="sm"
        disabled={!hydrated || pending}
        data-testid="pdp-compact-quick-add"
        className="min-h-11 w-full gap-1 rounded-full px-3 text-xs font-semibold lg:min-h-9"
      >
        {pending ? (
          "Agregando…"
        ) : state.status === "success" ? (
          <>
            <Check className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Agregado</span>
            <span className="sr-only">: {productName}</span>
          </>
        ) : (
          <>
            <Plus className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Agregar</span>
            <span className="sr-only"> {productName} al carrito</span>
          </>
        )}
      </Button>
      {state.status === "error" && state.message ? (
        <p role="alert" className="line-clamp-1 text-[11px] font-medium text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
