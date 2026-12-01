"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { emailTemplateLabels } from "@/lib/admin-presenters";
import { saveEmailTemplateAction } from "@/lib/actions/admin-communications";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

import { CharacterCounter, EditorInsertionAssistant } from "./editor-insertion-assistant";
import {
  buildEmailPreview,
  emailQuickBlocks,
  emailTokenOptions,
  validateEmailDraft,
  validateEmailFieldInsertion,
  type EmailDraftInput,
  type EmailTemplateField,
} from "./email-template-utils";

export interface EmailTemplateView {
  readonly subject: string;
  readonly htmlBody: string;
  readonly textBody: string;
  readonly variables: readonly string[];
}

type EditableField = Exclude<EmailTemplateField, "variables">;

const editorLabels: Record<EditableField, string> = {
  subject: "asunto",
  htmlBody: "versión HTML",
  textBody: "versión de texto",
};

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

export function EmailTemplateForm({
  templates,
  idempotencyKey,
  previewValues = {},
}: {
  templates: Readonly<Record<string, EmailTemplateView>>;
  idempotencyKey: string;
  previewValues?: Readonly<Record<string, string>>;
}) {
  const keys = Object.keys(templates);
  const firstKey = keys[0]!;
  const hydrated = useHydrated();
  const [templateKey, setTemplateKey] = useState(firstKey);
  const [drafts, setDrafts] = useState<Record<string, EmailDraftInput>>(() =>
    Object.fromEntries(
      keys.map((key) => [
        key,
        {
          subject: templates[key]!.subject,
          htmlBody: templates[key]!.htmlBody,
          textBody: templates[key]!.textBody,
        },
      ]),
    ),
  );
  const [requestKey, setRequestKey] = useState(idempotencyKey);
  const [activeEditor, setActiveEditor] = useState<EditableField>("subject");
  const [publish, setPublish] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<EmailTemplateField, boolean>>>({});
  const [clientError, setClientError] = useState<string | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await saveEmailTemplateAction(previous, formData);
      if (result.status === "success") {
        setRequestKey(crypto.randomUUID());
        setShowErrors(false);
      }
      return result;
    },
    initialActionState,
  );

  const currentTemplate = templates[templateKey]!;
  const draft = drafts[templateKey] ?? currentTemplate;
  const allowedVariables = currentTemplate.variables;
  const validation = validateEmailDraft(draft, allowedVariables);
  const preview = validation.valid
    ? buildEmailPreview(draft, validation.variables, previewValues)
    : null;
  const activeRef =
    activeEditor === "subject" ? subjectRef : activeEditor === "htmlBody" ? htmlRef : textRef;

  function selectTemplate(key: string) {
    if (!templates[key]) return;
    setTemplateKey(key);
    setRequestKey(crypto.randomUUID());
    setActiveEditor("subject");
    setShowErrors(false);
    setTouched({});
    setClientError(null);
  }

  function updateDraft(field: EditableField, value: string) {
    setDrafts((current) => ({
      ...current,
      [templateKey]: { ...current[templateKey]!, [field]: value },
    }));
    setClientError(null);
  }

  function visibleError(field: EmailTemplateField): string | undefined {
    return showErrors || touched[field] ? validation.errors[field] : undefined;
  }

  function markTouched(field: EmailTemplateField) {
    setTouched((current) => ({ ...current, [field]: true }));
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        setShowErrors(true);
        if (!validation.valid || !form.checkValidity()) {
          setClientError(
            "Revisa la plantilla, las variables interpoladas y el contenido HTML seguro.",
          );
          window.requestAnimationFrame(() => {
            form
              .querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"], :invalid')
              ?.focus();
          });
          return;
        }
        setClientError(null);
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      <input type="hidden" name="idempotencyKey" value={requestKey} />
      <input type="hidden" name="variables" value={validation.variables.join(",")} readOnly />
      <div className="max-w-xl space-y-2">
        <Label htmlFor="email-template-key">Tipo de comunicación</Label>
        <Select
          id="email-template-key"
          name="templateKey"
          value={templateKey}
          onChange={(event) => selectTemplate(event.target.value)}
          disabled={pending}
        >
          {keys.map((key) => {
            const label = emailTemplateLabels[key];
            return (
              <option key={key} value={key}>
                {label ?? key}
              </option>
            );
          })}
        </Select>
        <p className="text-xs text-muted-foreground">
          Cada tipo tiene su propio contrato de variables. Los borradores se conservan al cambiar de
          tipo o de pestaña.
        </p>
      </div>

      <EditorInsertionAssistant
        targetRef={activeRef}
        tokens={emailTokenOptions(allowedVariables)}
        blocks={
          activeEditor === "subject"
            ? []
            : emailQuickBlocks(allowedVariables, activeEditor === "htmlBody" ? "html" : "text")
        }
        disabled={pending}
        label={`Insertar en ${editorLabels[activeEditor]}`}
        onChange={(value) => updateDraft(activeEditor, value)}
        validate={(value) => validateEmailFieldInsertion(activeEditor, value, allowedVariables)}
      />

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="email-template-subject">Asunto</Label>
              <CharacterCounter
                id="email-template-subject-counter"
                value={draft.subject}
                maximum={200}
              />
            </div>
            <Input
              ref={subjectRef}
              id="email-template-subject"
              name="subject"
              value={draft.subject}
              onFocus={() => setActiveEditor("subject")}
              onChange={(event) => updateDraft("subject", event.target.value)}
              onBlur={() => markTouched("subject")}
              maxLength={200}
              required
              disabled={pending}
              data-invalid={validation.errors.subject ? "true" : undefined}
              aria-invalid={visibleError("subject") ? true : undefined}
              aria-describedby={`email-template-subject-counter${visibleError("subject") ? " email-template-subject-error" : ""}`}
            />
            <FieldError id="email-template-subject-error" message={visibleError("subject")} />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="email-template-html">HTML permitido, sin contenido activo</Label>
              <CharacterCounter
                id="email-template-html-counter"
                value={draft.htmlBody}
                maximum={200_000}
              />
            </div>
            <Textarea
              ref={htmlRef}
              id="email-template-html"
              name="htmlBody"
              value={draft.htmlBody}
              onFocus={() => setActiveEditor("htmlBody")}
              onChange={(event) => updateDraft("htmlBody", event.target.value)}
              onBlur={() => markTouched("htmlBody")}
              rows={14}
              maxLength={200_000}
              className="max-w-full min-w-0 resize-y font-mono"
              required
              disabled={pending}
              data-invalid={validation.errors.htmlBody ? "true" : undefined}
              aria-invalid={visibleError("htmlBody") ? true : undefined}
              aria-describedby={`email-template-html-hint email-template-html-counter${visibleError("htmlBody") ? " email-template-html-error" : ""}`}
            />
            <p id="email-template-html-hint" className="text-xs text-muted-foreground">
              La vista previa se muestra en un marco aislado, sin scripts ni envío de formularios.
            </p>
            <FieldError id="email-template-html-error" message={visibleError("htmlBody")} />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="email-template-text">Versión de texto</Label>
              <CharacterCounter
                id="email-template-text-counter"
                value={draft.textBody}
                maximum={100_000}
              />
            </div>
            <Textarea
              ref={textRef}
              id="email-template-text"
              name="textBody"
              value={draft.textBody}
              onFocus={() => setActiveEditor("textBody")}
              onChange={(event) => updateDraft("textBody", event.target.value)}
              onBlur={() => markTouched("textBody")}
              rows={9}
              maxLength={100_000}
              className="max-w-full min-w-0 resize-y"
              required
              disabled={pending}
              data-invalid={validation.errors.textBody ? "true" : undefined}
              aria-invalid={visibleError("textBody") ? true : undefined}
              aria-describedby={`email-template-text-counter${visibleError("textBody") ? " email-template-text-error" : ""}`}
            />
            <FieldError id="email-template-text-error" message={visibleError("textBody")} />
          </div>
        </div>

        <section
          aria-label="Vista previa de la plantilla de correo"
          className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/20 p-4"
        >
          <div>
            <h3 className="font-semibold">Vista previa de la comunicación</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              El nombre de la tienda es real. Los textos entre corchetes identifican valores que la
              plataforma completa al enviar; no representan datos de clientes.
            </p>
          </div>
          {preview ? (
            <>
              <p className="text-sm break-words">
                <strong>Asunto:</strong> {preview.subject}
              </p>
              <iframe
                title="Vista previa HTML de la plantilla"
                sandbox=""
                srcDoc={`<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><title>Vista previa de correo</title></head><body>${preview.htmlBody}</body></html>`}
                className="min-h-64 w-full min-w-0 rounded-lg border border-border bg-background"
              />
              <pre className="max-h-64 overflow-auto rounded-lg bg-background p-3 text-xs break-words whitespace-pre-wrap">
                {preview.textBody}
              </pre>
            </>
          ) : (
            <p
              role="status"
              className="rounded-lg bg-secondary p-4 text-sm text-secondary-foreground"
            >
              Corrige los campos marcados para generar la vista previa segura.
            </p>
          )}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Variables declaradas automáticamente</h4>
            {validation.variables.length > 0 ? (
              <ul className="flex flex-wrap gap-2" aria-label="Variables usadas">
                {validation.variables.map((variable) => (
                  <li
                    key={variable}
                    className="rounded-md bg-secondary px-2 py-1 font-mono text-xs break-all"
                  >
                    {variable}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aún no hay variables en el contenido.</p>
            )}
            {visibleError("variables") ? (
              <p
                id="email-template-variables-error"
                role="alert"
                tabIndex={-1}
                data-invalid="true"
                className="text-sm text-destructive outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {visibleError("variables")}
              </p>
            ) : null}
          </div>
        </section>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="publish"
          checked={publish}
          onChange={(event) => setPublish(event.target.checked)}
          disabled={pending}
          className="mt-1 size-4 shrink-0 accent-primary"
        />
        <span>Publicar esta versión y archivar la vigente anterior</span>
      </label>
      <Button type="submit" disabled={!hydrated || pending}>
        {pending ? "Versionando…" : "Guardar nueva versión"}
      </Button>
      <FormMessage state={clientError ? { status: "error", message: clientError } : state} />
    </form>
  );
}
