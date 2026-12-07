"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";

import {
  InlineField,
  InlineTextarea,
  submitValidatedForm,
} from "@/components/admin/crm-b2b-fields";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, StrictIntegerInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  cancelB2bProposalAction,
  closeB2bOpportunityAction,
  createB2bProposalAction,
  issueB2bProposalAction,
  runB2bCopilotAction,
  type B2bIssueActionState,
} from "@/lib/actions/admin-b2b";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { proposalExpiryError, skuFieldError } from "@/lib/crm-b2b-validation";
import { useHydrated } from "@/lib/use-hydrated";

export function B2bProposalBuilder({
  opportunityId,
  expectedVersion,
  defaultExpiry,
}: {
  readonly opportunityId: string;
  readonly expectedVersion: number;
  readonly defaultExpiry: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createB2bProposalAction, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const initialRowId = useId();
  const [rows, setRows] = useState(() => [
    { id: initialRowId, sku: "", quantity: "1", unitPrice: "" },
  ]);
  useEffect(() => {
    if (state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setRows([{ id: crypto.randomUUID(), sku: "", quantity: "1", unitPrice: "" }]);
    }
  }, [state]);
  function update(id: string, field: "sku" | "quantity" | "unitPrice", value: string) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      className="min-w-0 space-y-5"
      aria-busy={pending}
    >
      <input type="hidden" name="opportunityId" value={opportunityId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      <div className="space-y-4">
        <div className="hidden gap-3 text-sm font-medium lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_12rem_auto]">
          <span>SKU</span>
          <span>Cantidad</span>
          <span>Precio unitario COP</span>
          <span className="sr-only">Acciones</span>
        </div>
        {rows.map((row, index) => (
          <div
            key={row.id}
            className="grid min-w-0 items-start gap-4 rounded-lg border border-border p-4 lg:grid-cols-[minmax(0,1fr)_9.5rem_12rem_auto]"
          >
            <InlineField
              id={`proposal-sku-${row.id}`}
              name="sku"
              label={`SKU ${index + 1}`}
              defaultValue={row.sku}
              onValueChange={(value) => update(row.id, "sku", value)}
              maxLength={64}
              disabled={pending}
              required
              validator={skuFieldError}
              normalizeOnBlur={(value) => value.trim().toUpperCase()}
            />
            <StrictIntegerInput
              id={`proposal-quantity-${row.id}`}
              name="quantity"
              label="Cantidad"
              defaultValue={row.quantity}
              onValueChange={(value) => update(row.id, "quantity", value)}
              min={1}
              max={100000}
              suffix="unidades"
              disabled={pending}
              required
            />
            <CopCurrencyInput
              id={`proposal-price-${row.id}`}
              name="unitPrice"
              label="Precio unitario (COP, opcional)"
              defaultValue={row.unitPrice}
              onValueChange={(value) => update(row.id, "unitPrice", value)}
              description="Déjalo vacío para usar la lista asignada o el catálogo."
              optional
              disabled={pending}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full lg:mt-6 lg:w-auto"
              aria-label={`Eliminar fila ${index + 1}`}
              onClick={() =>
                setRows((current) => current.filter((candidate) => candidate.id !== row.id))
              }
              disabled={pending || rows.length === 1}
            >
              Eliminar
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          setRows((current) => [
            ...current,
            { id: crypto.randomUUID(), sku: "", quantity: "1", unitPrice: "" },
          ])
        }
        disabled={pending || rows.length >= 100}
      >
        Añadir otra variante
      </Button>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <InlineField
          id="proposal-expiry"
          name="expiresAt"
          label="Vigencia hasta (hora de Colombia)"
          type="datetime-local"
          defaultValue={state.values?.expiresAt ?? defaultExpiry}
          description="Debe ser más de una hora y máximo 30 días posterior al momento actual."
          disabled={pending}
          required
          validator={(value) => proposalExpiryError(value)}
          className="sm:col-span-2"
        />
        <InlineTextarea
          id="proposal-commercial-notes"
          name="commercialNotes"
          label="Condiciones comerciales (opcional)"
          defaultValue={state.values?.commercialNotes}
          description="Incluye forma de pago, entrega u otras condiciones revisadas."
          maxLength={2000}
          rows={3}
          disabled={pending}
          className="sm:col-span-2"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Cada guardado crea una versión inmutable con precios, impuestos y totales sellados.
      </p>
      <FormMessage state={state} />
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Sellando versión…" : "Crear nueva versión en borrador"}
      </Button>
    </form>
  );
}

export function B2bProposalLifecycleForms({
  proposalId,
  opportunityId,
  status,
  expectedOpportunityVersion,
}: {
  readonly proposalId: string;
  readonly opportunityId: string;
  readonly status: "DRAFT" | "SENT" | "CONVERTED" | "SUPERSEDED" | "CANCELLED" | "EXPIRED";
  readonly expectedOpportunityVersion: number;
}) {
  const hydrated = useHydrated();
  const initialIssueState: B2bIssueActionState = { status: "idle", message: "" };
  const [issueState, issueAction, issuing] = useActionState(
    issueB2bProposalAction,
    initialIssueState,
  );
  const [cancelState, cancelAction, cancelling] = useActionState(
    cancelB2bProposalAction,
    initialActionState,
  );
  const [pendingCancelFormData, setPendingCancelFormData] = useState<FormData | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        {status === "DRAFT" ? (
          <form
            method="post"
            noValidate
            onSubmit={(event) =>
              submitValidatedForm(event, issueAction, issuing, undefined, hydrated)
            }
            aria-busy={issuing}
          >
            <input type="hidden" name="opportunityId" value={opportunityId} />
            <input type="hidden" name="proposalId" value={proposalId} />
            <input
              type="hidden"
              name="expectedOpportunityVersion"
              value={expectedOpportunityVersion}
            />
            <Button type="submit" disabled={!hydrated || issuing}>
              {issuing ? "Emitiendo…" : "Emitir y generar enlace"}
            </Button>
          </form>
        ) : null}
        {["DRAFT", "SENT", "EXPIRED"].includes(status) ? (
          <form
            method="post"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!hydrated || cancelling) return;
              setPendingCancelFormData(new FormData(event.currentTarget));
            }}
            aria-busy={cancelling}
          >
            <input type="hidden" name="opportunityId" value={opportunityId} />
            <input type="hidden" name="proposalId" value={proposalId} />
            <input
              type="hidden"
              name="expectedOpportunityVersion"
              value={expectedOpportunityVersion}
            />
            <Button type="submit" variant="outline" disabled={!hydrated || cancelling}>
              {cancelling ? "Cancelando…" : "Cancelar versión"}
            </Button>
            <AdminConfirmDialog
              open={pendingCancelFormData !== null}
              onOpenChange={(nextOpen) => {
                if (!nextOpen) setPendingCancelFormData(null);
              }}
              title="Confirmar cancelación de propuesta"
              description="Se invalidará el enlace privado de esta versión y su carrito B2B aislado. El cliente ya no podrá aceptarla."
              confirmLabel="Cancelar versión"
              tone="destructive"
              busy={cancelling}
              onConfirm={() => {
                if (!pendingCancelFormData || cancelling) return;
                const nextFormData = pendingCancelFormData;
                setPendingCancelFormData(null);
                startTransition(() => cancelAction(nextFormData));
              }}
            />
          </form>
        ) : null}
      </div>
      <FormMessage state={issueState} />
      <FormMessage state={cancelState} />
      {issueState.proposalUrl ? (
        <div className="space-y-2 rounded-lg border border-success p-4">
          <Label htmlFor={`proposal-url-${proposalId}`}>Enlace privado emitido</Label>
          <Input
            id={`proposal-url-${proposalId}`}
            value={issueState.proposalUrl}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          <a
            href={issueState.proposalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex text-sm font-medium text-primary underline"
          >
            Abrir propuesta
            <span className="sr-only"> (se abre en una nueva pestaña)</span>
          </a>
          <p className="text-xs text-muted-foreground">
            Por seguridad no podrás recuperar el token después de recargar; solo su hash queda
            almacenado.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function B2bCloseOpportunityForm({
  opportunityId,
  expectedVersion,
}: {
  readonly opportunityId: string;
  readonly expectedVersion: number;
}) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await closeB2bOpportunityAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => event.preventDefault()}
      className="flex flex-wrap items-end gap-3"
      aria-busy={pending}
    >
      <input type="hidden" name="opportunityId" value={opportunityId} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      <div className="space-y-2">
        <Label htmlFor={`close-status-${opportunityId}`}>Cerrar oportunidad</Label>
        <Select
          id={`close-status-${opportunityId}`}
          name="status"
          fullWidth={false}
          defaultValue="LOST"
          disabled={pending}
        >
          <option value="LOST">Perdida</option>
          <option value="CANCELLED">Cancelada</option>
        </Select>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={!hydrated || pending}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Cerrando…" : "Cerrar y cancelar versiones abiertas"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Cerrar oportunidad B2B"
        description="Se cerrará la oportunidad comercial y se cancelarán las propuestas abiertas e invitaciones de carrito B2B asociadas."
        confirmLabel="Confirmar cierre"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !formRef.current) return;
          const formData = new FormData(formRef.current);
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}

export function B2bCopilotForm({
  opportunityId,
  requestId,
  credentials,
}: {
  readonly opportunityId: string;
  readonly requestId: string;
  readonly credentials: readonly { id: string; accountName: string }[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(runB2bCopilotAction, initialActionState);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => submitValidatedForm(event, action, pending, undefined, hydrated)}
      className="flex flex-wrap items-end gap-3"
      aria-busy={pending}
    >
      <input type="hidden" name="opportunityId" value={opportunityId} />
      <input type="hidden" name="requestId" value={state.values?.requestId ?? requestId} />
      <div className="space-y-2">
        <Label htmlFor={`copilot-credential-${opportunityId}`}>Credencial Gemini</Label>
        <Select
          id={`copilot-credential-${opportunityId}`}
          name="credentialId"
          fullWidth={false}
          defaultValue={state.values?.credentialId ?? credentials[0]?.id}
          disabled={pending}
          required
        >
          {credentials.map((credential) => (
            <option key={credential.id} value={credential.id}>
              {credential.accountName}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" disabled={!hydrated || pending || credentials.length === 0}>
        {pending ? "Clasificando sin PII…" : "Analizar con Copiloto 0-PII"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
