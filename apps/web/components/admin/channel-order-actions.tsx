"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import type { ChannelOrderView, ChannelStockLocationChoice } from "@mundonettech/integrations";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  adjustChannelOrderLedgerAction,
  assignChannelOrderStockAction,
  reconcileChannelOrderAction,
  retryChannelOrderStockAction,
  synchronizeChannelOrderAction,
} from "@/lib/actions/admin-channel-orders";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

type OrderAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

interface OrderConfirmDialogConfig {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly tone: "destructive" | "primary";
}

function SubmitForm({
  action,
  orderId,
  label,
  pendingLabel,
  confirmDialog,
  children,
}: {
  readonly action: OrderAction;
  readonly orderId: string;
  readonly label: string;
  readonly pendingLabel: string;
  readonly confirmDialog?: OrderConfirmDialogConfig;
  readonly children?:
    | React.ReactNode
    | ((context: {
        readonly values: Readonly<Record<string, string>> | undefined;
        readonly pending: boolean;
      }) => React.ReactNode);
}) {
  const hydrated = useHydrated();
  const [state, submit, pending] = useActionState(action, initialActionState);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingFormDataRef = useRef<FormData | null>(null);
  return (
    <>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          if (confirmDialog) {
            pendingFormDataRef.current = formData;
            setConfirmOpen(true);
            return;
          }
          startTransition(() => submit(formData));
        }}
        className="space-y-3"
        aria-busy={pending}
      >
        <input type="hidden" name="orderId" value={orderId} />
        {typeof children === "function" ? children({ values: state.values, pending }) : children}
        <Button type="submit" variant="outline" disabled={!hydrated || pending}>
          {pending ? pendingLabel : label}
        </Button>
        <FormMessage state={state} />
      </form>
      {confirmDialog ? (
        <AdminConfirmDialog
          open={confirmOpen}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) pendingFormDataRef.current = null;
            setConfirmOpen(nextOpen);
          }}
          title={confirmDialog.title}
          description={confirmDialog.description}
          confirmLabel={confirmDialog.confirmLabel}
          tone={confirmDialog.tone}
          busy={pending}
          onConfirm={() => {
            const data = pendingFormDataRef.current;
            pendingFormDataRef.current = null;
            setConfirmOpen(false);
            if (data) startTransition(() => submit(data));
          }}
        />
      ) : null}
    </>
  );
}

function EvidenceFields({
  suffix,
  values,
  disabled = false,
}: {
  readonly suffix: string;
  readonly values?: Readonly<Record<string, string>> | undefined;
  readonly disabled?: boolean;
}) {
  const evidenceDefault = values?.evidenceReference ?? "";
  const reasonDefault = values?.reasonCode ?? "PROVIDER_SETTLEMENT_MATCH";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`evidence-${suffix}`}>Referencia de evidencia</Label>
        <Input
          key={`evidence-${suffix}-${evidenceDefault}`}
          id={`evidence-${suffix}`}
          name="evidenceReference"
          placeholder="SETTLEMENT-2026-001"
          pattern="[A-Za-z0-9][A-Za-z0-9._:\/\-]{2,127}"
          maxLength={128}
          defaultValue={evidenceDefault}
          disabled={disabled}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`reason-${suffix}`}>Motivo de conciliación</Label>
        <Select
          key={`reason-${suffix}-${reasonDefault}`}
          id={`reason-${suffix}`}
          name="reasonCode"
          className="flex py-2"
          compact
          defaultValue={reasonDefault}
          disabled={disabled}
          required
        >
          <option value="PROVIDER_SETTLEMENT_MATCH">Liquidación verificada</option>
          <option value="PROVIDER_CORRECTION">Corrección del proveedor</option>
          <option value="FINANCE_MANUAL_REVIEW">Revisión financiera documentada</option>
        </Select>
      </div>
    </div>
  );
}

function LedgerAdjustmentForm({
  order,
  adjustmentIdempotencyKey,
  onSubmitted,
  onPrepareNew,
}: {
  readonly order: ChannelOrderView;
  readonly adjustmentIdempotencyKey: string;
  readonly onSubmitted: () => void;
  readonly onPrepareNew: () => void;
}) {
  const [state, submit, pending] = useActionState(
    adjustChannelOrderLedgerAction,
    initialActionState,
  );
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingFormDataRef = useRef<FormData | null>(null);
  const [adjustmentRequest] = useState(() => ({
    expectedVersion: order.version,
    idempotencyKey: adjustmentIdempotencyKey,
  }));
  const values = state.values;
  const amountDefault = values?.amountCents ?? "";
  const directionDefault = values?.direction ?? "CREDIT";

  return (
    <>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          pendingFormDataRef.current = new FormData(event.currentTarget);
          setConfirmOpen(true);
        }}
        className="space-y-3"
        aria-busy={pending}
      >
        <input type="hidden" name="orderId" value={order.id} />
        <input type="hidden" name="version" value={adjustmentRequest.expectedVersion} />
        <input type="hidden" name="idempotencyKey" value={adjustmentRequest.idempotencyKey} />
        <div className="grid gap-3 sm:grid-cols-2">
          <CopCurrencyInput
            key={`amount-${order.id}-${amountDefault}`}
            id={`amount-${order.id}`}
            name="amountCents"
            label="Valor (COP)"
            defaultValue={amountDefault}
            description="Monto exacto del ajuste contable en pesos colombianos."
            impact="Libro financiero del pedido de canal"
            minCents={1n}
            minCentsMessage="El ajuste debe ser mayor que $ 0."
            disabled={pending}
            required
          />
          <div className="space-y-2">
            <Label htmlFor={`direction-${order.id}`}>Dirección</Label>
            <Select
              key={`direction-${order.id}-${directionDefault}`}
              id={`direction-${order.id}`}
              name="direction"
              className="flex py-2"
              compact
              defaultValue={directionDefault}
              disabled={pending}
              required
            >
              <option value="CREDIT">Crédito a favor</option>
              <option value="DEBIT">Débito en contra</option>
            </Select>
          </div>
        </div>
        <EvidenceFields suffix={`adjust-${order.id}`} values={values} disabled={pending} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={!hydrated || pending}>
            {pending ? "Agregando ajuste…" : "Agregar ajuste auditable"}
          </Button>
          {state.status === "success" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={onPrepareNew}
            >
              Preparar nuevo ajuste
            </Button>
          ) : null}
        </div>
        <FormMessage state={state} />
      </form>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) pendingFormDataRef.current = null;
          setConfirmOpen(nextOpen);
        }}
        title="Agregar ajuste manual al ledger"
        description="Se agregará una entrada auditable e inmutable al libro financiero del pedido sin alterar las capturas del proveedor."
        confirmLabel="Confirmar ajuste"
        tone="primary"
        busy={pending}
        onConfirm={() => {
          const data = pendingFormDataRef.current;
          pendingFormDataRef.current = null;
          setConfirmOpen(false);
          if (data) {
            onSubmitted();
            startTransition(() => submit(data));
          }
        }}
      />
    </>
  );
}

const nonLocationStockErrors = new Set([
  "SKU_DIVERGENCE",
  "USER_PRODUCT_DIVERGENCE",
  "LISTING_NOT_MAPPED",
  "SHIPMENT_LOGISTIC_DIVERGENCE",
]);

export function ChannelOrderActions({
  order,
  canReconcile,
  locations,
  adjustmentIdempotencyKey,
}: {
  readonly order: ChannelOrderView;
  readonly canReconcile: boolean;
  readonly locations: readonly ChannelStockLocationChoice[];
  readonly adjustmentIdempotencyKey: string;
}) {
  const [ledgerSession, setLedgerSession] = useState(() => ({
    count: 0,
    key: adjustmentIdempotencyKey,
    submitted: false,
    pinnedVersion: order.version,
  }));
  const canAssignLocation =
    order.stockStatus === "REVIEW_REQUIRED" && !nonLocationStockErrors.has(order.stockError ?? "");
  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <div className="flex flex-wrap gap-3">
        <SubmitForm
          action={synchronizeChannelOrderAction}
          orderId={order.id}
          label="Sincronizar pedido y envío"
          pendingLabel="Sincronizando pedido…"
        />
        {order.stockStatus === "REVIEW_REQUIRED" ||
        (order.stockStatus === "RESERVED" &&
          ["SHIPMENT_LOGISTIC_DIVERGENCE", "INSUFFICIENT_STOCK"].includes(
            order.stockError ?? "",
          )) ? (
          <SubmitForm
            action={retryChannelOrderStockAction}
            orderId={order.id}
            label="Reevaluar stock"
            pendingLabel="Evaluando inventario…"
          />
        ) : null}
      </div>
      {canAssignLocation ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Asignar bodega de origen</summary>
          <div className="mt-3">
            {locations.length === 0 ? (
              <p className="text-sm text-muted-foreground" role="status">
                No hay niveles de inventario compatibles y activos para esta variante. Primero
                registra la bodega y su inventario real.
              </p>
            ) : (
              <SubmitForm
                action={assignChannelOrderStockAction}
                orderId={order.id}
                label="Confirmar bodega y reservar"
                pendingLabel="Asignando bodega…"
              >
                {({ values, pending }) => {
                  const selectedLocation =
                    values?.locationId ??
                    locations.find((location) => location.code === order.stockLocationCode)?.id ??
                    "";
                  return (
                    <div className="space-y-2">
                      <Label htmlFor={`location-${order.id}`}>Bodega compatible</Label>
                      <Select
                        key={`location-${order.id}-${selectedLocation}`}
                        id={`location-${order.id}`}
                        name="locationId"
                        className="flex py-2"
                        compact
                        defaultValue={selectedLocation}
                        disabled={pending}
                        required
                      >
                        <option value="" disabled>
                          Selecciona una bodega
                        </option>
                        {locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.code} · {location.type === "MELI_FULL" ? "Full" : "Local"} ·{" "}
                            {location.available} disponibles
                          </option>
                        ))}
                      </Select>
                    </div>
                  );
                }}
              </SubmitForm>
            )}
          </div>
        </details>
      ) : null}
      {canReconcile ? (
        <div className="grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
          {order.reconciliationStatus === "REVIEW_REQUIRED" ? (
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                Confirmar conciliación con evidencia
              </summary>
              <div className="mt-3">
                <SubmitForm
                  action={reconcileChannelOrderAction}
                  orderId={order.id}
                  label="Marcar como conciliado"
                  pendingLabel="Conciliando…"
                  confirmDialog={{
                    title: "Confirmar conciliación del pedido",
                    description:
                      "El pedido quedará marcado como conciliado con la evidencia y el motivo ingresados, registrado en auditoría.",
                    confirmLabel: "Confirmar conciliación",
                    tone: "primary",
                  }}
                >
                  {({ values, pending }) => (
                    <>
                      <input type="hidden" name="version" value={order.version} />
                      <EvidenceFields
                        suffix={`reconcile-${order.id}`}
                        values={values}
                        disabled={pending}
                      />
                    </>
                  )}
                </SubmitForm>
              </div>
            </details>
          ) : null}
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              Agregar ajuste al ledger
            </summary>
            <div className="mt-3">
              <LedgerAdjustmentForm
                key={`${ledgerSession.count}:${ledgerSession.submitted ? ledgerSession.pinnedVersion : order.version}`}
                order={order}
                adjustmentIdempotencyKey={ledgerSession.key}
                onSubmitted={() =>
                  setLedgerSession((prev) =>
                    prev.submitted
                      ? prev
                      : { ...prev, submitted: true, pinnedVersion: order.version },
                  )
                }
                onPrepareNew={() =>
                  setLedgerSession((prev) => ({
                    count: prev.count + 1,
                    key: crypto.randomUUID(),
                    submitted: false,
                    pinnedVersion: order.version,
                  }))
                }
              />
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}
