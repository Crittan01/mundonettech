"use client";

import {
  cmsBlockTypes,
  type CmsBlockType,
  type CmsSeoImage,
  type StoreSettingsInput,
} from "@mundonettech/cms";
import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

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
  saveStoreSettingsAction,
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

type ServerAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;
const inputClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const blockTypeLabels: Record<CmsBlockType, string> = {
  HERO: "HERO · Portada principal",
  RICH_TEXT: "RICH_TEXT · Texto editorial",
  IMAGE: "IMAGE · Imagen de mediateca",
  CTA: "CTA · Llamado a la acción",
  PRODUCT_GRID: "PRODUCT_GRID · Grilla de productos",
  FAQ: "FAQ · Preguntas frecuentes",
};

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
  IMAGE: JSON.stringify(
    {
      mediaId: "00000000-0000-4000-8000-000000000000",
      caption: "Detalle de producto",
    },
    null,
    2,
  ),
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
    {
      heading: "Destacados de la categoría",
      categorySlug: "audio",
      maxItems: 8,
    },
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
  children: (values: Record<string, string> | undefined, pending: boolean) => ReactNode;
}) {
  const [state, run, pending] = useActionState(action, initialActionState);
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const handledSuccess = useRef<ActionState | null>(null);
  useEffect(() => {
    if (resetOnSuccess && state.status === "success" && handledSuccess.current !== state) {
      handledSuccess.current = state;
      formRef.current?.reset();
    }
  }, [resetOnSuccess, state]);
  return (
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
      className={className}
    >
      {children(state.values, pending)}
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Procesando…" : submitLabel}
        {srSuffix ? <span className="sr-only">{srSuffix}</span> : null}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

function PageFields({
  page,
  values,
  idPrefix,
  openGraphImage,
  disabled = false,
}: {
  page?:
    | { slug: string; title: string; seoTitle: string | null; seoDescription: string | null }
    | undefined;
  values?: Record<string, string> | undefined;
  idPrefix: string;
  openGraphImage: CmsSeoImage | null | undefined;
  disabled?: boolean;
}) {
  const defaults = {
    slug: values?.slug ?? page?.slug ?? "",
    title: values?.title ?? page?.title ?? "",
    seoTitle: values?.seoTitle ?? page?.seoTitle ?? "",
    seoDescription: values?.seoDescription ?? page?.seoDescription ?? "",
  };
  const [fields, setFields] = useState(defaults);
  const [lastSyncedValues, setLastSyncedValues] = useState(values);
  const [lastPage, setLastPage] = useState(page);
  if (page !== lastPage) {
    setLastPage(page);
    setLastSyncedValues(values);
    setFields(defaults);
  } else if (values !== lastSyncedValues) {
    setLastSyncedValues(values);
    if (values !== undefined) {
      setFields(defaults);
    }
  }

  function updateField(field: keyof typeof defaults, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-slug`}>Slug</Label>
          <Input
            id={`${idPrefix}-slug`}
            name="slug"
            value={fields.slug}
            onChange={(event) => updateField("slug", event.target.value)}
            required
            disabled={disabled}
            maxLength={160}
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-title`}>Título</Label>
          <Input
            id={`${idPrefix}-title`}
            name="title"
            value={fields.title}
            onChange={(event) => updateField("title", event.target.value)}
            required
            disabled={disabled}
            maxLength={200}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-seo-title`}>Título SEO</Label>
          <Input
            id={`${idPrefix}-seo-title`}
            name="seoTitle"
            value={fields.seoTitle}
            onChange={(event) => updateField("seoTitle", event.target.value)}
            disabled={disabled}
            maxLength={200}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-seo-description`}>Descripción SEO</Label>
          <Input
            id={`${idPrefix}-seo-description`}
            name="seoDescription"
            value={fields.seoDescription}
            onChange={(event) => updateField("seoDescription", event.target.value)}
            disabled={disabled}
            maxLength={300}
          />
        </div>
      </div>
      <CmsSeoPreview values={fields} image={openGraphImage ?? null} />
    </div>
  );
}

function BlockFields({
  values,
  idPrefix,
  disabled = false,
}: {
  values?: Record<string, string> | undefined;
  idPrefix: string;
  disabled?: boolean;
}) {
  const initialType = cmsBlockTypes.includes(values?.blockType as CmsBlockType)
    ? (values?.blockType as CmsBlockType)
    : "HERO";
  const [selectedType, setSelectedType] = useState<CmsBlockType>(initialType);
  const [draftJson, setDraftJson] = useState<string>(
    values?.content ?? blockTemplates[initialType],
  );
  const [lastSyncedValues, setLastSyncedValues] = useState(values);

  if (values !== lastSyncedValues) {
    setLastSyncedValues(values);
    if (values?.blockType && cmsBlockTypes.includes(values.blockType as CmsBlockType)) {
      setSelectedType(values.blockType as CmsBlockType);
    }
    if (values?.content !== undefined) {
      setDraftJson(values.content);
    }
  }

  function handleTypeChange(nextType: CmsBlockType) {
    setSelectedType(nextType);
    if (!draftJson.trim() || templateSet.has(draftJson)) {
      setDraftJson(blockTemplates[nextType]);
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-[260px_1fr]">
      <div className="space-y-2">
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
          disabled={disabled}
          onClick={() => setDraftJson(blockTemplates[selectedType])}
        >
          Cargar plantilla del tipo
        </Button>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-content`}>Contenido JSON validado</Label>
        <textarea
          id={`${idPrefix}-content`}
          name="content"
          value={draftJson}
          onChange={(event) => setDraftJson(event.target.value)}
          required
          disabled={disabled}
          rows={8}
          className={`${inputClass} font-mono`}
        />
        <p className="text-xs text-muted-foreground">
          Se valida con esquema estricto según el tipo. Tokens vivos disponibles:{" "}
          <code className="font-mono">{"{{razon_social}}"}</code>,{" "}
          <code className="font-mono">{"{{dominio}}"}</code>,{" "}
          <code className="font-mono">{"{{correo}}"}</code>,{" "}
          <code className="font-mono">{"{{whatsapp}}"}</code>,{" "}
          <code className="font-mono">{"{{horario}}"}</code>,{" "}
          <code className="font-mono">{"{{garantia}}"}</code>,{" "}
          <code className="font-mono">{"{{promesa_entrega}}"}</code>,{" "}
          <code className="font-mono">{"{{store.name}}"}</code> y{" "}
          <code className="font-mono">{"{{store.domain}}"}</code>; se bloquea cualquier HTML o
          enlace inseguro.
        </p>
        {selectedType === "HERO" || selectedType === "IMAGE" ? (
          <p className="text-xs text-muted-foreground">
            Consulta o sube imágenes y copia su <code className="font-mono">mediaId</code> en la{" "}
            <a
              href="/admin/contenido/medios"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-4"
            >
              Mediateca
              <span className="sr-only"> (se abre en una nueva pestaña)</span>
            </a>
            .
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function CmsPageForm({
  page,
  openGraphImage,
  liveEdit = false,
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
}) {
  const action = page ? updateCmsPageAction : createCmsPageAction;
  const idPrefix = page ? `cms-page-${page.id}` : "cms-page-new";
  return (
    <StatefulForm
      action={action}
      submitLabel={page ? "Guardar página" : "Crear página"}
      className="space-y-5 rounded-xl border border-border bg-card p-5"
    >
      {(values, pending) => (
        <>
          {page ? <input type="hidden" name="pageId" value={page.id} /> : null}
          {page && liveEdit ? <input type="hidden" name="liveEdit" value="1" /> : null}
          <PageFields
            page={page}
            values={values}
            idPrefix={idPrefix}
            openGraphImage={openGraphImage}
            disabled={pending}
          />
          {!page ? (
            <BlockFields values={values} idPrefix="initial-block" disabled={pending} />
          ) : null}
        </>
      )}
    </StatefulForm>
  );
}

export function CmsAddBlockForm({ pageId }: { pageId: string }) {
  return (
    <StatefulForm
      action={addCmsBlockAction}
      submitLabel="Añadir bloque en borrador"
      className="space-y-4"
    >
      {(values, pending) => (
        <>
          <input type="hidden" name="pageId" value={pageId} />
          <BlockFields values={values} idPrefix="new-block" disabled={pending} />
        </>
      )}
    </StatefulForm>
  );
}

export function CmsNewVersionForm({
  blockId,
  content,
  srSuffix,
}: {
  blockId: string;
  content: string;
  srSuffix?: string;
}) {
  return (
    <StatefulForm
      action={createCmsVersionAction}
      submitLabel="Crear nueva versión"
      srSuffix={srSuffix}
      className="space-y-3"
    >
      {(values, pending) => {
        const currentContent = values?.content ?? content;
        return (
          <>
            <input type="hidden" name="blockId" value={blockId} />
            <div className="space-y-2">
              <Label htmlFor={`version-${blockId}`}>Contenido de la nueva versión</Label>
              <textarea
                id={`version-${blockId}`}
                name="content"
                defaultValue={currentContent}
                required
                disabled={pending}
                rows={7}
                className={`${inputClass} font-mono`}
              />
            </div>
          </>
        );
      }}
    </StatefulForm>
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
      {(values, pending) => {
        const effectiveAtDefault = values?.effectiveAt ?? "";
        return (
          <>
            <input type="hidden" name="versionId" value={versionId} />
            <div className="space-y-2">
              <Label htmlFor={`schedule-${versionId}`}>Fecha y hora (Colombia)</Label>
              <Input
                id={`schedule-${versionId}`}
                name="effectiveAt"
                type="datetime-local"
                defaultValue={effectiveAtDefault}
                disabled={pending}
                required
              />
            </div>
          </>
        );
      }}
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
      {(values, pending) => {
        const scheduledForDefault = values?.scheduledFor ?? "";
        return (
          <>
            <input type="hidden" name="pageId" value={pageId} />
            <div className="space-y-2">
              <Label htmlFor={`schedule-page-${pageId}`}>Fecha y hora (Colombia)</Label>
              <Input
                id={`schedule-page-${pageId}`}
                name="scheduledFor"
                type="datetime-local"
                defaultValue={scheduledForDefault}
                disabled={pending}
                required
              />
            </div>
          </>
        );
      }}
    </StatefulForm>
  );
}

export function CmsArchivePageForm({ pageId }: { pageId: string }) {
  return (
    <StatefulForm action={archiveCmsPageAction} submitLabel="Archivar página">
      {() => <input type="hidden" name="pageId" value={pageId} />}
    </StatefulForm>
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

export function StoreSettingsForm({ settings }: { settings: StoreSettingsInput }) {
  return (
    <StatefulForm
      action={saveStoreSettingsAction}
      submitLabel="Guardar configuración"
      className="grid gap-5 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
    >
      {(values, pending) => {
        const regimeDefault = values?.taxRegime ?? settings.taxRegime;
        const thresholdDefault =
          values?.annualRevenueAlertUvt ?? String(settings.annualRevenueAlertUvt);
        const currencyDefault = values?.currency ?? settings.currency;
        const timeZoneDefault = values?.timeZone ?? settings.timeZone;
        const prefixDefault = values?.orderNumberPrefix ?? settings.orderNumberPrefix;
        const paddingDefault = values?.orderNumberPadding ?? String(settings.orderNumberPadding);
        const uvtValueDefault = values?.uvtValueCents ?? settings.uvtValueCents;
        const uvtYearDefault = values?.uvtYear ?? String(settings.uvtYear);
        const shippingDefault = values?.standardShippingCents ?? settings.standardShippingCents;
        const promiseDefault = values?.deliveryPromiseDays ?? String(settings.deliveryPromiseDays);
        const reservationDefault =
          values?.reservationMinutes ?? String(settings.reservationMinutes);
        const clickAndCollectDefault = values
          ? ["on", "true"].includes(values.clickAndCollectEnabled ?? "")
          : settings.clickAndCollectEnabled;
        const localDeliveryDefault = values
          ? ["on", "true"].includes(values.localDeliveryEnabled ?? "")
          : settings.localDeliveryEnabled;
        const codDefault = values
          ? ["on", "true"].includes(values.codEnabled ?? "")
          : (settings.codEnabled ?? true);
        const whatsappE164Default = values?.whatsappE164 ?? settings.whatsappE164 ?? "";
        const whatsappFloatingDefault = values
          ? ["on", "true"].includes(values.whatsappFloatingEnabled ?? "")
          : (settings.storefrontConfig?.whatsapp?.floatingEnabled ?? true);
        const whatsappDefaultMsg =
          values?.whatsappDefaultMessage ??
          settings.storefrontConfig?.whatsapp?.defaultMessage ??
          "";
        const whatsappProductTpl =
          values?.whatsappProductMessageTemplate ??
          settings.storefrontConfig?.whatsapp?.productMessageTemplate ??
          "";
        const whatsappB2bMsg =
          values?.whatsappB2bMessage ?? settings.storefrontConfig?.whatsapp?.b2bMessage ?? "";
        const whatsappSupportMsg =
          values?.whatsappSupportMessage ??
          settings.storefrontConfig?.whatsapp?.supportMessage ??
          "";
        const footerSupportEmailDefault =
          values?.footerSupportEmail ?? settings.storefrontConfig?.footer?.supportEmail ?? "";
        const footerBusinessHoursDefault =
          values?.footerBusinessHours ?? settings.storefrontConfig?.footer?.businessHours ?? "";
        const footerDaneCoverageDefault =
          values?.footerDaneCoverageText ??
          settings.storefrontConfig?.footer?.daneCoverageText ??
          "";
        const socialInstagramDefault =
          values?.socialInstagram ??
          settings.storefrontConfig?.footer?.socialLinks?.instagram ??
          "";
        const socialFacebookDefault =
          values?.socialFacebook ?? settings.storefrontConfig?.footer?.socialLinks?.facebook ?? "";
        const socialYoutubeDefault =
          values?.socialYoutube ?? settings.storefrontConfig?.footer?.socialLinks?.youtube ?? "";
        const socialTiktokDefault =
          values?.socialTiktok ?? settings.storefrontConfig?.footer?.socialLinks?.tiktok ?? "";
        const socialLinkedinDefault =
          values?.socialLinkedin ?? settings.storefrontConfig?.footer?.socialLinks?.linkedin ?? "";
        const payWompiDefault = values
          ? ["on", "true"].includes(values.payWompi ?? "")
          : (settings.storefrontConfig?.paymentMethods?.wompi ?? true);
        const payVisaDefault = values
          ? ["on", "true"].includes(values.payVisa ?? "")
          : (settings.storefrontConfig?.paymentMethods?.visa ?? true);
        const payMastercardDefault = values
          ? ["on", "true"].includes(values.payMastercard ?? "")
          : (settings.storefrontConfig?.paymentMethods?.mastercard ?? true);
        const payPseDefault = values
          ? ["on", "true"].includes(values.payPse ?? "")
          : (settings.storefrontConfig?.paymentMethods?.pse ?? true);
        const payNequiDefault = values
          ? ["on", "true"].includes(values.payNequi ?? "")
          : (settings.storefrontConfig?.paymentMethods?.nequi ?? true);
        const payBancolombiaDefault = values
          ? ["on", "true"].includes(values.payBancolombia ?? "")
          : (settings.storefrontConfig?.paymentMethods?.bancolombia ?? true);
        const payDaviplataDefault = values
          ? ["on", "true"].includes(values.payDaviplata ?? "")
          : (settings.storefrontConfig?.paymentMethods?.daviplata ?? true);
        const promoEnabledDefault = values
          ? ["on", "true"].includes(values.promoEnabled ?? "")
          : (settings.storefrontConfig?.promoBanner?.enabled ?? false);
        const promoIdDefault =
          values?.promoId ?? settings.storefrontConfig?.promoBanner?.id ?? "promo-colombia-2026";
        const promoCmsPageSlugDefault =
          values?.promoCmsPageSlug ?? settings.storefrontConfig?.promoBanner?.cmsPageSlug ?? "";
        const promoBadgeDefault =
          values?.promoBadge ?? settings.storefrontConfig?.promoBanner?.badge ?? "";
        const promoTitleDefault =
          values?.promoTitle ?? settings.storefrontConfig?.promoBanner?.title ?? "";
        const promoBodyDefault =
          values?.promoBody ?? settings.storefrontConfig?.promoBanner?.body ?? "";
        const promoCtaLabelDefault =
          values?.promoCtaLabel ?? settings.storefrontConfig?.promoBanner?.ctaLabel ?? "";
        const promoCtaHrefDefault =
          values?.promoCtaHref ?? settings.storefrontConfig?.promoBanner?.ctaHref ?? "";
        const privacyVersionDefault =
          values?.privacyPolicyVersion ?? settings.privacyPolicyVersion ?? "1.1.0";
        const deliveryPromiseTextDefault =
          values?.deliveryPromiseText ??
          settings.storefrontConfig?.policies?.deliveryPromiseText ??
          "";
        const warrantySummaryDefault =
          values?.warrantySummary ?? settings.storefrontConfig?.policies?.warrantySummary ?? "";
        const legalEntityTypeDefault =
          values?.legalEntityType ??
          settings.storefrontConfig?.legalIdentity?.entityType ??
          "NATURAL_PERSON";
        const legalHolderNameDefault =
          values?.legalHolderName ?? settings.storefrontConfig?.legalIdentity?.holderName ?? "";
        const legalTaxIdDefault =
          values?.legalTaxId ?? settings.storefrontConfig?.legalIdentity?.taxId ?? "";
        const legalNotificationAddressDefault =
          values?.legalNotificationAddress ??
          settings.storefrontConfig?.legalIdentity?.notificationAddress ??
          "";
        const legalCityDefault =
          values?.legalCity ?? settings.storefrontConfig?.legalIdentity?.city ?? "Bogotá D.C.";
        const legalPrivacyEmailDefault =
          values?.legalPrivacyEmail ?? settings.storefrontConfig?.legalIdentity?.privacyEmail ?? "";
        const legalB2bEmailDefault =
          values?.legalB2bEmail ?? settings.storefrontConfig?.legalIdentity?.b2bEmail ?? "";
        const legalOrdersEmailDefault =
          values?.legalOrdersEmail ?? settings.storefrontConfig?.legalIdentity?.ordersEmail ?? "";
        const announcementEnabledDefault = values
          ? ["on", "true"].includes(values.announcementEnabled ?? "")
          : (settings.storefrontConfig?.announcementBar?.enabled ?? true);
        const announcementIdDefault =
          values?.announcementId ?? settings.storefrontConfig?.announcementBar?.id ?? "anuncio-1";
        const announcementMessageDefault =
          values?.announcementMessage ?? settings.storefrontConfig?.announcementBar?.message ?? "";
        const announcementCtaLabelDefault =
          values?.announcementCtaLabel ??
          settings.storefrontConfig?.announcementBar?.ctaLabel ??
          "";
        const announcementCtaHrefDefault =
          values?.announcementCtaHref ?? settings.storefrontConfig?.announcementBar?.ctaHref ?? "";

        return (
          <>
            <div className="space-y-2">
              <Label htmlFor="settings-regime">Régimen tributario</Label>
              <Select
                id="settings-regime"
                name="taxRegime"
                defaultValue={regimeDefault}
                disabled={pending}
              >
                <option value="NO_RESPONSABLE_IVA">No responsable de IVA</option>
                <option value="RESPONSABLE_IVA">Responsable de IVA</option>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-threshold">Alerta de ingresos anuales (UVT)</Label>
              <Input
                id="settings-threshold"
                name="annualRevenueAlertUvt"
                type="number"
                min="1"
                defaultValue={thresholdDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-currency">Moneda ISO</Label>
              <Input
                id="settings-currency"
                name="currency"
                defaultValue={currencyDefault}
                maxLength={3}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-timezone">Zona horaria IANA</Label>
              <Input
                id="settings-timezone"
                name="timeZone"
                defaultValue={timeZoneDefault}
                maxLength={64}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-prefix">Prefijo de orden</Label>
              <Input
                id="settings-prefix"
                name="orderNumberPrefix"
                defaultValue={prefixDefault}
                maxLength={12}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-padding">Dígitos del consecutivo</Label>
              <Input
                id="settings-padding"
                name="orderNumberPadding"
                type="number"
                min="1"
                max="12"
                defaultValue={paddingDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-uvt-value">UVT en centavos COP</Label>
              <Input
                id="settings-uvt-value"
                name="uvtValueCents"
                inputMode="numeric"
                pattern="[0-9]+"
                defaultValue={uvtValueDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-uvt-year">Año de la UVT</Label>
              <Input
                id="settings-uvt-year"
                name="uvtYear"
                type="number"
                min="2000"
                max="9999"
                defaultValue={uvtYearDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-shipping">Envío estándar (centavos COP)</Label>
              <Input
                id="settings-shipping"
                name="standardShippingCents"
                inputMode="numeric"
                pattern="[0-9]+"
                defaultValue={shippingDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-promise">Promesa de entrega (días calendario)</Label>
              <Input
                id="settings-promise"
                name="deliveryPromiseDays"
                type="number"
                min="1"
                max="365"
                defaultValue={promiseDefault}
                disabled={pending}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-reservation">Reserva de inventario (minutos)</Label>
              <Input
                id="settings-reservation"
                name="reservationMinutes"
                type="number"
                min="5"
                max="10080"
                defaultValue={reservationDefault}
                disabled={pending}
                required
              />
            </div>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                name="clickAndCollectEnabled"
                defaultChecked={clickAndCollectDefault}
                disabled={pending}
                className="size-4 accent-primary"
              />
              Habilitar recogida en sede
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                name="localDeliveryEnabled"
                defaultChecked={localDeliveryDefault}
                disabled={pending}
                className="size-4 accent-primary"
              />
              Habilitar entrega local Flex
            </label>
            <div
              id="privacyPolicyVersion"
              className="scroll-mt-28 space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3.5"
            >
              <Label htmlFor="settings-privacy-version">Versión de política de privacidad</Label>
              <Input
                id="settings-privacy-version"
                name="privacyPolicyVersion"
                defaultValue={privacyVersionDefault}
                maxLength={20}
                pattern="[0-9]+\.[0-9]+\.[0-9]+"
                placeholder="1.2.0"
                disabled={pending}
                required
              />
              <p className="text-xs font-medium text-foreground">
                Aviso Ley 1581: usa formato semver (por ejemplo{" "}
                <code className="font-mono">1.2.0</code>) e incrementa esta versión cada vez que
                modifiques textos de privacidad, tratamiento de datos o cookies para exigir nuevo
                consentimiento.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-delivery-promise-text">
                Texto visible de promesa de entrega
              </Label>
              <Input
                id="settings-delivery-promise-text"
                name="deliveryPromiseText"
                defaultValue={deliveryPromiseTextDefault}
                maxLength={360}
                placeholder="Despachos desde Bogotá D.C. con entrega propia y Aveonline nacional."
                disabled={pending}
              />
              <p className="text-xs text-muted-foreground">
                Se muestra en ficha de producto y en el token{" "}
                <code className="font-mono">{"{{promesa_entrega}}"}</code>.
              </p>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="settings-warranty-summary">Resumen legal de garantía</Label>
              <Input
                id="settings-warranty-summary"
                name="warrantySummary"
                defaultValue={warrantySummaryDefault}
                maxLength={360}
                placeholder="Garantía legal mínima de 12 meses en Colombia para productos nuevos (Ley 1480 de 2011)."
                disabled={pending}
              />
              <p className="text-xs text-muted-foreground">
                Alimenta el token <code className="font-mono">{"{{garantia}}"}</code> en CMS y
                documentos legales.
              </p>
            </div>
            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <div className="space-y-1">
                <p className="text-sm font-semibold">
                  Identidad legal del operador (Art. 50 Ley 1480 — solo en PostgreSQL, nunca en Git)
                </p>
                <p className="text-xs text-muted-foreground">
                  Alimenta en vivo <code className="font-mono">/legal</code> y los tokens{" "}
                  <code className="font-mono">{"{{titular_legal}}"}</code>,{" "}
                  <code className="font-mono">{"{{tipo_persona}}"}</code>,{" "}
                  <code className="font-mono">{"{{nit}}"}</code>,{" "}
                  <code className="font-mono">{"{{direccion_notificacion}}"}</code>,{" "}
                  <code className="font-mono">{"{{ciudad_domicilio}}"}</code>,{" "}
                  <code className="font-mono">{"{{regimen_tributario}}"}</code>,{" "}
                  <code className="font-mono">{"{{correo_privacidad}}"}</code>,{" "}
                  <code className="font-mono">{"{{correo_empresas}}"}</code> y{" "}
                  <code className="font-mono">{"{{correo_pedidos}}"}</code> sin guardar datos
                  personales en el código fuente.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-entity-type">Tipo de operador</Label>
                  <Select
                    id="settings-legal-entity-type"
                    name="legalEntityType"
                    defaultValue={legalEntityTypeDefault}
                    disabled={pending}
                  >
                    <option value="NATURAL_PERSON">Persona natural comerciante</option>
                    <option value="LEGAL_ENTITY">Persona jurídica (S.A.S. / sociedad)</option>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-holder-name">
                    Titular legal o razón social (opcional en pruebas)
                  </Label>
                  <Input
                    id="settings-legal-holder-name"
                    name="legalHolderName"
                    defaultValue={legalHolderNameDefault}
                    maxLength={200}
                    placeholder="Nombre completo en RUT o razón social"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-tax-id">
                    NIT / RUT con dígito de verificación
                  </Label>
                  <Input
                    id="settings-legal-tax-id"
                    name="legalTaxId"
                    defaultValue={legalTaxIdDefault}
                    maxLength={40}
                    placeholder="Ej. 1.012.345.678-9"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-city">Ciudad de domicilio y despacho</Label>
                  <Input
                    id="settings-legal-city"
                    name="legalCity"
                    defaultValue={legalCityDefault}
                    maxLength={80}
                    placeholder="Bogotá D.C."
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-legal-address">
                    Dirección física de notificación judicial (Art. 50 Ley 1480)
                  </Label>
                  <Input
                    id="settings-legal-address"
                    name="legalNotificationAddress"
                    defaultValue={legalNotificationAddressDefault}
                    maxLength={240}
                    placeholder="Dirección física en Colombia para notificaciones"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-privacy-email">
                    Correo de privacidad (Ley 1581)
                  </Label>
                  <Input
                    id="settings-legal-privacy-email"
                    name="legalPrivacyEmail"
                    type="email"
                    defaultValue={legalPrivacyEmailDefault}
                    maxLength={320}
                    placeholder="privacidad@mundonettech.co"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal-b2b-email">Correo B2B / empresas</Label>
                  <Input
                    id="settings-legal-b2b-email"
                    name="legalB2bEmail"
                    type="email"
                    defaultValue={legalB2bEmailDefault}
                    maxLength={320}
                    placeholder="empresas@mundonettech.co"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-legal-orders-email">
                    Correo de envíos automáticos / pedidos (Resend)
                  </Label>
                  <Input
                    id="settings-legal-orders-email"
                    name="legalOrdersEmail"
                    type="email"
                    defaultValue={legalOrdersEmailDefault}
                    maxLength={320}
                    placeholder="pedidos@mundonettech.co"
                    disabled={pending}
                  />
                </div>
              </div>
            </div>
            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Barra superior de anuncios (Storefront)</p>
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    name="announcementEnabled"
                    defaultChecked={announcementEnabledDefault}
                    disabled={pending}
                    className="size-4 accent-primary"
                  />
                  Mostrar barra de anuncios
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-announcement-id">Identificador del anuncio</Label>
                  <Input
                    id="settings-announcement-id"
                    name="announcementId"
                    defaultValue={announcementIdDefault}
                    maxLength={64}
                    pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-announcement-message">Mensaje principal</Label>
                  <Input
                    id="settings-announcement-message"
                    name="announcementMessage"
                    defaultValue={announcementMessageDefault}
                    maxLength={200}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-announcement-cta-label">
                    Texto del enlace (opcional)
                  </Label>
                  <Input
                    id="settings-announcement-cta-label"
                    name="announcementCtaLabel"
                    defaultValue={announcementCtaLabelDefault}
                    maxLength={48}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-announcement-cta-href">
                    Destino del enlace (opcional)
                  </Label>
                  <Input
                    id="settings-announcement-cta-href"
                    name="announcementCtaHref"
                    defaultValue={announcementCtaHrefDefault}
                    maxLength={300}
                    placeholder="/productos"
                    disabled={pending}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  Medios de pago visibles y Contraentrega (Footer, PDP y Checkout)
                </p>
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    name="codEnabled"
                    defaultChecked={codDefault}
                    disabled={pending}
                    className="size-4 accent-primary"
                  />
                  Habilitar pago contraentrega (COD)
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {[
                  { name: "payWompi", label: "Wompi", checked: payWompiDefault },
                  { name: "payVisa", label: "Visa", checked: payVisaDefault },
                  { name: "payMastercard", label: "Mastercard", checked: payMastercardDefault },
                  { name: "payPse", label: "PSE", checked: payPseDefault },
                  { name: "payNequi", label: "Nequi", checked: payNequiDefault },
                  { name: "payBancolombia", label: "Bancolombia", checked: payBancolombiaDefault },
                  { name: "payDaviplata", label: "Daviplata", checked: payDaviplataDefault },
                ].map((item) => (
                  <label key={item.name} className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name={item.name}
                      defaultChecked={item.checked}
                      disabled={pending}
                      className="size-4 accent-primary"
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">WhatsApp comercial y botón flotante</p>
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    name="whatsappFloatingEnabled"
                    defaultChecked={whatsappFloatingDefault}
                    disabled={pending}
                    className="size-4 accent-primary"
                  />
                  Mostrar botón flotante en catálogo y PDP
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-whatsapp-e164">Número WhatsApp (E.164)</Label>
                  <Input
                    id="settings-whatsapp-e164"
                    name="whatsappE164"
                    defaultValue={whatsappE164Default}
                    maxLength={16}
                    placeholder="+573001112233"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-whatsapp-default">
                    Mensaje general (Footer/catálogo)
                  </Label>
                  <Input
                    id="settings-whatsapp-default"
                    name="whatsappDefaultMessage"
                    defaultValue={whatsappDefaultMsg}
                    maxLength={300}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-whatsapp-product">
                    Plantilla PDP (usa {"{{productName}}"})
                  </Label>
                  <Input
                    id="settings-whatsapp-product"
                    name="whatsappProductMessageTemplate"
                    defaultValue={whatsappProductTpl}
                    maxLength={300}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-whatsapp-b2b">Mensaje canal B2B</Label>
                  <Input
                    id="settings-whatsapp-b2b"
                    name="whatsappB2bMessage"
                    defaultValue={whatsappB2bMsg}
                    maxLength={300}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-whatsapp-support">Mensaje soporte y ayuda</Label>
                  <Input
                    id="settings-whatsapp-support"
                    name="whatsappSupportMessage"
                    defaultValue={whatsappSupportMsg}
                    maxLength={300}
                    disabled={pending}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <p className="text-sm font-semibold">Footer, horarios, DANE y redes oficiales</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-footer-email">Correo visible de atención</Label>
                  <Input
                    id="settings-footer-email"
                    name="footerSupportEmail"
                    type="email"
                    defaultValue={footerSupportEmailDefault}
                    maxLength={320}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-footer-hours">Horarios de atención</Label>
                  <Input
                    id="settings-footer-hours"
                    name="footerBusinessHours"
                    defaultValue={footerBusinessHoursDefault}
                    maxLength={200}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-footer-dane">Texto de cobertura DANE</Label>
                  <Input
                    id="settings-footer-dane"
                    name="footerDaneCoverageText"
                    defaultValue={footerDaneCoverageDefault}
                    maxLength={200}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-social-instagram">Instagram (HTTPS opcional)</Label>
                  <Input
                    id="settings-social-instagram"
                    name="socialInstagram"
                    defaultValue={socialInstagramDefault}
                    maxLength={300}
                    placeholder="https://instagram.com/..."
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-social-facebook">Facebook (HTTPS opcional)</Label>
                  <Input
                    id="settings-social-facebook"
                    name="socialFacebook"
                    defaultValue={socialFacebookDefault}
                    maxLength={300}
                    placeholder="https://facebook.com/..."
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-social-youtube">YouTube (HTTPS opcional)</Label>
                  <Input
                    id="settings-social-youtube"
                    name="socialYoutube"
                    defaultValue={socialYoutubeDefault}
                    maxLength={300}
                    placeholder="https://youtube.com/..."
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-social-tiktok">TikTok (HTTPS opcional)</Label>
                  <Input
                    id="settings-social-tiktok"
                    name="socialTiktok"
                    defaultValue={socialTiktokDefault}
                    maxLength={300}
                    placeholder="https://tiktok.com/..."
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-social-linkedin">LinkedIn (HTTPS opcional)</Label>
                  <Input
                    id="settings-social-linkedin"
                    name="socialLinkedin"
                    defaultValue={socialLinkedinDefault}
                    maxLength={300}
                    placeholder="https://linkedin.com/..."
                    disabled={pending}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-secondary/35 p-4 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  Banner promocional Home (post-cookies, máx. 1 vez/sesión)
                </p>
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    name="promoEnabled"
                    defaultChecked={promoEnabledDefault}
                    disabled={pending}
                    className="size-4 accent-primary"
                  />
                  Habilitar banner promocional en Home
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-id">Identificador de campaña</Label>
                  <Input
                    id="settings-promo-id"
                    name="promoId"
                    defaultValue={promoIdDefault}
                    maxLength={64}
                    pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-cms-slug">
                    Slug de página CMS (prioritario si está publicada)
                  </Label>
                  <Input
                    id="settings-promo-cms-slug"
                    name="promoCmsPageSlug"
                    defaultValue={promoCmsPageSlugDefault}
                    maxLength={160}
                    placeholder="promo-home"
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-badge">Etiqueta superior (opcional)</Label>
                  <Input
                    id="settings-promo-badge"
                    name="promoBadge"
                    defaultValue={promoBadgeDefault}
                    maxLength={48}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-title">Título respaldo</Label>
                  <Input
                    id="settings-promo-title"
                    name="promoTitle"
                    defaultValue={promoTitleDefault}
                    maxLength={120}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="settings-promo-body">Descripción respaldo</Label>
                  <Input
                    id="settings-promo-body"
                    name="promoBody"
                    defaultValue={promoBodyDefault}
                    maxLength={300}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-cta-label">Texto del enlace (opcional)</Label>
                  <Input
                    id="settings-promo-cta-label"
                    name="promoCtaLabel"
                    defaultValue={promoCtaLabelDefault}
                    maxLength={48}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-promo-cta-href">Destino del enlace (opcional)</Label>
                  <Input
                    id="settings-promo-cta-href"
                    name="promoCtaHref"
                    defaultValue={promoCtaHrefDefault}
                    maxLength={300}
                    placeholder="/productos"
                    disabled={pending}
                  />
                </div>
              </div>
            </div>
          </>
        );
      }}
    </StatefulForm>
  );
}

export function CmsMediaUploadForm() {
  const router = useRouter();
  const submitting = useRef(false);
  const [status, setStatus] = useState<{
    phase: "idle" | "uploading" | "success" | "error";
    message: string;
    code: string;
    progress: number | null;
  }>({ phase: "idle", message: "", code: "", progress: null });
  const pending = status.phase === "uploading";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = event.currentTarget;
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
      onSubmit={submit}
      aria-label="Subir medio CMS"
      aria-busy={pending}
      className="space-y-4 rounded-xl border border-border bg-card p-5"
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
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="media-alt">Texto alternativo</Label>
        <Input
          id="media-alt"
          name="altText"
          defaultValue=""
          required
          maxLength={250}
          disabled={pending}
        />
      </div>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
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
        {(values, pending) => {
          const currentAlt = values?.altText ?? altText;
          return (
            <>
              <input type="hidden" name="mediaId" value={mediaId} />
              <div className="space-y-2">
                <Label htmlFor={`alt-${mediaId}`}>Texto alternativo</Label>
                <Input
                  id={`alt-${mediaId}`}
                  name="altText"
                  defaultValue={currentAlt}
                  required
                  disabled={pending}
                  maxLength={250}
                />
              </div>
            </>
          );
        }}
      </StatefulForm>
      <StatefulForm
        action={archiveCmsMediaAction}
        submitLabel="Archivar activo"
        srSuffix={srSuffix}
      >
        {() => <input type="hidden" name="mediaId" value={mediaId} />}
      </StatefulForm>
    </div>
  );
}
