"use client";

import type { UrlRedirect } from "@mundonettech/db";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  archiveUrlRedirectAction,
  createUrlRedirectAction,
  setUrlRedirectActiveAction,
  updateUrlRedirectAction,
} from "@/lib/actions/admin-redirects";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

import { CharacterCounter } from "./editor-insertion-assistant";
import {
  normalizeRedirectInput,
  redirectPreviewLabel,
  validateRedirectDraft,
  type RedirectContextEdge,
} from "./redirect-validation";

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;
type RedirectRecord = Pick<UrlRedirect, "id" | "fromPath" | "toPath" | "statusCode" | "active">;

const inputClass = "w-full min-w-0 font-mono text-sm";
const validationMessage =
  "Revisa las rutas, el estado HTTP y la cadena: solo se permiten rutas locales seguras, sin ciclos ni traversal.";

function RedirectEditorForm({
  action,
  submitLabel,
  redirect,
  edges,
  resetOnSuccess = false,
}: {
  action: ServerAction;
  submitLabel: string;
  redirect?: RedirectRecord | undefined;
  edges: readonly RedirectContextEdge[];
  resetOnSuccess?: boolean;
}) {
  const prefix = redirect ? `redirect-${redirect.id}` : "redirect-new";
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  const [state, run, pending] = useActionState(action, initialActionState);
  const [fields, setFields] = useState({
    fromPath: redirect?.fromPath ?? "",
    toPath: redirect?.toPath ?? "",
    statusCode: String(redirect?.statusCode ?? 308),
    active: redirect?.active ?? true,
  });
  const [lastValues, setLastValues] = useState(state.values);
  const [lastActive, setLastActive] = useState(redirect?.active);
  const [submitted, setSubmitted] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const [touched, setTouched] = useState({ fromPath: false, toPath: false });

  if (redirect?.active !== lastActive) {
    setLastActive(redirect?.active);
    if (redirect) {
      setFields((current) => ({ ...current, active: redirect.active }));
    }
  }

  if (state.values !== lastValues) {
    setLastValues(state.values);
    if (state.values) {
      setFields({
        fromPath: state.values.fromPath ?? "",
        toPath: state.values.toPath ?? "",
        statusCode: state.values.statusCode ?? "308",
        active: state.values.active !== "false",
      });
    }
  }

  function updateFields(patch: Partial<typeof fields>) {
    setFields((current) => ({ ...current, ...patch }));
    setClientError(null);
  }

  useEffect(() => {
    if (!resetOnSuccess || state.status !== "success" || handledSuccess.current === state) return;
    handledSuccess.current = state;
    setFields({ fromPath: "", toPath: "", statusCode: "308", active: true });
    setSubmitted(false);
    setTouched({ fromPath: false, toPath: false });
    setClientError(null);
  }, [resetOnSuccess, state]);

  const validation = validateRedirectDraft(
    {
      fromPath: fields.fromPath,
      toPath: fields.toPath,
      active: fields.active,
      ...(redirect ? { currentId: redirect.id } : {}),
    },
    edges,
  );
  const fromError =
    submitted || touched.fromPath || fields.fromPath ? validation.fromError : undefined;
  const toError = submitted || touched.toPath || fields.toPath ? validation.toError : undefined;

  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        setSubmitted(true);
        if (!validation.valid || !form.checkValidity()) {
          setClientError(validationMessage);
          window.requestAnimationFrame(() => {
            form
              .querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"], :invalid')
              ?.focus();
          });
          return;
        }
        setClientError(null);
        const formData = new FormData(form);
        startTransition(() => run(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      {redirect ? <input type="hidden" name="redirectId" value={redirect.id} /> : null}
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={`${prefix}-from`}>Ruta de origen</Label>
            <CharacterCounter
              id={`${prefix}-from-counter`}
              value={fields.fromPath}
              maximum={2048}
            />
          </div>
          <Input
            id={`${prefix}-from`}
            name="fromPath"
            value={fields.fromPath}
            onChange={(event) => updateFields({ fromPath: event.target.value })}
            onBlur={() => {
              setFields((current) => ({
                ...current,
                fromPath: normalizeRedirectInput(current.fromPath),
              }));
              setTouched((current) => ({ ...current, fromPath: true }));
            }}
            required
            disabled={pending}
            maxLength={2048}
            className={inputClass}
            placeholder="/ruta-anterior"
            autoCapitalize="none"
            spellCheck={false}
            data-invalid={validation.fromError ? "true" : undefined}
            aria-invalid={fromError ? true : undefined}
            aria-describedby={`${prefix}-from-hint ${prefix}-from-counter${fromError ? ` ${prefix}-from-error` : ""}`}
          />
          <p id={`${prefix}-from-hint`} className="text-xs text-muted-foreground">
            Ruta histórica sin dominio, consulta ni fragmento. Las rutas protegidas están
            reservadas.
          </p>
          {fromError ? (
            <p id={`${prefix}-from-error`} role="alert" className="text-sm text-destructive">
              {fromError}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={`${prefix}-to`}>Ruta de destino</Label>
            <CharacterCounter id={`${prefix}-to-counter`} value={fields.toPath} maximum={2048} />
          </div>
          <Input
            id={`${prefix}-to`}
            name="toPath"
            value={fields.toPath}
            onChange={(event) => updateFields({ toPath: event.target.value })}
            onBlur={() => {
              setFields((current) => ({
                ...current,
                toPath: normalizeRedirectInput(current.toPath),
              }));
              setTouched((current) => ({ ...current, toPath: true }));
            }}
            required
            disabled={pending}
            maxLength={2048}
            className={inputClass}
            placeholder="/ruta-vigente"
            autoCapitalize="none"
            spellCheck={false}
            data-invalid={validation.toError ? "true" : undefined}
            aria-invalid={toError ? true : undefined}
            aria-describedby={`${prefix}-to-hint ${prefix}-to-counter${toError ? ` ${prefix}-to-error` : ""}`}
          />
          <p id={`${prefix}-to-hint`} className="text-xs text-muted-foreground">
            Destino local seguro. Antes de guardar se revisan bucles directos y cadenas activas.
          </p>
          {toError ? (
            <p id={`${prefix}-to-error`} role="alert" className="text-sm text-destructive">
              {toError}
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-status`}>Estado HTTP</Label>
          <Select
            id={`${prefix}-status`}
            name="statusCode"
            value={fields.statusCode}
            onChange={(event) => updateFields({ statusCode: event.target.value })}
            disabled={pending}
          >
            <option value="308">308 · Permanente</option>
            <option value="301">301 · Permanente clásico</option>
            <option value="307">307 · Temporal</option>
            <option value="302">302 · Temporal clásico</option>
          </Select>
          <p className="text-xs text-muted-foreground">
            Usa una opción permanente solo cuando el cambio de ruta sea definitivo.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-active`}>Estado editorial</Label>
          <Select
            id={`${prefix}-active`}
            name="active"
            value={String(fields.active)}
            onChange={(event) => updateFields({ active: event.target.value === "true" })}
            disabled={pending}
          >
            <option value="true">Activa</option>
            <option value="false">Inactiva</option>
          </Select>
          <p className="text-xs text-muted-foreground">
            Las redirecciones inactivas no interceptan visitas ni forman cadenas activas.
          </p>
        </div>
      </div>
      <section
        aria-label="Vista previa de la redirección"
        className="min-w-0 space-y-2 rounded-xl border border-border bg-secondary/30 p-4"
      >
        <h3 className="text-sm font-semibold">Origen → destino</h3>
        {validation.valid && validation.chain.length > 0 ? (
          <>
            <p className="font-mono text-sm break-all text-foreground">
              {validation.chain.join(" → ")}
            </p>
            <p className="text-sm text-muted-foreground">
              {redirectPreviewLabel(validation)} · HTTP {fields.statusCode}
              {fields.active ? "" : " al activarla"}
            </p>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {redirectPreviewLabel(validation)}
          </p>
        )}
      </section>
      <Button type="submit" size="sm" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Procesando…" : submitLabel}
      </Button>
      <FormMessage state={clientError ? { status: "error", message: clientError } : state} />
    </form>
  );
}

function StatefulForm({
  action,
  children,
  submitLabel,
  className = "space-y-4",
}: {
  action: ServerAction;
  children: React.ReactNode;
  submitLabel: string;
  className?: string;
}) {
  const [state, run, pending] = useActionState(action, initialActionState);
  const hydrated = useHydrated();
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => run(formData));
      }}
      aria-busy={pending}
      className={className}
    >
      {children}
      <Button type="submit" size="sm" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Procesando…" : submitLabel}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function CreateRedirectForm({ edges = [] }: { edges?: readonly RedirectContextEdge[] }) {
  return (
    <RedirectEditorForm
      action={createUrlRedirectAction}
      submitLabel="Crear redirección"
      edges={edges}
      resetOnSuccess
    />
  );
}

function ArchiveRedirectForm({ redirect }: { readonly redirect: RedirectRecord }) {
  const [state, run, pending] = useActionState(archiveUrlRedirectAction, initialActionState);
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <div className="space-y-2">
      <form
        ref={formRef}
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          startTransition(() => run(formData));
        }}
        aria-busy={pending}
      >
        <input type="hidden" name="redirectId" value={redirect.id} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hydrated || pending}
          onClick={() => setOpen(true)}
        >
          {pending ? "Archivando…" : "Archivar"}
        </Button>
      </form>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Archivar redirección ${redirect.fromPath}`}
        description={`La ruta ${redirect.fromPath} dejará de redirigir a ${redirect.toPath} en la tienda. El registro se conservará en auditoría.`}
        confirmLabel="Confirmar archivo"
        busy={pending}
        onConfirm={() => {
          setOpen(false);
          startTransition(() => {
            formRef.current?.requestSubmit();
          });
        }}
      />
      <FormMessage state={state} />
    </div>
  );
}

export function EditRedirectForm({
  redirect,
  edges = [],
}: {
  redirect: RedirectRecord;
  edges?: readonly RedirectContextEdge[];
}) {
  return (
    <div className="min-w-0 space-y-3">
      <RedirectEditorForm
        action={updateUrlRedirectAction}
        submitLabel="Guardar cambios"
        redirect={redirect}
        edges={edges}
      />
      <div className="flex flex-wrap gap-3">
        <StatefulForm
          action={setUrlRedirectActiveAction}
          submitLabel={redirect.active ? "Desactivar" : "Activar"}
        >
          <input type="hidden" name="redirectId" value={redirect.id} />
          <input type="hidden" name="active" value={String(!redirect.active)} />
        </StatefulForm>
        <ArchiveRedirectForm redirect={redirect} />
      </div>
    </div>
  );
}
