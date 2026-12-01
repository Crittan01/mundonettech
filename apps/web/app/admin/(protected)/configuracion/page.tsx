import { resolveStorefrontConfig, StoreSettingsService } from "@mundonettech/cms";
import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import Link from "next/link";

import { StoreSettingsForm } from "@/components/admin/store-settings-form";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminCard,
  AdminPageHeader,
  AdminStatusBadge,
  StorefrontVisibilityChip,
} from "@/components/admin/ui";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";
import { storefrontFallback } from "@/lib/storefront";

export const metadata = { title: "Configuración de tienda" };

const taxRegimeLabels = {
  NO_RESPONSABLE_IVA: "No responsable de IVA",
  RESPONSABLE_IVA: "Responsable de IVA",
} as const;

const bogotaFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

export default async function StoreSettingsPage() {
  const session = await requireAdminPage("settings:read");
  const database = getDatabase();
  const [stored, daneDirectory, now] = await Promise.all([
    new StoreSettingsService(database).get(),
    database.daneDepartment.findMany({
      select: {
        code: true,
        name: true,
        municipalities: {
          select: { code: true, name: true, locationType: true },
          orderBy: { name: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
    getDatabaseClock(database),
  ]);
  const referenceYear = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Bogota",
      year: "numeric",
    }).format(now),
  );
  const daneOptions = daneDirectory.flatMap((department) =>
    department.municipalities.map((municipality) => ({
      code: municipality.code,
      name: municipality.name,
      departmentCode: department.code,
      departmentName: department.name,
      locationType: municipality.locationType,
    })),
  );
  const resolvedStorefront = resolveStorefrontConfig(
    stored?.storefrontConfig,
    storefrontFallback(),
  );
  const settings = {
    taxRegime: stored?.taxRegime ?? storeConfig.tax.regime,
    annualRevenueAlertUvt: stored?.annualRevenueAlertUvt ?? storeConfig.tax.annualRevenueAlertUvt,
    currency: stored?.currency ?? storeConfig.currency,
    timeZone: stored?.timeZone ?? storeConfig.timeZone,
    orderNumberPrefix: stored?.orderNumberPrefix ?? storeConfig.orderNumber.prefix,
    orderNumberPadding: stored?.orderNumberPadding ?? 4,
    uvtValueCents: stored?.uvtValueCents.toString() ?? storeConfig.tax.uvtValueCents,
    uvtYear: stored?.uvtYear ?? storeConfig.tax.uvtYear,
    standardShippingCents:
      stored?.standardShippingCents.toString() ?? storeConfig.checkout.standardShippingCents,
    deliveryPromiseDays: stored?.deliveryPromiseDays ?? storeConfig.checkout.deliveryPromiseDays,
    reservationMinutes: stored?.reservationMinutes ?? storeConfig.checkout.reservationMinutes,
    clickAndCollectEnabled: stored?.clickAndCollectEnabled ?? false,
    localDeliveryEnabled: stored?.localDeliveryEnabled ?? false,
    codEnabled: stored?.codEnabled ?? storeConfig.storefront.codEnabled,
    whatsappE164:
      stored?.whatsappE164?.trim() ||
      (typeof stored?.storefrontConfig === "object" &&
      stored.storefrontConfig !== null &&
      !Array.isArray(stored.storefrontConfig) &&
      Object.hasOwn(stored.storefrontConfig, "whatsapp")
        ? null
        : storeConfig.storefront.whatsappE164),
    privacyPolicyVersion:
      stored?.privacyPolicyVersion ?? storeConfig.storefront.privacyPolicyVersion,
    storefrontConfig: {
      announcementBar: {
        enabled: resolvedStorefront.announcementBar.enabled,
        id: resolvedStorefront.announcementBar.id,
        message: resolvedStorefront.announcementBar.message,
        ...(resolvedStorefront.announcementBar.ctaLabel
          ? { ctaLabel: resolvedStorefront.announcementBar.ctaLabel }
          : {}),
        ...(resolvedStorefront.announcementBar.ctaHref
          ? { ctaHref: resolvedStorefront.announcementBar.ctaHref }
          : {}),
      },
      whatsapp: resolvedStorefront.whatsapp,
      footer: resolvedStorefront.footer,
      paymentMethods: resolvedStorefront.paymentMethods,
      promoBanner: {
        enabled: resolvedStorefront.promoBanner.enabled,
        id: resolvedStorefront.promoBanner.id,
        ...(resolvedStorefront.promoBanner.cmsPageSlug
          ? { cmsPageSlug: resolvedStorefront.promoBanner.cmsPageSlug }
          : {}),
        ...(resolvedStorefront.promoBanner.badge
          ? { badge: resolvedStorefront.promoBanner.badge }
          : {}),
        title: resolvedStorefront.promoBanner.title,
        body: resolvedStorefront.promoBanner.body,
        ...(resolvedStorefront.promoBanner.ctaLabel
          ? { ctaLabel: resolvedStorefront.promoBanner.ctaLabel }
          : {}),
        ...(resolvedStorefront.promoBanner.ctaHref
          ? { ctaHref: resolvedStorefront.promoBanner.ctaHref }
          : {}),
      },
      policies: resolvedStorefront.policies,
      legalIdentity: resolvedStorefront.legalIdentity,
    },
  };
  const canWrite = hasAdminPermission(session.profile.role, "settings:write");
  const canReadIntegrations = hasAdminPermission(session.profile.role, "integrations:read");
  const canReadAudit = hasAdminPermission(session.profile.role, "audit:read");
  const storefrontFlags = [
    settings.codEnabled ? "COD activo" : null,
    settings.storefrontConfig.announcementBar.enabled ? "Barra activa" : null,
    settings.storefrontConfig.promoBanner.enabled ? "Banner promo activo" : null,
  ].filter((item): item is string => item !== null);
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Parámetros operativos y escaparate"
        title="Configuración"
        description="Revisa y actualiza los parámetros operativos, fiscales y logísticos separados del contenido editorial. Aquí no se almacenan secretos."
        badge={
          <StorefrontVisibilityChip
            state="LIVE"
            label={
              storefrontFlags.length > 0
                ? `Tienda activa · ${storefrontFlags.length} módulos`
                : "Tienda activa · Configuración base"
            }
            publicHref="/"
            publicLabel="Ver tienda"
          />
        }
        links={
          canReadIntegrations || canReadAudit ? (
            <>
              {canReadIntegrations ? (
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/integraciones"
                >
                  Ir a integraciones y bóveda
                </Link>
              ) : null}
              {canReadAudit ? (
                <Link
                  className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground"
                  href="/admin/auditoria"
                >
                  Consultar registros de auditoría
                </Link>
              ) : null}
            </>
          ) : undefined
        }
      />

      <AdminCard
        title="Estado rápido de tienda"
        headingId="storefront-status-title"
        padding="compact"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <AdminStatusBadge
            status={settings.codEnabled ? "ENABLED" : "DISABLED"}
            label={
              settings.codEnabled
                ? "Contraentrega (COD): habilitado"
                : "Contraentrega (COD): desactivado"
            }
            dot
          />
          <AdminStatusBadge
            status={settings.storefrontConfig.announcementBar.enabled ? "ENABLED" : "DISABLED"}
            label={
              settings.storefrontConfig.announcementBar.enabled
                ? "Barra de anuncios: activa"
                : "Barra de anuncios: desactivada"
            }
            dot
          />
          <AdminStatusBadge
            status={settings.storefrontConfig.promoBanner.enabled ? "ENABLED" : "DISABLED"}
            label={
              settings.storefrontConfig.promoBanner.enabled
                ? "Banner promocional: activo"
                : "Banner promocional: desactivado"
            }
            dot
          />
        </div>
      </AdminCard>

      {canWrite ? (
        <>
          <CmsStepUp session={session} />
          <StoreSettingsForm
            settings={settings}
            daneOptions={daneOptions}
            referenceYear={referenceYear}
          />
        </>
      ) : (
        <AdminCard
          title="Parámetros vigentes"
          headingId="readonly-settings-title"
          description="Vista de solo lectura para tu rol actual."
          badge={<AdminStatusBadge tone="neutral" label="Solo lectura" />}
        >
          <dl className="grid gap-4 sm:grid-cols-2">
            {Object.entries({
              "Régimen tributario": taxRegimeLabels[settings.taxRegime],
              "Alerta UVT": String(settings.annualRevenueAlertUvt),
              Moneda: settings.currency,
              "Zona horaria": settings.timeZone,
              "Prefijo de orden": settings.orderNumberPrefix,
              "Dígitos del consecutivo": String(settings.orderNumberPadding),
              "UVT vigente": `${settings.uvtYear} · ${formatCopCents(settings.uvtValueCents)}`,
              "Envío estándar": formatCopCents(settings.standardShippingCents),
              "Promesa de entrega": `${settings.deliveryPromiseDays} días calendario`,
              "Texto promesa de entrega": settings.storefrontConfig.policies.deliveryPromiseText,
              "Resumen de garantía": settings.storefrontConfig.policies.warrantySummary,
              "Reserva de inventario": `${settings.reservationMinutes} minutos`,
              "Recogida en sede": settings.clickAndCollectEnabled ? "Sí" : "No",
              "Entrega propia en Bogotá (zonas locales)": settings.localDeliveryEnabled
                ? "Sí"
                : "No",
              "Pago contraentrega (COD)": settings.codEnabled ? "Habilitado" : "Desactivado",
              "WhatsApp comercial": settings.whatsappE164 ?? "No configurado",
              "Botón flotante WhatsApp": settings.storefrontConfig.whatsapp.floatingEnabled
                ? "Visible en catálogo y PDP"
                : "Oculto",
              "Correo de soporte": settings.storefrontConfig.footer.supportEmail,
              "Correo de privacidad": settings.storefrontConfig.legalIdentity.privacyEmail,
              "Correo B2B / empresas": settings.storefrontConfig.legalIdentity.b2bEmail,
              "Correo de envíos automáticos": settings.storefrontConfig.legalIdentity.ordersEmail,
              "Tipo de operador legal":
                settings.storefrontConfig.legalIdentity.entityType === "LEGAL_ENTITY"
                  ? "Persona jurídica"
                  : "Persona natural comerciante",
              "Titular legal (Art. 50 Ley 1480)":
                settings.storefrontConfig.legalIdentity.holderName ??
                "Pendiente (solo en BD, nunca en Git)",
              "NIT / RUT":
                settings.storefrontConfig.legalIdentity.taxId ??
                "Pendiente (solo en BD, nunca en Git)",
              "Domicilio y notificación": settings.storefrontConfig.legalIdentity
                .notificationAddress
                ? `${settings.storefrontConfig.legalIdentity.notificationAddress}, ${settings.storefrontConfig.legalIdentity.city}`
                : `${settings.storefrontConfig.legalIdentity.city} (dirección pendiente en BD)`,
              "Horario de atención": settings.storefrontConfig.footer.businessHours,
              "Cobertura DANE": settings.storefrontConfig.footer.daneCoverageText,
              "Versión política de privacidad": settings.privacyPolicyVersion,
              "Barra de anuncios": settings.storefrontConfig.announcementBar.enabled
                ? settings.storefrontConfig.announcementBar.message
                : "Desactivada",
              "Banner promo Home": settings.storefrontConfig.promoBanner.enabled
                ? settings.storefrontConfig.promoBanner.title ||
                  settings.storefrontConfig.promoBanner.cmsPageSlug ||
                  "Activo"
                : "Desactivado",
            }).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border/80 bg-secondary/45 p-3.5">
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </AdminCard>
      )}
      <AdminCard padding="compact">
        {stored?.updatedBy ? (
          <p className="text-sm break-all text-muted-foreground">
            Última actualización (hora de Colombia): {bogotaFormatter.format(stored.updatedAt)} ·{" "}
            {stored.updatedBy.displayName} ({stored.updatedBy.email})
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Todavía se usan los valores canónicos de configuración.
          </p>
        )}
      </AdminCard>
    </div>
  );
}
