"use client";

import { ArrowRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { dispatchCartUpdated } from "@/components/layout/header-cart-badge";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { reorderOrderAction } from "@/lib/actions/account";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

export function ReorderOrderForm({
  orderId,
  variant = "outline",
  size = "sm",
  className,
}: {
  readonly orderId: string;
  readonly variant?: "default" | "outline" | "secondary";
  readonly size?: "default" | "sm" | "lg";
  readonly className?: string;
}) {
  const [state, action, pending] = useActionState(reorderOrderAction, initialActionState);
  const hydrated = useHydrated();

  useEffect(() => {
    if (state.status === "success") {
      const rawCount = state.values?.cartItemCount;
      const parsedCount = rawCount ? Number(rawCount) : NaN;
      dispatchCartUpdated(
        Number.isSafeInteger(parsedCount) && parsedCount >= 0 ? parsedCount : undefined,
      );
    }
  }, [state]);

  return (
    <form
      action={action}
      aria-busy={pending}
      className={cn("flex flex-col items-start gap-2", className)}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="submit"
          variant={variant}
          size={size}
          disabled={!hydrated || pending}
          aria-busy={pending}
          data-testid={`reorder-order-${orderId}`}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          <span>{pending ? "Agregando…" : "Volver a pedir"}</span>
        </Button>
        {state.status === "success" ? (
          <Link
            href="/carrito"
            prefetch={false}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground outline-hidden transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span>Ir al carrito</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
