"use client";

import { isValidImei, normalizeSerial } from "@mundonettech/core";
import {
  startTransition,
  useActionState,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from "react";

import { FormMessage } from "@/components/auth/form-message";
import { ColombianPhoneInput, TitleCaseInput } from "@/components/forms";
import {
  droppedText,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { parseStrictInteger, sanitizeStrictIntegerInput } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { assignShipmentSerialsAction, dispatchShipmentAction } from "@/lib/actions/admin-logistics";
import {
  requestOrderRefundAction,
  transitionOrderRefundAction,
} from "@/lib/actions/admin-operations";
import { completeCompensationAction } from "@/lib/actions/admin-payments";
import { refundReasonLabels } from "@/lib/admin-presenters";
import { useHydrated } from "@/lib/use-hydrated";

const REFUND_NOTE_MAX_LENGTH = 500;

export interface RefundableItem {
  readonly id: string;
  readonly title: string;
  readonly quantity: number;
  readonly refundedQuantity: number;
}

export function serialIdentityError(serial: string, imei: string | null): string | undefined {
  try {
    if (normalizeSerial(serial) !== serial) throw new TypeError("Serial must be trimmed.");
  } catch {
    return "El serial debe tener entre 1 y 120 caracteres imprimibles, sin espacios sobrantes ni caracteres de control.";
  }
  if (imei !== null && !isValidImei(imei)) {
    return "El IMEI debe tener 15 dígitos y un dígito de verificación Luhn válido.";
  }
  return undefined;
}

export function dispatchDriverNameError(value: string): string | undefined {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return "El nombre no puede contener caracteres de control.";
  }
  const trimmed = value.trim();
  if (!trimmed) return "Ingresa el nombre verificado del conductor.";
  if (trimmed.length < 2 || trimmed.length > 200) {
    return "El nombre del conductor debe tener entre 2 y 200 caracteres.";
  }
  return undefined;
}

export function refundNoteError(value: string): string | undefined {
  if (value.length > REFUND_NOTE_MAX_LENGTH) {
    return `La nota no puede superar ${REFUND_NOTE_MAX_LENGTH} caracteres.`;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return "Usa texto en una sola línea, sin caracteres de control.";
  }
  return undefined;
}

export function compensationExternalIdError(value: string): string | undefined {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return "El ID externo no puede contener caracteres de control.";
  }
  const length = value.trim().length;
  if (length < 3 || length > 128) {
    return "Ingresa el ID externo verificado, entre 3 y 128 caracteres.";
  }
  return undefined;
}

export function parseRefundQuantity(value: string | undefined, remaining: number): number | null {
  if (!Number.isSafeInteger(remaining) || remaining < 0) return null;
  const parsed = parseStrictInteger(value ?? "0", { min: 0, max: remaining });
  return parsed.ok ? Number(parsed.serializedValue) : null;
}

export function refundShippingError(
  selectedQuantity: number,
  remainingQuantity: number,
  includeShipping: boolean,
): string | undefined {
  if (includeShipping && (remainingQuantity === 0 || selectedQuantity !== remainingQuantity)) {
    return "Para incluir el flete, selecciona todas las unidades pendientes del pedido.";
  }
  return undefined;
}

function buildRefundSelection(
  items: readonly RefundableItem[],
  quantities: Readonly<Record<string, string>>,
) {
  let invalid = false;
  let selectedQuantity = 0;
  let remainingQuantity = 0;
  const selected: { orderItemId: string; quantity: number }[] = [];
  for (const item of items) {
    const remaining = item.quantity - item.refundedQuantity;
    const quantity = parseRefundQuantity(quantities[item.id], remaining);
    remainingQuantity += remaining;
    if (quantity === null) {
      if (remaining > 0) invalid = true;
      continue;
    }
    selectedQuantity += quantity;
    if (quantity > 0) selected.push({ orderItemId: item.id, quantity });
  }
  return { invalid, selected, selectedQuantity, remainingQuantity };
}

function beforeInputText(event: React.FormEvent<HTMLInputElement>): string {
  const nativeEvent = event.nativeEvent as InputEvent | undefined;
  return typeof nativeEvent?.data === "string" ? nativeEvent.data : "";
}

function RefundQuantityField({
  id,
  label,
  value,
  remaining,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly remaining: number;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const localError =
    parseRefundQuantity(value, remaining) === null
      ? `Ingresa una cantidad entera entre 0 y ${remaining}.`
      : undefined;
  const visibleError = value || touched ? localError : undefined;
  const errorId = `${id}-error`;

  function validateInsertedCandidate(input: HTMLInputElement, rawText: string): boolean {
    const trimmed = rawText.trim();
    if (!trimmed || !/^[0-9]+$/.test(trimmed)) return false;
    const candidate = valueWithInsertedText(input, trimmed);
    return /^[0-9]+$/.test(candidate);
  }

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        spellCheck={false}
        maxLength={20}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(sanitizeStrictIntegerInput(event.target.value))}
        onKeyDown={(event) => rejectInvalidKey(event, /^[0-9]$/)}
        onBeforeInput={(event) => {
          const data = beforeInputText(event);
          if (data && !/^[0-9]+$/.test(data)) {
            event.preventDefault();
          }
        }}
        onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
          if (!validateInsertedCandidate(event.currentTarget, pastedText(event))) {
            event.preventDefault();
          }
        }}
        onDrop={(event: DragEvent<HTMLInputElement>) => {
          if (!validateInsertedCandidate(event.currentTarget, droppedText(event))) {
            event.preventDefault();
          }
        }}
        onBlur={() => {
          setTouched(true);
          const parsed = parseRefundQuantity(value, remaining);
          if (parsed !== null) {
            const normalized = String(parsed);
            if (normalized !== value) onChange(normalized);
          }
        }}
        onInvalid={() => setTouched(true)}
        required
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={visibleError ? errorId : undefined}
        className="tabular-nums"
      />
      {visibleError ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

function RefundNoteField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const localError = refundNoteError(value);
  const visibleError = value || touched ? localError : undefined;
  const counterId = `${id}-counter`;
  const errorId = `${id}-error`;
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        <span id={counterId} className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {value.length}/{REFUND_NOTE_MAX_LENGTH}
        </span>
      </div>
      <Input
        id={id}
        name="note"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        maxLength={REFUND_NOTE_MAX_LENGTH}
        disabled={disabled}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={`${counterId}${visibleError ? ` ${errorId}` : ""}`}
      />
      {visibleError ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function RequestRefundForm({
  orderId,
  idempotencyKey,
  items,
}: {
  readonly orderId: string;
  readonly idempotencyKey: string;
  readonly items: readonly RefundableItem[];
}) {
  const hydrated = useHydrated();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("CUSTOMER_SUPPORT");
  const [note, setNote] = useState("");
  const [includeShipping, setIncludeShipping] = useState(false);
  const [currentKey, setCurrentKey] = useState(idempotencyKey);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await requestOrderRefundAction(prev, formData);
    if (result.status === "success") {
      setQuantities({});
      setReason("CUSTOMER_SUPPORT");
      setNote("");
      setIncludeShipping(false);
      setCurrentKey(`admin-refund:${crypto.randomUUID()}`);
    }
    return result;
  }, initialActionState);
  const selection = buildRefundSelection(items, quantities);
  const noteValidationError = refundNoteError(note);
  const shippingValidationError = refundShippingError(
    selection.selectedQuantity,
    selection.remainingQuantity,
    includeShipping,
  );
  const formInvalid =
    selection.invalid ||
    selection.selected.length === 0 ||
    noteValidationError !== undefined ||
    shippingValidationError !== undefined;
  const selectionHintId = `refund-selection-${orderId}-hint`;
  const shippingId = `refund-shipping-${orderId}`;
  const shippingErrorId = `${shippingId}-error`;
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || formInvalid) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
      data-testid="request-refund-form"
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="idempotencyKey" value={currentKey} />
      <input type="hidden" name="items" value={JSON.stringify(selection.selected)} />
      <fieldset
        aria-describedby={selectionHintId}
        aria-invalid={selection.invalid ? true : undefined}
        className="min-w-0"
      >
        <legend className="font-semibold">Unidades a reembolsar</legend>
        <p id={selectionHintId} className="mt-1 text-sm text-muted-foreground tabular-nums">
          {selection.selected.length === 0
            ? "Selecciona al menos una unidad. El importe se calcula en el servidor con los valores sellados del pedido."
            : `${selection.selectedQuantity} ${selection.selectedQuantity === 1 ? "unidad seleccionada" : "unidades seleccionadas"}. El servidor calcula el importe exacto antes de registrar la solicitud.`}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {items.map((item) => {
            const remaining = item.quantity - item.refundedQuantity;
            const id = `refund-quantity-${item.id}`;
            return (
              <RefundQuantityField
                key={`${item.id}-${currentKey}`}
                id={id}
                label={`${item.title} · disponibles ${remaining}`}
                value={quantities[item.id] ?? "0"}
                remaining={remaining}
                disabled={remaining === 0 || pending}
                onChange={(value) => setQuantities((current) => ({ ...current, [item.id]: value }))}
              />
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`refund-reason-${orderId}`}>Motivo</Label>
          <Select
            id={`refund-reason-${orderId}`}
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={pending}
            required
          >
            <option value="CUSTOMER_SUPPORT">{refundReasonLabels.CUSTOMER_SUPPORT}</option>
            <option value="RETRACT">{refundReasonLabels.RETRACT}</option>
            <option value="WARRANTY">{refundReasonLabels.WARRANTY}</option>
            <option value="ADJUSTMENT">{refundReasonLabels.ADJUSTMENT}</option>
          </Select>
        </div>
        <RefundNoteField
          id={`refund-note-${orderId}`}
          label="Nota auditable (opcional)"
          value={note}
          onChange={setNote}
          disabled={pending}
        />
      </div>
      <div className="space-y-2">
        <label htmlFor={shippingId} className="flex items-start gap-2 text-sm">
          <input
            id={shippingId}
            type="checkbox"
            name="includeShipping"
            checked={includeShipping}
            onChange={(event) => setIncludeShipping(event.target.checked)}
            disabled={pending}
            className="mt-1 size-4 shrink-0 accent-primary"
            aria-invalid={shippingValidationError ? true : undefined}
            aria-describedby={shippingValidationError ? shippingErrorId : undefined}
          />
          Incluir el flete restante; solo se permite al reembolsar todas las unidades pendientes.
        </label>
        {shippingValidationError ? (
          <p id={shippingErrorId} role="alert" className="text-xs font-medium text-destructive">
            {shippingValidationError}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={!hydrated || pending || formInvalid}>
        {pending ? "Registrando…" : "Solicitar reembolso con MFA"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function RefundTransitionForm({
  orderId,
  refundId,
  transition,
}: {
  readonly orderId: string;
  readonly refundId: string;
  readonly transition: "reject" | "cancel";
}) {
  const hydrated = useHydrated();
  const [note, setNote] = useState("");
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await transitionOrderRefundAction(prev, formData);
    if (result.status === "success") setNote("");
    return result;
  }, initialActionState);
  const noteValidationError = refundNoteError(note);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || noteValidationError) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-2"
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="refundId" value={refundId} />
      <input type="hidden" name="transition" value={transition} />
      <RefundNoteField
        id={`refund-transition-note-${refundId}-${transition}`}
        label={`Nota de ${transition === "reject" ? "rechazo" : "cancelación"} (opcional)`}
        value={note}
        onChange={setNote}
        disabled={pending}
      />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={!hydrated || pending || Boolean(noteValidationError)}
      >
        {pending
          ? "Aplicando…"
          : transition === "reject"
            ? "Rechazar solicitud"
            : "Cancelar reembolso"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function OrderCompensationForm({ transactionId }: { readonly transactionId: string }) {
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
  const localError = compensationExternalIdError(externalId);
  const visibleError = externalId || touched ? localError : undefined;
  const inputId = `external-${transactionId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        setTouched(true);
        if (localError) {
          window.requestAnimationFrame(() => document.getElementById(inputId)?.focus());
          return;
        }
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-3 flex flex-wrap items-start gap-3"
    >
      <input type="hidden" name="transactionId" value={transactionId} />
      <div className="min-w-0 flex-1 space-y-2 sm:min-w-56">
        <Label htmlFor={inputId}>ID externo verificado</Label>
        <Input
          id={inputId}
          name="externalId"
          value={externalId}
          onChange={(event) => setExternalId(event.target.value)}
          onBlur={() => setTouched(true)}
          onInvalid={() => setTouched(true)}
          minLength={3}
          maxLength={128}
          required
          disabled={pending}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={`${hintId}${visibleError ? ` ${errorId}` : ""}`}
        />
        <p id={hintId} className="text-xs text-muted-foreground">
          Ingresa entre 3 y 128 caracteres, tal como aparece en la confirmación del proveedor.
        </p>
        {visibleError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
            {visibleError}
          </p>
        ) : null}
      </div>
      <Button
        type="submit"
        variant="outline"
        disabled={!hydrated || pending || Boolean(localError)}
        className="sm:mt-7"
      >
        {pending ? "Conciliando…" : "Conciliar"}
      </Button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

interface DispatchSerialUnit {
  readonly id: string;
  readonly serial: string;
  readonly imei: string | null;
  readonly variantId: string;
  readonly shipmentId: string | null;
}

interface DispatchShipmentItem {
  readonly variantId: string;
  readonly title: string;
  readonly quantity: number;
  readonly trackSerial: boolean;
}

export function OrderDispatchShipmentForm({
  shipmentId,
  flex,
  serialUnits = [],
  items = [],
}: {
  readonly shipmentId: string;
  readonly flex: boolean;
  readonly serialUnits?: readonly DispatchSerialUnit[];
  readonly items?: readonly DispatchShipmentItem[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(dispatchShipmentAction, initialActionState);
  const [assignState, assignAction, assigning] = useActionState(
    assignShipmentSerialsAction,
    initialActionState,
  );
  const trackedItems = [
    ...items
      .filter((item) => item.trackSerial)
      .reduce((groups, item) => {
        const existing = groups.get(item.variantId);
        groups.set(item.variantId, {
          ...item,
          quantity: (existing?.quantity ?? 0) + item.quantity,
        });
        return groups;
      }, new Map<string, DispatchShipmentItem>())
      .values(),
  ];
  const availableUnits = serialUnits.filter(
    (unit) => unit.shipmentId === null || unit.shipmentId === shipmentId,
  );
  const [selected, setSelected] = useState<readonly string[]>(() =>
    availableUnits.filter((unit) => unit.shipmentId === shipmentId).map((unit) => unit.id),
  );
  const [driverName, setDriverName] = useState("");
  const [driverPhoneE164, setDriverPhoneE164] = useState("");

  const selectedUnits = selected
    .map((id) => availableUnits.find((candidate) => candidate.id === id))
    .filter((unit): unit is DispatchSerialUnit => unit !== undefined);

  const serialCounts = new Map<string, number>();
  const imeiCounts = new Map<string, number>();
  for (const unit of selectedUnits) {
    try {
      const normalized = normalizeSerial(unit.serial);
      serialCounts.set(normalized, (serialCounts.get(normalized) ?? 0) + 1);
    } catch {
      // Handled by serialIdentityError
    }
    if (unit.imei) {
      imeiCounts.set(unit.imei, (imeiCounts.get(unit.imei) ?? 0) + 1);
    }
  }

  function unitDuplicateError(unit: DispatchSerialUnit): string | undefined {
    if (!selected.includes(unit.id)) return undefined;
    try {
      const normalized = normalizeSerial(unit.serial);
      if ((serialCounts.get(normalized) ?? 0) > 1) {
        return "Este serial está duplicado en la selección del envío.";
      }
    } catch {
      return undefined;
    }
    if (unit.imei && (imeiCounts.get(unit.imei) ?? 0) > 1) {
      return "Este IMEI está duplicado en la selección del envío.";
    }
    return undefined;
  }

  const totalRequiredSerials = trackedItems.reduce((sum, item) => sum + item.quantity, 0);
  const invalidSelection =
    selected.length !== selectedUnits.length ||
    selectedUnits.some(
      (unit) =>
        serialIdentityError(unit.serial, unit.imei) !== undefined ||
        unitDuplicateError(unit) !== undefined,
    );
  const assignmentComplete =
    !invalidSelection &&
    selected.length === totalRequiredSerials &&
    trackedItems.every(
      (item) =>
        selectedUnits.filter((unit) => unit.variantId === item.variantId).length === item.quantity,
    );

  const driverNameError = flex ? dispatchDriverNameError(driverName) : undefined;
  const driverValid = !flex || (driverNameError === undefined && Boolean(driverPhoneE164));

  function toggle(unitId: string, checked: boolean) {
    const unit = availableUnits.find((candidate) => candidate.id === unitId);
    if (!unit || (checked && serialIdentityError(unit.serial, unit.imei))) return;
    setSelected((current) =>
      checked ? [...new Set([...current, unitId])] : current.filter((id) => id !== unitId),
    );
  }

  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || assigning) return;
          const form = event.currentTarget;
          const nativeValid = form.checkValidity();
          if (!assignmentComplete || !driverValid || !nativeValid) {
            window.requestAnimationFrame(() => {
              form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
            });
            return;
          }
          const formData = new FormData(form);
          startTransition(() => action(formData));
        }}
        aria-busy={pending}
        className="space-y-3"
        data-testid="order-dispatch-form"
      >
        <input type="hidden" name="shipmentId" value={shipmentId} />
        {trackedItems.length ? (
          <input type="hidden" name="serialUnitIds" value={JSON.stringify(selected)} />
        ) : null}
        {trackedItems.map((item) => {
          const units = availableUnits.filter((unit) => unit.variantId === item.variantId);
          const selectedCount = selectedUnits.filter(
            (unit) => unit.variantId === item.variantId,
          ).length;
          const formatId = `serial-format-${shipmentId}-${item.variantId}`;
          const coverageId = `serial-coverage-${shipmentId}-${item.variantId}`;
          const coverageMismatch = selectedCount !== item.quantity;
          return (
            <fieldset
              key={item.variantId}
              className="min-w-0 space-y-2 rounded-lg border border-border p-3"
              aria-invalid={coverageMismatch || units.length === 0 ? true : undefined}
              aria-describedby={`${formatId} ${coverageId}`}
            >
              <legend className="px-1 text-sm font-semibold">
                {item.title}: selecciona {item.quantity}{" "}
                {item.quantity === 1 ? "unidad" : "unidades"}
              </legend>
              <p id={formatId} className="text-xs text-muted-foreground">
                Verifica el identificador físico. Los IMEI deben tener 15 dígitos y superar la
                validación Luhn.
              </p>
              <p
                id={coverageId}
                role={coverageMismatch || units.length === 0 ? "alert" : "status"}
                className={
                  coverageMismatch || units.length === 0
                    ? "text-xs font-medium text-destructive tabular-nums"
                    : "text-xs font-medium text-success tabular-nums"
                }
              >
                {units.length === 0
                  ? "No hay unidades vendidas disponibles para asignar a este envío."
                  : `Seleccionadas ${selectedCount} de ${item.quantity} ${item.quantity === 1 ? "unidad" : "unidades"}.`}
              </p>
              {units.length > 0 ? (
                <ul className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {units.map((unit) => {
                    const identityError = serialIdentityError(unit.serial, unit.imei);
                    const duplicateError = unitDuplicateError(unit);
                    const unitError = identityError ?? duplicateError;
                    const inputId = `serial-unit-${unit.id}`;
                    const errorId = `${inputId}-error`;
                    return (
                      <li key={unit.id} className="min-w-0">
                        <label
                          htmlFor={inputId}
                          className="flex items-start gap-2 rounded-md bg-secondary/40 p-2 text-sm"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            className="mt-1 size-4 shrink-0 accent-primary"
                            checked={selected.includes(unit.id)}
                            onChange={(event) => toggle(unit.id, event.target.checked)}
                            disabled={
                              pending ||
                              assigning ||
                              (identityError !== undefined && !selected.includes(unit.id))
                            }
                            aria-invalid={unitError ? true : undefined}
                            aria-describedby={unitError ? errorId : undefined}
                          />
                          <span className="min-w-0">
                            <span className="block font-mono break-all">{unit.serial}</span>
                            {unit.imei ? (
                              <span className="block font-mono text-xs break-all text-muted-foreground">
                                IMEI {unit.imei}
                              </span>
                            ) : null}
                            {unitError ? (
                              <span
                                id={errorId}
                                role="alert"
                                className="mt-1 block text-xs font-medium text-destructive"
                              >
                                {unitError}
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </fieldset>
          );
        })}
        {trackedItems.length && !assignmentComplete ? (
          <p className="text-sm text-muted-foreground" role="status">
            Selecciona la cantidad exacta de unidades válidas y sin duplicados para cada variante
            serializada.
          </p>
        ) : null}
        {flex ? (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <TitleCaseInput
              id={`driver-name-${shipmentId}`}
              name="driverName"
              label="Nombre verificado del conductor"
              maxLength={200}
              required
              disabled={pending || assigning}
              error={driverName.trim().length > 0 ? driverNameError : undefined}
              onValueChange={setDriverName}
            />
            <ColombianPhoneInput
              id={`driver-phone-${shipmentId}`}
              name="driverPhoneE164"
              label="Teléfono del conductor"
              description="Número celular o fijo colombiano de 10 dígitos del mensajero asignado."
              required
              disabled={pending || assigning}
              onValueChange={setDriverPhoneE164}
            />
          </div>
        ) : null}
        <Button
          type="submit"
          disabled={!hydrated || pending || assigning || !assignmentComplete || !driverValid}
        >
          {pending
            ? "Despachando…"
            : flex
              ? trackedItems.length
                ? "Asignar seriales y despachar entrega propia"
                : "Despachar entrega propia"
              : trackedItems.length
                ? "Asignar seriales y confirmar despacho"
                : "Confirmar despacho"}
        </Button>
        <FormMessage state={state} />
      </form>
      {trackedItems.length ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || assigning || !assignmentComplete) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => assignAction(formData));
          }}
          aria-busy={assigning}
          className="space-y-2"
          data-testid="order-serial-assignment-form"
        >
          <input type="hidden" name="shipmentId" value={shipmentId} />
          <input type="hidden" name="serialUnitIds" value={JSON.stringify(selected)} />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={!hydrated || pending || assigning || !assignmentComplete}
          >
            {assigning ? "Guardando seriales…" : "Guardar asignación de seriales"}
          </Button>
          <FormMessage state={assignState} />
        </form>
      ) : null}
    </div>
  );
}
