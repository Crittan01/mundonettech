import { hasAdminPermission, type MetaCatalogIssueCode } from "@mundonettech/core";
import type { MetaCapiEventStatus } from "@mundonettech/db";
import { CredentialCursorError, CredentialKeyRingError } from "@mundonettech/integrations";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  CredentialRotationForm,
  MfaStepUpTriggerButton,
  ReencryptCredentialForm,
  RevokeCredentialForm,
  TestCredentialConnectionForm,
  WompiCredentialWizard,
  type ActiveIntegrationProviderSummary,
  type IntegrationCredentialView,
} from "@/components/admin/integration-credential-forms";
import { IntegrationProviderGuide } from "@/components/admin/integration-provider-guide";
import { MetaCapiDashboard } from "@/components/admin/meta-capi-dashboard";
import { MetaCatalogRefreshButton } from "@/components/admin/meta-catalog-refresh-button";
import {
  OperationalCredentialForm,
  type ActiveOperationalProviderSummary,
} from "@/components/admin/operational-credential-form";
import type { OperationalProvider } from "@/components/admin/integration-provider-guides";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { integrationProviderLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import {
  getIntegrationCredentialVault,
  getIntegrationEnvironment,
  metaCapiService,
} from "@/lib/integrations";
import {
  AdminAuthorizationError,
  getAdminSession,
  requireAdminPage,
  type AdminSession,
} from "@/lib/security/admin-auth";
import { getMetaCatalogFeed } from "@/lib/seo-data";

export const metadata = { title: "Integraciones y bóveda" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const feedIssueLabels: Record<MetaCatalogIssueCode, string> = {
  INVALID_ID: "Identificador de variante inválido",
  INVALID_GROUP: "Identificador de grupo inválido",
  INVALID_TITLE: "Título ausente o inválido",
  INVALID_DESCRIPTION: "Descripción ausente o inválida",
  INVALID_LINK: "Enlace de producto inválido",
  MISSING_IMAGE: "Falta una imagen pública real",
  INVALID_IMAGE: "La imagen no tiene una URL segura",
  INVALID_BRAND: "Marca ausente o inválida",
  INVALID_PRICE: "Precio inválido",
  INVALID_INVENTORY: "Inventario inválido",
  INVALID_GTIN: "GTIN inválido; se omite el identificador",
  INVALID_WEIGHT: "Peso logístico inválido",
};

const capiStatusOptions: readonly (readonly [MetaCapiEventStatus, string])[] = [
  ["PENDING", "Estado: Pendiente"],
  ["DISPATCHING", "Estado: Despachando"],
  ["SENT", "Estado: Recibido por Meta"],
  ["SKIPPED", "Estado: Descartado sin envío"],
  ["FAILED", "Estado: Fallo determinista"],
  ["UNCERTAIN", "Estado: Resultado incierto"],
];
const allowedCapiStatuses = new Set<string>(capiStatusOptions.map(([status]) => status));

const uuidCursorPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

type IntegrationTab = "conexiones" | "meta" | "credenciales";

function integrationsHref(options: {
  cursor?: string;
  capiEstado: MetaCapiEventStatus | "ALL";
  capiPagina: number;
  tab?: IntegrationTab;
}): string {
  const params = new URLSearchParams();
  if (options.tab) params.set("tab", options.tab);
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.capiEstado !== "ALL") params.set("capiEstado", options.capiEstado);
  if (options.capiPagina > 1) params.set("capiPagina", String(options.capiPagina));
  const qs = params.toString();
  return qs ? `/admin/integraciones?${qs}` : "/admin/integraciones";
}

const statusProviders = [
  { key: "wompi", label: "Wompi · Pagos", testable: true },
  { key: "aveonline", label: "Aveonline · Logística", testable: true },
  { key: "resend", label: "Resend · Correo", testable: false },
  { key: "dian", label: "DIAN · Facturación", testable: false },
  { key: "gemini", label: "Gemini · Copiloto B2B", testable: false },
  { key: "meta", label: "Meta · Conversions API", testable: false },
] as const;

type StatusProviderKey = (typeof statusProviders)[number]["key"];

function buildActiveProviderSummaries(
  items: readonly IntegrationCredentialView[],
  environment: string,
): Partial<Record<StatusProviderKey, ActiveIntegrationProviderSummary>> {
  const summaries: Partial<Record<StatusProviderKey, ActiveIntegrationProviderSummary>> = {};
  for (const item of items) {
    if (item.revokedAt !== null || item.environment !== environment) continue;
    const provider = item.provider as StatusProviderKey;
    if (!statusProviders.some((entry) => entry.key === provider)) continue;
    const existing = summaries[provider];
    if (!existing) {
      summaries[provider] = {
        id: item.id,
        count: 1,
        keyVersion: item.keyVersion,
        updatedAtLabel: dateFormatter.format(new Date(item.updatedAt)),
      };
    } else {
      summaries[provider] = {
        ...existing,
        count: existing.count + 1,
      };
    }
  }
  return summaries;
}

function loadDaneDirectory() {
  return getDatabase().daneDepartment.findMany({
    select: {
      code: true,
      name: true,
      municipalities: {
        select: { code: true, name: true, locationType: true },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });
}

export default async function IntegrationsPage({
  searchParams,
}: {
  readonly searchParams?: Promise<{
    cursor?: string | string[];
    capiEstado?: string | string[];
    capiPagina?: string | string[];
    tab?: string | string[];
  }>;
} = {}) {
  const session = await requireAdminPage("integrations:read");
  const canWrite = hasAdminPermission(session.profile.role, "integrations:write");
  let recentSession: AdminSession | null = null;
  try {
    recentSession = await getAdminSession({
      permission: "integrations:read",
      requireRecentMfa: true,
    });
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      if (error.code === "MFA_STALE") {
        recentSession = null;
      } else if (error.code === "AAL1") {
        redirect("/admin/login/mfa");
      } else {
        redirect(`/admin/login?reason=${error.code === "TIMEOUT" ? "timeout" : "security"}`);
      }
    } else {
      throw error;
    }
  }
  const environment = getIntegrationEnvironment();
  const params = (await searchParams) ?? {};
  const rawCursor = single(params.cursor);
  const validatedCursor = rawCursor && uuidCursorPattern.test(rawCursor) ? rawCursor : undefined;
  const rawCapiEstado = (single(params.capiEstado) ?? "ALL").trim().toUpperCase();
  const capiEstado: MetaCapiEventStatus | "ALL" = allowedCapiStatuses.has(rawCapiEstado)
    ? (rawCapiEstado as MetaCapiEventStatus)
    : "ALL";
  const requestedCapiPage = parsePositivePage(single(params.capiPagina));
  const rawTab = single(params.tab)?.trim().toLowerCase();
  const requestedTab: IntegrationTab | undefined =
    rawTab === "conexiones" || rawTab === "meta" || rawTab === "credenciales" ? rawTab : undefined;
  const defaultIntegrationTab: IntegrationTab =
    requestedTab ??
    (single(params.capiEstado) !== undefined || single(params.capiPagina) !== undefined
      ? "meta"
      : rawCursor !== undefined
        ? "credenciales"
        : "conexiones");

  let protectedData: {
    readonly credentials: Awaited<
      ReturnType<ReturnType<typeof getIntegrationCredentialVault>["list"]>
    >;
    readonly cursor: string | undefined;
    readonly invalidCursor: boolean;
    readonly feed: Awaited<ReturnType<typeof getMetaCatalogFeed>>;
    readonly metaEventsPage: Awaited<
      ReturnType<ReturnType<typeof metaCapiService>["listEventsPage"]>
    >;
  } | null = null;
  let daneDirectory: Awaited<ReturnType<typeof loadDaneDirectory>> = [];

  if (recentSession) {
    let vault: ReturnType<typeof getIntegrationCredentialVault>;
    try {
      vault = getIntegrationCredentialVault();
    } catch (error) {
      if (error instanceof CredentialKeyRingError) {
        return (
          <div className="space-y-6">
            <AdminPageHeader
              eyebrow="Bóveda cifrada"
              title="Integraciones y bóveda"
              description={
                <>
                  Ambiente activo: <span className="font-mono">{environment}</span>.
                </>
              }
              badge={<AdminStatusBadge label="Llavero pendiente" tone="warning" dot />}
            />
            <AdminCard
              title="Llavero de bóveda pendiente de configuración"
              className="border-warning"
            >
              <p role="alert" className="text-sm text-muted-foreground">
                Configura las variables{" "}
                <code className="font-mono break-all">
                  INTEGRATION_CREDENTIAL_KEYS_{environment}
                </code>{" "}
                y{" "}
                <code className="font-mono break-all">
                  INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_{environment}
                </code>{" "}
                (en local basta ejecutar <code className="font-mono">make db-start</code>) para
                gestionar credenciales cifradas y eventos de Meta CAPI.
              </p>
            </AdminCard>
          </div>
        );
      }
      throw error;
    }
    const actorAdminUserId = recentSession.profile.id;
    const loadCredentials = async () => {
      try {
        const result = await vault.list(actorAdminUserId, {
          includeRevoked: true,
          limit: 100,
          ...(validatedCursor ? { cursor: validatedCursor } : {}),
        });
        return {
          credentials: result,
          cursor: validatedCursor,
          invalidCursor: rawCursor !== undefined && validatedCursor === undefined,
        };
      } catch (error) {
        if (error instanceof CredentialCursorError) {
          const fallback = await vault.list(actorAdminUserId, {
            includeRevoked: true,
            limit: 100,
          });
          return { credentials: fallback, cursor: undefined, invalidCursor: true };
        }
        throw error;
      }
    };
    const [credentialsResult, feed, metaEventsPage, loadedDane] = await Promise.all([
      loadCredentials(),
      getMetaCatalogFeed(),
      metaCapiService().listEventsPage(actorAdminUserId, {
        ...(capiEstado !== "ALL" ? { status: capiEstado } : {}),
        page: requestedCapiPage,
        pageSize: 20,
      }),
      canWrite ? loadDaneDirectory() : Promise.resolve([]),
    ]);
    protectedData = {
      credentials: credentialsResult.credentials,
      cursor: credentialsResult.cursor,
      invalidCursor: credentialsResult.invalidCursor,
      feed,
      metaEventsPage,
    };
    daneDirectory = loadedDane;
  } else if (canWrite) {
    daneDirectory = await loadDaneDirectory();
  }

  const daneOptions = daneDirectory.flatMap((department) =>
    department.municipalities.map((municipality) => ({
      code: municipality.code,
      name: municipality.name,
      departmentCode: department.code,
      departmentName: department.name,
      locationType: municipality.locationType,
    })),
  );
  const items: IntegrationCredentialView[] = protectedData
    ? protectedData.credentials.items.map((credential) => ({
        id: credential.id,
        provider: credential.provider,
        environment: credential.environment,
        keyVersion: credential.keyVersion,
        createdAt: credential.createdAt.toISOString(),
        updatedAt: credential.updatedAt.toISOString(),
        revokedAt: credential.revokedAt?.toISOString() ?? null,
      }))
    : [];
  const environmentIsProd = environment === "PRD";
  const environmentBadgeLabel = environmentIsProd ? "PRD · Producción" : `${environment} · Sandbox`;
  const environmentBadgeTone = environmentIsProd ? "success" : "info";
  const activeCredentialsCount = items.filter(
    (item) => item.revokedAt === null && item.environment === environment,
  ).length;
  const activeByProvider = protectedData
    ? buildActiveProviderSummaries(items, environment)
    : undefined;
  const activeWompiSummary = activeByProvider?.wompi;
  const activeOperationalProviders:
    Readonly<Partial<Record<OperationalProvider, ActiveOperationalProviderSummary>>> | undefined =
    activeByProvider
      ? {
          ...(activeByProvider.aveonline ? { aveonline: activeByProvider.aveonline } : {}),
          ...(activeByProvider.resend ? { resend: activeByProvider.resend } : {}),
          ...(activeByProvider.dian ? { dian: activeByProvider.dian } : {}),
          ...(activeByProvider.gemini ? { gemini: activeByProvider.gemini } : {}),
          ...(activeByProvider.meta ? { meta: activeByProvider.meta } : {}),
        }
      : undefined;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow={`Bóveda cifrada · ${environment}`}
        title="Integraciones y bóveda"
        description={
          protectedData
            ? "Credenciales aisladas por ambiente con cifrado autenticado, rotación optimista y auditoría. Los descriptores nunca contienen nonce, texto cifrado, etiquetas de autenticación ni secretos."
            : "Confirma tu autenticador para leer los descriptores y eventos de integraciones. Puedes continuar preparando formularios sin perder cambios mientras renuevas tu ventana MFA."
        }
        badge={
          protectedData ? (
            <AdminStatusBadge label={environmentBadgeLabel} tone={environmentBadgeTone} dot />
          ) : (
            <AdminStatusBadge label="MFA requerido" tone="warning" dot />
          )
        }
        links={
          hasAdminPermission(session.profile.role, "integrations:read") ? (
            <Link
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4 sm:min-h-0"
              href="/admin/canales"
            >
              Administrar canales de venta
            </Link>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          label="Ambiente activo"
          value={environment}
          hint={environmentIsProd ? "Entorno productivo aislado" : "Sandbox / pruebas aislado"}
          tone={environmentBadgeTone}
        />
        <AdminKpiCard
          label="Feed Meta elegible"
          value={protectedData ? numberFormatter.format(protectedData.feed.accepted) : "Protegido"}
          hint={
            protectedData
              ? `${protectedData.feed.issues.length} observaciones de validación`
              : "Confirma tu autenticador para consultar"
          }
          tone={
            protectedData
              ? protectedData.feed.issues.length === 0
                ? "success"
                : "warning"
              : "warning"
          }
        />
        <AdminKpiCard
          label="Eventos Meta CAPI"
          value={
            protectedData ? numberFormatter.format(protectedData.metaEventsPage.total) : "Protegido"
          }
          hint={
            protectedData ? "Derivados de pagos reales" : "Confirma tu autenticador para consultar"
          }
          tone={protectedData ? "info" : "warning"}
        />
        <AdminKpiCard
          label="Credenciales en página"
          value={protectedData ? numberFormatter.format(items.length) : "Protegido"}
          hint={
            protectedData
              ? `${activeCredentialsCount} activas en página`
              : "Descriptores protegidos por verificación MFA"
          }
          tone={protectedData ? (activeCredentialsCount > 0 ? "success" : "neutral") : "warning"}
        />
      </div>

      <CmsStepUp session={session} />

      <AdminTabs
        key={defaultIntegrationTab}
        ariaLabel="Áreas de integraciones y bóveda"
        defaultTabId={defaultIntegrationTab}
        tabs={[
          {
            id: "conexiones",
            label: "Conexiones y guías",
            content: (
              <div className="min-w-0 space-y-6">
                <div className="min-w-0">
                  {protectedData && activeByProvider ? (
                    <AdminCard
                      headingId="active-connections-summary"
                      title={`Estado de integraciones en ${environment}`}
                      description="Resumen en tiempo real de las credenciales activas en la bóveda cifrada. Los secretos guardados nunca vuelven a mostrarse en los formularios."
                      badge={
                        <AdminStatusBadge
                          status={activeCredentialsCount > 0 ? "ACTIVE" : "PENDING"}
                          label={
                            activeCredentialsCount > 0
                              ? `${numberFormatter.format(activeCredentialsCount)} ${activeCredentialsCount === 1 ? "activa" : "activas"}`
                              : "Sin conexiones activas"
                          }
                          tone={activeCredentialsCount > 0 ? "success" : "neutral"}
                          dot
                        />
                      }
                    >
                      <ul
                        aria-label={`Estado de proveedores en ${environment}`}
                        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
                      >
                        {statusProviders.map((entry) => {
                          const active = activeByProvider[entry.key];
                          return (
                            <li
                              key={entry.key}
                              data-testid={`integration-status-${entry.key}`}
                              className={`flex min-w-0 flex-col justify-between gap-3 rounded-xl border p-4 ${
                                active
                                  ? "border-success/45 bg-card"
                                  : "border-border/80 bg-secondary/25"
                              }`}
                            >
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h3 className="text-sm font-semibold text-foreground">
                                    {entry.label}
                                  </h3>
                                  <AdminStatusBadge
                                    status={active ? "ACTIVE" : "PENDING"}
                                    label={
                                      active
                                        ? active.count > 1
                                          ? `Conectado (${active.count})`
                                          : "Conectado"
                                        : "Sin configurar"
                                    }
                                    tone={active ? "success" : "neutral"}
                                    dot
                                  />
                                </div>
                                {active ? (
                                  <p className="text-xs text-muted-foreground">
                                    Clave v{active.keyVersion} · act. {active.updatedAtLabel}
                                  </p>
                                ) : (
                                  <p className="text-xs text-muted-foreground">
                                    Sin credencial activa en {environment}.
                                  </p>
                                )}
                              </div>
                              {active ? (
                                <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                                  {entry.testable ? (
                                    <TestCredentialConnectionForm credentialId={active.id} />
                                  ) : null}
                                  <Link
                                    href="/admin/integraciones?tab=credenciales"
                                    className="inline-flex min-h-8 items-center text-xs font-medium text-primary underline underline-offset-4"
                                  >
                                    Gestionar o rotar
                                  </Link>
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </AdminCard>
                  ) : (
                    <AdminCard
                      headingId="active-connections-mfa-gate"
                      title="Estado de integraciones protegido por MFA"
                      description="Confirma tu verificación de dos pasos para consultar qué proveedores ya tienen credenciales activas y habilitar «Probar conexión»."
                      badge={<AdminStatusBadge label="MFA requerido" tone="warning" dot />}
                      actions={
                        <MfaStepUpTriggerButton label="Confirmar autenticador para ver estado" />
                      }
                    >
                      <p className="text-sm text-muted-foreground">
                        Tus integraciones activas (por ejemplo Aveonline o Wompi) pueden estar ya
                        registradas en {environment}, pero por seguridad no consultamos ni mostramos
                        el estado de la bóveda hasta validar tu código de 6 dígitos en la{" "}
                        <a
                          href="#admin-step-up-prompt"
                          className="font-medium text-primary underline underline-offset-4"
                        >
                          verificación reciente de dos pasos
                        </a>
                        . Al confirmar tu código, el resumen y los botones «Probar conexión»
                        aparecerán automáticamente sin borrar lo que hayas escrito.
                      </p>
                    </AdminCard>
                  )}
                </div>
                {canWrite ? (
                  <div className="grid min-w-0 gap-6 xl:grid-cols-2">
                    <AdminCard
                      headingId="wompi-setup"
                      title="Conectar una cuenta Wompi"
                      description="Usa Web Checkout firmado en servidor; los datos de tarjeta se ingresan únicamente en la página segura de Wompi."
                      badge={
                        protectedData ? (
                          <AdminStatusBadge
                            status={activeWompiSummary ? "ACTIVE" : "PENDING"}
                            label={activeWompiSummary ? "Conectado" : "Sin configurar"}
                            tone={activeWompiSummary ? "success" : "neutral"}
                            dot
                          />
                        ) : undefined
                      }
                    >
                      <WompiCredentialWizard
                        environment={environment}
                        activeSummary={activeWompiSummary}
                        mfaStale={!protectedData}
                      />
                    </AdminCard>
                    <AdminCard
                      headingId="operational-setup"
                      title="Conectar logística, correo, facturación, Gemini o Meta"
                      description="Cada contrato se valida antes de cifrar. El proveedor DIAN debe firmar y transmitir el XML; las credenciales nunca se muestran en descriptores ni registros."
                    >
                      <OperationalCredentialForm
                        environment={environment}
                        daneOptions={daneOptions}
                        activeProviders={activeOperationalProviders}
                        mfaStale={!protectedData}
                      />
                    </AdminCard>
                  </div>
                ) : (
                  <AdminCard title="Vista de solo lectura">
                    <p className="text-sm text-muted-foreground">
                      Vista de solo lectura: tu rol puede consultar descriptores, pero no modificar
                      credenciales.
                    </p>
                  </AdminCard>
                )}
                <AdminCard
                  headingId="mercado-libre-guide"
                  title="Mercado Libre · OAuth oficial"
                  description="La autorización con PKCE S256, reconexión y desvinculación se administran exclusivamente en Canales de venta."
                  actions={
                    <Button asChild variant="outline" size="sm">
                      <Link href="/admin/canales">Ir a canales de venta</Link>
                    </Button>
                  }
                >
                  <IntegrationProviderGuide provider="mercado-libre" environment={environment} />
                </AdminCard>
              </div>
            ),
          },
          {
            id: "meta",
            label: "Meta y eventos",
            content: protectedData ? (
              <div className="min-w-0 space-y-6">
                <AdminCard
                  id="meta-feed"
                  headingId="meta-feed-title"
                  title="Catálogo de Meta"
                  description="CSV por variante con precio COP, inventario, enlaces e identificadores reales. Las variantes sin imagen pública no se anuncian; nunca se fabrican datos para completarlas."
                  actions={
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href="/api/feeds/meta-catalog"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-primary underline underline-offset-4"
                      >
                        Abrir feed CSV
                        <span className="sr-only"> (se abre en una nueva pestaña)</span>
                      </a>
                      {canWrite ? <MetaCatalogRefreshButton /> : null}
                    </div>
                  }
                >
                  <div className="space-y-4">
                    <p role="status" className="text-sm font-medium text-foreground">
                      {protectedData.feed.accepted} variantes elegibles ·{" "}
                      {protectedData.feed.issues.length} observaciones de validación
                    </p>
                    {protectedData.feed.issues.length > 0 ? (
                      <details className="rounded-xl border border-border bg-secondary/40 p-4 text-sm">
                        <summary className="cursor-pointer font-medium text-foreground">
                          Revisar observaciones del catálogo
                        </summary>
                        <ul className="mt-3 space-y-2">
                          {protectedData.feed.issues.map((issue, index) => (
                            <li key={`${issue.id}-${issue.code}-${index}`} className="break-all">
                              <span className="font-mono text-xs">{issue.id}</span> ·{" "}
                              {Object.hasOwn(feedIssueLabels, issue.code)
                                ? feedIssueLabels[issue.code]
                                : "Observación de validación"}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Todas las variantes activas superan la validación.
                      </p>
                    )}
                  </div>
                </AdminCard>

                <AdminCard
                  id="meta-capi"
                  headingId="meta-capi-title"
                  title={`Eventos Meta Conversions API (${numberFormatter.format(protectedData.metaEventsPage.total)})`}
                  description="El evento de compra se deriva del pago real y usa un identificador único por orden. La revocación cancela envíos pendientes; los resultados inciertos solo continúan tras conciliación con MFA."
                >
                  <div className="space-y-4">
                    <AdminFilterBar
                      action="/admin/integraciones"
                      formKey={`${capiEstado}|${protectedData.cursor ?? ""}`}
                      clearHref={
                        capiEstado !== "ALL"
                          ? integrationsHref({
                              ...(protectedData.cursor ? { cursor: protectedData.cursor } : {}),
                              capiEstado: "ALL",
                              capiPagina: 1,
                              tab: "meta",
                            })
                          : undefined
                      }
                      clearLabel="Limpiar"
                    >
                      <input type="hidden" name="tab" value="meta" />
                      {protectedData.cursor ? (
                        <input type="hidden" name="cursor" value={protectedData.cursor} />
                      ) : null}
                      <Select
                        name="capiEstado"
                        defaultValue={capiEstado}
                        aria-label="Filtrar eventos Meta CAPI por estado"
                        fullWidth={false}
                      >
                        <option value="ALL">Todos los estados</option>
                        {capiStatusOptions.map(([status, label]) => (
                          <option key={status} value={status}>
                            {label}
                          </option>
                        ))}
                      </Select>
                      <Button type="submit" variant="outline">
                        Filtrar
                      </Button>
                    </AdminFilterBar>

                    <MetaCapiDashboard
                      events={protectedData.metaEventsPage.items}
                      canWrite={canWrite}
                    />

                    {protectedData.metaEventsPage.total > 0 ? (
                      <nav
                        aria-label="Paginación de eventos Meta CAPI"
                        className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4"
                      >
                        <span className="text-sm text-muted-foreground">
                          Página {protectedData.metaEventsPage.page} de{" "}
                          {protectedData.metaEventsPage.totalPages} ·{" "}
                          {numberFormatter.format(protectedData.metaEventsPage.total)}{" "}
                          {protectedData.metaEventsPage.total === 1 ? "evento" : "eventos"}
                        </span>
                        <div className="flex gap-2">
                          {protectedData.metaEventsPage.page > 1 ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={integrationsHref({
                                  ...(protectedData.cursor ? { cursor: protectedData.cursor } : {}),
                                  capiEstado,
                                  tab: "meta",
                                  capiPagina: protectedData.metaEventsPage.page - 1,
                                })}
                              >
                                Anterior
                              </Link>
                            </Button>
                          ) : null}
                          {protectedData.metaEventsPage.page <
                          protectedData.metaEventsPage.totalPages ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={integrationsHref({
                                  ...(protectedData.cursor ? { cursor: protectedData.cursor } : {}),
                                  capiEstado,
                                  tab: "meta",
                                  capiPagina: protectedData.metaEventsPage.page + 1,
                                })}
                              >
                                Siguiente
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </nav>
                    ) : null}
                  </div>
                </AdminCard>
              </div>
            ) : (
              <div className="min-w-0 space-y-6">
                <AdminCard
                  id="meta-mfa-gate"
                  headingId="meta-mfa-gate-title"
                  title="Catálogo de Meta y eventos CAPI protegidos"
                  badge={<AdminStatusBadge label="MFA requerido" tone="warning" dot />}
                >
                  <p className="text-sm text-muted-foreground">
                    Confirma tu autenticador en la sección superior (
                    <a
                      href="#admin-step-up-prompt"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      verificación reciente de dos pasos
                    </a>
                    ) para consultar el diagnóstico del feed de Meta y los eventos Conversions API.
                  </p>
                </AdminCard>
              </div>
            ),
          },
          {
            id: "credenciales",
            label: "Credenciales registradas",
            badge: protectedData ? (
              <span aria-hidden="true">
                <AdminStatusBadge
                  label={numberFormatter.format(items.length)}
                  tone={activeCredentialsCount > 0 ? "success" : "neutral"}
                  className="tabular-nums"
                />
              </span>
            ) : undefined,
            content: protectedData ? (
              <div className="min-w-0 space-y-6">
                <AdminCard
                  headingId="credential-list"
                  title="Credenciales registradas"
                  description={
                    <span role="status">
                      Mostrando {numberFormatter.format(items.length)}{" "}
                      {items.length === 1 ? "registro" : "registros"} en esta página
                    </span>
                  }
                >
                  <div className="space-y-4">
                    {protectedData.invalidCursor ? (
                      <p
                        role="alert"
                        className="rounded-xl border border-destructive bg-card p-3 text-sm text-destructive"
                      >
                        El cursor de paginación ya no es válido; mostramos la primera página.
                      </p>
                    ) : null}

                    {items.length === 0 ? (
                      <AdminEmptyState
                        title={`No hay credenciales en ${environment}`}
                        description="Las integraciones de pago, logística, correo, facturación, copiloto B2B y Meta permanecerán inactivas hasta que un administrador autorizado registre sus credenciales en la pestaña Conexiones y guías."
                      />
                    ) : (
                      <ul className="space-y-4">
                        {items.map((credential) => {
                          const providerLabel = Object.hasOwn(
                            integrationProviderLabels,
                            credential.provider,
                          )
                            ? integrationProviderLabels[credential.provider]!
                            : "Proveedor registrado";
                          return (
                            <li
                              key={credential.id}
                              className="rounded-xl border border-border bg-secondary/25 p-5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-4">
                                <div className="min-w-0">
                                  <h3 className="font-mono text-sm font-semibold break-all text-foreground">
                                    Credencial {credential.id}
                                  </h3>
                                  <p className="mt-1 text-sm text-muted-foreground">
                                    {providerLabel} · {credential.environment} · clave v
                                    {credential.keyVersion}
                                  </p>
                                </div>
                                <AdminStatusBadge
                                  status={credential.revokedAt ? "REVOKED" : "ACTIVE"}
                                  label={credential.revokedAt ? "Revocada" : "Activa"}
                                  dot
                                />
                              </div>
                              <dl className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
                                <div>
                                  <dt className="font-medium text-foreground">Creada</dt>
                                  <dd className="mt-1">
                                    {dateFormatter.format(new Date(credential.createdAt))}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="font-medium text-foreground">
                                    {credential.revokedAt ? "Revocada" : "Actualizada"}
                                  </dt>
                                  <dd className="mt-1">
                                    {dateFormatter.format(
                                      new Date(credential.revokedAt ?? credential.updatedAt),
                                    )}
                                  </dd>
                                </div>
                              </dl>
                              {!credential.revokedAt &&
                              (canWrite ||
                                credential.provider === "wompi" ||
                                credential.provider === "aveonline") ? (
                                <div className="mt-5 space-y-4 border-t border-border pt-4">
                                  <div className="flex flex-wrap items-start gap-3">
                                    {credential.provider === "wompi" ||
                                    credential.provider === "aveonline" ? (
                                      <TestCredentialConnectionForm credentialId={credential.id} />
                                    ) : null}
                                    {canWrite ? (
                                      <ReencryptCredentialForm credentialId={credential.id} />
                                    ) : null}
                                  </div>
                                  {canWrite ? (
                                    <>
                                      <details>
                                        <summary className="cursor-pointer text-sm font-medium text-foreground">
                                          {credential.provider === "mercado-libre"
                                            ? `Guía de conexión de ${providerLabel}`
                                            : `Rotar secretos de ${providerLabel}`}
                                        </summary>
                                        <div className="mt-4">
                                          {credential.provider === "wompi" ? (
                                            <CredentialRotationForm credential={credential} />
                                          ) : credential.provider === "aveonline" ||
                                            credential.provider === "resend" ||
                                            credential.provider === "dian" ||
                                            credential.provider === "gemini" ||
                                            credential.provider === "meta" ? (
                                            <OperationalCredentialForm
                                              environment={environment}
                                              credential={{
                                                id: credential.id,
                                                provider: credential.provider,
                                              }}
                                              daneOptions={
                                                credential.provider === "dian" ? daneOptions : []
                                              }
                                            />
                                          ) : credential.provider === "mercado-libre" ? (
                                            <IntegrationProviderGuide
                                              provider="mercado-libre"
                                              environment={environment}
                                              compact
                                              headingLevel="h4"
                                            />
                                          ) : (
                                            <p className="text-sm text-muted-foreground">
                                              Este proveedor usa un contrato de rotación
                                              administrado por su integración.
                                            </p>
                                          )}
                                        </div>
                                      </details>
                                      {credential.provider === "mercado-libre" ? (
                                        <p className="text-sm text-muted-foreground">
                                          Para desvincular o reconectar Mercado Libre de forma
                                          segura, administra la cuenta en{" "}
                                          <Link className="underline" href="/admin/canales">
                                            Canales de venta
                                          </Link>
                                          .
                                        </p>
                                      ) : (
                                        <details>
                                          <summary className="cursor-pointer text-sm font-medium text-destructive">
                                            Revocar acceso
                                          </summary>
                                          <div className="mt-4 max-w-sm">
                                            <RevokeCredentialForm credentialId={credential.id} />
                                          </div>
                                        </details>
                                      )}
                                    </>
                                  ) : null}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {protectedData.cursor || protectedData.credentials.nextCursor ? (
                      <nav
                        aria-label="Paginación de credenciales"
                        className="flex flex-wrap gap-3 border-t border-border/80 pt-4"
                      >
                        {protectedData.cursor ? (
                          <Link
                            className="text-sm font-medium text-primary underline underline-offset-4"
                            href={integrationsHref({
                              capiEstado,
                              tab: "credenciales",
                              capiPagina: protectedData.metaEventsPage.page,
                            })}
                          >
                            Primera página
                          </Link>
                        ) : null}
                        {protectedData.credentials.nextCursor ? (
                          <Link
                            className="text-sm font-medium text-primary underline underline-offset-4"
                            href={integrationsHref({
                              cursor: protectedData.credentials.nextCursor,
                              capiEstado,
                              tab: "credenciales",
                              capiPagina: protectedData.metaEventsPage.page,
                            })}
                          >
                            Siguiente página
                          </Link>
                        ) : null}
                      </nav>
                    ) : null}
                  </div>
                </AdminCard>
              </div>
            ) : (
              <div className="min-w-0 space-y-6">
                <AdminCard
                  headingId="credential-list-mfa-gate"
                  title="Credenciales registradas protegidas"
                  badge={<AdminStatusBadge label="MFA requerido" tone="warning" dot />}
                >
                  <p className="text-sm text-muted-foreground">
                    Confirma tu autenticador en la sección superior (
                    <a
                      href="#admin-step-up-prompt"
                      className="font-medium text-primary underline underline-offset-4"
                    >
                      verificación reciente de dos pasos
                    </a>
                    ) para consultar los descriptores cifrados del ambiente y administrar rotaciones
                    o pruebas de conexión.
                  </p>
                </AdminCard>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
