"use client";

import { useActionState, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput } from "@/components/forms";
import { formatCopCurrency, MAX_INT8 } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  adjustStoreCreditAction,
  blockIdentityAction,
  completeCompensationAction,
  confirmBankTransferAction,
  executeRefundAction,
  reconcileCodAction,
  unblockIdentityAction,
  voidPaymentAction,
} from "@/lib/actions/admin-payments";
import { initialActionState, type ActionState } from "@/lib/action-state";

function parseSerializedPaymentCents(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const cents = BigInt(trimmed);
  return cents <= MAX_INT8 ? cents : null;
}

export function isPositiveSerializedPaymentAmount(value: string): boolean {
  const cents = parseSerializedPaymentCents(value);
  return cents !== null && cents > 0n;
}

export interface CodRemittancePreview {
  readonly status: "incomplete" | "reconciled" | "balanced-discrepancy" | "positive" | "negative";
  readonly tone: "neutral" | "success" | "warning";
  readonly differenceCents: bigint | null;
  readonly formattedDifference: string | null;
  readonly matchesExpected: boolean | null;
  readonly guidance: string;
}

export function calculateCodRemittancePreview(
  collectedValue: string,
  remittedValue: string,
  expectedValue: string,
): CodRemittancePreview {
  const collectedCents = parseSerializedPaymentCents(collectedValue);
  const remittedCents = parseSerializedPaymentCents(remittedValue);
  const expectedCents = parseSerializedPaymentCents(expectedValue);
  if (collectedCents === null || remittedCents === null || expectedCents === null) {
    return {
      status: "incomplete",
      tone: "neutral",
      differenceCents: null,
      formattedDifference: null,
      matchesExpected: null,
      guidance: "Ingresa valores válidos en recaudado y remitido para calcular la diferencia.",
    };
  }

  const differenceCents = collectedCents - remittedCents;
  const matchesExpected = collectedCents === expectedCents && remittedCents === expectedCents;
  const formattedDifference = `${differenceCents < 0n ? "-" : ""}${formatCopCurrency(
    differenceCents < 0n ? -differenceCents : differenceCents,
  )}`;
  if (differenceCents === 0n && matchesExpected) {
    return {
      status: "reconciled",
      tone: "success",
      differenceCents,
      formattedDifference,
      matchesExpected,
      guidance:
        "Los valores coinciden con el importe esperado del pedido. La remesa quedará conciliada y el pago se acreditará.",
    };
  }
  if (differenceCents === 0n) {
    return {
      status: "balanced-discrepancy",
      tone: "warning",
      differenceCents,
      formattedDifference,
      matchesExpected,
      guidance:
        "Aunque no hay diferencia entre recaudado y remitido, al menos uno no coincide con el importe esperado del pedido. Se registrará una discrepancia y no se acreditará el pago.",
    };
  }
  return {
    status: differenceCents > 0n ? "positive" : "negative",
    tone: "warning",
    differenceCents,
    formattedDifference,
    matchesExpected,
    guidance:
      differenceCents > 0n
        ? "El recaudado supera lo remitido. Revisa los soportes: se registrará una discrepancia y no se acreditará el pago."
        : "Lo remitido supera el recaudado. Revisa los soportes: se registrará una discrepancia y no se acreditará el pago.",
  };
}

const codPreviewToneClasses = {
  neutral: "border-border bg-secondary/35 text-muted-foreground",
  success: "border-success/40 bg-card text-success",
  warning: "border-warning/40 bg-card text-warning",
} as const;

export function BankTransferConfirmationForm({ paymentAttemptId }: { paymentAttemptId: string }) {
  const [externalReference, setExternalReference] = useState("");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await confirmBankTransferAction(previous, formData);
      if (result.status === "success") setExternalReference("");
      return result;
    },
    initialActionState,
  );
  return (
    <form action={action} aria-busy={pending} className="mt-4 space-y-3">
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <div className="space-y-2">
        <Label htmlFor={`bank-reference-${paymentAttemptId}`}>Referencia bancaria verificada</Label>
        <Input
          id={`bank-reference-${paymentAttemptId}`}
          name="externalReference"
          value={externalReference}
          onChange={(event) => setExternalReference(event.target.value)}
          minLength={6}
          maxLength={120}
          required
          disabled={pending}
        />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Confirmando…" : "Confirmar transferencia"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CodRemittanceForm({
  paymentAttemptId,
  expectedCents,
}: {
  paymentAttemptId: string;
  expectedCents: string;
}) {
  const [carrier, setCarrier] = useState("");
  const [reference, setReference] = useState("");
  const [collectedCents, setCollectedCents] = useState(expectedCents);
  const [remittedCents, setRemittedCents] = useState(expectedCents);
  const [carrierReference, setCarrierReference] = useState("");
  const [currencyResetKey, setCurrencyResetKey] = useState(0);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await reconcileCodAction(previous, formData);
      if (result.status === "success") {
        setCarrier("");
        setReference("");
        setCollectedCents(expectedCents);
        setRemittedCents(expectedCents);
        setCarrierReference("");
        setCurrencyResetKey((current) => current + 1);
      }
      return result;
    },
    initialActionState,
  );
  const preview = calculateCodRemittancePreview(collectedCents, remittedCents, expectedCents);
  const expectedAmount = parseSerializedPaymentCents(expectedCents);
  return (
    <form action={action} aria-busy={pending} className="mt-4 space-y-4">
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`carrier-${paymentAttemptId}`}>Transportadora</Label>
          <Input
            id={`carrier-${paymentAttemptId}`}
            name="carrier"
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
            maxLength={120}
            required
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`batch-${paymentAttemptId}`}>Referencia de remesa</Label>
          <Input
            id={`batch-${paymentAttemptId}`}
            name="reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            minLength={3}
            maxLength={128}
            pattern="[A-Za-z0-9._:\-]{3,128}"
            title="Usa de 3 a 128 letras, números, puntos, guiones, dos puntos o guiones bajos."
            required
            disabled={pending}
          />
        </div>
        <CopCurrencyInput
          key={`collected-${paymentAttemptId}-${currencyResetKey}`}
          id={`collected-${paymentAttemptId}`}
          name="collectedCents"
          label="Recaudado (COP)"
          defaultValue={expectedCents}
          description="Valor que la transportadora recaudó del cliente."
          impact="Conciliación COD y acreditación del pago"
          required
          disabled={pending}
          onValueChange={setCollectedCents}
        />
        <CopCurrencyInput
          key={`remitted-${paymentAttemptId}-${currencyResetKey}`}
          id={`remitted-${paymentAttemptId}`}
          name="remittedCents"
          label="Remitido (COP)"
          defaultValue={expectedCents}
          description="Valor que la transportadora consignó en la remesa."
          impact="Diferencia de conciliación y trazabilidad de la remesa"
          required
          disabled={pending}
          onValueChange={setRemittedCents}
        />
      </div>
      <section
        aria-label="Diferencia de conciliación en vivo"
        aria-live="polite"
        aria-atomic="true"
        className={`space-y-2 rounded-xl border p-4 ${codPreviewToneClasses[preview.tone]}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold text-foreground">Recaudado − remitido</h4>
          <p className="text-lg font-semibold tabular-nums">
            {preview.formattedDifference ?? "Pendiente de calcular"}
          </p>
        </div>
        {expectedAmount !== null ? (
          <p className="text-xs text-muted-foreground">
            Importe esperado del pedido:{" "}
            <strong className="text-foreground">{formatCopCurrency(expectedAmount)}</strong>
          </p>
        ) : null}
        <p className="text-xs leading-relaxed">{preview.guidance}</p>
      </section>
      <div className="space-y-2">
        <Label htmlFor={`carrier-ref-${paymentAttemptId}`}>Referencia del transportador</Label>
        <Input
          id={`carrier-ref-${paymentAttemptId}`}
          name="carrierReference"
          value={carrierReference}
          onChange={(event) => setCarrierReference(event.target.value)}
          minLength={3}
          maxLength={120}
          required
          disabled={pending}
        />
      </div>
      <Button type="submit" disabled={pending || preview.status === "incomplete"}>
        {pending ? "Conciliando…" : "Registrar y conciliar remesa"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function RefundExecutionForm({
  refundId,
  requiresApproval,
}: {
  refundId: string;
  requiresApproval: boolean;
}) {
  const [state, action, pending] = useActionState(executeRefundAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="mt-4 space-y-3">
      <input type="hidden" name="refundId" value={refundId} />
      <Button type="submit" disabled={pending}>
        {pending
          ? "Ejecutando…"
          : requiresApproval
            ? "Aprobar y ejecutar reembolso"
            : "Ejecutar o reanudar reembolso"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CompensationForm({ transactionId }: { transactionId: string }) {
  const [externalId, setExternalId] = useState("");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await completeCompensationAction(previous, formData);
      if (result.status === "success") setExternalId("");
      return result;
    },
    initialActionState,
  );
  return (
    <form action={action} aria-busy={pending} className="mt-3 flex flex-wrap items-end gap-3">
      <input type="hidden" name="transactionId" value={transactionId} />
      <div className="min-w-56 flex-1 space-y-2">
        <Label htmlFor={`external-${transactionId}`}>ID externo verificado</Label>
        <Input
          id={`external-${transactionId}`}
          name="externalId"
          value={externalId}
          onChange={(event) => setExternalId(event.target.value)}
          minLength={3}
          maxLength={128}
          required
          disabled={pending}
        />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Conciliando…" : "Conciliar"}
      </Button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function VoidPaymentForm({ paymentAttemptId }: { paymentAttemptId: string }) {
  const [state, action, pending] = useActionState(voidPaymentAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="mt-3 space-y-2">
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <Button type="submit" variant="destructive" size="sm" disabled={pending}>
        {pending ? "Solicitando…" : "Solicitar anulación"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function StoreCreditAdjustmentForm({ operationKey }: { operationKey: string }) {
  const [currentKey, setCurrentKey] = useState(operationKey);
  const [customerEmail, setCustomerEmail] = useState("");
  const [type, setType] = useState("GRANT");
  const [amountCents, setAmountCents] = useState("");
  const [reason, setReason] = useState("");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await adjustStoreCreditAction(previous, formData);
      if (result.status === "success") {
        setCurrentKey(`admin-credit:${crypto.randomUUID()}`);
        setCustomerEmail("");
        setType("GRANT");
        setAmountCents("");
        setReason("");
      }
      return result;
    },
    initialActionState,
  );
  return (
    <form action={action} aria-busy={pending} className="space-y-4">
      <input type="hidden" name="operationKey" value={currentKey} />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="credit-customer">Correo exacto del cliente</Label>
          <Input
            id="credit-customer"
            name="customerEmail"
            type="email"
            autoComplete="email"
            value={customerEmail}
            onChange={(event) => setCustomerEmail(event.target.value)}
            maxLength={320}
            required
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="credit-type">Movimiento</Label>
          <Select
            id="credit-type"
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value)}
            disabled={pending}
          >
            <option value="GRANT">Abonar saldo</option>
            <option value="WITHDRAWAL">Retirar saldo disponible</option>
          </Select>
        </div>
        <CopCurrencyInput
          key={currentKey}
          id="credit-amount"
          name="amountCents"
          label="Monto del ajuste (COP)"
          description="Ingresa pesos colombianos con máximo dos decimales."
          impact="Saldo disponible del cliente y libro auditable de crédito de tienda"
          minCents={1n}
          minCentsMessage="El monto del ajuste debe ser mayor que $ 0."
          required
          disabled={pending}
          onValueChange={setAmountCents}
        />
        <div className="space-y-2">
          <Label htmlFor="credit-reason">Motivo auditable</Label>
          <Input
            id="credit-reason"
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            required
            disabled={pending}
          />
        </div>
      </div>
      <p className="min-w-0 text-xs break-all text-muted-foreground">
        Clave idempotente de esta operación: <span className="font-mono">{currentKey}</span>
      </p>
      <Button type="submit" disabled={pending || !isPositiveSerializedPaymentAmount(amountCents)}>
        {pending ? "Aplicando…" : "Aplicar ajuste de saldo"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function BlockIdentityForm() {
  const [kind, setKind] = useState("EMAIL");
  const [identity, setIdentity] = useState("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await blockIdentityAction(previous, formData);
      if (result.status === "success") {
        setKind("EMAIL");
        setIdentity("");
        setReason("");
        setExpiresAt("");
      }
      return result;
    },
    initialActionState,
  );
  return (
    <form action={action} aria-busy={pending} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="blocked-kind">Tipo de identidad</Label>
          <Select
            id="blocked-kind"
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            disabled={pending}
          >
            <option value="EMAIL">Correo</option>
            <option value="PHONE">Teléfono</option>
            <option value="DOCUMENT">Documento</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="blocked-identity">Identidad a bloquear</Label>
          <Input
            id="blocked-identity"
            name="identity"
            value={identity}
            onChange={(event) => setIdentity(event.target.value)}
            maxLength={320}
            required
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="blocked-reason">Motivo</Label>
          <Input
            id="blocked-reason"
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            required
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="blocked-expiration">Expira al final del día (opcional)</Label>
          <Input
            id="blocked-expiration"
            name="expiresAt"
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            disabled={pending}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        El valor ingresado se normaliza y se reemplaza por HMAC-SHA256 antes de persistirse.
      </p>
      <Button type="submit" variant="destructive" disabled={pending}>
        {pending ? "Bloqueando…" : "Bloquear para COD"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function UnblockIdentityForm({ blockedIdentityId }: { blockedIdentityId: string }) {
  const [state, action, pending] = useActionState(unblockIdentityAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="mt-3 space-y-2">
      <input type="hidden" name="blockedIdentityId" value={blockedIdentityId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Desactivando…" : "Desactivar bloqueo"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
