import { formatCopCents, hasAdminPermission } from "@mundonettech/core";
import { CredentialKeyRingError } from "@mundonettech/integrations";
import Link from "next/link";
import { z } from "zod";

import { ChannelAccountActions } from "@/components/admin/channel-account-actions";
import {
  ChannelListingCreateForm,
  ChannelListingSyncActions,
  ChannelOfferAddForm,
  ChannelOfferEditForm,
  ProcessChannelJobsButton,
} from "@/components/admin/channel-catalog-forms";
import { ChannelConnectionForm } from "@/components/admin/channel-connection-form";
import { ChannelOrderDashboardView } from "@/components/admin/channel-order-dashboard";
import { CmsStepUp } from "@/components/admin/cms-step-up";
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
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { formatChannelPercentage } from "@/lib/channel-pricing-preview";
import {
  channelAccountService,
  channelCatalogService,
  channelOrderService,
  getIntegrationEnvironment,
  mercadoLibreOAuthRedirectUri,
} from "@/lib/integrations";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Canales y publicaciones" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const statusLabels: Record<string, string> = {
  ACTIVE: "Activa",
  REAUTH_REQUIRED: "Requiere autorización",
  DISCONNECTED: "Desvinculada",
  DRAFT: "Borrador",
  PAUSED: "Pausada",
  RECONCILE_REQUIRED: "Requiere conciliación",
  CLOSED: "Cerrada",
};
const jobStatusLabels: Record<string, string> = {
  PENDING: "Pendiente",
  PROCESSING: "En proceso",
  RETRY_SCHEDULED: "Reintento programado",
  SUCCEEDED: "Completado",
  FAILED: "Fallido",
  UNCERTAIN: "Incierto",
  SUPERSEDED: "Reemplazado",
};
const jobKindLabels: Record<string, string> = {
  PUBLISH: "Publicación",
  SYNC_CONTENT: "Contenido/estado",
  SYNC_PRICE: "Precio",
  SYNC_LOCAL_STOCK: "Inventario",
  RECONCILE_REMOTE: "Conciliación",
};
const providerErrorLabels: Readonly<Record<string, string>> = {
  FULL_STOCK_DIVERGENCE:
    "Mercado Libre Full reporta una cantidad distinta a la instantánea local. Full solo se concilia por lectura; no se escribe desde la tienda.",
  REMOTE_DIVERGENCE:
    "El precio, inventario o identidad remota difiere de la instantánea esperada. Revisa el vendedor antes de reintentar.",
  REMOTE_STATUS_DIVERGENCE:
    "El estado remoto en Mercado Libre difiere del esperado o está en revisión del proveedor. Revisa tu cuenta de vendedor antes de reintentar.",
  PROVIDER_UNCERTAIN:
    "Mercado Libre no confirmó un resultado duradero. Concilia por SKU antes de cualquier reintento.",
  PROVIDER_REJECTED:
    "Mercado Libre rechazó los datos enviados. Revisa la configuración del vendedor y la categoría antes de reintentar.",
  INVALID_RESPONSE:
    "Mercado Libre devolvió una respuesta inválida o incompleta. Concilia el estado remoto antes de reintentar.",
  PERSISTENCE_CONFLICT:
    "Hubo un conflicto al guardar la respuesta remota. Concilia el estado antes de reintentar.",
  SYNC_UNCERTAIN:
    "La sincronización terminó sin confirmación duradera. Concilia el estado remoto antes de cualquier escritura.",
  CLAIM_EXPIRED:
    "El reclamo del trabajo expiró antes de confirmar el resultado. Concilia el estado remoto antes de reintentar.",
  VERSION_CONFLICT:
    "El inventario cambió durante la escritura. El proceso en segundo plano releerá x-version antes de reintentar.",
  ACCOUNT_DISCONNECTED:
    "La cuenta fue desvinculada; reconectarla no reactiva publicaciones automáticamente.",
  UNAUTHORIZED: "Mercado Libre rechazó el token. Reconecta la cuenta antes de continuar.",
  CHANNEL_API_UNAUTHORIZED:
    "Mercado Libre rechazó el token durante una consulta o sincronización. Reconecta la cuenta antes de continuar.",
  REMOTE_REVOCATION_UNCERTAIN:
    "Acceso local revocado; Mercado Libre no confirmó la revocación remota. Revisa los permisos en la cuenta de vendedor.",
  REFRESH_GRANT_INVALID:
    "Mercado Libre invalidó la autorización. Reconecta la cuenta con el vendedor correcto.",
  REFRESH_CLIENT_REJECTED:
    "Mercado Libre rechazó las credenciales de la aplicación al renovar el token. Reconecta la cuenta.",
  REFRESH_ACCESS_DENIED:
    "Mercado Libre denegó el acceso durante la renovación del token. Reconecta la cuenta con el vendedor principal.",
  REFRESH_INVALID_RESPONSE:
    "Mercado Libre devolvió una respuesta inválida al renovar el token. Reconecta la cuenta de forma segura.",
  REFRESH_REJECTED:
    "Mercado Libre rechazó la renovación del token. Reconecta la cuenta antes de continuar.",
  REFRESH_CONFLICT:
    "La cuenta o su credencial cambiaron durante la renovación. Revisa el estado y reconecta si es necesario.",
  REFRESH_FORBIDDEN:
    "La cuenta administradora ya no está autorizada para renovar el token. Reconecta con un usuario autorizado.",
  REFRESH_UNCERTAIN:
    "Una renovación anterior terminó sin confirmación duradera. Reconecta la cuenta antes de sincronizar.",
  INVALID_INPUT: "Los datos de la publicación no cumplen el contrato esperado por Mercado Libre.",
  NOT_FOUND: "El recurso asociado ya no existe en Mercado Libre o en el catálogo local.",
  FORBIDDEN: "La cuenta no tiene permisos suficientes para completar esta operación.",
  CONFLICT:
    "El estado cambió en otra operación concurrente. Recarga y concilia antes de continuar.",
  REAUTH_REQUIRED: "Reconecta la cuenta de Mercado Libre antes de sincronizar.",
  RECONCILE_REQUIRED:
    "Primero concilia el estado remoto de la publicación; no se creará un duplicado.",
  SUPERSEDED: "El trabajo fue reemplazado por una solicitud más reciente.",
};
const oauthMessages: Record<string, { message: string; error: boolean }> = {
  connected: {
    message: "Cuenta de Mercado Libre conectada y tokens cifrados correctamente.",
    error: false,
  },
  denied: {
    message: "Mercado Libre no autorizó la conexión. Puedes iniciar una nueva autorización.",
    error: true,
  },
  forbidden: {
    message:
      "La cuenta administradora que inició la autorización ya no tiene permisos activos en este ambiente.",
    error: true,
  },
  expired: {
    message: "La autorización expiró. Inicia una nueva conexión con MFA reciente.",
    error: true,
  },
  replay: {
    message: "El estado OAuth es inválido o ya fue utilizado. Inicia una nueva conexión.",
    error: true,
  },
  conflict: {
    message:
      "La cuenta cambió durante la conexión. Revisa la cuenta existente antes de reintentar.",
    error: true,
  },
  uncertain: {
    message:
      "No pudimos confirmar el resultado. No se reutilizó el código; inicia una nueva autorización.",
    error: true,
  },
};

function maskedSeller(value: string): string {
  if (value.length < 5) return "••••";
  return `${value.slice(0, 2)}••••${value.slice(-2)}`;
}

const jobFailureShortLabels: Readonly<Record<string, string>> = {
  FULL_STOCK_DIVERGENCE: "Divergencia de inventario en Mercado Libre Full",
  REMOTE_DIVERGENCE: "Divergencia frente al estado remoto",
  REMOTE_STATUS_DIVERGENCE: "Divergencia de estado remoto",
  PROVIDER_UNCERTAIN: "Resultado incierto del proveedor",
  PROVIDER_REJECTED: "Datos rechazados por Mercado Libre",
  INVALID_RESPONSE: "Respuesta inválida de Mercado Libre",
  PERSISTENCE_CONFLICT: "Conflicto al persistir el resultado remoto",
  SYNC_UNCERTAIN: "Sincronización sin confirmación duradera",
  CLAIM_EXPIRED: "Reclamo de trabajo expirado",
  VERSION_CONFLICT: "Conflicto de versión de inventario remoto",
  ACCOUNT_DISCONNECTED: "Cuenta desvinculada",
  UNAUTHORIZED: "Token rechazado por Mercado Libre",
  CHANNEL_API_UNAUTHORIZED: "Token rechazado por la API de Mercado Libre",
  REMOTE_REVOCATION_UNCERTAIN: "Revocación remota sin confirmar",
  REFRESH_GRANT_INVALID: "Autorización invalidada",
  REFRESH_CLIENT_REJECTED: "Aplicación rechazada al renovar token",
  REFRESH_ACCESS_DENIED: "Acceso denegado al renovar token",
  REFRESH_INVALID_RESPONSE: "Respuesta inválida al renovar token",
  REFRESH_REJECTED: "Renovación de token rechazada",
  REFRESH_CONFLICT: "Conflicto concurrente al renovar token",
  REFRESH_FORBIDDEN: "Operador sin permisos para renovar token",
  REFRESH_UNCERTAIN: "Renovación anterior sin confirmación",
  INVALID_INPUT: "Datos inválidos para la sincronización",
  NOT_FOUND: "Recurso no encontrado",
  FORBIDDEN: "Operación no autorizada",
  CONFLICT: "Conflicto de estado concurrente",
  REAUTH_REQUIRED: "Requiere reconectar la cuenta",
  RECONCILE_REQUIRED: "Requiere conciliación remota previa",
  SUPERSEDED: "Reemplazado por un trabajo más reciente",
};

type ChannelTab = "cuentas" | "publicaciones" | "pedidos";

const allowedListingStatuses = [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "RECONCILE_REQUIRED",
  "CLOSED",
] as const;

function providerErrorMessage(code: string): string {
  return Object.hasOwn(providerErrorLabels, code)
    ? providerErrorLabels[code]!
    : "La última operación no terminó correctamente. Revisa el trabajo y concilia antes de reintentar.";
}

function formatJobFailureCode(code: string): string {
  return Object.hasOwn(jobFailureShortLabels, code)
    ? jobFailureShortLabels[code]!
    : "Fallo operativo registrado";
}

export default async function ChannelsPage({ searchParams }: PageProps<"/admin/canales">) {
  const session = await requireAdminPage("integrations:read");
  const canWrite = hasAdminPermission(session.profile.role, "integrations:write");
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const canReconcile = canWrite && canReadFinance;
  const params = await searchParams;
  const q = (single(params.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);
  const rawEstado = (single(params.estado) ?? "").trim().toUpperCase();
  const estado = (allowedListingStatuses as readonly string[]).includes(rawEstado) ? rawEstado : "";
  const rawCuenta = single(params.cuenta)?.trim() ?? "";
  const cuenta = z.string().uuid().safeParse(rawCuenta).success ? rawCuenta : "";
  const rawTab = single(params.tab)?.trim().toLowerCase();
  const requestedTab: ChannelTab | undefined =
    rawTab === "cuentas" || rawTab === "publicaciones" || rawTab === "pedidos" ? rawTab : undefined;
  const environment = getIntegrationEnvironment();
  let catalog: ReturnType<typeof channelCatalogService>;
  let channelOrders: ReturnType<typeof channelOrderService>;
  let accountService: ReturnType<typeof channelAccountService>;
  try {
    accountService = channelAccountService();
    catalog = channelCatalogService();
    channelOrders = channelOrderService();
  } catch (error) {
    const isMissingMedia =
      error instanceof Error && error.message.includes("MEDIA_BASE_URL is required");
    if (isMissingMedia || error instanceof CredentialKeyRingError) {
      return (
        <div className="space-y-6">
          <AdminPageHeader
            eyebrow="Mercado Libre MCO"
            title="Canales de venta"
            description={
              <>
                Ambiente activo: <span className="font-mono">{environment}</span>.
              </>
            }
            badge={<AdminStatusBadge label="Configuración pendiente" tone="warning" dot />}
          />
          <AdminCard
            title="Configuración previa requerida para canales externos"
            className="border-warning"
          >
            <p role="alert" className="text-sm text-muted-foreground">
              {isMissingMedia
                ? "Define NEXT_PUBLIC_MEDIA_BASE_URL (origen público de medios) para habilitar la gestión de publicaciones e imágenes de Mercado Libre."
                : `Configura INTEGRATION_CREDENTIAL_KEYS_${environment} e INTEGRATION_CREDENTIAL_ACTIVE_KEY_VERSION_${environment} para habilitar la bóveda de canales.`}
            </p>
          </AdminCard>
        </div>
      );
    }
    throw error;
  }

  const [accounts, listings, variants, jobs, orderDashboard] = await Promise.all([
    accountService.listAccounts(session.profile.id),
    catalog.listListings(session.profile.id, cuenta || undefined),
    canWrite ? catalog.listPublishableVariants(session.profile.id) : Promise.resolve([]),
    catalog.listSyncJobs(session.profile.id),
    channelOrders.dashboard(session.profile.id),
  ]);
  const normalizedQ = q.toLowerCase();
  const filteredListings = listings.filter((listing) => {
    if (estado && listing.status !== estado) return false;
    if (!normalizedQ) return true;
    return (
      listing.familyName.toLowerCase().includes(normalizedQ) ||
      listing.productName.toLowerCase().includes(normalizedQ) ||
      listing.sku.toLowerCase().includes(normalizedQ) ||
      (listing.externalUserProductId?.toLowerCase().includes(normalizedQ) ?? false) ||
      listing.offers.some(
        (offer) => offer.externalItemId?.toLowerCase().includes(normalizedQ) ?? false,
      )
    );
  });
  const hasListingFilters = Boolean(q || estado || cuenta);
  const defaultTab: ChannelTab = requestedTab ?? (hasListingFilters ? "publicaciones" : "cuentas");
  const locationEntries = canWrite
    ? await Promise.all(
        orderDashboard.orders
          .filter((order) => order.stockStatus === "REVIEW_REQUIRED")
          .map(
            async (order) =>
              [
                order.id,
                await channelOrders.listStockLocationChoices(session.profile.id, order.id),
              ] as const,
          ),
      )
    : [];
  const locations = Object.fromEntries(locationEntries);
  const activeAccounts = accounts.filter((account) => account.status === "ACTIVE");
  const redirectUri = mercadoLibreOAuthRedirectUri();
  const oauthKey = single(params.oauth);
  const outcome =
    oauthKey && Object.hasOwn(oauthMessages, oauthKey) ? oauthMessages[oauthKey] : undefined;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow={`Mercado Libre MCO · ${environment}`}
        title="Canales de venta"
        description="Conecta vendedores de Mercado Libre Colombia y administra User Products, ofertas, inventario y precios con trabajos persistentes. Ningún secreto aparece en descriptores, trabajos ni auditoría."
        badge={<AdminStatusBadge label={environment} tone="primary" dot />}
        actions={canWrite ? <ProcessChannelJobsButton /> : undefined}
        links={
          hasAdminPermission(session.profile.role, "integrations:read") ? (
            <Link
              className="text-sm font-medium text-primary underline underline-offset-4"
              href="/admin/integraciones"
            >
              Ir a integraciones y bóveda
            </Link>
          ) : undefined
        }
      />

      {outcome ? (
        <p
          role={outcome.error ? "alert" : "status"}
          className={`rounded-2xl border bg-card p-4 text-sm font-medium shadow-xs ${
            outcome.error ? "border-destructive text-destructive" : "border-success text-foreground"
          }`}
        >
          {outcome.message}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          label="Ambiente activo"
          value={environment}
          hint="Cada conexión queda ligada a MCO"
          tone="primary"
        />
        <AdminKpiCard
          label="Cuentas activas"
          value={`${activeAccounts.length} / ${accounts.length}`}
          hint="Tokens cifrados con llavero local"
          tone={activeAccounts.length > 0 ? "success" : "warning"}
        />
        <AdminKpiCard
          label="Publicaciones"
          value={`${numberFormatter.format(filteredListings.length)} / ${numberFormatter.format(listings.length)}`}
          hint="Ventana de hasta 100 más recientes"
          tone="info"
        />
        <AdminKpiCard
          label="Trabajos evaluados"
          value={numberFormatter.format(jobs.length)}
          hint="Con huella y conciliación"
          tone="neutral"
        />
      </div>

      {canWrite ? <CmsStepUp session={session} /> : null}

      <AdminTabs
        key={defaultTab}
        ariaLabel="Gestión de canales de venta"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "cuentas",
            label: "Cuentas y conexión",
            badge: <AdminStatusBadge label={accounts.length} tone="neutral" />,
            content: (
              <div className="space-y-6">
                {canWrite ? (
                  <AdminCard
                    headingId="connect-channel"
                    title="Conectar una cuenta de Mercado Libre"
                    description="Registra una aplicación para MCO con la URI de retorno fija y habilita PKCE. El intercambio ocurre exclusivamente entre servidores y exige MFA reciente."
                  >
                    <ChannelConnectionForm environment={environment} redirectUri={redirectUri} />
                  </AdminCard>
                ) : (
                  <AdminCard title="Permisos del módulo">
                    <div className="space-y-2 text-sm text-muted-foreground">
                      <p>
                        Vista de solo lectura: tu rol puede consultar cuentas, publicaciones,
                        tarifas y trabajos, pero no modificarlos.
                      </p>
                      <p className="text-xs">
                        URI de retorno OAuth configurada:{" "}
                        <span className="font-mono break-all">{redirectUri}</span>
                      </p>
                    </div>
                  </AdminCard>
                )}

                <AdminCard
                  headingId="channel-list"
                  title="Cuentas conectadas"
                  description={
                    <span role="status">
                      {accounts.length}{" "}
                      {accounts.length === 1 ? "cuenta registrada" : "cuentas registradas"} en{" "}
                      {environment}
                    </span>
                  }
                >
                  {accounts.length === 0 ? (
                    <AdminEmptyState
                      title={`No hay cuentas de canales en ${environment}`}
                      description="Una cuenta aparecerá aquí únicamente después de un intercambio OAuth válido y de la persistencia cifrada de sus tokens."
                    />
                  ) : (
                    <ul className="space-y-4">
                      {accounts.map((account) => (
                        <li
                          key={account.id}
                          className="rounded-xl border border-border bg-secondary/30 p-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                              <h3 className="text-lg font-semibold text-foreground">
                                {account.label}
                              </h3>
                              <p className="mt-1 text-sm text-muted-foreground">
                                Mercado Libre MCO · Vendedor{" "}
                                {maskedSeller(account.externalAccountId)}
                              </p>
                            </div>
                            <AdminStatusBadge
                              status={
                                account.status === "DISCONNECTED" ? "DISABLED" : account.status
                              }
                              label={statusLabels[account.status] ?? account.status}
                              dot
                            />
                          </div>
                          <dl className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <dt className="font-medium text-foreground">Ambiente</dt>
                              <dd className="mt-1">{account.environment}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="font-medium text-foreground">Permisos</dt>
                              <dd className="mt-1 break-words">{account.scopes.join(", ")}</dd>
                            </div>
                            <div>
                              <dt className="font-medium text-foreground">Token vigente hasta</dt>
                              <dd className="mt-1">
                                {account.tokenExpiresAt
                                  ? dateFormatter.format(account.tokenExpiresAt)
                                  : "No disponible"}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium text-foreground">Última renovación</dt>
                              <dd className="mt-1">
                                {account.lastRefreshedAt
                                  ? dateFormatter.format(account.lastRefreshedAt)
                                  : "Sin renovaciones"}
                              </dd>
                            </div>
                          </dl>
                          {account.lastRefreshError ? (
                            <p className="mt-4 rounded-lg border border-warning/40 bg-card p-3 text-sm text-muted-foreground">
                              {providerErrorMessage(account.lastRefreshError)}
                            </p>
                          ) : null}
                          {canWrite ? (
                            <>
                              <ChannelAccountActions
                                account={{ id: account.id, label: account.label }}
                                canRefresh={account.status === "ACTIVE"}
                                canDisconnect={account.status !== "DISCONNECTED"}
                              />
                              <details className="mt-4">
                                <summary className="cursor-pointer text-sm font-medium text-foreground">
                                  {account.status === "ACTIVE"
                                    ? "Reautorizar cuenta"
                                    : "Reconectar cuenta"}
                                </summary>
                                <div className="mt-4">
                                  <ChannelConnectionForm
                                    environment={environment}
                                    redirectUri={redirectUri}
                                    account={{ id: account.id, label: account.label }}
                                  />
                                </div>
                              </details>
                            </>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </AdminCard>
              </div>
            ),
          },
          {
            id: "publicaciones",
            label: "Publicaciones y precios",
            badge: <AdminStatusBadge label={filteredListings.length} tone="neutral" />,
            content: (
              <AdminCard
                headingId="catalog-listings"
                title="User Products y ofertas"
                description="El inventario local y el de Full son independientes. Los trabajos usan huella de solicitud, reclamos, x-version y conciliación; un tiempo agotado nunca autoriza una creación ciega."
              >
                <div className="space-y-5">
                  <AdminFilterBar
                    action="/admin/canales"
                    formKey={`${q}|${estado}|${cuenta}`}
                    clearHref={hasListingFilters ? "/admin/canales?tab=publicaciones" : undefined}
                    clearLabel="Limpiar"
                    summary={`Mostrando ${filteredListings.length} de las últimas ${listings.length} publicaciones (ventana de hasta 100 más recientes · últimos ${jobs.length} trabajos evaluados, hasta 100).`}
                  >
                    <input type="hidden" name="tab" value="publicaciones" />
                    <div className="min-w-0 basis-full sm:min-w-56 sm:flex-1">
                      <label htmlFor="channel-listings-q" className="sr-only">
                        Buscar publicaciones por SKU, producto o identificador
                      </label>
                      <Input
                        id="channel-listings-q"
                        name="q"
                        defaultValue={q}
                        maxLength={100}
                        placeholder="SKU, producto, User Product o ítem remoto"
                      />
                    </div>
                    <Select
                      name="estado"
                      defaultValue={estado}
                      aria-label="Filtrar publicaciones por estado"
                      fullWidth={false}
                    >
                      <option value="">Todos los estados</option>
                      {allowedListingStatuses.map((item) => (
                        <option key={item} value={item}>
                          {item === "ACTIVE"
                            ? "Publicación activa"
                            : item === "PAUSED"
                              ? "Publicación pausada"
                              : item === "DRAFT"
                                ? "En borrador"
                                : (statusLabels[item] ?? item)}
                        </option>
                      ))}
                    </Select>
                    {accounts.length > 0 ? (
                      <Select
                        name="cuenta"
                        defaultValue={cuenta}
                        aria-label="Filtrar publicaciones por cuenta"
                        fullWidth={false}
                      >
                        <option value="">Todas las cuentas</option>
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.label}
                          </option>
                        ))}
                      </Select>
                    ) : null}
                    <Button type="submit" variant="outline">
                      Filtrar
                    </Button>
                  </AdminFilterBar>

                  {canWrite && activeAccounts.length > 0 ? (
                    <details className="rounded-xl border border-border bg-secondary/30 p-5">
                      <summary className="cursor-pointer text-base font-semibold text-foreground">
                        Preparar una publicación
                      </summary>
                      <div className="mt-5">
                        <ChannelListingCreateForm
                          accounts={activeAccounts.map(({ id, label }) => ({ id, label }))}
                          variants={variants}
                        />
                      </div>
                    </details>
                  ) : null}

                  {canWrite && activeAccounts.length === 0 ? (
                    <p className="rounded-xl border border-border bg-secondary/30 p-4 text-sm text-muted-foreground">
                      Conecta una cuenta activa antes de preparar publicaciones.
                    </p>
                  ) : null}

                  {filteredListings.length === 0 ? (
                    <AdminEmptyState
                      title={
                        hasListingFilters
                          ? "No hay publicaciones que coincidan con estos filtros"
                          : "No hay publicaciones administradas"
                      }
                      description={
                        hasListingFilters
                          ? "Ajusta la búsqueda o limpia los filtros para consultar las últimas publicaciones."
                          : "Selecciona una variante real del catálogo para persistir su primer trabajo de publicación."
                      }
                    />
                  ) : (
                    <ul className="space-y-6">
                      {filteredListings.map((listing) => {
                        const listingJobs = jobs
                          .filter((job) => job.listingId === listing.id)
                          .slice(0, 6);
                        const isFullOnly =
                          listing.offers.length > 0 &&
                          listing.offers.every((offer) => offer.logisticType === "FULFILLMENT");
                        return (
                          <li
                            key={listing.id}
                            className="space-y-5 rounded-xl border border-border bg-secondary/25 p-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-4">
                              <div>
                                <h3 className="text-lg font-semibold text-foreground">
                                  {listing.familyName}
                                </h3>
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {listing.productName} ·{" "}
                                  <span className="font-mono">{listing.sku}</span>
                                </p>
                              </div>
                              <AdminStatusBadge
                                tone={listing.status === "CLOSED" ? "neutral" : undefined}
                                status={listing.status === "CLOSED" ? undefined : listing.status}
                                label={statusLabels[listing.status] ?? listing.status}
                                dot
                              />
                            </div>
                            <dl className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                              <div>
                                <dt className="font-medium text-foreground">User Product</dt>
                                <dd className="mt-1 font-mono">
                                  {listing.externalUserProductId ?? "Aún no creado"}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium text-foreground">Categoría MCO</dt>
                                <dd className="mt-1 font-mono">{listing.externalCategoryId}</dd>
                              </div>
                              <div>
                                <dt className="font-medium text-foreground">
                                  {isFullOnly
                                    ? "Inventario Full / remoto"
                                    : "Inventario local / remoto"}
                                </dt>
                                <dd className="mt-1 font-mono tabular-nums">
                                  {listing.localQuantity} /{" "}
                                  {(isFullOnly
                                    ? listing.remoteFullQuantity
                                    : listing.remoteLocalQuantity) ?? "Sin lectura"}
                                </dd>
                              </div>
                              <div>
                                <dt className="font-medium text-foreground">
                                  Inventario Full / x-version
                                </dt>
                                <dd className="mt-1 font-mono tabular-nums">
                                  {listing.remoteFullQuantity ?? "Sin ubicación"} /{" "}
                                  {listing.remoteStockVersion ?? "Sin lectura"}
                                </dd>
                              </div>
                            </dl>
                            {listing.lastProviderError ? (
                              <p
                                role="alert"
                                className="rounded-lg border border-destructive bg-card p-3 text-sm text-destructive"
                              >
                                {providerErrorMessage(listing.lastProviderError)}
                              </p>
                            ) : null}
                            <div className="space-y-4">
                              <h4 className="font-semibold text-foreground">
                                Condiciones de venta
                              </h4>
                              {listing.offers.map((offer) => (
                                <article
                                  key={offer.id}
                                  className="space-y-4 rounded-lg border border-border bg-card p-4"
                                >
                                  <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                      <h5 className="font-medium text-foreground">
                                        {offer.listingTypeId === "gold_pro" ? "Premium" : "Clásica"}{" "}
                                        ·{" "}
                                        {offer.logisticType === "FULFILLMENT"
                                          ? "Full"
                                          : "Local / Mercado Envíos Flex"}
                                      </h5>
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        {offer.externalItemId ?? "Sin item remoto"} ·{" "}
                                        {statusLabels[offer.status] ?? offer.status}
                                      </p>
                                    </div>
                                    <p className="font-mono text-xl font-semibold text-foreground tabular-nums">
                                      {formatCopCents(offer.priceCents)}
                                    </p>
                                  </div>
                                  <dl className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                      <dt className="font-medium text-foreground">Comisión</dt>
                                      <dd className="mt-1 font-mono tabular-nums">
                                        {formatChannelPercentage(offer.commissionBps)} ·{" "}
                                        {formatCopCents(offer.commissionAmountCents)}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-medium text-foreground">
                                        Cargo fijo / flete
                                      </dt>
                                      <dd className="mt-1 font-mono tabular-nums">
                                        {formatCopCents(offer.fixedFeeAppliedCents)} /{" "}
                                        {formatCopCents(offer.shippingAppliedCents)}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-medium text-foreground">Neto estimado</dt>
                                      <dd className="mt-1 font-mono tabular-nums">
                                        {formatCopCents(offer.netProceedsCents)}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="font-medium text-foreground">
                                        Ajuste de zona muerta
                                      </dt>
                                      <dd className="mt-1 font-mono tabular-nums">
                                        {formatCopCents(offer.deadZoneAdjustmentCents)}
                                      </dd>
                                    </div>
                                  </dl>
                                  {canWrite && listing.status !== "CLOSED" ? (
                                    <ChannelOfferEditForm offer={offer} />
                                  ) : null}
                                </article>
                              ))}
                            </div>
                            {canWrite &&
                            listing.externalUserProductId &&
                            listing.status !== "CLOSED" ? (
                              <ChannelOfferAddForm listing={listing} />
                            ) : null}
                            {canWrite &&
                            listing.status !== "CLOSED" &&
                            (Boolean(listing.externalUserProductId) ||
                              listing.status === "RECONCILE_REQUIRED" ||
                              listing.lastProviderError !== null) ? (
                              <ChannelListingSyncActions listing={listing} />
                            ) : null}
                            <details>
                              <summary className="cursor-pointer text-sm font-medium text-foreground">
                                Últimos {listingJobs.length} trabajos recientes (máx. 6)
                              </summary>
                              {listingJobs.length === 0 ? (
                                <p className="mt-3 text-sm text-muted-foreground">
                                  No hay trabajos persistidos.
                                </p>
                              ) : (
                                <ul className="mt-3 space-y-2">
                                  {listingJobs.map((job) => (
                                    <li
                                      key={job.id}
                                      className="rounded-lg border border-border bg-card p-3 text-xs"
                                    >
                                      <span className="font-medium text-foreground">
                                        {jobKindLabels[job.kind] ?? job.kind}
                                      </span>{" "}
                                      · {jobStatusLabels[job.status] ?? job.status} · intento{" "}
                                      {job.attempts}
                                      {job.failureCode ? (
                                        <span
                                          className={`mt-1 block ${
                                            job.status === "SUPERSEDED" ||
                                            job.failureCode === "SUPERSEDED"
                                              ? "text-muted-foreground"
                                              : "text-destructive"
                                          }`}
                                        >
                                          {formatJobFailureCode(job.failureCode)}
                                        </span>
                                      ) : null}
                                      <span className="mt-1 block text-muted-foreground">
                                        {dateFormatter.format(job.createdAt)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </details>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </AdminCard>
            ),
          },
          {
            id: "pedidos",
            label: "Pedidos y conciliación",
            badge: <AdminStatusBadge label={orderDashboard.orders.length} tone="neutral" />,
            content: (
              <ChannelOrderDashboardView
                dashboard={orderDashboard}
                canWrite={canWrite}
                canReconcile={canReconcile}
                canReadFinance={canReadFinance}
                locations={locations}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
