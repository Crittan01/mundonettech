import { hasAdminPermission } from "@mundonettech/core";
import type { MetaCapiEventStatus } from "@mundonettech/db";
import { CredentialCursorError, CredentialKeyRingError } from "@mundonettech/integrations";
import { Activity, Plug, Server, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import type { IntegrationCredentialView } from "@/components/admin/integration-credential-forms";
import { buildActiveConnectorSummaries } from "@/components/admin/integrations/connector-catalog";
import { IntegrationsConnectorHub } from "@/components/admin/integrations/connector-hub";
import { MetaIntegrationsPanel } from "@/components/admin/integrations/meta-panel";
import { VaultCredentialsPanel } from "@/components/admin/integrations/vault-credentials-panel";
import {
  AdminCard,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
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

const allowedCapiStatuses = new Set<string>([
  "PENDING",
  "DISPATCHING",
  "SENT",
  "SKIPPED",
  "FAILED",
  "UNCERTAIN",
]);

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
  const activeByProvider = protectedData
    ? buildActiveConnectorSummaries(items, environment, (iso) =>
        dateFormatter.format(new Date(iso)),
      )
    : undefined;
  const connectedProvidersCount = activeByProvider ? Object.keys(activeByProvider).length : 0;
  const activeCredentialsCount = items.filter(
    (item) => item.revokedAt === null && item.environment === environment,
  ).length;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow={`Bóveda cifrada · ${environment}`}
        title="Integraciones y bóveda"
        description={
          protectedData
            ? "Estado operativo de tus conectores cifrados por ambiente. Conecta, prueba o rota secretos en panel lateral sin exponer llaves ni PII."
            : "Confirma tu autenticador para consultar el estado activo de tus conectores, el catálogo de Meta y los descriptores de la bóveda."
        }
        badge={
          <>
            <AdminStatusBadge label={environmentBadgeLabel} tone={environmentBadgeTone} dot />
            {!protectedData ? (
              <AdminStatusBadge label="Verificación MFA requerida" tone="warning" dot />
            ) : null}
          </>
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/canales">Canales de venta</Link>
          </Button>
        }
      />

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard
          variant="hero"
          label="Conectores activos"
          value={protectedData ? `${connectedProvidersCount}/6` : "Verificación requerida"}
          hint={
            protectedData
              ? `${numberFormatter.format(activeCredentialsCount)} ${activeCredentialsCount === 1 ? "credencial activa" : "credenciales activas"} en ${environment}`
              : "Descriptores protegidos por verificación MFA"
          }
          tone={protectedData ? (connectedProvidersCount > 0 ? "success" : "neutral") : "warning"}
          icon={<Plug className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Feed Meta elegible"
          value={protectedData ? numberFormatter.format(protectedData.feed.accepted) : "Protegido"}
          hint={
            protectedData
              ? `${numberFormatter.format(protectedData.feed.issues.length)} observaciones de validación`
              : "Confirma MFA para ver diagnóstico"
          }
          tone={
            protectedData
              ? protectedData.feed.issues.length > 0
                ? "warning"
                : "success"
              : "warning"
          }
          icon={<ShoppingBag className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Eventos Meta CAPI"
          value={
            protectedData ? numberFormatter.format(protectedData.metaEventsPage.total) : "Protegido"
          }
          hint={protectedData ? "Derivados de pagos reales" : "Confirma MFA para consultar cola"}
          tone={protectedData ? "info" : "warning"}
          icon={<Activity className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Ambiente activo"
          value={environment}
          hint={environmentIsProd ? "Producción con cifrado aislado" : "Sandbox / pruebas aislado"}
          tone={environmentIsProd ? "success" : "info"}
          icon={<Server className="size-4" strokeWidth={1.9} aria-hidden="true" />}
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
              <IntegrationsConnectorHub
                environment={environment}
                canWrite={canWrite}
                mfaStale={!protectedData}
                activeByProvider={activeByProvider}
                daneOptions={daneOptions}
              />
            ),
          },
          {
            id: "meta",
            label: "Meta y eventos",
            content: (
              <MetaIntegrationsPanel
                data={
                  protectedData
                    ? {
                        feed: protectedData.feed,
                        metaEventsPage: protectedData.metaEventsPage,
                        cursor: protectedData.cursor,
                      }
                    : null
                }
                canWrite={canWrite}
                capiEstado={capiEstado}
              />
            ),
          },
          {
            id: "credenciales",
            label: "Credenciales registradas",
            badge: protectedData ? numberFormatter.format(items.length) : undefined,
            badgeAriaHidden: true,
            content: (
              <VaultCredentialsPanel
                protectedAccess={Boolean(protectedData)}
                environment={environment}
                items={items}
                canWrite={canWrite}
                daneOptions={daneOptions}
                invalidCursor={protectedData?.invalidCursor ?? false}
                cursor={protectedData?.cursor ?? null}
                nextCursor={protectedData?.credentials.nextCursor ?? null}
                capiEstado={capiEstado === "ALL" ? undefined : capiEstado}
                capiPagina={requestedCapiPage > 1 ? requestedCapiPage : undefined}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
