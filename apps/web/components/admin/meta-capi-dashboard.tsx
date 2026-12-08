"use client";

import { formatCopCents } from "@mundonettech/core";
import type { MetaCapiEventStatus } from "@mundonettech/db";
import type { MetaCapiEventView } from "@mundonettech/integrations";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminConfirmDialog, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { reconcileMetaCapiAction } from "@/lib/actions/admin-meta-capi";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

async function reconcileMetaCapiWithReauth(
  previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await reconcileMetaCapiAction(previous, formData);
  if (result.mfaStale) {
    requestAdminMfaReauth();
  }
  return result;
}

const eventNameLabels: Readonly<Record<MetaCapiEventView["eventName"], string>> = {
  PURCHASE: "Compra",
};

const statusLabels: Record<MetaCapiEventStatus, string> = {
  PENDING: "Pendiente",
  DISPATCHING: "Despachando",
  SENT: "Recibido por Meta",
  SKIPPED: "Descartado sin envío",
  FAILED: "Fallo determinista",
  UNCERTAIN: "Resultado incierto",
};

const failureLabels: Readonly<Record<string, string>> = {
  NO_CONSENT: "Consentimiento ausente o revocado",
  RECONCILED_NOT_SENT: "Descartado en conciliación sin envío",
  EVENT_EXPIRED: "Evento fuera de la ventana admitida",
  EVENT_IN_FUTURE: "Fecha del evento inválida",
  PROVIDER_RATE_LIMITED: "Límite de tasa del proveedor",
  PROVIDER_UNCERTAIN: "Meta no confirmó el resultado",
  INVALID_PROVIDER_RESPONSE: "Respuesta de Meta inválida o incompleta",
  CREDENTIAL_REJECTED: "Meta rechazó la credencial",
  CREDENTIAL_REVOKED: "Credencial revocada",
  CREDENTIAL_IDENTITY_CHANGED: "La identidad de la credencial cambió",
  PAYLOAD_REJECTED: "Meta rechazó la solicitud",
  REQUEST_HASH_MISMATCH: "La solicitud sellada no coincide",
  REQUEST_INVALID: "La solicitud persistida no es válida",
  CLAIM_EXPIRED: "El reclamo expiró sin confirmación",
  OUTBOX_RETRY_EXHAUSTED: "El proceso agotó los reintentos de despacho",
};

function formatFailureLabel(code: string): string {
  return Object.hasOwn(failureLabels, code)
    ? failureLabels[code]!
    : "Resultado no confirmado por el proveedor";
}

type ReconcileResolution = "CONFIRMED_SENT" | "RETRY" | "DISCARD";

const resolutionConfirmCopy: Readonly<
  Record<
    ReconcileResolution,
    {
      readonly title: string;
      readonly description: string;
      readonly confirmLabel: string;
      readonly tone: "primary" | "destructive";
    }
  >
> = {
  CONFIRMED_SENT: {
    title: "Confirmar recepción en Meta",
    description:
      "El evento se cerrará como recibido por Meta con la referencia ingresada y se purgarán sus hashes de coincidencia.",
    confirmLabel: "Confirmar recepción",
    tone: "primary",
  },
  RETRY: {
    title: "Autorizar reintento de evento Meta CAPI",
    description:
      "El evento volverá a la cola con el mismo identificador y solicitud sellada para evitar duplicados.",
    confirmLabel: "Confirmar reintento",
    tone: "primary",
  },
  DISCARD: {
    title: "Descartar evento Meta CAPI",
    description:
      "El evento se cerrará sin reenvío a Meta y se purgarán sus hashes de coincidencia.",
    confirmLabel: "Confirmar descarte",
    tone: "destructive",
  },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

const statusToneByMetaStatus = {
  PENDING: "warning",
  DISPATCHING: "info",
  SENT: "success",
  SKIPPED: "neutral",
  FAILED: "destructive",
  UNCERTAIN: "warning",
} as const;

const reconcileReferencePattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,127}$/;

function validateReconcileReference(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Ingresa la referencia de conciliación.";
  if (trimmed.length < 3 || trimmed.length > 128) {
    return "La referencia debe tener entre 3 y 128 caracteres.";
  }
  if (!reconcileReferencePattern.test(trimmed)) {
    return "Usa solo letras, números y . _ : / -, comenzando con letra o número.";
  }
  return undefined;
}

function ReconcileForm({ event }: { readonly event: MetaCapiEventView }) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(reconcileMetaCapiWithReauth, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const pendingFormDataRef = useRef<FormData | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const defaultResolution: ReconcileResolution =
    event.status === "UNCERTAIN" ? "CONFIRMED_SENT" : event.retryable ? "RETRY" : "DISCARD";
  const [resolution, setResolution] = useState<ReconcileResolution>(defaultResolution);
  const [reference, setReference] = useState<string>(state.values?.reference ?? "");
  const [referenceTouched, setReferenceTouched] = useState(false);
  const referenceError =
    referenceTouched || reference.length > 0 ? validateReconcileReference(reference) : undefined;
  const referenceDescribedBy = referenceError
    ? `reference-help-${event.id} reference-error-${event.id}`
    : `reference-help-${event.id}`;
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setReference("");
      setReferenceTouched(false);
    }
  }, [state]);
  const confirmCopy = resolutionConfirmCopy[resolution];
  return (
    <>
      <form
        ref={formRef}
        method="post"
        noValidate
        onSubmit={(submitEvent) => {
          submitEvent.preventDefault();
          if (!hydrated || pending) return;
          setReferenceTouched(true);
          const trimmed = reference.trim();
          if (trimmed !== reference) {
            setReference(trimmed);
          }
          const validationError = validateReconcileReference(trimmed);
          if (validationError) {
            window.requestAnimationFrame(() => {
              referenceInputRef.current?.focus();
            });
            return;
          }
          const formData = new FormData(submitEvent.currentTarget);
          formData.set("reference", trimmed);
          pendingFormDataRef.current = formData;
          setConfirmOpen(true);
        }}
        className="mt-4 space-y-3 rounded-lg bg-secondary/40 p-4"
        aria-busy={pending}
      >
        <input type="hidden" name="metaEventId" value={event.id} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-start">
          <div className="space-y-2">
            <Label htmlFor={`resolution-${event.id}`}>Resolución</Label>
            <Select
              id={`resolution-${event.id}`}
              name="resolution"
              value={resolution}
              onChange={(changeEvent) => {
                const next = changeEvent.target.value;
                if (next === "CONFIRMED_SENT" || next === "RETRY" || next === "DISCARD") {
                  setResolution(next);
                }
              }}
              disabled={pending}
            >
              {event.status === "UNCERTAIN" ? (
                <option value="CONFIRMED_SENT">Confirmar recepción</option>
              ) : null}
              {event.retryable ? <option value="RETRY">Autorizar reintento idéntico</option> : null}
              <option value="DISCARD">Descartar sin reenvío</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`reference-${event.id}`}>Referencia de conciliación</Label>
            <Input
              ref={referenceInputRef}
              id={`reference-${event.id}`}
              name="reference"
              value={reference}
              onChange={(changeEvent) => setReference(changeEvent.target.value)}
              onBlur={() => {
                setReference((current) => current.trim());
                setReferenceTouched(true);
              }}
              onInvalid={() => setReferenceTouched(true)}
              minLength={3}
              maxLength={128}
              pattern="[A-Za-z0-9][A-Za-z0-9._:\/\-]{2,127}"
              autoComplete="off"
              required
              disabled={pending}
              aria-invalid={referenceError ? true : undefined}
              aria-describedby={referenceDescribedBy}
            />
            <p id={`reference-help-${event.id}`} className="text-xs text-muted-foreground">
              ID de evidencia del administrador de eventos de Meta o del caso operativo, sin datos
              personales.
            </p>
            {referenceError ? (
              <p
                id={`reference-error-${event.id}`}
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {referenceError}
              </p>
            ) : null}
          </div>
          <Button
            type="submit"
            variant="outline"
            disabled={!hydrated || pending}
            className="sm:mt-7"
          >
            {pending ? "Conciliando…" : "Conciliar con MFA"}
          </Button>
        </div>
        <FormMessage state={state} />
      </form>
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) pendingFormDataRef.current = null;
          setConfirmOpen(nextOpen);
        }}
        title={confirmCopy.title}
        description={confirmCopy.description}
        confirmLabel={confirmCopy.confirmLabel}
        tone={confirmCopy.tone}
        busy={pending}
        onConfirm={() => {
          const data = pendingFormDataRef.current;
          pendingFormDataRef.current = null;
          setConfirmOpen(false);
          if (data) startTransition(() => action(data));
        }}
      />
    </>
  );
}

export function MetaCapiDashboard({
  events,
  canWrite,
}: {
  readonly events: readonly MetaCapiEventView[];
  readonly canWrite: boolean;
}) {
  if (events.length === 0) {
    return (
      <AdminEmptyState
        title="Todavía no hay eventos Meta CAPI"
        description="Los eventos de compra aparecerán después de un pago confirmado con consentimiento publicitario vigente y una credencial Meta activa."
      />
    );
  }
  return (
    <ul className="space-y-4">
      {events.map((event) => (
        <li key={event.id} className="rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-semibold">
                {eventNameLabels[event.eventName]} · {event.orderNumber}
              </h3>
              <p className="mt-1 text-xs break-all text-muted-foreground">
                ID de evento: {event.eventId}
              </p>
            </div>
            <AdminStatusBadge
              label={statusLabels[event.status]}
              tone={statusToneByMetaStatus[event.status]}
              dot
            />
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-muted-foreground">Fecha del evento</dt>
              <dd className="mt-1">{dateFormatter.format(new Date(event.eventTime))}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Valor</dt>
              <dd className="mt-1 font-mono tabular-nums">
                {formatCopCents(BigInt(event.valueCents))}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Intentos / revisión</dt>
              <dd className="mt-1 font-mono tabular-nums">
                {event.attempts} / {event.version}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Resultado</dt>
              <dd className="mt-1 break-words">
                {event.failureCode
                  ? formatFailureLabel(event.failureCode)
                  : event.sentAt
                    ? dateFormatter.format(new Date(event.sentAt))
                    : "Sin resultado todavía"}
              </dd>
            </div>
          </dl>
          {event.providerTraceId || event.reconciliationReference ? (
            <p className="mt-3 text-xs break-all text-muted-foreground">
              {event.providerTraceId ? `Trazabilidad Meta: ${event.providerTraceId}` : null}
              {event.providerTraceId && event.reconciliationReference ? " · " : null}
              {event.reconciliationReference
                ? `Conciliación: ${event.reconciliationReference}`
                : null}
            </p>
          ) : null}
          {canWrite && event.reconcilable ? (
            <ReconcileForm key={`${event.id}:${event.version}:${event.status}`} event={event} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
