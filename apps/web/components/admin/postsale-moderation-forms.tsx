"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  closeSupportAdminAction,
  moderateReviewAction,
  replySupportAdminAction,
  toggleReviewFeaturedAction,
  transitionReturnAction,
  transitionWarrantyAction,
} from "@/lib/actions/admin-postsale";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

type ReturnTransition = "APPROVE" | "REJECT" | "RECEIVE" | "COMPLETE" | "CANCEL";
type WarrantyTransition = "UNDER_REVIEW" | "APPROVE" | "REJECT" | "RESOLVE" | "CANCEL";

export const MODERATION_NOTE_MAX_LENGTH = 500;
export const SUPPORT_REPLY_MAX_LENGTH = 5000;

const forbiddenControlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const returnTransitionLabels: Record<ReturnTransition, string> = {
  APPROVE: "Aprobar devolución",
  REJECT: "Rechazar solicitud",
  RECEIVE: "Registrar recepción en bodega",
  COMPLETE: "Completar y cerrar caso",
  CANCEL: "Cancelar solicitud",
};

const warrantyTransitionLabels: Record<WarrantyTransition, string> = {
  UNDER_REVIEW: "Pasar a revisión técnica",
  APPROVE: "Aprobar garantía",
  REJECT: "Rechazar reclamación",
  RESOLVE: "Resolver y cerrar garantía",
  CANCEL: "Cancelar reclamación",
};

export function moderationNoteError(value: string, required = false): string | undefined {
  if (forbiddenControlCharacters.test(value)) {
    return "La nota contiene caracteres no permitidos.";
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? "Escribe una nota de al menos 10 caracteres." : undefined;
  }
  if (required && trimmed.length < 10) {
    return "La nota debe tener al menos 10 caracteres, sin contar espacios al inicio o al final.";
  }
  if (trimmed.length > MODERATION_NOTE_MAX_LENGTH) {
    return `La nota no puede superar ${MODERATION_NOTE_MAX_LENGTH} caracteres.`;
  }
  return undefined;
}

export function supportReplyError(value: string): string | undefined {
  if (forbiddenControlCharacters.test(value)) {
    return "La respuesta contiene caracteres no permitidos.";
  }
  const trimmed = value.trim();
  if (trimmed.length < 2) {
    return "Escribe una respuesta de al menos 2 caracteres.";
  }
  if (trimmed.length > SUPPORT_REPLY_MAX_LENGTH) {
    return `La respuesta no puede superar ${SUPPORT_REPLY_MAX_LENGTH} caracteres.`;
  }
  return undefined;
}

export function characterCountLabel(value: string, maximum: number): string {
  return `${value.length} de ${maximum} caracteres`;
}

function CharacterCounter({ id, value, maximum }: { id: string; value: string; maximum: number }) {
  return (
    <p id={id} className="text-right text-xs text-muted-foreground tabular-nums">
      {characterCountLabel(value, maximum)}
    </p>
  );
}

function ValidatedTextArea({
  id,
  name,
  label,
  value,
  maximum,
  required = false,
  minimumLength = 0,
  error,
  touched,
  disabled,
  hint,
  onChange,
  onBlur,
}: {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly maximum: number;
  readonly required?: boolean;
  readonly minimumLength?: number;
  readonly error: string | undefined;
  readonly touched: boolean;
  readonly disabled: boolean;
  readonly hint: string;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
}) {
  const visibleError = touched || value.length > 0 ? error : undefined;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const counterId = `${id}-count`;
  const describedBy = [hintId, visibleError ? errorId : null, counterId].filter(Boolean).join(" ");
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id}>
          {label}
          {required ? (
            <span className="text-destructive" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </Label>
        <CharacterCounter id={counterId} value={value} maximum={maximum} />
      </div>
      <Textarea
        id={id}
        name={name}
        value={value}
        rows={3}
        required={required}
        minLength={required ? minimumLength : undefined}
        maxLength={maximum}
        disabled={disabled}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onInvalid={onBlur}
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        {hint}
      </p>
      {visibleError ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

function submitIfValid(
  event: FormEvent<HTMLFormElement>,
  pending: boolean,
  error: string | undefined,
  markTouched: () => void,
  focusFieldId: string,
  dispatch: (formData: FormData) => void,
): void {
  event.preventDefault();
  if (pending) return;
  if (error) {
    markTouched();
    window.requestAnimationFrame(() => document.getElementById(focusFieldId)?.focus());
    return;
  }
  const formData = new FormData(event.currentTarget);
  startTransition(() => dispatch(formData));
}

export function ReturnModerationForm({
  id,
  version,
  kind,
  hasLinkedRefund = false,
  canRefund,
  transitions,
  blockedHint,
  orderHref,
}: {
  readonly id: string;
  readonly version: number;
  readonly kind: "REFUND" | "EXCHANGE";
  readonly hasLinkedRefund?: boolean;
  readonly canRefund: boolean;
  readonly transitions: readonly ReturnTransition[];
  readonly blockedHint?: string | undefined;
  readonly orderHref?: string | undefined;
}) {
  const hydrated = useHydrated();
  const available = transitions.filter(
    (transition) =>
      (transition !== "APPROVE" || kind === "EXCHANGE" || canRefund) &&
      (transition !== "CANCEL" || !hasLinkedRefund || canRefund),
  );
  const [selectedTransition, setSelectedTransition] = useState<ReturnTransition | "">(
    available[0] ?? "",
  );
  const [note, setNote] = useState("");
  const [noteTouched, setNoteTouched] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    readonly formData: FormData;
    readonly transition: ReturnTransition;
  } | null>(null);
  const activeTransition =
    selectedTransition && available.includes(selectedTransition)
      ? selectedTransition
      : (available[0] ?? "");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await transitionReturnAction(previous, formData);
      if (result.status === "success") {
        setNote("");
        setNoteTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  if (available.length === 0) {
    if (!blockedHint) return null;
    return (
      <p
        role="status"
        className="rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground"
      >
        {blockedHint}{" "}
        {orderHref ? (
          <Link href={orderHref} className="font-medium text-primary underline underline-offset-4">
            Abrir pedido
          </Link>
        ) : null}
      </p>
    );
  }
  const noteRequired = activeTransition === "COMPLETE";
  const noteError = moderationNoteError(note, noteRequired);
  const noteId = `return-note-${id}`;
  const labelForTransition = (transition: ReturnTransition) =>
    transition === "APPROVE" && kind === "EXCHANGE"
      ? "Aprobar cambio"
      : returnTransitionLabels[transition];
  const needsConfirm = (transition: ReturnTransition) =>
    transition === "REJECT" ||
    transition === "CANCEL" ||
    transition === "COMPLETE" ||
    (transition === "APPROVE" && kind === "REFUND");
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        if (activeTransition && needsConfirm(activeTransition)) {
          event.preventDefault();
          if (!hydrated || pending) return;
          if (noteError) {
            setNoteTouched(true);
            document.getElementById(noteId)?.focus();
            return;
          }
          setPendingConfirm({
            formData: new FormData(event.currentTarget),
            transition: activeTransition,
          });
          return;
        }
        submitIfValid(event, pending, noteError, () => setNoteTouched(true), noteId, action);
      }}
      aria-busy={pending}
      aria-label="Moderar devolución o cambio"
      className="space-y-4 rounded-xl border border-border bg-card p-4"
    >
      <input type="hidden" name="returnRequestId" value={id} />
      <input type="hidden" name="expectedVersion" value={version} />
      <div>
        <p className="text-sm font-semibold text-foreground">Decisión operativa</p>
        <p className="mt-1 text-xs text-muted-foreground">
          La transición se registra con MFA reciente y auditoría.
        </p>
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(13rem,0.7fr)_minmax(0,1.3fr)]">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`return-transition-${id}`}>Transición con MFA</Label>
          <Select
            id={`return-transition-${id}`}
            name="transition"
            value={activeTransition}
            onChange={(event) => {
              const nextTransition = event.target.value as ReturnTransition;
              setSelectedTransition(nextTransition);
            }}
            className="disabled:opacity-50"
            disabled={pending}
          >
            {available.map((transition) => (
              <option key={transition} value={transition}>
                {labelForTransition(transition)}
              </option>
            ))}
          </Select>
        </div>
        <ValidatedTextArea
          id={noteId}
          name="note"
          label="Nota de resolución"
          value={note}
          maximum={MODERATION_NOTE_MAX_LENGTH}
          required={noteRequired}
          minimumLength={10}
          error={noteError}
          touched={noteTouched}
          disabled={pending}
          hint={
            noteRequired
              ? "Obligatoria para cerrar el caso. Resume la verificación y la decisión."
              : "Opcional. Registra el criterio operativo sin datos personales innecesarios."
          }
          onChange={setNote}
          onBlur={() => setNoteTouched(true)}
        />
      </div>
      <Button
        type="submit"
        size="sm"
        disabled={!hydrated || pending || (note.length > 0 && Boolean(noteError))}
      >
        {pending ? "Aplicando…" : "Aplicar transición"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingConfirm(null);
        }}
        title={
          pendingConfirm
            ? `Confirmar: ${labelForTransition(pendingConfirm.transition)}`
            : "Confirmar transición"
        }
        description={
          pendingConfirm?.transition === "APPROVE"
            ? "Esta acción aprueba la devolución y genera el reembolso vinculado en la misma transacción con auditoría y MFA."
            : pendingConfirm?.transition === "CANCEL"
              ? "Se cancelará la solicitud de forma irreversible y, si existe un reembolso pendiente sin procesar, también se cancelará."
              : pendingConfirm?.transition === "REJECT"
                ? "Se rechazará la solicitud de forma definitiva con registro de auditoría."
                : "Se cerrará definitivamente el caso de devolución o cambio."
        }
        confirmLabel={pendingConfirm ? labelForTransition(pendingConfirm.transition) : "Confirmar"}
        tone={
          pendingConfirm?.transition === "REJECT" || pendingConfirm?.transition === "CANCEL"
            ? "destructive"
            : "primary"
        }
        busy={pending}
        onConfirm={() => {
          if (!pendingConfirm || pending) return;
          const nextFormData = pendingConfirm.formData;
          setPendingConfirm(null);
          startTransition(() => action(nextFormData));
        }}
      />
    </form>
  );
}

export function WarrantyModerationForm({
  id,
  version,
  remedy,
  hasLinkedRefund = false,
  canRefund,
  transitions,
  blockedHint,
  orderHref,
}: {
  readonly id: string;
  readonly version: number;
  readonly remedy: "REFUND" | "REPAIR" | "REPLACEMENT";
  readonly hasLinkedRefund?: boolean;
  readonly canRefund: boolean;
  readonly transitions: readonly WarrantyTransition[];
  readonly blockedHint?: string | undefined;
  readonly orderHref?: string | undefined;
}) {
  const hydrated = useHydrated();
  const available = transitions.filter(
    (transition) =>
      (transition !== "APPROVE" || remedy !== "REFUND" || canRefund) &&
      (transition !== "CANCEL" || !hasLinkedRefund || canRefund),
  );
  const [selectedTransition, setSelectedTransition] = useState<WarrantyTransition | "">(
    available[0] ?? "",
  );
  const [note, setNote] = useState("");
  const [noteTouched, setNoteTouched] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    readonly formData: FormData;
    readonly transition: WarrantyTransition;
  } | null>(null);
  const activeTransition =
    selectedTransition && available.includes(selectedTransition)
      ? selectedTransition
      : (available[0] ?? "");
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await transitionWarrantyAction(previous, formData);
      if (result.status === "success") {
        setNote("");
        setNoteTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  if (available.length === 0) {
    if (!blockedHint) return null;
    return (
      <p
        role="status"
        className="rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground"
      >
        {blockedHint}{" "}
        {orderHref ? (
          <Link href={orderHref} className="font-medium text-primary underline underline-offset-4">
            Abrir pedido
          </Link>
        ) : null}
      </p>
    );
  }
  const noteRequired = activeTransition === "RESOLVE";
  const noteError = moderationNoteError(note, noteRequired);
  const noteId = `warranty-note-${id}`;
  const needsConfirm = (transition: WarrantyTransition) =>
    transition === "REJECT" ||
    transition === "CANCEL" ||
    transition === "RESOLVE" ||
    (transition === "APPROVE" && remedy === "REFUND");
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        if (activeTransition && needsConfirm(activeTransition)) {
          event.preventDefault();
          if (!hydrated || pending) return;
          if (noteError) {
            setNoteTouched(true);
            document.getElementById(noteId)?.focus();
            return;
          }
          setPendingConfirm({
            formData: new FormData(event.currentTarget),
            transition: activeTransition,
          });
          return;
        }
        submitIfValid(event, pending, noteError, () => setNoteTouched(true), noteId, action);
      }}
      aria-busy={pending}
      aria-label="Moderar garantía"
      className="space-y-4 rounded-xl border border-border bg-card p-4"
    >
      <input type="hidden" name="warrantyClaimId" value={id} />
      <input type="hidden" name="expectedVersion" value={version} />
      <div>
        <p className="text-sm font-semibold text-foreground">Decisión técnica</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Verifica el serial y la solución antes de cambiar el estado.
        </p>
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(13rem,0.7fr)_minmax(0,1.3fr)]">
        <div className="min-w-0 space-y-2">
          <Label htmlFor={`warranty-transition-${id}`}>Transición con MFA</Label>
          <Select
            id={`warranty-transition-${id}`}
            name="transition"
            value={activeTransition}
            onChange={(event) => {
              const nextTransition = event.target.value as WarrantyTransition;
              setSelectedTransition(nextTransition);
            }}
            className="disabled:opacity-50"
            disabled={pending}
          >
            {available.map((transition) => (
              <option key={transition} value={transition}>
                {warrantyTransitionLabels[transition]}
              </option>
            ))}
          </Select>
        </div>
        <ValidatedTextArea
          id={noteId}
          name="note"
          label="Nota de resolución"
          value={note}
          maximum={MODERATION_NOTE_MAX_LENGTH}
          required={noteRequired}
          minimumLength={10}
          error={noteError}
          touched={noteTouched}
          disabled={pending}
          hint={
            noteRequired
              ? "Obligatoria para resolver la garantía. Describe la solución verificada."
              : "Opcional. Registra el criterio técnico sin datos personales innecesarios."
          }
          onChange={setNote}
          onBlur={() => setNoteTouched(true)}
        />
      </div>
      <Button
        type="submit"
        size="sm"
        disabled={!hydrated || pending || (note.length > 0 && Boolean(noteError))}
      >
        {pending ? "Aplicando…" : "Aplicar transición"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingConfirm(null);
        }}
        title={
          pendingConfirm
            ? `Confirmar: ${warrantyTransitionLabels[pendingConfirm.transition]}`
            : "Confirmar transición"
        }
        description={
          pendingConfirm?.transition === "APPROVE"
            ? "Se aprobará la garantía y se creará el reembolso vinculado en la misma transacción con auditoría y MFA."
            : pendingConfirm?.transition === "CANCEL"
              ? "Se cancelará la reclamación de forma irreversible y cualquier reembolso pendiente sin procesar."
              : pendingConfirm?.transition === "REJECT"
                ? "Se rechazará la reclamación de garantía de forma definitiva."
                : "Se cerrará la garantía de forma definitiva y, si aplica reemplazo o reembolso, el serial pasará a devuelto."
        }
        confirmLabel={
          pendingConfirm ? warrantyTransitionLabels[pendingConfirm.transition] : "Confirmar"
        }
        tone={
          pendingConfirm?.transition === "REJECT" || pendingConfirm?.transition === "CANCEL"
            ? "destructive"
            : "primary"
        }
        busy={pending}
        onConfirm={() => {
          if (!pendingConfirm || pending) return;
          const nextFormData = pendingConfirm.formData;
          setPendingConfirm(null);
          startTransition(() => action(nextFormData));
        }}
      />
    </form>
  );
}

export function SupportAdminForm({
  id,
  version,
  idempotencyKey,
  canReply = true,
  canClose,
}: {
  readonly id: string;
  readonly version: number;
  readonly idempotencyKey: string;
  readonly canReply?: boolean;
  readonly canClose: boolean;
}) {
  const hydrated = useHydrated();
  const [body, setBody] = useState("");
  const [bodyTouched, setBodyTouched] = useState(false);
  const [status, setStatus] = useState("IN_PROGRESS");
  const [currentKey, setCurrentKey] = useState(idempotencyKey);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await replySupportAdminAction(previous, formData);
      if (result.status === "success") {
        setBody("");
        setBodyTouched(false);
        setStatus("IN_PROGRESS");
        setCurrentKey(crypto.randomUUID());
      }
      return result;
    },
    initialActionState,
  );
  const [closeState, closeAction, closePending] = useActionState(
    closeSupportAdminAction,
    initialActionState,
  );
  const [pendingCloseFormData, setPendingCloseFormData] = useState<FormData | null>(null);
  if (!canReply && !canClose) return null;
  const bodyError = supportReplyError(body);
  const replyId = `admin-reply-${id}`;
  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-4">
      {canReply ? (
        <form
          method="post"
          noValidate
          onSubmit={(event) =>
            submitIfValid(event, pending, bodyError, () => setBodyTouched(true), replyId, action)
          }
          aria-busy={pending}
          aria-label="Responder PQR"
          className="space-y-4"
        >
          <input type="hidden" name="ticketId" value={id} />
          <input type="hidden" name="expectedVersion" value={version} />
          <input type="hidden" name="idempotencyKey" value={currentKey} />
          <ValidatedTextArea
            id={replyId}
            name="body"
            label="Respuesta al cliente"
            value={body}
            maximum={SUPPORT_REPLY_MAX_LENGTH}
            required
            minimumLength={2}
            error={bodyError}
            touched={bodyTouched}
            disabled={pending}
            hint="Será visible para el cliente. Responde con pasos claros y evita datos personales innecesarios."
            onChange={setBody}
            onBlur={() => setBodyTouched(true)}
          />
          <div className="space-y-2 sm:max-w-sm">
            <Label htmlFor={`admin-ticket-status-${id}`}>Nuevo estado</Label>
            <Select
              id={`admin-ticket-status-${id}`}
              name="status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="disabled:opacity-50"
              disabled={pending}
            >
              <option value="IN_PROGRESS">En gestión</option>
              <option value="WAITING_CUSTOMER">Esperando cliente</option>
              <option value="RESOLVED">Resuelta</option>
            </Select>
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={!hydrated || pending || (body.length > 0 && Boolean(bodyError))}
          >
            {pending ? "Respondiendo…" : "Responder con MFA"}
          </Button>
          <FormMessage state={state} />
        </form>
      ) : null}
      {canClose ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || closePending) return;
            setPendingCloseFormData(new FormData(event.currentTarget));
          }}
          aria-busy={closePending}
          className="space-y-2"
        >
          <input type="hidden" name="ticketId" value={id} />
          <input type="hidden" name="expectedVersion" value={version} />
          <Button type="submit" variant="outline" size="sm" disabled={!hydrated || closePending}>
            {closePending ? "Cerrando…" : "Cerrar PQR resuelta"}
          </Button>
          <FormMessage state={closeState} />
          <AdminConfirmDialog
            open={pendingCloseFormData !== null}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setPendingCloseFormData(null);
            }}
            title="Confirmar cierre definitivo de PQR"
            description="Una vez cerrada, la PQR queda inmutable y no admitirá más respuestas del cliente ni del equipo de soporte."
            confirmLabel="Cerrar PQR definitivamente"
            tone="destructive"
            busy={closePending}
            onConfirm={() => {
              if (!pendingCloseFormData || closePending) return;
              const nextFormData = pendingCloseFormData;
              setPendingCloseFormData(null);
              startTransition(() => closeAction(nextFormData));
            }}
          />
        </form>
      ) : null}
    </div>
  );
}

export function ReviewModerationForm({
  id,
  expectedUpdatedAt,
  currentStatus,
  currentFeatured,
}: {
  readonly id: string;
  readonly expectedUpdatedAt: string;
  readonly currentStatus: "PENDING" | "PUBLISHED" | "REJECTED";
  readonly currentFeatured: boolean;
}) {
  const hydrated = useHydrated();
  const [status, setStatus] = useState("PUBLISHED");
  const [prevFeatured, setPrevFeatured] = useState(currentFeatured);
  const [featured, setFeatured] = useState(currentFeatured);
  if (prevFeatured !== currentFeatured) {
    setPrevFeatured(currentFeatured);
    setFeatured(currentFeatured);
  }
  const [note, setNote] = useState("");
  const [noteTouched, setNoteTouched] = useState(false);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await moderateReviewAction(previous, formData);
      if (result.status === "success") {
        setNote("");
        setNoteTouched(false);
      }
      return result;
    },
    initialActionState,
  );
  const [featuredState, featuredAction, featuredPending] = useActionState(
    toggleReviewFeaturedAction,
    initialActionState,
  );
  const [pendingRejectFormData, setPendingRejectFormData] = useState<FormData | null>(null);
  const noteRequired = status === "REJECTED";
  const noteError = moderationNoteError(note, noteRequired);
  const noteId = `review-note-${id}`;
  const interactionPending = pending || featuredPending;
  return (
    <div className="space-y-4">
      {currentStatus === "PUBLISHED" ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (interactionPending) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => featuredAction(formData));
          }}
          aria-busy={interactionPending}
          className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/40 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
        >
          <input type="hidden" name="reviewId" value={id} />
          <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
          <input type="hidden" name="featured" value={currentFeatured ? "false" : "true"} />
          <span className="min-w-0 text-sm font-medium text-foreground sm:flex-1">
            {currentFeatured
              ? "Esta reseña aparece destacada en el Home."
              : "Reseña publicada estándar. Puedes destacarla en el Home."}
          </span>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className="self-start sm:self-auto"
            disabled={!hydrated || interactionPending}
          >
            {featuredPending
              ? "Actualizando…"
              : currentFeatured
                ? "Quitar de destacadas (MFA)"
                : "Destacar en Home (MFA)"}
          </Button>
          <div className="w-full">
            <FormMessage state={featuredState} />
          </div>
        </form>
      ) : null}

      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          if (status === "REJECTED") {
            event.preventDefault();
            if (!hydrated || interactionPending) return;
            if (noteError) {
              setNoteTouched(true);
              document.getElementById(noteId)?.focus();
              return;
            }
            setPendingRejectFormData(new FormData(event.currentTarget));
            return;
          }
          submitIfValid(
            event,
            interactionPending,
            noteError,
            () => setNoteTouched(true),
            noteId,
            action,
          );
        }}
        aria-busy={interactionPending}
        aria-label="Moderar reseña"
        className="space-y-4 rounded-xl border border-border bg-card p-4"
      >
        <input type="hidden" name="reviewId" value={id} />
        <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
        <input
          type="hidden"
          name="featured"
          value={status === "PUBLISHED" && featured ? "true" : "false"}
        />
        <div>
          <p className="text-sm font-semibold text-foreground">Decisión de moderación</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Comprueba el contenido y su compra entregada antes de publicar.
          </p>
        </div>
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(12rem,0.55fr)_minmax(0,1.45fr)]">
          <div className="min-w-0 space-y-2">
            <Label htmlFor={`review-status-${id}`}>Decisión con MFA</Label>
            <Select
              id={`review-status-${id}`}
              name="status"
              value={status}
              onChange={(event) => {
                const nextStatus = event.target.value;
                setStatus(nextStatus);
                if (nextStatus === "REJECTED") {
                  setFeatured(false);
                }
              }}
              className="disabled:opacity-50"
              disabled={interactionPending}
            >
              <option value="PUBLISHED">Publicar</option>
              <option value="REJECTED">Rechazar</option>
            </Select>
          </div>
          <ValidatedTextArea
            id={noteId}
            name="note"
            label="Nota de moderación"
            value={note}
            maximum={MODERATION_NOTE_MAX_LENGTH}
            required={noteRequired}
            minimumLength={10}
            error={noteError}
            touched={noteTouched}
            disabled={interactionPending}
            hint={
              noteRequired
                ? "Obligatoria al rechazar. Explica el criterio sin exponer datos del comprador."
                : "Opcional al publicar. Registra la verificación realizada."
            }
            onChange={setNote}
            onBlur={() => setNoteTouched(true)}
          />
        </div>
        {status === "PUBLISHED" ? (
          <label className="flex min-h-10 items-start gap-2 text-sm font-medium sm:items-center">
            <input
              type="checkbox"
              checked={featured}
              onChange={(event) => setFeatured(event.target.checked)}
              disabled={interactionPending}
              className="mt-1 size-4 shrink-0 accent-primary sm:mt-0"
            />
            Destacar en la sección de reseñas del Home
          </label>
        ) : null}
        <Button
          type="submit"
          size="sm"
          disabled={!hydrated || interactionPending || (note.length > 0 && Boolean(noteError))}
        >
          {pending ? "Moderando…" : "Aplicar decisión"}
        </Button>
        <FormMessage state={state} />
        <AdminConfirmDialog
          open={pendingRejectFormData !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingRejectFormData(null);
          }}
          title="Confirmar rechazo de reseña"
          description="La reseña dejará de mostrarse en la ficha del producto, en el Home y en la calificación agregada."
          confirmLabel="Rechazar reseña"
          tone="destructive"
          busy={pending}
          onConfirm={() => {
            if (!pendingRejectFormData || interactionPending) return;
            const nextFormData = pendingRejectFormData;
            setPendingRejectFormData(null);
            startTransition(() => action(nextFormData));
          }}
        />
      </form>
    </div>
  );
}
