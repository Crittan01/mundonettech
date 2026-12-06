"use client";

import {
  cmsBlockTypes,
  type CmsBlockType,
  type CmsSeoImage,
  type CmsTokens,
} from "@mundonettech/cms";
import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CmsSeoPreview } from "@/components/cms/cms-seo-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";
import {
  addCmsBlockAction,
  archiveCmsMediaAction,
  archiveCmsPageAction,
  createCmsPageAction,
  createCmsVersionAction,
  publishCmsPageAction,
  publishCmsVersionAction,
  reorderCmsBlocksAction,
  scheduleCmsPageAction,
  scheduleCmsVersionAction,
  setCmsBlockVisibilityAction,
  updateCmsMediaAltAction,
  updateCmsPageAction,
} from "@/lib/actions/admin-cms";
import {
  AdminMediaUploadError,
  adminMediaUploadMessage,
  uploadAdminMedia,
} from "@/lib/media-upload-client";

import { CmsContentEditor } from "./cms-content-editor";
import { CharacterCounter } from "./editor-insertion-assistant";
import {
  cmsBlockTypeLabels,
  cmsPageFieldError,
  futureBogotaDateTimeError,
  mediaAltTextError,
} from "./editor-insertion";

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const blockTypeLabels = cmsBlockTypeLabels;

const blockTemplates: Record<CmsBlockType, string> = {
  HERO: JSON.stringify(
    {
      heading: "Bienvenido a {{store.name}}",
      subheading: "Soluciones tecnológicas con garantía oficial en Colombia.",
      primaryCta: { label: "Explorar catálogo", href: "/productos" },
    },
    null,
    2,
  ),
  RICH_TEXT: JSON.stringify(
    {
      heading: "Respaldo técnico",
      body: "Todos los equipos distribuidos en {{store.domain}} cuentan con soporte posventa.",
    },
    null,
    2,
  ),
  IMAGE: JSON.stringify({ mediaId: "", caption: "Detalle de producto" }, null, 2),
  CTA: JSON.stringify(
    {
      title: "Equipa tu operación con {{store.name}}",
      body: "Consulta disponibilidad inmediata en nuestras bodegas.",
      primaryCta: { label: "Ver productos", href: "/productos" },
    },
    null,
    2,
  ),
  PRODUCT_GRID: JSON.stringify(
    { heading: "Destacados de la categoría", categorySlug: "audio", maxItems: 8 },
    null,
    2,
  ),
  FAQ: JSON.stringify(
    {
      heading: "Preguntas frecuentes",
      items: [
        {
          question: "¿Cómo funciona la garantía?",
          answer: "Tramitamos la garantía directamente con número de orden y serial.",
        },
      ],
    },
    null,
    2,
  ),
};

const templateSet = new Set(Object.values(blockTemplates));

function StatefulForm({
  action,
  submitLabel,
  srSuffix,
  resetOnSuccess = false,
  className = "space-y-4",
  children,
}: {
  action: ServerAction;
  submitLabel: string;
  srSuffix?: string | undefined;
  resetOnSuccess?: boolean;
  className?: string;
  children: (
    values: Record<string, string> | undefined,
    pending: boolean,
    showErrors: boolean,
  ) => ReactNode;
}) {
  const [state, run, pending] = useActionState(action, initialActionState);
  const [showErrors, setShowErrors] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (resetOnSuccess && state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
      setShowErrors(false);
    }
  }, [resetOnSuccess, state]);
  return (
    <form
      ref={formRef}
      method="post"
      noValidate
      onInput={() => {
        if (clientError) setClientError(null);
      }}
      onChange={() => {
        if (clientError) setClientError(null);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        setShowErrors(true);
        if (!form.checkValidity() || form.querySelector('[data-invalid="true"]')) {
          setClientError("Revisa los campos marcados antes de enviar el formulario.");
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
      className={className}
    >
      {children(state.values, pending, showErrors)}
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Procesando…" : submitLabel}
        {srSuffix ? <span className="sr-only">{srSuffix}</span> : null}
      </Button>
      <FormMessage state={clientError ? { status: "error", message: clientError } : state} />
    </form>
  );
}

type PageFieldName = "slug" | "title" | "seoTitle" | "seoDescription";

const pageFieldLabels: Record<PageFieldName, string> = {
  slug: "Slug",
  title: "Título",
  seoTitle: "Título SEO",
  seoDescription: "Descripción SEO",
};

function PageFields({
  page,
  values,
  idPrefix,
  openGraphImage,
  tokens,
  disabled = false,
  showErrors = false,
}: {
  page?:
    | {
        id: string;
        slug: string;
        title: string;
        seoTitle: string | null;
        seoDescription: string | null;
      }
    | undefined;
  values?: Record<string, string> | undefined;
  idPrefix: string;
  openGraphImage: CmsSeoImage | null | undefined;
  tokens: CmsTokens;
  disabled?: boolean;
  showErrors?: boolean;
}) {
  const defaults = {
    slug: values?.slug ?? page?.slug ?? "",
    title: values?.title ?? page?.title ?? "",
    seoTitle: values?.seoTitle ?? page?.seoTitle ?? "",
    seoDescription: values?.seoDescription ?? page?.seoDescription ?? "",
  };
  const pageFingerprint = page
    ? JSON.stringify([
        page.id,
        page.slug,
        page.title,
        page.seoTitle ?? "",
        page.seoDescription ?? "",
      ])
    : "";
  const [fields, setFields] = useState(defaults);
  const [touched, setTouched] = useState<Partial<Record<PageFieldName, boolean>>>({});
  const [lastSyncedValues, setLastSyncedValues] = useState(values);
  const [lastPageFingerprint, setLastPageFingerprint] = useState(pageFingerprint);
  if (pageFingerprint !== lastPageFingerprint) {
    setLastPageFingerprint(pageFingerprint);
    setLastSyncedValues(values);
    setFields(defaults);
  } else if (values !== lastSyncedValues) {
    setLastSyncedValues(values);
    if (values !== undefined) setFields(defaults);
  }

  function updateField(field: PageFieldName, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
  }

  function renderField(field: PageFieldName) {
    const idSuffix =
      field === "seoTitle" ? "seo-title" : field === "seoDescription" ? "seo-description" : field;
    const id = `${idPrefix}-${idSuffix}`;
    const maximum =
      field === "seoDescription" ? 300 : field === "seoTitle" || field === "title" ? 200 : 160;
    const required = field === "slug" || field === "title";
    const error = cmsPageFieldError(field, fields[field], tokens);
    const visibleError = showErrors || touched[field] ? error : undefined;
    const hintId = `${id}-hint`;
    const counterId = `${id}-counter`;
    const errorId = `${id}-error`;
    return (
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={id}>{pageFieldLabels[field]}</Label>
          <CharacterCounter id={counterId} value={fields[field]} maximum={maximum} />
        </div>
        <Input
          id={id}
          name={field}
          value={fields[field]}
          onChange={(event) => updateField(field, event.target.value)}
          onBlur={() => {
            updateField(
              field,
              field === "slug" ? fields[field].trim().toLowerCase() : fields[field].trim(),
            );
            setTouched((current) => ({ ...current, [field]: true }));
          }}
          required={required}
          disabled={disabled}
          maxLength={maximum}
          autoCapitalize={field === "slug" ? "none" : undefined}
          spellCheck={field === "slug" ? false : undefined}
          data-invalid={error ? "true" : undefined}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={`${hintId} ${counterId}${visibleError ? ` ${errorId}` : ""}`}
        />
        <p id={hintId} className="text-xs text-muted-foreground">
          {field === "slug"
            ? "Forma la ruta pública /pagina/…; usa minúsculas y guiones."
            : field === "title"
              ? "Nombre editorial visible y base del título para buscadores."
              : field === "seoTitle"
                ? "Sobrescribe el título en buscadores; si queda vacío, se usa el título editorial."
                : "Resume la página para buscadores y tarjetas sociales."}
        </p>
        {visibleError ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {visibleError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {renderField("slug")}
        {renderField("title")}
        {renderField("seoTitle")}
        {renderField("seoDescription")}
      </div>
      <CmsSeoPreview values={fields} image={openGraphImage ?? null} tokens={tokens} />
    </div>
  );
}

function BlockFields({
  values,
  idPrefix,
  tokens,
  disabled = false,
  showErrors = false,
}: {
  values?: Record<string, string> | undefined;
  idPrefix: string;
  tokens: CmsTokens;
  disabled?: boolean;
  showErrors?: boolean;
}) {
  const initialType = cmsBlockTypes.includes(values?.blockType as CmsBlockType)
    ? (values?.blockType as CmsBlockType)
    : "HERO";
  const [selectedType, setSelectedType] = useState<CmsBlockType>(initialType);
  const [draftJson, setDraftJson] = useState<string>(
    values?.content ?? blockTemplates[initialType],
  );
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [lastSyncedValues, setLastSyncedValues] = useState(values);

  if (values !== lastSyncedValues) {
    setLastSyncedValues(values);
    if (values?.blockType && cmsBlockTypes.includes(values.blockType as CmsBlockType)) {
      setSelectedType(values.blockType as CmsBlockType);
    }
    if (values?.content !== undefined) setDraftJson(values.content);
  }

  function handleTypeChange(nextType: CmsBlockType) {
    setSelectedType(nextType);
    if (!draftJson.trim() || templateSet.has(draftJson)) setDraftJson(blockTemplates[nextType]);
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="max-w-md space-y-2">
        <Label htmlFor={`${idPrefix}-type`}>Tipo de bloque</Label>
        <Select
          id={`${idPrefix}-type`}
          name="blockType"
          value={selectedType}
          onChange={(event) => handleTypeChange(event.target.value as CmsBlockType)}
          disabled={disabled}
        >
          {cmsBlockTypes.map((type) => (
            <option key={type} value={type}>
              {blockTypeLabels[type]}
            </option>
          ))}
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || draftJson === blockTemplates[selectedType]}
          onClick={() => {
            if (!draftJson.trim() || templateSet.has(draftJson)) {
              setDraftJson(blockTemplates[selectedType]);
            } else {
              setConfirmRestoreOpen(true);
            }
          }}
        >
          Restaurar plantilla del tipo
        </Button>
        <AdminConfirmDialog
          open={confirmRestoreOpen}
          onOpenChange={setConfirmRestoreOpen}
          title="Restaurar plantilla del bloque"
          description="La plantilla reemplazará el contenido actual de este bloque. ¿Quieres continuar?"
          confirmLabel="Restaurar plantilla"
          onConfirm={() => {
            setConfirmRestoreOpen(false);
            setDraftJson(blockTemplates[selectedType]);
          }}
        />
      </div>
      <CmsContentEditor
        idPrefix={idPrefix}
        blockType={selectedType}
        value={draftJson}
        tokens={tokens}
        disabled={disabled}
        showErrors={showErrors}
        onChange={setDraftJson}
      />
    </div>
  );
}

export function CmsPageForm({
  page,
  openGraphImage,
  liveEdit = false,
  tokens = {},
}: {
  page?: {
    id: string;
    slug: string;
    title: string;
    seoTitle: string | null;
    seoDescription: string | null;
  };
  openGraphImage?: CmsSeoImage | null;
  liveEdit?: boolean;
  tokens?: CmsTokens;
}) {
  const action = page ? updateCmsPageAction : createCmsPageAction;
  const idPrefix = page ? `cms-page-${page.id}` : "cms-page-new";
  return (
    <StatefulForm
      action={action}
      submitLabel={page ? "Guardar página" : "Crear página"}
      className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      {(values, pending, showErrors) => (
        <>
          {page ? <input type="hidden" name="pageId" value={page.id} /> : null}
          {page && liveEdit ? <input type="hidden" name="liveEdit" value="1" /> : null}
          <PageFields
            page={page}
            values={values}
            idPrefix={idPrefix}
            openGraphImage={openGraphImage}
            tokens={tokens}
            disabled={pending}
            showErrors={showErrors}
          />
          {!page ? (
            <BlockFields
              values={values}
              idPrefix="initial-block"
              tokens={tokens}
              disabled={pending}
              showErrors={showErrors}
            />
          ) : null}
        </>
      )}
    </StatefulForm>
  );
}

export function CmsAddBlockForm({ pageId, tokens = {} }: { pageId: string; tokens?: CmsTokens }) {
  return (
    <StatefulForm
      action={addCmsBlockAction}
      submitLabel="Añadir bloque en borrador"
      className="space-y-4"
    >
      {(values, pending, showErrors) => (
        <>
          <input type="hidden" name="pageId" value={pageId} />
          <BlockFields
            values={values}
            idPrefix="new-block"
            tokens={tokens}
            disabled={pending}
            showErrors={showErrors}
          />
        </>
      )}
    </StatefulForm>
  );
}

export function CmsNewVersionForm({
  blockId,
  blockType,
  content,
  srSuffix,
  tokens = {},
}: {
  blockId: string;
  blockType: CmsBlockType;
  content: string;
  srSuffix?: string;
  tokens?: CmsTokens;
}) {
  return (
    <StatefulForm
      action={createCmsVersionAction}
      submitLabel="Crear nueva versión"
      srSuffix={srSuffix}
      className="min-w-0 space-y-3"
    >
      {(values, pending, showErrors) => (
        <>
          <input type="hidden" name="blockId" value={blockId} />
          <VersionContent
            id={`version-${blockId}`}
            blockType={blockType}
            initialContent={values?.content ?? content}
            tokens={tokens}
            disabled={pending}
            showErrors={showErrors}
          />
        </>
      )}
    </StatefulForm>
  );
}

function VersionContent({
  id,
  blockType,
  initialContent,
  tokens,
  disabled,
  showErrors,
}: {
  id: string;
  blockType: CmsBlockType;
  initialContent: string;
  tokens: CmsTokens;
  disabled: boolean;
  showErrors: boolean;
}) {
  const [value, setValue] = useState(initialContent);
  const [lastInitial, setLastInitial] = useState(initialContent);
  if (initialContent !== lastInitial) {
    setLastInitial(initialContent);
    setValue(initialContent);
  }
  return (
    <CmsContentEditor
      idPrefix={id}
      blockType={blockType}
      value={value}
      tokens={tokens}
      disabled={disabled}
      showErrors={showErrors}
      label="Contenido de la nueva versión"
      onChange={setValue}
    />
  );
}

export function CmsPublishVersionForm({
  versionId,
  srSuffix,
}: {
  versionId: string;
  srSuffix?: string;
}) {
  return (
    <StatefulForm action={publishCmsVersionAction} submitLabel="Publicar ahora" srSuffix={srSuffix}>
      {() => <input type="hidden" name="versionId" value={versionId} />}
    </StatefulForm>
  );
}

function FutureDateTimeField({
  id,
  name,
  initialValue,
  disabled,
  showErrors,
}: {
  id: string;
  name: "effectiveAt" | "scheduledFor";
  initialValue: string;
  disabled: boolean;
  showErrors: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [lastInitial, setLastInitial] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  if (initialValue !== lastInitial) {
    setLastInitial(initialValue);
    setValue(initialValue);
  }
  const error = futureBogotaDateTimeError(value);
  const visibleError = showErrors || touched ? error : undefined;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Fecha y hora (Colombia)</Label>
      <Input
        id={id}
        name={name}
        type="datetime-local"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => setTouched(true)}
        disabled={disabled}
        required
        data-invalid={error ? "true" : undefined}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={`${hintId}${visibleError ? ` ${errorId}` : ""}`}
      />
      <p id={hintId} className="text-xs text-muted-foreground">
        Debe ser una fecha futura. La tienda la interpreta en hora de Colombia.
      </p>
      {visibleError ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function CmsScheduleVersionForm({
  versionId,
  srSuffix,
}: {
  versionId: string;
  srSuffix?: string;
}) {
  return (
    <StatefulForm
      action={scheduleCmsVersionAction}
      submitLabel="Programar versión"
      srSuffix={srSuffix}
    >
      {(values, pending, showErrors) => (
        <>
          <input type="hidden" name="versionId" value={versionId} />
          <FutureDateTimeField
            id={`schedule-${versionId}`}
            name="effectiveAt"
            initialValue={values?.effectiveAt ?? ""}
            disabled={pending}
            showErrors={showErrors}
          />
        </>
      )}
    </StatefulForm>
  );
}

export function CmsPublishPageForm({ pageId }: { pageId: string }) {
  return (
    <StatefulForm action={publishCmsPageAction} submitLabel="Publicar página">
      {() => <input type="hidden" name="pageId" value={pageId} />}
    </StatefulForm>
  );
}

export function CmsSchedulePageForm({ pageId }: { pageId: string }) {
  return (
    <StatefulForm action={scheduleCmsPageAction} submitLabel="Programar página">
      {(values, pending, showErrors) => (
        <>
          <input type="hidden" name="pageId" value={pageId} />
          <FutureDateTimeField
            id={`schedule-page-${pageId}`}
            name="scheduledFor"
            initialValue={values?.scheduledFor ?? ""}
            disabled={pending}
            showErrors={showErrors}
          />
        </>
      )}
    </StatefulForm>
  );
}

function ConfirmArchiveCmsForm({
  action,
  buttonLabel,
  srSuffix,
  dialogTitle,
  dialogDescription,
  fieldName,
  fieldValue,
}: {
  readonly action: ServerAction;
  readonly buttonLabel: string;
  readonly srSuffix?: string | undefined;
  readonly dialogTitle: string;
  readonly dialogDescription: string;
  readonly fieldName: string;
  readonly fieldValue: string;
}) {
  const [state, run, pending] = useActionState(action, initialActionState);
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
        <input type="hidden" name={fieldName} value={fieldValue} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hydrated || pending}
          onClick={() => setOpen(true)}
        >
          {pending ? "Procesando…" : buttonLabel}
          {srSuffix ? <span className="sr-only">{srSuffix}</span> : null}
        </Button>
      </form>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={dialogTitle}
        description={dialogDescription}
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

export function CmsArchivePageForm({ pageId }: { pageId: string }) {
  return (
    <ConfirmArchiveCmsForm
      action={archiveCmsPageAction}
      buttonLabel="Archivar página"
      dialogTitle="Archivar página CMS"
      dialogDescription="Esta página se despublicará y dejará de mostrarse en la tienda y en el sitemap. El historial de versiones y la auditoría se conservarán."
      fieldName="pageId"
      fieldValue={pageId}
    />
  );
}

export function CmsReorderForm({
  pageId,
  blockIds,
  label,
  srSuffix,
}: {
  pageId: string;
  blockIds: readonly string[];
  label: string;
  srSuffix?: string;
}) {
  return (
    <StatefulForm action={reorderCmsBlocksAction} submitLabel={label} srSuffix={srSuffix}>
      {() => (
        <>
          <input type="hidden" name="pageId" value={pageId} />
          <input type="hidden" name="blockIds" value={JSON.stringify(blockIds)} />
        </>
      )}
    </StatefulForm>
  );
}

export function CmsVisibilityForm({
  blockId,
  isVisible,
  srSuffix,
}: {
  blockId: string;
  isVisible: boolean;
  srSuffix?: string;
}) {
  return (
    <StatefulForm
      action={setCmsBlockVisibilityAction}
      submitLabel={isVisible ? "Ocultar bloque" : "Mostrar bloque"}
      srSuffix={srSuffix}
    >
      {() => (
        <>
          <input type="hidden" name="blockId" value={blockId} />
          <input type="hidden" name="isVisible" value={String(!isVisible)} />
        </>
      )}
    </StatefulForm>
  );
}

export function CmsMediaUploadForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const submitting = useRef(false);
  const [altText, setAltText] = useState("");
  const [altTouched, setAltTouched] = useState(false);
  const [fileSelected, setFileSelected] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState<{
    phase: "idle" | "uploading" | "success" | "error";
    message: string;
    code: string;
    progress: number | null;
  }>({ phase: "idle", message: "", code: "", progress: null });
  const pending = status.phase === "uploading";
  const altError = mediaAltTextError(altText);
  const visibleAltError = submitted || altTouched ? altError : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || submitting.current) return;
    const form = event.currentTarget;
    setSubmitted(true);
    if (!fileSelected || altError) {
      setStatus({
        phase: "error",
        message: "Selecciona una imagen y completa el texto alternativo antes de subirla.",
        code: "validation",
        progress: null,
      });
      window.requestAnimationFrame(() => {
        form.querySelector<HTMLElement>('[data-invalid="true"]')?.focus();
      });
      return;
    }
    submitting.current = true;
    setStatus({ phase: "uploading", message: "", code: "", progress: 0 });
    try {
      const result = await uploadAdminMedia({
        url: "/api/admin/cms-media/upload",
        formData: new FormData(form),
        onProgress: (progress) =>
          setStatus((current) =>
            current.phase === "uploading" ? { ...current, progress } : current,
          ),
      });
      form.reset();
      setAltText("");
      setAltTouched(false);
      setFileSelected(false);
      setSubmitted(false);
      setStatus({
        phase: "success",
        message: result.reused
          ? "La imagen ya existía; se reutilizó el activo persistido."
          : "Imagen procesada, almacenada en R2 y registrada en la mediateca.",
        code: "",
        progress: 100,
      });
      router.refresh();
    } catch (error) {
      const code = error instanceof AdminMediaUploadError ? error.code : "upload_failed";
      setStatus({
        phase: "error",
        message: adminMediaUploadMessage(code),
        code,
        progress: null,
      });
    } finally {
      submitting.current = false;
    }
  }

  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      aria-label="Subir medio CMS"
      aria-busy={pending}
      className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="space-y-2">
        <Label htmlFor="media-file">Imagen JPEG, PNG, WebP, HEIC o AVIF</Label>
        <Input
          id="media-file"
          name="file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
          required
          disabled={pending}
          onChange={(event) => setFileSelected(Boolean(event.target.files?.length))}
          data-invalid={!fileSelected ? "true" : undefined}
          aria-invalid={submitted && !fileSelected ? true : undefined}
          aria-describedby={submitted && !fileSelected ? "media-file-error" : undefined}
        />
        {submitted && !fileSelected ? (
          <p id="media-file-error" role="alert" className="text-sm text-destructive">
            Selecciona una imagen compatible.
          </p>
        ) : null}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="media-alt">Texto alternativo</Label>
          <CharacterCounter id="media-alt-counter" value={altText} maximum={250} />
        </div>
        <Input
          id="media-alt"
          name="altText"
          value={altText}
          onChange={(event) => setAltText(event.target.value)}
          onBlur={() => {
            setAltText((current) => current.trim());
            setAltTouched(true);
          }}
          required
          maxLength={250}
          disabled={pending}
          data-invalid={altError ? "true" : undefined}
          aria-invalid={visibleAltError ? true : undefined}
          aria-describedby={`media-alt-hint media-alt-counter${visibleAltError ? " media-alt-error" : ""}`}
        />
        <p id="media-alt-hint" className="text-xs text-muted-foreground">
          Describe el contenido y propósito de la imagen para quienes no pueden verla.
        </p>
        {visibleAltError ? (
          <p id="media-alt-error" role="alert" className="text-sm text-destructive">
            {visibleAltError}
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Procesando y subiendo…" : "Procesar y subir imagen"}
      </Button>
      {pending ? (
        <div role="status" aria-live="polite" className="space-y-2 text-sm text-muted-foreground">
          <p>
            {status.progress === null
              ? "Subiendo datos; el navegador no puede calcular el progreso."
              : `Carga ${status.progress}% completada. No cierres esta página.`}
          </p>
          {status.progress !== null ? (
            <progress
              aria-label="Progreso de carga de la imagen CMS"
              max={100}
              value={status.progress}
              className="h-2 w-full"
            />
          ) : null}
        </div>
      ) : null}
      {status.phase === "success" ? (
        <p role="status" className="text-sm font-medium text-success">
          {status.message}
        </p>
      ) : null}
      {status.phase === "error" ? (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{status.message}</p>
          {status.code === "mfa_stale" ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => requestAdminMfaReauth()}
              >
                Reautenticar aquí (sin perder cambios)
              </Button>
            </div>
          ) : null}
          {status.code === "unauthorized" ? (
            <a href="/admin/login?reason=security" className="font-medium text-primary underline">
              Volver a ingresar
            </a>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

function MediaAltField({
  id,
  initialValue,
  disabled,
  showErrors,
}: {
  id: string;
  initialValue: string;
  disabled: boolean;
  showErrors: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [lastInitial, setLastInitial] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  if (initialValue !== lastInitial) {
    setLastInitial(initialValue);
    setValue(initialValue);
  }
  const error = mediaAltTextError(value);
  const visibleError = showErrors || touched ? error : undefined;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>Texto alternativo</Label>
        <CharacterCounter id={`${id}-counter`} value={value} maximum={250} />
      </div>
      <Input
        id={id}
        name="altText"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          setValue((current) => current.trim());
          setTouched(true);
        }}
        required
        disabled={disabled}
        maxLength={250}
        data-invalid={error ? "true" : undefined}
        aria-invalid={visibleError ? true : undefined}
        aria-describedby={`${id}-counter${visibleError ? ` ${id}-error` : ""}`}
      />
      {visibleError ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {visibleError}
        </p>
      ) : null}
    </div>
  );
}

export function CmsMediaEditForm({
  mediaId,
  altText,
  filename,
}: {
  mediaId: string;
  altText: string;
  filename?: string;
}) {
  const srSuffix = filename ? ` (${filename})` : undefined;
  return (
    <div className="space-y-3">
      <StatefulForm
        action={updateCmsMediaAltAction}
        submitLabel="Guardar texto alternativo"
        srSuffix={srSuffix}
      >
        {(values, pending, showErrors) => (
          <>
            <input type="hidden" name="mediaId" value={mediaId} />
            <MediaAltField
              id={`alt-${mediaId}`}
              initialValue={values?.altText ?? altText}
              disabled={pending}
              showErrors={showErrors}
            />
          </>
        )}
      </StatefulForm>
      <ConfirmArchiveCmsForm
        action={archiveCmsMediaAction}
        buttonLabel="Archivar activo"
        srSuffix={srSuffix}
        dialogTitle="Archivar activo multimedia"
        dialogDescription="Este activo dejará de estar disponible en la mediateca activa sin borrar su archivo histórico ni romper auditoría."
        fieldName="mediaId"
        fieldValue={mediaId}
      />
    </div>
  );
}
