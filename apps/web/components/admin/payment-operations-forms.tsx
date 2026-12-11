"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui/admin-confirm-dialog";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, FieldHelpHint, ValidatedEmailInput } from "@/components/forms";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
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
  reviewCodRiskAction,
  unblockIdentityAction,
  voidPaymentAction,
} from "@/lib/actions/admin-payments";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

const REASON_MAX_LENGTH = 500;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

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

function sanitizeBlockedPhoneValue(value: string): string {
  return value.replace(/[^0-9+\s()-]/g, "").slice(0, 20);
}

function rejectInvalidBlockedIdentityBeforeInput(
  event: FormEvent<HTMLInputElement>,
  kind: string,
): void {
  const { nativeEvent } = event;
  const data =
    "data" in nativeEvent && typeof nativeEvent.data === "string" ? nativeEvent.data : null;
  if (!data) return;
  const allowed = kind === "PHONE" ? /^[0-9+\s()-]+$/ : /^[A-Za-z0-9.-]+$/;
  if (!allowed.test(data)) event.preventDefault();
}

function trimmedTextError(
  value: string,
  min: number,
  max: number,
  requiredMessage: string,
  rangeMessage: string,
): string | undefined {
  if (CONTROL_CHARACTERS.test(value)) {
    return "Usa texto en una sola línea, sin caracteres de control.";
  }
  const trimmed = value.trim();
  if (!trimmed) return requiredMessage;
  if (trimmed.length < min || trimmed.length > max) return rangeMessage;
  return undefined;
}

function codReferenceError(value: string): string | undefined {
  if (!value) return "Ingresa la referencia de la remesa.";
  if (!/^[A-Za-z0-9._:-]{3,128}$/.test(value)) {
    return "Usa de 3 a 128 letras, números, puntos, guiones, dos puntos o guiones bajos, sin espacios.";
  }
  return undefined;
}

function blockedIdentityError(kind: string, value: string): string | undefined {
  const trimmed = value.trim();
  if (kind === "PHONE") {
    if (!trimmed) return "Ingresa el teléfono a bloquear.";
    const compact = trimmed.replace(/[\s()-]/g, "");
    const colombian = /^(?:\+57)?([36][0-9]{9})$/.exec(compact);
    const normalized = colombian?.[1] ? `+57${colombian[1]}` : compact;
    if (!/^\+[1-9][0-9]{7,14}$/.test(normalized)) {
      return "Ingresa un teléfono colombiano de 10 dígitos (ej. 3001234567) o internacional con +.";
    }
    return undefined;
  }
  if (kind === "DOCUMENT") {
    if (!trimmed) return "Ingresa el número de documento a bloquear.";
    if (!/^[A-Za-z0-9.-]{3,30}$/.test(trimmed)) {
      return "Usa entre 3 y 30 caracteres con letras, números, puntos o guiones, sin espacios.";
    }
    return undefined;
  }
  return undefined;
}

function expiresAtError(value: string): string | undefined {
  if (!value) return undefined;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) {
    return "Selecciona una fecha válida en formato AAAA-MM-DD.";
  }
  return undefined;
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
  const hydrated = useHydrated();
  const [externalReference, setExternalReference] = useState("");
  const [touched, setTouched] = useState(false);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await confirmBankTransferAction(previous, formData);
      if (result.status === "success") {
        setExternalReference("");
        setTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  const refError = trimmedTextError(
    externalReference,
    6,
    120,
    "Ingresa la referencia bancaria verificada.",
    "La referencia bancaria debe tener entre 6 y 120 caracteres.",
  );
  const visibleError = externalReference || touched ? refError : undefined;
  const inputId = `bank-reference-${paymentAttemptId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setTouched(true);
        if (refError) {
          window.requestAnimationFrame(() => document.getElementById(inputId)?.focus());
          return;
        }
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-4 space-y-3"
    >
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <div className="min-w-0 space-y-2">
        <Label htmlFor={inputId}>Referencia bancaria verificada</Label>
        <Input
          id={inputId}
          name="externalReference"
          value={externalReference}
          onChange={(event) => setExternalReference(event.target.value)}
          onBlur={() => {
            setExternalReference((current) => current.trim());
            setTouched(true);
          }}
          onInvalid={() => setTouched(true)}
          minLength={6}
          maxLength={120}
          required
          disabled={pending}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={visibleError ? `${hintId} ${errorId}` : hintId}
        />
        <FieldHelpHint
          id={hintId}
          description="Copia el número de comprobante verificado en el extracto bancario (6 a 120 caracteres)."
        />
        {visibleError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
            {visibleError}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Confirmando…" : "Confirmar transferencia"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CodRiskReviewForm({
  orderId,
  operationId,
  decision,
}: {
  readonly orderId: string;
  readonly operationId: string;
  readonly decision: "APPROVED" | "REJECTED";
}) {
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [state, action, pending] = useActionState(reviewCodRiskAction, initialActionState);
  const rejected = decision === "REJECTED";
  function review() {
    const form = formRef.current;
    if (!form || pending) return;
    startTransition(() => action(new FormData(form)));
  }
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        setConfirmOpen(true);
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="operationId" value={operationId} />
      <input type="hidden" name="decision" value={decision} />
      <Button
        type="submit"
        variant={rejected ? "destructive" : "default"}
        disabled={!hydrated || pending}
      >
        {pending ? "Registrando…" : rejected ? "Rechazar COD" : "Aprobar COD"}
      </Button>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={rejected ? "¿Rechazar el pago contraentrega?" : "¿Aprobar el riesgo de este COD?"}
        description={
          rejected
            ? "El intento contraentrega y su conciliación pendiente quedarán cancelados. Esta decisión queda auditada."
            : "La aprobación permite extender la reserva vigente y continuar la validación logística. Verifica el riesgo antes de confirmar."
        }
        confirmLabel={rejected ? "Sí, rechazar COD" : "Sí, aprobar COD"}
        tone={rejected ? "destructive" : "primary"}
        busy={pending}
        onConfirm={review}
      />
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
  const hydrated = useHydrated();
  const [carrier, setCarrier] = useState("");
  const [reference, setReference] = useState("");
  const [collectedCents, setCollectedCents] = useState(expectedCents);
  const [remittedCents, setRemittedCents] = useState(expectedCents);
  const [carrierReference, setCarrierReference] = useState("");
  const [touched, setTouched] = useState({
    carrier: false,
    reference: false,
    carrierReference: false,
  });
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
        setTouched({ carrier: false, reference: false, carrierReference: false });
        setCurrencyResetKey((current) => current + 1);
      }
      return result;
    },
    initialActionState,
  );

  const preview = calculateCodRemittancePreview(collectedCents, remittedCents, expectedCents);
  const expectedAmount = parseSerializedPaymentCents(expectedCents);
  const carrierError = trimmedTextError(
    carrier,
    1,
    120,
    "Ingresa el nombre de la transportadora.",
    "La transportadora debe tener entre 1 y 120 caracteres.",
  );
  const referenceError = codReferenceError(reference);
  const carrierReferenceError = trimmedTextError(
    carrierReference,
    3,
    120,
    "Ingresa la referencia del transportador.",
    "La referencia del transportador debe tener entre 3 y 120 caracteres.",
  );

  const visibleCarrierError = carrier || touched.carrier ? carrierError : undefined;
  const visibleReferenceError = reference || touched.reference ? referenceError : undefined;
  const visibleCarrierRefError =
    carrierReference || touched.carrierReference ? carrierReferenceError : undefined;

  const carrierId = `carrier-${paymentAttemptId}`;
  const referenceId = `batch-${paymentAttemptId}`;
  const carrierRefId = `carrier-ref-${paymentAttemptId}`;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = event.currentTarget;
        setTouched({ carrier: true, reference: true, carrierReference: true });
        const nativeValid = form.checkValidity();
        if (
          carrierError ||
          referenceError ||
          carrierReferenceError ||
          preview.status === "incomplete" ||
          !nativeValid
        ) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-4 space-y-4"
    >
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={carrierId}>Transportadora</Label>
          <Input
            id={carrierId}
            name="carrier"
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
            onBlur={() => {
              setCarrier((current) => current.trim());
              setTouched((current) => ({ ...current, carrier: true }));
            }}
            onInvalid={() => setTouched((current) => ({ ...current, carrier: true }))}
            maxLength={120}
            required
            disabled={pending}
            aria-invalid={visibleCarrierError ? true : undefined}
            aria-describedby={visibleCarrierError ? `${carrierId}-error` : undefined}
          />
          {visibleCarrierError ? (
            <p
              id={`${carrierId}-error`}
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {visibleCarrierError}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor={referenceId}>Referencia de remesa</Label>
          <Input
            id={referenceId}
            name="reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            onBlur={() => {
              setReference((current) => current.trim());
              setTouched((current) => ({ ...current, reference: true }));
            }}
            onInvalid={() => setTouched((current) => ({ ...current, reference: true }))}
            minLength={3}
            maxLength={128}
            pattern="[A-Za-z0-9._:\-]{3,128}"
            required
            disabled={pending}
            aria-invalid={visibleReferenceError ? true : undefined}
            aria-describedby={
              visibleReferenceError
                ? `${referenceId}-hint ${referenceId}-error`
                : `${referenceId}-hint`
            }
          />
          <FieldHelpHint
            id={`${referenceId}-hint`}
            description="Usa de 3 a 128 letras, números, puntos, guiones, dos puntos o guiones bajos, sin espacios."
          />
          {visibleReferenceError ? (
            <p
              id={`${referenceId}-error`}
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {visibleReferenceError}
            </p>
          ) : null}
        </div>
        <CopCurrencyInput
          key={`collected-${paymentAttemptId}-${currencyResetKey}`}
          id={`collected-${paymentAttemptId}`}
          name="collectedCents"
          label="Recaudado (COP)"
          defaultValue={collectedCents}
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
          defaultValue={remittedCents}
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
          <p className="text-lg font-semibold break-words tabular-nums">
            {preview.formattedDifference ?? "Pendiente de calcular"}
          </p>
        </div>
        {expectedAmount !== null ? (
          <p className="text-xs text-muted-foreground">
            Importe esperado del pedido:{" "}
            <strong className="whitespace-nowrap text-foreground tabular-nums">
              {formatCopCurrency(expectedAmount)}
            </strong>
          </p>
        ) : null}
        <p className="text-xs leading-relaxed">{preview.guidance}</p>
      </section>
      <div className="min-w-0 space-y-2">
        <Label htmlFor={carrierRefId}>Referencia del transportador</Label>
        <Input
          id={carrierRefId}
          name="carrierReference"
          value={carrierReference}
          onChange={(event) => setCarrierReference(event.target.value)}
          onBlur={() => {
            setCarrierReference((current) => current.trim());
            setTouched((current) => ({ ...current, carrierReference: true }));
          }}
          onInvalid={() => setTouched((current) => ({ ...current, carrierReference: true }))}
          minLength={3}
          maxLength={120}
          required
          disabled={pending}
          aria-invalid={visibleCarrierRefError ? true : undefined}
          aria-describedby={visibleCarrierRefError ? `${carrierRefId}-error` : undefined}
        />
        {visibleCarrierRefError ? (
          <p
            id={`${carrierRefId}-error`}
            role="alert"
            className="text-xs font-medium text-destructive"
          >
            {visibleCarrierRefError}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={!hydrated || pending || preview.status === "incomplete"}>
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);

  function executeRefund() {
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
      className="mt-4 space-y-3"
    >
      <input type="hidden" name="refundId" value={refundId} />
      <Button type="submit" disabled={!hydrated || pending}>
        {pending
          ? "Ejecutando…"
          : requiresApproval
            ? "Aprobar y ejecutar reembolso"
            : "Ejecutar o reanudar reembolso"}
      </Button>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={
          requiresApproval ? "¿Aprobar y ejecutar este reembolso?" : "¿Ejecutar este reembolso?"
        }
        description="Esta operación registra movimientos financieros reales contra el saldo capturado del pedido y queda auditada con tu sesión MFA."
        confirmLabel={requiresApproval ? "Sí, aprobar y ejecutar" : "Sí, ejecutar reembolso"}
        tone="destructive"
        busy={pending}
        onConfirm={executeRefund}
      />
      <FormMessage state={state} />
    </form>
  );
}

export function CompensationForm({ transactionId }: { transactionId: string }) {
  const hydrated = useHydrated();
  const [externalId, setExternalId] = useState("");
  const [touched, setTouched] = useState(false);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await completeCompensationAction(previous, formData);
      if (result.status === "success") {
        setExternalId("");
        setTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  const idError = trimmedTextError(
    externalId,
    3,
    128,
    "Ingresa el ID externo verificado.",
    "El ID externo debe tener entre 3 y 128 caracteres.",
  );
  const visibleError = externalId || touched ? idError : undefined;
  const inputId = `external-${transactionId}`;
  const errorId = `${inputId}-error`;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setTouched(true);
        if (idError) {
          window.requestAnimationFrame(() => document.getElementById(inputId)?.focus());
          return;
        }
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-3 flex flex-wrap items-end gap-3"
    >
      <input type="hidden" name="transactionId" value={transactionId} />
      <div className="w-full min-w-0 space-y-2 sm:w-auto sm:min-w-56 sm:flex-1">
        <Label htmlFor={inputId}>ID externo verificado</Label>
        <Input
          id={inputId}
          name="externalId"
          value={externalId}
          onChange={(event) => setExternalId(event.target.value)}
          onBlur={() => {
            setExternalId((current) => current.trim());
            setTouched(true);
          }}
          onInvalid={() => setTouched(true)}
          minLength={3}
          maxLength={128}
          required
          disabled={pending}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={visibleError ? errorId : undefined}
        />
        {visibleError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
            {visibleError}
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);

  function executeVoid() {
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
      className="mt-3 space-y-2"
    >
      <input type="hidden" name="paymentAttemptId" value={paymentAttemptId} />
      <Button type="submit" variant="destructive" size="sm" disabled={!hydrated || pending}>
        {pending ? "Solicitando…" : "Solicitar anulación"}
      </Button>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="¿Solicitar la anulación de este pago?"
        description="La anulación revierte la captura asociada si el proveedor lo permite y no puede deshacerse automáticamente."
        confirmLabel="Sí, solicitar anulación"
        tone="destructive"
        busy={pending}
        onConfirm={executeVoid}
      />
      <FormMessage state={state} />
    </form>
  );
}

export function StoreCreditAdjustmentForm({ operationKey }: { operationKey: string }) {
  const hydrated = useHydrated();
  const [currentKey, setCurrentKey] = useState(operationKey);
  const [customerEmail, setCustomerEmail] = useState("");
  const [type, setType] = useState("GRANT");
  const [amountCents, setAmountCents] = useState("");
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await adjustStoreCreditAction(previous, formData);
      if (result.status === "success") {
        setCurrentKey(`admin-credit:${crypto.randomUUID()}`);
        setCustomerEmail("");
        setType("GRANT");
        setAmountCents("");
        setReason("");
        setReasonTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  const reasonError = trimmedTextError(
    reason,
    1,
    REASON_MAX_LENGTH,
    "Ingresa un motivo auditable para el ajuste.",
    `El motivo debe tener entre 1 y ${REASON_MAX_LENGTH} caracteres.`,
  );
  const visibleReasonError = reason || reasonTouched ? reasonError : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = event.currentTarget;
        setReasonTouched(true);
        const nativeValid = form.checkValidity();
        if (reasonError || !isPositiveSerializedPaymentAmount(amountCents) || !nativeValid) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4"
    >
      <input type="hidden" name="operationKey" value={currentKey} />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <ValidatedEmailInput
          key={`email-${currentKey}`}
          id="credit-customer"
          name="customerEmail"
          label="Correo exacto del cliente"
          defaultValue={customerEmail}
          description="Debe coincidir con una cuenta activa registrada."
          required
          disabled={pending}
          onValueChange={setCustomerEmail}
        />
        <div className="min-w-0 space-y-2">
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
          defaultValue={amountCents}
          description="Ingresa pesos colombianos con máximo dos decimales."
          impact="Saldo disponible del cliente y libro auditable de crédito de tienda"
          minCents={1n}
          minCentsMessage="El monto del ajuste debe ser mayor que $ 0."
          required
          disabled={pending}
          onValueChange={setAmountCents}
        />
        <div className="min-w-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <Label htmlFor="credit-reason">Motivo auditable</Label>
            <span
              id="credit-reason-counter"
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {reason.length}/{REASON_MAX_LENGTH}
            </span>
          </div>
          <Input
            id="credit-reason"
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onBlur={() => {
              setReason((current) => current.trim());
              setReasonTouched(true);
            }}
            onInvalid={() => setReasonTouched(true)}
            maxLength={REASON_MAX_LENGTH}
            required
            disabled={pending}
            aria-invalid={visibleReasonError ? true : undefined}
            aria-describedby={
              visibleReasonError
                ? "credit-reason-counter credit-reason-error"
                : "credit-reason-counter"
            }
          />
          {visibleReasonError ? (
            <p
              id="credit-reason-error"
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {visibleReasonError}
            </p>
          ) : null}
        </div>
      </div>
      <p className="min-w-0 text-xs text-muted-foreground">
        Clave idempotente de esta operación:{" "}
        <span className="font-mono break-all">{currentKey}</span>
      </p>
      <Button
        type="submit"
        disabled={!hydrated || pending || !isPositiveSerializedPaymentAmount(amountCents)}
      >
        {pending ? "Aplicando…" : "Aplicar ajuste de saldo"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function BlockIdentityForm() {
  const hydrated = useHydrated();
  const [kind, setKind] = useState("EMAIL");
  const [identity, setIdentity] = useState("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [touched, setTouched] = useState({
    identity: false,
    reason: false,
    expiresAt: false,
  });
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await blockIdentityAction(previous, formData);
      if (result.status === "success") {
        setKind("EMAIL");
        setIdentity("");
        setReason("");
        setExpiresAt("");
        setTouched({ identity: false, reason: false, expiresAt: false });
        setResetKey((current) => current + 1);
      }
      return result;
    },
    initialActionState,
  );

  const identityError = blockedIdentityError(kind, identity);
  const reasonError = trimmedTextError(
    reason,
    1,
    REASON_MAX_LENGTH,
    "Ingresa el motivo del bloqueo.",
    `El motivo debe tener entre 1 y ${REASON_MAX_LENGTH} caracteres.`,
  );
  const expirationError = expiresAtError(expiresAt);

  const visibleIdentityError = identity || touched.identity ? identityError : undefined;
  const visibleReasonError = reason || touched.reason ? reasonError : undefined;
  const visibleExpirationError = expiresAt || touched.expiresAt ? expirationError : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = event.currentTarget;
        setTouched({ identity: true, reason: true, expiresAt: true });
        const nativeValid = form.checkValidity();
        if (identityError || reasonError || expirationError || !nativeValid) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4"
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="blocked-kind">Tipo de identidad</Label>
          <Select
            id="blocked-kind"
            name="kind"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setIdentity("");
              setTouched((current) => ({ ...current, identity: false }));
            }}
            disabled={pending}
          >
            <option value="EMAIL">Correo</option>
            <option value="PHONE">Teléfono</option>
            <option value="DOCUMENT">Documento</option>
          </Select>
        </div>
        {kind === "EMAIL" ? (
          <ValidatedEmailInput
            key={`blocked-email-${resetKey}`}
            id="blocked-identity"
            name="identity"
            label="Identidad a bloquear"
            defaultValue={identity}
            description="Correo electrónico a bloquear para pagos contraentrega."
            required
            disabled={pending}
            onValueChange={setIdentity}
          />
        ) : (
          <div className="min-w-0 space-y-2">
            <Label htmlFor="blocked-identity">Identidad a bloquear</Label>
            <Input
              id="blocked-identity"
              name="identity"
              type="text"
              value={identity}
              onChange={(event) =>
                setIdentity(
                  kind === "PHONE"
                    ? sanitizeBlockedPhoneValue(event.target.value)
                    : event.target.value.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 30),
                )
              }
              onKeyDown={(event) =>
                rejectInvalidKey(event, kind === "PHONE" ? /^[0-9+\s()-]$/ : /^[A-Za-z0-9.-]$/)
              }
              onBeforeInput={(event) => rejectInvalidBlockedIdentityBeforeInput(event, kind)}
              onPaste={(event) => {
                event.preventDefault();
                const raw = pastedText(event);
                const sanitized =
                  kind === "PHONE"
                    ? sanitizeBlockedPhoneValue(raw)
                    : raw.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 30);
                if (!sanitized) return;
                const next = valueWithInsertedText(event.currentTarget, sanitized);
                setIdentity(
                  kind === "PHONE"
                    ? sanitizeBlockedPhoneValue(next)
                    : next.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 30),
                );
              }}
              onDrop={(event) => {
                event.preventDefault();
                const raw = droppedText(event);
                const sanitized =
                  kind === "PHONE"
                    ? sanitizeBlockedPhoneValue(raw)
                    : raw.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 30);
                if (!sanitized) return;
                const next = valueWithInsertedText(event.currentTarget, sanitized);
                setIdentity(
                  kind === "PHONE"
                    ? sanitizeBlockedPhoneValue(next)
                    : next.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 30),
                );
              }}
              onBlur={() => {
                setIdentity((current) =>
                  kind === "DOCUMENT" ? current.trim().toUpperCase() : current.trim(),
                );
                setTouched((current) => ({ ...current, identity: true }));
              }}
              onInvalid={() => setTouched((current) => ({ ...current, identity: true }))}
              inputMode={kind === "PHONE" ? "tel" : "text"}
              className={kind === "PHONE" ? "tabular-nums" : undefined}
              placeholder={kind === "PHONE" ? "3001234567 o +573001234567" : "1020304050"}
              maxLength={kind === "PHONE" ? 20 : 30}
              required
              disabled={pending}
              aria-invalid={visibleIdentityError ? true : undefined}
              aria-describedby={
                visibleIdentityError
                  ? "blocked-identity-hint blocked-identity-error"
                  : "blocked-identity-hint"
              }
            />
            <FieldHelpHint
              id="blocked-identity-hint"
              description={
                kind === "PHONE"
                  ? "Teléfono colombiano de 10 dígitos o formato internacional con prefijo +."
                  : "Número de documento entre 3 y 30 caracteres (letras, números, puntos o guiones)."
              }
            />
            {visibleIdentityError ? (
              <p
                id="blocked-identity-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {visibleIdentityError}
              </p>
            ) : null}
          </div>
        )}
        <div className="min-w-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <Label htmlFor="blocked-reason">Motivo</Label>
            <span
              id="blocked-reason-counter"
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {reason.length}/{REASON_MAX_LENGTH}
            </span>
          </div>
          <Input
            id="blocked-reason"
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onBlur={() => {
              setReason((current) => current.trim());
              setTouched((current) => ({ ...current, reason: true }));
            }}
            onInvalid={() => setTouched((current) => ({ ...current, reason: true }))}
            maxLength={REASON_MAX_LENGTH}
            required
            disabled={pending}
            aria-invalid={visibleReasonError ? true : undefined}
            aria-describedby={
              visibleReasonError
                ? "blocked-reason-counter blocked-reason-error"
                : "blocked-reason-counter"
            }
          />
          {visibleReasonError ? (
            <p
              id="blocked-reason-error"
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {visibleReasonError}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="blocked-expiration">Expira al final del día (opcional)</Label>
          <Input
            id="blocked-expiration"
            name="expiresAt"
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            onBlur={() => setTouched((current) => ({ ...current, expiresAt: true }))}
            disabled={pending}
            aria-invalid={visibleExpirationError ? true : undefined}
            aria-describedby={visibleExpirationError ? "blocked-expiration-error" : undefined}
          />
          {visibleExpirationError ? (
            <p
              id="blocked-expiration-error"
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {visibleExpirationError}
            </p>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        El valor ingresado se normaliza y se reemplaza por HMAC-SHA256 antes de persistirse.
      </p>
      <Button type="submit" variant="destructive" disabled={!hydrated || pending}>
        {pending ? "Bloqueando…" : "Bloquear para COD"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function UnblockIdentityForm({ blockedIdentityId }: { blockedIdentityId: string }) {
  const [state, action, pending] = useActionState(unblockIdentityAction, initialActionState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-3 space-y-2"
    >
      <input type="hidden" name="blockedIdentityId" value={blockedIdentityId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Desactivando…" : "Desactivar bloqueo"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
