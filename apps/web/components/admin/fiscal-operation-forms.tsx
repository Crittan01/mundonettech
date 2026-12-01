"use client";

import { startTransition, useActionState, useId } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import {
  prepareCreditNoteAction,
  prepareInvoiceAction,
  transmitCreditNoteAction,
  transmitInvoiceAction,
} from "@/lib/actions/admin-invoices";
import { initialActionState } from "@/lib/action-state";

type Kind = "prepare-invoice" | "transmit-invoice" | "prepare-credit-note" | "transmit-credit-note";
const actions = {
  "prepare-invoice": prepareInvoiceAction,
  "transmit-invoice": transmitInvoiceAction,
  "prepare-credit-note": prepareCreditNoteAction,
  "transmit-credit-note": transmitCreditNoteAction,
} as const;
const fields = {
  "prepare-invoice": "orderId",
  "transmit-invoice": "invoiceId",
  "prepare-credit-note": "refundId",
  "transmit-credit-note": "creditNoteId",
} as const;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fiscalOperationIdError(id: string): string | undefined {
  return uuidPattern.test(id)
    ? undefined
    : "El identificador fiscal no es válido. Recarga la página antes de operar el documento.";
}

export function FiscalOperationForm({
  kind,
  id,
  label,
}: {
  readonly kind: Kind;
  readonly id: string;
  readonly label: string;
}) {
  const [state, action, pending] = useActionState(actions[kind], initialActionState);
  const error = fiscalOperationIdError(id);
  const errorId = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || error) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="max-w-full space-y-2"
      data-fiscal-operation={kind}
    >
      <input type="hidden" name={fields[kind]} value={id} readOnly />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending || Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      >
        {pending ? "Procesando…" : label}
      </Button>
      {error ? (
        <p id={errorId} role="alert" className="max-w-64 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <FormMessage state={state} />
    </form>
  );
}
