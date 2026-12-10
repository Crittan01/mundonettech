"use client";

import { formatCopCents } from "@mundonettech/core";
import type { PaymentAttemptSnapshot, WompiWidgetPayload } from "@mundonettech/integrations";
import { useActionState, useState } from "react";

import { FieldErrors, FormMessage } from "@/components/auth/form-message";
import { WompiWidgetLauncher } from "./wompi-widget-launcher";
import { rejectInvalidKey } from "../forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  resumeWompiPaymentAction,
  startReceiptPaymentAction,
  syncWompiReferenceAction,
  verifyWompiPaymentAction,
} from "@/lib/actions/payments";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

const providerLabels = {
  WOMPI: "Wompi",
  COD: "Pago contraentrega",
  BANK_TRANSFER: "Transferencia bancaria",
  STORE_CREDIT: "Crédito de tienda",
} as const;

const statusLabels = {
  REQUIRES_ACTION: "Requiere completar el pago",
  PENDING: "Pendiente",
  PROCESSING: "En proceso o conciliación",
  AUTHORIZED: "Autorizado",
  SUCCEEDED: "Exitoso",
  FAILED: "Fallido",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
} as const;

const transactionIdError =
  "Ingresa un ID de Wompi de 3 a 128 caracteres, usando solo letras, números, guion o guion bajo.";

export function normalizeWompiTransactionId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128);
}

export function validateWompiTransactionId(value: string): string | undefined {
  return /^[A-Za-z0-9_-]{3,128}$/.test(value) ? undefined : transactionIdError;
}

export function ReceiptPaymentPanel({
  token,
  operationId,
  orderNumber,
  attempts,
  wompiAccounts,
  codEnabled,
  bankTransferInstructions,
  storeCreditAvailableCents,
  allowNewPayment,
  uncommittedCents,
  resumableWompiAttemptId,
  wompiWidgetPayload = null,
  autoOpenWompi = false,
  externalId,
  paymentStatus,
}: {
  token: string;
  operationId: string;
  orderNumber: string;
  attempts: readonly PaymentAttemptSnapshot[];
  wompiAccounts: readonly { id: string; accountName: string }[];
  codEnabled: boolean;
  bankTransferInstructions: string | null;
  storeCreditAvailableCents: string | null;
  allowNewPayment: boolean;
  uncommittedCents: string;
  resumableWompiAttemptId: string | null;
  wompiWidgetPayload?: WompiWidgetPayload | null;
  autoOpenWompi?: boolean;
  externalId: string;
  paymentStatus: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(startReceiptPaymentAction, initialActionState);
  const [resumeState, resumeAction, resuming] = useActionState(
    resumeWompiPaymentAction,
    initialActionState,
  );
  const [verificationState, verificationAction, verifying] = useActionState(
    verifyWompiPaymentAction,
    initialActionState,
  );
  const [syncState, syncAction, syncing] = useActionState(
    syncWompiReferenceAction,
    initialActionState,
  );
  const defaultPaymentMethod: "WOMPI" | "COD" | "BANK_TRANSFER" | "STORE_CREDIT" =
    wompiAccounts.length > 0
      ? "WOMPI"
      : codEnabled
        ? "COD"
        : bankTransferInstructions
          ? "BANK_TRANSFER"
          : storeCreditAvailableCents
            ? "STORE_CREDIT"
            : "WOMPI";
  const hasAnyPaymentMethod =
    wompiAccounts.length > 0 ||
    codEnabled ||
    Boolean(bankTransferInstructions) ||
    Boolean(storeCreditAvailableCents);
  const [paymentMethod, setPaymentMethod] = useState<
    "WOMPI" | "COD" | "BANK_TRANSFER" | "STORE_CREDIT"
  >(defaultPaymentMethod);
  const [credentialId, setCredentialId] = useState(wompiAccounts[0]?.id ?? "");
  const availableMethods = [
    ...(wompiAccounts.length > 0 ? (["WOMPI"] as const) : []),
    ...(codEnabled ? (["COD"] as const) : []),
    ...(bankTransferInstructions ? (["BANK_TRANSFER"] as const) : []),
    ...(storeCreditAvailableCents ? (["STORE_CREDIT"] as const) : []),
  ];
  const effectivePaymentMethod = availableMethods.includes(paymentMethod)
    ? paymentMethod
    : (availableMethods[0] ?? defaultPaymentMethod);
  const effectiveCredentialId = wompiAccounts.some((account) => account.id === credentialId)
    ? credentialId
    : (wompiAccounts[0]?.id ?? "");
  const [transactionId, setTransactionId] = useState(() => normalizeWompiTransactionId(externalId));
  const [transactionIdError, setTransactionIdError] = useState<string[]>();
  const hasWompi = attempts.some((attempt) => attempt.provider === "WOMPI");
  const activeBankTransfer = attempts.find(
    (attempt) =>
      attempt.provider === "BANK_TRANSFER" && ["PENDING", "PROCESSING"].includes(attempt.status),
  );
  return (
    <section
      aria-labelledby="payment-panel"
      className="mnt-store-surface min-w-0 space-y-5 rounded-[24px] border border-border/80 p-5 sm:p-6 print:hidden"
    >
      <div>
        <h2 id="payment-panel" className="text-xl font-semibold">
          Pagos del pedido
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Registro actualizado de pagos. Un intento pendiente o fallido nunca equivale a un cobro.
        </p>
      </div>
      {wompiWidgetPayload ? (
        <WompiWidgetLauncher
          receiptToken={token}
          payload={wompiWidgetPayload}
          autoOpen={autoOpenWompi}
        />
      ) : null}
      {attempts.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {attempts.map((attempt) => (
            <li
              key={attempt.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium">{providerLabels[attempt.provider]}</p>
                <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                  Ref. {attempt.reference}
                </p>
              </div>
              <div className="shrink-0 sm:text-right">
                <p className="font-semibold whitespace-nowrap tabular-nums">
                  {formatCopCents(attempt.amountCents)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {attempt.status === "SUCCEEDED" && paymentStatus === "REFUNDED"
                    ? "Reembolsado"
                    : attempt.status === "SUCCEEDED" && paymentStatus === "PARTIALLY_REFUNDED"
                      ? "Exitoso · reembolso parcial"
                      : statusLabels[attempt.status]}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg bg-secondary/40 p-4 text-sm text-muted-foreground">
          No hay intentos registrados. Elige un método para iniciar el pago de forma segura.
        </p>
      )}
      {activeBankTransfer && bankTransferInstructions ? (
        <div className="rounded-lg bg-secondary/40 p-4">
          <h3 className="text-sm font-semibold">Instrucciones para transferir</h3>
          <pre className="mt-2 font-sans text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            {bankTransferInstructions}
          </pre>
          <p className="mt-2 text-xs text-muted-foreground">
            Usa el pedido <span className="font-mono">{orderNumber}</span> como referencia. Finanzas
            verificará el movimiento antes de acreditarlo.
          </p>
        </div>
      ) : null}
      {resumableWompiAttemptId && !wompiWidgetPayload ? (
        <form
          action={resumeAction}
          aria-busy={resuming}
          className="space-y-3 border-t border-border pt-5"
        >
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="paymentAttemptId" value={resumableWompiAttemptId} />
          <p className="text-sm text-muted-foreground">
            Tienes un intento Wompi vigente pendiente de completar en el pago seguro.
          </p>
          <Button type="submit" disabled={!hydrated || resuming} aria-busy={resuming}>
            {resuming ? "Abriendo Wompi…" : "Continuar pago en Wompi"}
          </Button>
          <FormMessage state={resumeState} />
        </form>
      ) : null}
      {allowNewPayment ? (
        <form action={action} aria-busy={pending} className="space-y-4 border-t border-border pt-5">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="operationId" value={operationId} />
          <fieldset className="space-y-3" disabled={pending}>
            <legend className="font-medium">
              {paymentStatus === "PARTIALLY_PAID"
                ? `Completa el saldo pendiente (${formatCopCents(uncommittedCents)})`
                : `Inicia un intento de pago (${formatCopCents(uncommittedCents)})`}
            </legend>
            {wompiAccounts.length ? (
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border bg-studio-canvas px-4 py-3 text-sm font-medium transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/45 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-65">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="WOMPI"
                  checked={effectivePaymentMethod === "WOMPI"}
                  onChange={() => setPaymentMethod("WOMPI")}
                  className="size-4 shrink-0 accent-primary"
                  required
                />
                Wompi · Pago seguro en línea
              </label>
            ) : null}
            {codEnabled ? (
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border bg-studio-canvas px-4 py-3 text-sm font-medium transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/45 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-65">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="COD"
                  checked={effectivePaymentMethod === "COD"}
                  onChange={() => setPaymentMethod("COD")}
                  className="size-4 shrink-0 accent-primary"
                  required
                />
                Pago contraentrega · pendiente de recaudo y remesa
              </label>
            ) : null}
            {!hasAnyPaymentMethod ? (
              <p
                role="alert"
                className="rounded-lg border border-warning bg-secondary/40 p-3 text-sm"
              >
                No hay métodos de pago activos en este momento. Contáctanos por soporte para
                completar tu pedido.
              </p>
            ) : null}
            {bankTransferInstructions ? (
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border bg-studio-canvas px-4 py-3 text-sm font-medium transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/45 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-65">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="BANK_TRANSFER"
                  checked={effectivePaymentMethod === "BANK_TRANSFER"}
                  onChange={() => setPaymentMethod("BANK_TRANSFER")}
                  className="size-4 shrink-0 accent-primary"
                  required
                />
                Transferencia bancaria · requiere confirmación de Finanzas
              </label>
            ) : null}
            {storeCreditAvailableCents ? (
              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border bg-studio-canvas px-4 py-3 text-sm font-medium transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/45 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-65">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="STORE_CREDIT"
                  checked={effectivePaymentMethod === "STORE_CREDIT"}
                  onChange={() => setPaymentMethod("STORE_CREDIT")}
                  className="size-4 shrink-0 accent-primary"
                  required
                />
                Crédito de tienda · disponible {formatCopCents(storeCreditAvailableCents)}
              </label>
            ) : null}
          </fieldset>
          {effectivePaymentMethod === "WOMPI" && wompiAccounts.length > 1 ? (
            <div className="space-y-2">
              <Label htmlFor="receipt-wompi-account">Cuenta Wompi</Label>
              <Select
                id="receipt-wompi-account"
                name="wompiCredentialId"
                value={effectiveCredentialId}
                onChange={(event) => setCredentialId(event.target.value)}
                disabled={pending}
                required
              >
                {wompiAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.accountName}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <input type="hidden" name="wompiCredentialId" value={effectiveCredentialId} />
          )}
          {effectivePaymentMethod === "BANK_TRANSFER" &&
          bankTransferInstructions &&
          !activeBankTransfer ? (
            <div className="rounded-lg bg-secondary/40 p-4">
              <h3 className="text-sm font-semibold">Instrucciones para transferir</h3>
              <pre className="mt-2 font-sans text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                {bankTransferInstructions}
              </pre>
              <p className="mt-2 text-xs text-muted-foreground">
                Usa el pedido <span className="font-mono">{orderNumber}</span> como referencia.
                Finanzas verificará el movimiento antes de acreditarlo.
              </p>
            </div>
          ) : null}
          <Button
            type="submit"
            disabled={!hydrated || pending || !hasAnyPaymentMethod}
            aria-busy={pending}
          >
            {pending ? "Iniciando…" : "Iniciar pago"}
          </Button>
          <FormMessage state={state} />
        </form>
      ) : null}
      {hasWompi ? (
        <div className="space-y-4 border-t border-border pt-5">
          {paymentStatus !== "PAID" ? (
            <form action={syncAction} aria-busy={syncing} className="space-y-2">
              <input type="hidden" name="token" value={token} />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!hydrated || syncing}
                  aria-busy={syncing}
                >
                  {syncing ? "Consultando en Wompi…" : "Consultar estado en Wompi"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Consulta directamente tu último intento por referencia sin copiar el ID.
                </p>
              </div>
              <FormMessage state={syncState} />
            </form>
          ) : null}
          <form
            action={verificationAction}
            onSubmit={(event) => {
              const error = validateWompiTransactionId(transactionId);
              if (!error) {
                setTransactionIdError(undefined);
                return;
              }
              event.preventDefault();
              setTransactionIdError([error]);
              document.getElementById("wompi-transaction-id")?.focus();
            }}
            noValidate
            aria-busy={verifying}
            className="space-y-3"
          >
            <input type="hidden" name="token" value={token} />
            <div className="space-y-2">
              <Label htmlFor="wompi-transaction-id">ID de transacción Wompi</Label>
              <Input
                id="wompi-transaction-id"
                name="externalId"
                value={transactionId}
                onKeyDown={(event) => rejectInvalidKey(event, /^[A-Za-z0-9_-]$/)}
                onChange={(event) => {
                  setTransactionId(normalizeWompiTransactionId(event.target.value));
                  setTransactionIdError(undefined);
                }}
                onBlur={() => {
                  if (!transactionId) return;
                  const error = validateWompiTransactionId(transactionId);
                  setTransactionIdError(error ? [error] : undefined);
                }}
                minLength={3}
                maxLength={128}
                pattern="[A-Za-z0-9_\-]{3,128}"
                autoComplete="off"
                disabled={verifying}
                required
                aria-invalid={transactionIdError ? true : undefined}
                aria-describedby={
                  transactionIdError
                    ? "wompi-transaction-id-help wompi-transaction-id-error"
                    : "wompi-transaction-id-help"
                }
              />
              <p id="wompi-transaction-id-help" className="text-xs text-muted-foreground">
                Si regresaste de Wompi, el código aparece en tu comprobante de pago. Consultaremos
                el estado oficial directamente con Wompi.
              </p>
              <FieldErrors id="wompi-transaction-id-error" messages={transactionIdError} />
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={!hydrated || verifying}
              aria-busy={verifying}
            >
              {verifying ? "Verificando…" : "Verificar estado con Wompi"}
            </Button>
            <FormMessage state={verificationState} />
          </form>
        </div>
      ) : null}
    </section>
  );
}
