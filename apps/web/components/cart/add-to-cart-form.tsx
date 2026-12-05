"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { FormMessage } from "@/components/auth/form-message";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import {
  isStrictIntegerPasteValid,
  parseStrictInteger,
  sanitizeStrictIntegerInput,
} from "@/components/forms/numeric-utils";
import { useNativeValidity } from "@/components/forms/use-native-validity";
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
  showTopBorder = false,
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
  const resetToken = `${variantId}:${quantityResetKey}:${clampedDefaultQuantity}`;

  const [syncedResetToken, setSyncedResetToken] = useState(resetToken);
  const [quantityValue, setQuantityValue] = useState(String(clampedDefaultQuantity));
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  if (syncedResetToken !== resetToken) {
    setSyncedResetToken(resetToken);
    setQuantityValue(String(clampedDefaultQuantity));
    setQuantityError(null);
  }

  const parsedQuantity = parseStrictInteger(quantityValue, {
    min: 1,
    max: maxQuantity,
  });
  const numericQuantity =
    parsedQuantity.ok && parsedQuantity.integer !== null
      ? parsedQuantity.integer
      : clampedDefaultQuantity;
  const nativeError = parsedQuantity.ok ? undefined : parsedQuantity.error;
  useNativeValidity(inputRef, nativeError);

  const inputId = `quantity-${variantId}`;
  const isDisabled = available < 1 || pending;

  function stepBy(delta: number) {
    const next = Math.max(1, Math.min(maxQuantity, numericQuantity + delta));
    setQuantityValue(String(next));
    setQuantityError(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    rejectInvalidKey(event, /^[0-9]$/);
  }

  function handleBeforeInput(event: FormEvent<HTMLInputElement>) {
    const nativeEvent = event.nativeEvent as InputEvent;
    const data = nativeEvent.data;
    if (!data) return;
    const nextCandidate = valueWithInsertedText(event.currentTarget, data);
    if (!isStrictIntegerPasteValid(nextCandidate, { allowNegative: false })) {
      event.preventDefault();
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = pastedText(event);
    const nextCandidate = valueWithInsertedText(event.currentTarget, text);
    if (!isStrictIntegerPasteValid(nextCandidate, { allowNegative: false })) {
      event.preventDefault();
    }
  }

  function handleDrop(event: DragEvent<HTMLInputElement>) {
    const text = droppedText(event);
    const nextCandidate = valueWithInsertedText(event.currentTarget, text);
    if (!isStrictIntegerPasteValid(nextCandidate, { allowNegative: false })) {
      event.preventDefault();
    }
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => {
        const form = event.currentTarget;
        if (form.checkValidity()) {
          setQuantityError(null);
          return;
        }
        event.preventDefault();
        setQuantityError(nativeError ?? "Ingresa una cantidad válida.");
        form.querySelector<HTMLElement>(":invalid")?.focus();
      }}
      aria-busy={pending}
      className={showTopBorder ? "space-y-2.5 border-t border-border pt-4" : "space-y-2.5"}
    >
      <input type="hidden" name="variantId" value={variantId} />
      <div className="flex items-center gap-2.5">
        <div
          data-testid="pdp-quantity-stepper"
          className="inline-flex h-12 shrink-0 items-center rounded-full border border-input bg-background"
        >
          <button
            type="button"
            onClick={() => stepBy(-1)}
            disabled={!hydrated || isDisabled || numericQuantity <= 1}
            aria-label="Disminuir cantidad"
            className="inline-flex size-11 items-center justify-center rounded-l-full text-foreground outline-hidden transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <label htmlFor={inputId} className="sr-only">
            Cantidad
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            inputMode="numeric"
            name="quantity"
            value={quantityValue}
            autoComplete="off"
            required
            disabled={isDisabled}
            aria-invalid={quantityError ? true : undefined}
            aria-describedby={quantityError ? `${inputId}-error` : undefined}
            onKeyDown={handleKeyDown}
            onBeforeInput={handleBeforeInput}
            onPaste={handlePaste}
            onDrop={handleDrop}
            onChange={(event) => {
              const sanitized = sanitizeStrictIntegerInput(event.target.value, false);
              setQuantityValue(sanitized);
              setQuantityError(null);
            }}
            onBlur={() => {
              if (!quantityValue.trim()) {
                setQuantityValue("1");
                setQuantityError(null);
                return;
              }
              const parsed = parseStrictInteger(quantityValue, {
                min: 1,
                max: maxQuantity,
              });
              if (parsed.ok && parsed.integer !== null) {
                setQuantityValue(String(parsed.integer));
                setQuantityError(null);
              } else if (!parsed.ok) {
                setQuantityError(parsed.error);
              }
            }}
            className="h-full w-9 bg-transparent text-center text-sm font-semibold text-foreground tabular-nums outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => stepBy(1)}
            disabled={!hydrated || isDisabled || numericQuantity >= maxQuantity}
            aria-label="Aumentar cantidad"
            className="inline-flex size-11 items-center justify-center rounded-r-full text-foreground outline-hidden transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>
        <Button
          type="submit"
          size="lg"
          disabled={!hydrated || pending || available < 1}
          className="min-h-12 flex-1 rounded-full px-5"
        >
          {pending ? "Añadiendo…" : "Añadir al carrito"}
        </Button>
      </div>
      {quantityError ? (
        <p id={`${inputId}-error`} role="alert" className="text-xs font-medium text-destructive">
          {quantityError}
        </p>
      ) : null}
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
