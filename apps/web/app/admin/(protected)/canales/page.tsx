import { hasAdminPermission } from "@mundonettech/core";
import { CredentialKeyRingError } from "@mundonettech/integrations";
import { Globe, Package, RefreshCw, Store } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { ProcessChannelJobsButton } from "@/components/admin/channel-catalog-forms";
import { ChannelOrderDashboardView } from "@/components/admin/channel-order-dashboard";
import { ChannelAccountsPanel } from "@/components/admin/channels/accounts-panel";
import { ChannelConfigFallback } from "@/components/admin/channels/channel-config-fallback";
import {
  allowedListingStatuses,
  oauthMessages,
  type SerializedChannelAccount,
  type SerializedChannelSyncJob,
} from "@/components/admin/channels/channel-presenters";
import { ChannelListingsPanel } from "@/components/admin/channels/listings-panel";
import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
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

type ChannelTab = "cuentas" | "publicaciones" | "pedidos";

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
      return <ChannelConfigFallback environment={environment} isMissingMedia={isMissingMedia} />;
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
  const serializedAccounts: SerializedChannelAccount[] = accounts.map((account) => ({
    id: account.id,
    label: account.label,
    status: account.status,
    environment: account.environment,
    externalAccountId: account.externalAccountId,
    scopes: account.scopes,
    tokenExpiresAtLabel: account.tokenExpiresAt
      ? dateFormatter.format(account.tokenExpiresAt)
      : "No disponible",
    lastRefreshedAtLabel: account.lastRefreshedAt
      ? dateFormatter.format(account.lastRefreshedAt)
      : "Sin renovaciones",
    lastRefreshError: account.lastRefreshError,
  }));
  const activeAccounts = serializedAccounts.filter((account) => account.status === "ACTIVE");
  const serializedJobs: SerializedChannelSyncJob[] = jobs.map((job) => ({
    id: job.id,
    listingId: job.listingId,
    kind: job.kind,
    status: job.status,
    attempts: job.attempts,
    failureCode: job.failureCode,
    createdAtLabel: dateFormatter.format(job.createdAt),
  }));
  const redirectUri = mercadoLibreOAuthRedirectUri();
  const oauthKey = single(params.oauth);
  const outcome =
    oauthKey && Object.hasOwn(oauthMessages, oauthKey) ? oauthMessages[oauthKey] : undefined;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow={`Mercado Libre MCO · ${environment}`}
        title="Canales de venta"
        description="Conecta vendedores de Mercado Libre Colombia y administra User Products, ofertas, inventario y precios con trabajos persistentes. Ningún secreto aparece en descriptores, trabajos ni auditoría."
        badge={<AdminStatusBadge label={environment} tone="primary" dot />}
        actions={
          <>
            {hasAdminPermission(session.profile.role, "integrations:read") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/integraciones">Integraciones y bóveda</Link>
              </Button>
            ) : null}
            {canWrite ? <ProcessChannelJobsButton /> : null}
          </>
        }
      />

      {outcome ? (
        <AdminNoticeBanner
          tone={outcome.error ? "destructive" : "success"}
          role={outcome.error ? "alert" : "status"}
        >
          {outcome.message}
        </AdminNoticeBanner>
      ) : null}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="Cuentas activas"
          value={`${activeAccounts.length} / ${serializedAccounts.length}`}
          hint="Tokens cifrados con llavero local"
          tone={activeAccounts.length > 0 ? "success" : "warning"}
          icon={<Store className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Publicaciones"
          value={`${numberFormatter.format(filteredListings.length)} / ${numberFormatter.format(listings.length)}`}
          hint="Ventana de hasta 100 más recientes"
          tone="info"
          icon={<Package className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Trabajos evaluados"
          value={numberFormatter.format(serializedJobs.length)}
          hint="Con huella y conciliación"
          tone="neutral"
          icon={<RefreshCw className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Ambiente activo"
          value={environment}
          hint="Cada conexión queda ligada a MCO"
          tone="primary"
          icon={<Globe className="size-4" strokeWidth={1.9} aria-hidden="true" />}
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
            badge: serializedAccounts.length,
            content: (
              <ChannelAccountsPanel
                environment={environment}
                redirectUri={redirectUri}
                accounts={serializedAccounts}
                canWrite={canWrite}
              />
            ),
          },
          {
            id: "publicaciones",
            label: "Publicaciones y precios",
            badge: filteredListings.length,
            content: (
              <ChannelListingsPanel
                accounts={serializedAccounts}
                activeAccounts={activeAccounts}
                listings={listings}
                filteredListings={filteredListings}
                variants={variants}
                jobs={serializedJobs}
                q={q}
                estado={estado}
                cuenta={cuenta}
                canWrite={canWrite}
              />
            ),
          },
          {
            id: "pedidos",
            label: "Pedidos y conciliación",
            badge: orderDashboard.orders.length,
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
