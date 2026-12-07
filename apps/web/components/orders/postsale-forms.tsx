"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";

import { FormMessage } from "@/components/auth/form-message";
import { OtpCodeInput, StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createReviewAction,
  createSupportTicketAction,
  replySupportTicketAction,
  requestGuestCodeAction,
  requestReturnAction,
  requestWarrantyAction,
  verifyGuestCodeAction,
} from "@/lib/actions/postsale";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

export const POST_SALE_TEXT_LIMITS = {
  returnReason: { minimum: 10, maximum: 2000 },
  warrantyIssue: { minimum: 10, maximum: 2000 },
  reviewName: { minimum: 2, maximum: 80 },
  reviewTitle: { minimum: 3, maximum: 120 },
  reviewBody: { minimum: 20, maximum: 2000 },
  supportSubject: { minimum: 5, maximum: 200 },
  supportMessage: { minimum: 2, maximum: 5000 },
  supportReply: { minimum: 2, maximum: 5000 },
} as const;

export function postSaleTextError(
  value: string,
  minimum: number,
  maximum: number,
  label: string,
): string | undefined {
  const length = value.trim().length;
  if (length < minimum) {
    return `${label} debe tener al menos ${minimum} caracteres, sin contar espacios al inicio o al final.`;
  }
  if (length > maximum) return `${label} no puede superar ${maximum} caracteres.`;
  return undefined;
}

export function postSaleCharacterCountLabel(value: string, maximum: number): string {
  return `${value.length} de ${maximum} caracteres`;
}

function firstServerError(
  state: ActionState,
  field: string,
  currentValue: string,
): string | undefined {
  const snapshotValue = state.values?.[field];
  if (snapshotValue !== undefined && snapshotValue !== currentValue) return undefined;
  return state.fieldErrors?.[field]?.[0];
}

function CharacterCounter({ id, value, maximum }: { id: string; value: string; maximum: number }) {
  return (
    <p id={id} className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
      {postSaleCharacterCountLabel(value, maximum)}
    </p>
  );
}

function submitValidatedPostSale(
  event: FormEvent<HTMLFormElement>,
  pending: boolean,
  errors: Readonly<Record<string, string | undefined>>,
  dispatch: (formData: FormData) => void,
  markTouched: () => void,
): void {
  event.preventDefault();
  if (pending) return;
  const form = event.currentTarget;
  const invalidId = Object.entries(errors).find(([, error]) => error)?.[0];
  if (invalidId || !form.checkValidity()) {
    markTouched();
    window.requestAnimationFrame(() => {
      const target = invalidId
        ? document.getElementById(invalidId)
        : form.querySelector<HTMLElement>(":invalid");
      target?.focus();
    });
    return;
  }
  const formData = new FormData(form);
  startTransition(() => dispatch(formData));
}

export function PostSaleValidatedTextArea({
  id,
  name,
  label,
  value,
  minimum,
  maximum,
  hint,
  touched,
  disabled,
  error,
  serverError,
  onChange,
  onBlur,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly hint: string;
  readonly touched: boolean;
  readonly disabled: boolean;
  readonly error: string | undefined;
  readonly serverError?: string | undefined;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
}) {
  const visibleError = serverError ?? (touched || value ? error : undefined);
  const describedBy = [`${id}-hint`, visibleError ? `${id}-error` : null, `${id}-count`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id}>
          {label}
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        </Label>
        <CharacterCounter id={`${id}-count`} value={value} maximum={maximum} />
      </div>
      <Textarea
        id={id}
        name={name}
        value={value}
        rows={4}
        required
        minLength={minimum}
        maxLength={maximum}
        disabled={disabled}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onInvalid={onBlur}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

function ValidatedTextInput({
  id,
  name,
  label,
  value,
  minimum,
  maximum,
  hint,
  touched,
  disabled,
  error,
  serverError,
  onChange,
  onBlur,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly hint: string;
  readonly touched: boolean;
  readonly disabled: boolean;
  readonly error: string | undefined;
  readonly serverError?: string | undefined;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
}) {
  const visibleError = serverError ?? (touched || value ? error : undefined);
  const describedBy = [`${id}-hint`, visibleError ? `${id}-error` : null, `${id}-count`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id}>
          {label}
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        </Label>
        <CharacterCounter id={`${id}-count`} value={value} maximum={maximum} />
      </div>
      <Input
        id={id}
        name={name}
        value={value}
        required
        minLength={minimum}
        maxLength={maximum}
        disabled={disabled}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onInvalid={onBlur}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export interface OrderActionChannel {
  readonly channel: "account" | "guest" | "guest-track";
  readonly orderId: string;
  readonly token?: string;
}

export function GuestOrderSignOutButton() {
  const hydrated = useHydrated();
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="outline"
      size="sm"
      disabled={!hydrated || pending}
      aria-busy={pending}
    >
      {pending ? "Cerrando acceso…" : "Cerrar acceso de invitado"}
    </Button>
  );
}

function ChannelFields({ channel }: { readonly channel: OrderActionChannel }) {
  return (
    <>
      <input type="hidden" name="channel" value={channel.channel} />
      <input type="hidden" name="orderId" value={channel.orderId} />
      {channel.channel === "guest" && channel.token ? (
        <input type="hidden" name="token" value={channel.token} />
      ) : null}
    </>
  );
}

export interface ReturnDeliveryOption {
  readonly shipmentItemId: string;
  readonly orderItemId: string;
  readonly title: string;
  readonly sku: string;
  readonly maximum: number;
  readonly trackSerial: boolean;
  readonly replacements: readonly { id: string; sku: string }[];
  readonly serials: readonly { id: string; label: string }[];
}

export interface ReturnSelectionItem {
  readonly shipmentItemId: string;
  readonly quantity: number;
  readonly replacementVariantId?: string;
  readonly serializedUnitIds: readonly string[];
}

export function normalizeReturnQuantity(value: number, maximum: number): number {
  return Number.isSafeInteger(value) ? Math.max(0, Math.min(maximum, Math.trunc(value))) : 0;
}

export function buildReturnSelection(
  deliveries: readonly ReturnDeliveryOption[],
  kind: "REFUND" | "EXCHANGE",
  quantities: Readonly<Record<string, number>>,
  replacements: Readonly<Record<string, string>>,
  serials: Readonly<Record<string, readonly string[]>>,
): readonly ReturnSelectionItem[] {
  return deliveries.flatMap((item) => {
    const quantity = quantities[item.shipmentItemId] ?? 0;
    if (quantity <= 0 || (kind === "EXCHANGE" && item.replacements.length === 0)) return [];
    const replacementVariantId =
      kind === "EXCHANGE"
        ? (replacements[item.shipmentItemId] ?? item.replacements[0]?.id)
        : undefined;
    return [
      {
        shipmentItemId: item.shipmentItemId,
        quantity,
        ...(replacementVariantId ? { replacementVariantId } : {}),
        serializedUnitIds: serials[item.shipmentItemId] ?? [],
      },
    ];
  });
}

export function returnSelectionError(
  deliveries: readonly ReturnDeliveryOption[],
  kind: "REFUND" | "EXCHANGE",
  selected: readonly ReturnSelectionItem[],
): string | undefined {
  if (selected.length === 0) {
    return "Selecciona una cantidad mayor a cero en al menos una entrega para habilitar el envío.";
  }
  for (const selectedItem of selected) {
    const delivery = deliveries.find((item) => item.shipmentItemId === selectedItem.shipmentItemId);
    if (!delivery)
      return "Una de las entregas seleccionadas ya no está disponible. Recarga la página.";
    if (
      !Number.isSafeInteger(selectedItem.quantity) ||
      selectedItem.quantity < 1 ||
      selectedItem.quantity > delivery.maximum
    ) {
      return `La cantidad para ${delivery.title} debe estar entre 1 y ${delivery.maximum}.`;
    }
    if (delivery.trackSerial && selectedItem.serializedUnitIds.length !== selectedItem.quantity) {
      return `Selecciona exactamente ${selectedItem.quantity} serial${
        selectedItem.quantity === 1 ? "" : "es"
      } para ${delivery.title}.`;
    }
    if (kind === "EXCHANGE" && !selectedItem.replacementVariantId) {
      return `Selecciona una variante de reemplazo para ${delivery.title}.`;
    }
  }
  return undefined;
}

export function ReturnRequestForm({
  channel,
  deliveries,
  idempotencyKey,
}: {
  readonly channel: OrderActionChannel;
  readonly deliveries: readonly ReturnDeliveryOption[];
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(requestReturnAction, initialActionState);
  const [kind, setKind] = useState<"REFUND" | "EXCHANGE">("REFUND");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [resetRevision, setResetRevision] = useState(0);
  const [replacements, setReplacements] = useState<Record<string, string>>({});
  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") {
      setQuantities({});
      setResetRevision((current) => current + 1);
      setReplacements({});
      setSerials({});
      setReason("");
      setReasonTouched(false);
    }
  }

  const selected = buildReturnSelection(deliveries, kind, quantities, replacements, serials);
  const selectionError = returnSelectionError(deliveries, kind, selected);
  const reasonId = `return-reason-${channel.orderId}`;
  const reasonLimits = POST_SALE_TEXT_LIMITS.returnReason;
  const reasonError = postSaleTextError(
    reason,
    reasonLimits.minimum,
    reasonLimits.maximum,
    "El motivo detallado",
  );
  const invalidSelection = selected.find((selectedItem) => {
    const delivery = deliveries.find((item) => item.shipmentItemId === selectedItem.shipmentItemId);
    return (
      delivery &&
      ((delivery.trackSerial && selectedItem.serializedUnitIds.length !== selectedItem.quantity) ||
        selectedItem.quantity > delivery.maximum ||
        (kind === "EXCHANGE" && !selectedItem.replacementVariantId))
    );
  });
  const invalidDelivery = invalidSelection
    ? deliveries.find((item) => item.shipmentItemId === invalidSelection.shipmentItemId)
    : undefined;
  const selectionFocusId =
    invalidSelection && invalidDelivery
      ? invalidDelivery.trackSerial &&
        invalidSelection.serializedUnitIds.length !== invalidSelection.quantity
        ? `serials-${invalidSelection.shipmentItemId}`
        : kind === "EXCHANGE" && !invalidSelection.replacementVariantId
          ? `replacement-${invalidSelection.shipmentItemId}`
          : `quantity-${invalidSelection.shipmentItemId}`
      : `quantity-${deliveries[0]?.shipmentItemId ?? "none"}`;
  const submitErrors = {
    ...(selectionError ? { [selectionFocusId]: selectionError } : {}),
    [reasonId]: reasonError,
  };

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedPostSale(event, pending, submitErrors, action, () => setReasonTouched(true))
      }
      aria-busy={pending}
      className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <ChannelFields channel={channel} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="items" value={JSON.stringify(selected)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`return-kind-${channel.orderId}`}>Tipo de solicitud</Label>
          <Select
            id={`return-kind-${channel.orderId}`}
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as "REFUND" | "EXCHANGE")}
            className="disabled:opacity-50"
            disabled={pending}
          >
            <option value="REFUND">Retracto con reembolso</option>
            {deliveries.some((item) => item.replacements.length > 0) ? (
              <option value="EXCHANGE">Cambio de variante</option>
            ) : null}
          </Select>
        </div>
        <p className="text-sm text-muted-foreground">
          La solicitud se limita a cinco días hábiles desde cada entrega. El reembolso requiere
          revisión, recepción y ejecución financiera.
        </p>
      </div>
      <fieldset className="space-y-4">
        <legend className="font-semibold">Unidades entregadas que quieres devolver</legend>
        {deliveries.map((delivery) => {
          const canExchange = delivery.replacements.length > 0;
          const rawQuantity = quantities[delivery.shipmentItemId] ?? 0;
          const quantity = kind === "EXCHANGE" && !canExchange ? 0 : rawQuantity;
          const selectedSerials = serials[delivery.shipmentItemId] ?? [];
          const serialError =
            delivery.trackSerial && quantity > 0 && selectedSerials.length !== quantity
              ? `Selecciona exactamente ${quantity} serial${quantity === 1 ? "" : "es"}.`
              : undefined;
          return (
            <div
              key={delivery.shipmentItemId}
              className="min-w-0 space-y-3 rounded-lg border border-border p-4"
            >
              <div>
                <p className="font-medium break-words">{delivery.title}</p>
                <p
                  id={`quantity-help-${delivery.shipmentItemId}`}
                  className="text-xs break-words text-muted-foreground"
                >
                  {delivery.sku} · hasta {delivery.maximum}{" "}
                  {delivery.maximum === 1 ? "unidad" : "unidades"} en esta entrega
                  {kind === "EXCHANGE" && !canExchange
                    ? " · sin variantes alternas para cambio"
                    : ""}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <StrictIntegerInput
                  key={`quantity-${delivery.shipmentItemId}-${resetRevision}-${kind === "EXCHANGE" && !canExchange ? "blocked" : "active"}`}
                  id={`quantity-${delivery.shipmentItemId}`}
                  name=""
                  label="Cantidad"
                  defaultValue={String(quantity)}
                  min={0}
                  max={delivery.maximum}
                  suffix="unidades"
                  optional
                  disabled={pending || (kind === "EXCHANGE" && !canExchange)}
                  onValueChange={(serialized) => {
                    const next = normalizeReturnQuantity(
                      serialized === "" ? 0 : Number(serialized),
                      delivery.maximum,
                    );
                    setQuantities((current) => ({ ...current, [delivery.shipmentItemId]: next }));
                    setSerials((current) => {
                      const existing = current[delivery.shipmentItemId] ?? [];
                      if (existing.length <= next) return current;
                      return { ...current, [delivery.shipmentItemId]: existing.slice(0, next) };
                    });
                  }}
                />
                {kind === "EXCHANGE" && canExchange ? (
                  <div className="space-y-2">
                    <Label htmlFor={`replacement-${delivery.shipmentItemId}`}>
                      Variante de reemplazo
                    </Label>
                    <Select
                      id={`replacement-${delivery.shipmentItemId}`}
                      value={
                        replacements[delivery.shipmentItemId] ?? delivery.replacements[0]?.id ?? ""
                      }
                      onChange={(event) =>
                        setReplacements((current) => ({
                          ...current,
                          [delivery.shipmentItemId]: event.target.value,
                        }))
                      }
                      className="disabled:opacity-50"
                      disabled={pending}
                    >
                      {delivery.replacements.map((variant) => (
                        <option key={variant.id} value={variant.id}>
                          {variant.sku}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : null}
              </div>
              {delivery.trackSerial && quantity > 0 ? (
                <fieldset
                  id={`serials-${delivery.shipmentItemId}`}
                  tabIndex={-1}
                  className="space-y-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  aria-invalid={serialError ? true : undefined}
                  aria-describedby={
                    serialError ? `serials-error-${delivery.shipmentItemId}` : undefined
                  }
                >
                  <legend className="text-sm font-medium">
                    Selecciona {quantity} serial{quantity === 1 ? "" : "es"}
                  </legend>
                  {delivery.serials.map((unit) => (
                    <label key={unit.id} className="flex min-h-11 items-center gap-2 py-1 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedSerials.includes(unit.id)}
                        onChange={(event) =>
                          setSerials((current) => {
                            const existing = current[delivery.shipmentItemId] ?? [];
                            const next = event.target.checked
                              ? [...existing.filter((id) => id !== unit.id), unit.id]
                              : existing.filter((id) => id !== unit.id);
                            return {
                              ...current,
                              [delivery.shipmentItemId]: next.slice(0, delivery.maximum),
                            };
                          })
                        }
                        className="size-4 shrink-0 accent-primary"
                        disabled={
                          pending ||
                          (!selectedSerials.includes(unit.id) && selectedSerials.length >= quantity)
                        }
                      />
                      <span className="min-w-0 break-all">{unit.label}</span>
                    </label>
                  ))}
                  {serialError ? (
                    <p
                      id={`serials-error-${delivery.shipmentItemId}`}
                      role="alert"
                      className="text-xs font-medium text-destructive"
                    >
                      {serialError}
                    </p>
                  ) : null}
                </fieldset>
              ) : null}
            </div>
          );
        })}
      </fieldset>
      <PostSaleValidatedTextArea
        id={reasonId}
        name="reason"
        label="Motivo detallado"
        value={reason}
        minimum={reasonLimits.minimum}
        maximum={reasonLimits.maximum}
        hint="Explica qué ocurrió y qué unidades incluye tu solicitud. Mínimo 10 caracteres."
        touched={reasonTouched}
        disabled={pending}
        error={reasonError}
        serverError={firstServerError(state, "reason", reason)}
        onChange={setReason}
        onBlur={() => setReasonTouched(true)}
      />
      {selectionError ? (
        <p
          id={`return-submit-hint-${channel.orderId}`}
          role={selected.length > 0 ? "alert" : undefined}
          className={
            selected.length > 0
              ? "text-xs font-medium text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {selectionError}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={!hydrated || pending || Boolean(selectionError)}
        aria-busy={pending}
        aria-describedby={selectionError ? `return-submit-hint-${channel.orderId}` : undefined}
      >
        {pending ? "Validando…" : "Radicar solicitud de posventa"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function WarrantyClaimForm({
  channel,
  units,
  idempotencyKey,
}: {
  readonly channel: OrderActionChannel;
  readonly units: readonly { id: string; label: string }[];
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(requestWarrantyAction, initialActionState);
  const [serializedUnitId, setSerializedUnitId] = useState(units[0]?.id ?? "");
  const [remedy, setRemedy] = useState("REPAIR");
  const [issueDescription, setIssueDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const limits = POST_SALE_TEXT_LIMITS.warrantyIssue;
  const issueId = `warranty-issue-${channel.orderId}`;
  const issueError = postSaleTextError(
    issueDescription,
    limits.minimum,
    limits.maximum,
    "La descripción de la falla",
  );

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") {
      setIssueDescription("");
      setTouched(false);
    }
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedPostSale(event, pending, { [issueId]: issueError }, action, () =>
          setTouched(true),
        )
      }
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <ChannelFields channel={channel} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`warranty-unit-${units[0]?.id ?? "none"}`}>Serial o IMEI</Label>
          <Select
            id={`warranty-unit-${units[0]?.id ?? "none"}`}
            name="serializedUnitId"
            value={
              units.some((unit) => unit.id === serializedUnitId)
                ? serializedUnitId
                : (units[0]?.id ?? "")
            }
            onChange={(event) => setSerializedUnitId(event.target.value)}
            className="disabled:opacity-50"
            required
            disabled={pending}
          >
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`warranty-remedy-${channel.orderId}`}>Remedio solicitado</Label>
          <Select
            id={`warranty-remedy-${channel.orderId}`}
            name="remedy"
            value={remedy}
            onChange={(event) => setRemedy(event.target.value)}
            className="disabled:opacity-50"
            required
            disabled={pending}
          >
            <option value="REPAIR">Reparación</option>
            <option value="REPLACEMENT">Reemplazo</option>
            <option value="REFUND">Reembolso</option>
          </Select>
        </div>
      </div>
      <PostSaleValidatedTextArea
        id={issueId}
        name="issueDescription"
        label="Falla y condiciones de la garantía"
        value={issueDescription}
        minimum={limits.minimum}
        maximum={limits.maximum}
        hint="Describe cuándo inició la falla, sus síntomas y las condiciones de uso. Mínimo 10 caracteres."
        touched={touched}
        disabled={pending}
        error={issueError}
        serverError={firstServerError(state, "issueDescription", issueDescription)}
        onChange={setIssueDescription}
        onBlur={() => setTouched(true)}
      />
      <Button
        type="submit"
        disabled={!hydrated || pending || units.length === 0}
        aria-busy={pending}
      >
        {pending ? "Radicando…" : "Radicar garantía"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function ReviewForm({
  channel,
  orderItemId,
  idempotencyKey,
}: {
  readonly channel: OrderActionChannel;
  readonly orderItemId: string;
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createReviewAction, initialActionState);
  const [rating, setRating] = useState("5");
  const [authorDisplayName, setAuthorDisplayName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [touched, setTouched] = useState<Readonly<Record<string, boolean>>>({});
  const nameId = `display-name-${orderItemId}`;
  const titleId = `review-title-${orderItemId}`;
  const bodyId = `review-body-${orderItemId}`;
  const nameLimits = POST_SALE_TEXT_LIMITS.reviewName;
  const titleLimits = POST_SALE_TEXT_LIMITS.reviewTitle;
  const bodyLimits = POST_SALE_TEXT_LIMITS.reviewBody;
  const errors = {
    [nameId]: postSaleTextError(
      authorDisplayName,
      nameLimits.minimum,
      nameLimits.maximum,
      "El nombre público",
    ),
    [titleId]: postSaleTextError(title, titleLimits.minimum, titleLimits.maximum, "El título"),
    [bodyId]: postSaleTextError(
      body,
      bodyLimits.minimum,
      bodyLimits.maximum,
      "La experiencia verificada",
    ),
  };
  const touch = (id: string) => setTouched((current) => ({ ...current, [id]: true }));
  const markTouched = () => setTouched({ [nameId]: true, [titleId]: true, [bodyId]: true });

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") {
      setRating("5");
      setAuthorDisplayName("");
      setTitle("");
      setBody("");
      setTouched({});
    }
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => submitValidatedPostSale(event, pending, errors, action, markTouched)}
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <ChannelFields channel={channel} />
      <input type="hidden" name="orderItemId" value={orderItemId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`rating-${orderItemId}`}>Calificación</Label>
          <Select
            id={`rating-${orderItemId}`}
            name="rating"
            value={rating}
            onChange={(event) => setRating(event.target.value)}
            className="disabled:opacity-50"
            required
            disabled={pending}
          >
            {[5, 4, 3, 2, 1].map((score) => (
              <option key={score} value={score}>
                {score} de 5
              </option>
            ))}
          </Select>
        </div>
        <ValidatedTextInput
          id={nameId}
          name="authorDisplayName"
          label="Nombre público"
          value={authorDisplayName}
          minimum={nameLimits.minimum}
          maximum={nameLimits.maximum}
          hint="Se mostrará junto a la reseña; no uses datos de contacto."
          touched={touched[nameId] ?? false}
          disabled={pending}
          error={errors[nameId]}
          serverError={firstServerError(state, "authorDisplayName", authorDisplayName)}
          onChange={setAuthorDisplayName}
          onBlur={() => touch(nameId)}
        />
      </div>
      <ValidatedTextInput
        id={titleId}
        name="title"
        label="Título"
        value={title}
        minimum={titleLimits.minimum}
        maximum={titleLimits.maximum}
        hint="Resume lo más importante de tu experiencia en una frase."
        touched={touched[titleId] ?? false}
        disabled={pending}
        error={errors[titleId]}
        serverError={firstServerError(state, "title", title)}
        onChange={setTitle}
        onBlur={() => touch(titleId)}
      />
      <PostSaleValidatedTextArea
        id={bodyId}
        name="body"
        label="Experiencia verificada"
        value={body}
        minimum={bodyLimits.minimum}
        maximum={bodyLimits.maximum}
        hint="Cuenta al menos 20 caracteres sobre tu experiencia con el producto recibido."
        touched={touched[bodyId] ?? false}
        disabled={pending}
        error={errors[bodyId]}
        serverError={firstServerError(state, "body", body)}
        onChange={setBody}
        onBlur={() => touch(bodyId)}
      />
      <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? "Enviando…" : "Enviar reseña a moderación"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function SupportTicketForm({
  channel,
  idempotencyKey,
}: {
  readonly channel: OrderActionChannel;
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createSupportTicketAction, initialActionState);
  const [kind, setKind] = useState("QUERY");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [touched, setTouched] = useState<Readonly<Record<string, boolean>>>({});
  const subjectId = `support-subject-${channel.orderId}`;
  const messageId = `support-message-${channel.orderId}`;
  const subjectLimits = POST_SALE_TEXT_LIMITS.supportSubject;
  const messageLimits = POST_SALE_TEXT_LIMITS.supportMessage;
  const errors = {
    [subjectId]: postSaleTextError(
      subject,
      subjectLimits.minimum,
      subjectLimits.maximum,
      "El asunto",
    ),
    [messageId]: postSaleTextError(
      message,
      messageLimits.minimum,
      messageLimits.maximum,
      "La descripción de la solicitud",
    ),
  };
  const touch = (id: string) => setTouched((current) => ({ ...current, [id]: true }));

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") {
      setKind("QUERY");
      setSubject("");
      setMessage("");
      setTouched({});
    }
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedPostSale(event, pending, errors, action, () =>
          setTouched({ [subjectId]: true, [messageId]: true }),
        )
      }
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <ChannelFields channel={channel} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`support-kind-${channel.orderId}`}>Tipo de PQR</Label>
          <Select
            id={`support-kind-${channel.orderId}`}
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className="disabled:opacity-50"
            required
            disabled={pending}
          >
            <option value="QUERY">Petición o consulta (10 días hábiles)</option>
            <option value="COMPLAINT">Queja (15 días hábiles)</option>
            <option value="CLAIM">Reclamo (15 días hábiles)</option>
            <option value="APPEAL">Recurso (15 días hábiles)</option>
            <option value="SUGGESTION">Sugerencia (10 días hábiles)</option>
          </Select>
        </div>
        <ValidatedTextInput
          id={subjectId}
          name="subject"
          label="Asunto"
          value={subject}
          minimum={subjectLimits.minimum}
          maximum={subjectLimits.maximum}
          hint="Resume tu solicitud en una frase de al menos 5 caracteres."
          touched={touched[subjectId] ?? false}
          disabled={pending}
          error={errors[subjectId]}
          serverError={firstServerError(state, "subject", subject)}
          onChange={setSubject}
          onBlur={() => touch(subjectId)}
        />
      </div>
      <PostSaleValidatedTextArea
        id={messageId}
        name="message"
        label="Describe tu solicitud"
        value={message}
        minimum={messageLimits.minimum}
        maximum={messageLimits.maximum}
        hint="Incluye los hechos y el resultado que esperas. Recibirás un número de radicado como constancia."
        touched={touched[messageId] ?? false}
        disabled={pending}
        error={errors[messageId]}
        serverError={firstServerError(state, "message", message)}
        onChange={setMessage}
        onBlur={() => touch(messageId)}
      />
      <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? "Radicando…" : "Radicar PQR con constancia"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function SupportReplyForm({
  channel,
  ticketId,
  expectedVersion,
  idempotencyKey,
}: {
  readonly channel: OrderActionChannel;
  readonly ticketId: string;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(replySupportTicketAction, initialActionState);
  const [body, setBody] = useState("");
  const [touched, setTouched] = useState(false);
  const bodyId = `reply-${ticketId}`;
  const limits = POST_SALE_TEXT_LIMITS.supportReply;
  const bodyError = postSaleTextError(body, limits.minimum, limits.maximum, "La respuesta");

  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    if (state.status === "success") {
      setBody("");
      setTouched(false);
    }
  }

  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) =>
        submitValidatedPostSale(event, pending, { [bodyId]: bodyError }, action, () =>
          setTouched(true),
        )
      }
      aria-busy={pending}
      className="space-y-3 border-t border-border pt-4"
    >
      <ChannelFields channel={channel} />
      <input type="hidden" name="ticketId" value={ticketId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <PostSaleValidatedTextArea
        id={bodyId}
        name="body"
        label="Agregar respuesta"
        value={body}
        minimum={limits.minimum}
        maximum={limits.maximum}
        hint="Añade solo información relacionada con esta PQR."
        touched={touched}
        disabled={pending}
        error={bodyError}
        serverError={firstServerError(state, "body", body)}
        onChange={setBody}
        onBlur={() => setTouched(true)}
      />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={!hydrated || pending}
        aria-busy={pending}
      >
        {pending ? "Enviando…" : "Responder PQR"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function GuestOrderAccessForms({
  token,
  idempotencyKey,
}: {
  readonly token: string;
  readonly idempotencyKey: string;
}) {
  const hydrated = useHydrated();
  const [requestKey, setRequestKey] = useState(idempotencyKey);
  const [code, setCode] = useState("");
  const [requestState, requestAction, requestPending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await requestGuestCodeAction(previous, formData);
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        setRequestKey(crypto.randomUUID());
      }
      if (result.values?.challengeId) {
        setCode("");
      }
      return result;
    },
    initialActionState,
  );
  const [verifyState, verifyAction, verifyPending] = useActionState(
    verifyGuestCodeAction,
    initialActionState,
  );
  const requestedChallengeId = requestState.values?.challengeId ?? "";
  const challengeId = requestedChallengeId || (verifyState.values?.challengeId ?? "");
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 lg:grid-cols-2">
      <form
        action={requestAction}
        aria-busy={requestPending}
        className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6"
      >
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="idempotencyKey" value={requestKey} />
        <h2 className="text-xl font-semibold">1. Solicita tu código de verificación</h2>
        <p className="text-sm text-muted-foreground">
          Enviaremos un código al correo registrado en la compra. El enlace por sí solo no permite
          ver ni modificar la posventa.
        </p>
        <Button type="submit" disabled={!hydrated || requestPending} aria-busy={requestPending}>
          {requestPending ? "Solicitando…" : "Enviar código de acceso"}
        </Button>
        <FormMessage state={requestState} />
      </form>
      <form
        action={verifyAction}
        noValidate
        onSubmit={(event) => {
          const form = event.currentTarget;
          if (form.checkValidity()) return;
          event.preventDefault();
          form.querySelector<HTMLElement>(":invalid")?.focus();
        }}
        aria-busy={verifyPending}
        className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6"
      >
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="challengeId" value={challengeId} />
        <h2 className="text-xl font-semibold">2. Verifica el código</h2>
        <OtpCodeInput
          key={challengeId || "waiting"}
          id="guest-order-code"
          name="code"
          label="Código de seis dígitos"
          defaultValue={code}
          onValueChange={setCode}
          required
          disabled={verifyPending || !challengeId}
          error={verifyState.fieldErrors?.code?.[0]}
          description={
            challengeId
              ? "Puedes pegar los seis dígitos en la primera casilla."
              : "Solicita primero el código en el paso 1 para habilitar este campo."
          }
        />
        <Button
          type="submit"
          disabled={!hydrated || verifyPending || !challengeId}
          aria-busy={verifyPending}
        >
          {verifyPending ? "Verificando…" : "Acceder a posventa"}
        </Button>
        <FormMessage state={verifyState} />
      </form>
    </div>
  );
}
