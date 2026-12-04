"use client";

import { formatCopCents } from "@mundonettech/core";
import type { MetaCapiEventStatus } from "@mundonettech/db";
import type { MetaCapiEventView } from "@mundonettech/integrations";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { reconcileMetaCapiAction } from "@/lib/actions/admin-meta-capi";
import { initialActionState, type ActionState } from "@/lib/action-state";

const statusLabels: Record<MetaCapiEventStatus, string> = {
  PENDING: "Pendiente",
  DISPATCHING: "Despachando",
  SENT: "Recibido por Meta",
  SKIPPED: "Descartado sin envío",
  FAILED: "Fallo determinista",
  UNCERTAIN: "Resultado incierto",
};

const failureLabels: Record<string, string> = {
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
  const [state, action, pending] = useActionState(reconcileMetaCapiAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const defaultResolution =
    event.status === "UNCERTAIN" ? "CONFIRMED_SENT" : event.retryable ? "RETRY" : "DISCARD";
  const [resolution, setResolution] = useState<string>(defaultResolution);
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
  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(submitEvent) => {
        submitEvent.preventDefault();
        if (pending) return;
        setReferenceTouched(true);
        const validationError = validateReconcileReference(reference);
        if (validationError || !submitEvent.currentTarget.checkValidity()) {
          window.requestAnimationFrame(() => {
            referenceInputRef.current?.focus();
          });
          return;
        }
        const formData = new FormData(submitEvent.currentTarget);
        startTransition(() => action(formData));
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
            onChange={(changeEvent) => setResolution(changeEvent.target.value)}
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
            onBlur={() => setReferenceTouched(true)}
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
        <Button type="submit" variant="outline" disabled={pending} className="sm:mt-7">
          {pending ? "Conciliando…" : "Conciliar con MFA"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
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
                {event.eventName} · {event.orderNumber}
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
                  ? (failureLabels[event.failureCode] ?? event.failureCode)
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
          {canWrite && event.reconcilable ? <ReconcileForm event={event} /> : null}
        </li>
      ))}
    </ul>
  );
}
