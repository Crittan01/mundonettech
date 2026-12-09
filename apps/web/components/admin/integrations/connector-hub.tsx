"use client";

import {
  ArrowRight,
  BookOpen,
  CreditCard,
  FileCheck2,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  CredentialRotationForm,
  MfaStepUpTriggerButton,
  TestCredentialConnectionForm,
  WompiCredentialWizard,
  type ActiveIntegrationProviderSummary,
} from "@/components/admin/integration-credential-forms";
import { IntegrationProviderGuide } from "@/components/admin/integration-provider-guide";
import type { OperationalProvider } from "@/components/admin/integration-provider-guides";
import {
  OperationalCredentialForm,
  type ActiveOperationalProviderSummary,
} from "@/components/admin/operational-credential-form";
import { AdminCard, AdminSlideOver, AdminStatusBadge } from "@/components/admin/ui";
import type { DaneOption } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

import {
  connectorDefinitions,
  connectorGroups,
  type ActiveConnectorSummary,
  type ConnectorDefinition,
  type ConnectorKey,
  type VaultConnectorKey,
} from "./connector-catalog";

type DrawerState =
  | { readonly mode: "create"; readonly provider: VaultConnectorKey }
  | { readonly mode: "rotate"; readonly summary: ActiveConnectorSummary }
  | { readonly mode: "guide"; readonly provider: "mercado-libre" }
  | null;

function ConnectorIcon({
  connectorKey,
  connected,
}: {
  readonly connectorKey: ConnectorKey;
  readonly connected: boolean;
}) {
  const toneClass = connected
    ? "border-success/35 bg-success/10 text-success"
    : "border-border/80 bg-secondary/75 text-foreground/80";
  const iconProps = {
    className: "size-5 shrink-0",
    strokeWidth: 1.9,
    "aria-hidden": true as const,
  };

  return (
    <span
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${toneClass}`}
    >
      {connectorKey === "wompi" ? (
        <CreditCard {...iconProps} />
      ) : connectorKey === "aveonline" ? (
        <Truck {...iconProps} />
      ) : connectorKey === "resend" ? (
        <Mail {...iconProps} />
      ) : connectorKey === "dian" ? (
        <FileCheck2 {...iconProps} />
      ) : connectorKey === "meta" ? (
        <Share2 {...iconProps} />
      ) : connectorKey === "gemini" ? (
        <Sparkles {...iconProps} />
      ) : (
        <Store {...iconProps} />
      )}
    </span>
  );
}

function toOperationalSummaryMap(
  activeByProvider:
    Readonly<Partial<Record<VaultConnectorKey, ActiveConnectorSummary>>> | undefined,
): Readonly<Partial<Record<OperationalProvider, ActiveOperationalProviderSummary>>> | undefined {
  if (!activeByProvider) return undefined;
  return {
    ...(activeByProvider.aveonline ? { aveonline: activeByProvider.aveonline } : {}),
    ...(activeByProvider.resend ? { resend: activeByProvider.resend } : {}),
    ...(activeByProvider.dian ? { dian: activeByProvider.dian } : {}),
    ...(activeByProvider.gemini ? { gemini: activeByProvider.gemini } : {}),
    ...(activeByProvider.meta ? { meta: activeByProvider.meta } : {}),
  };
}

function connectorByKey(key: ConnectorKey): ConnectorDefinition {
  return connectorDefinitions.find((entry) => entry.key === key) ?? connectorDefinitions[0]!;
}

export function IntegrationsConnectorHub({
  environment,
  canWrite,
  mfaStale,
  activeByProvider,
  daneOptions,
}: {
  readonly environment: string;
  readonly canWrite: boolean;
  readonly mfaStale: boolean;
  readonly activeByProvider?:
    Readonly<Partial<Record<VaultConnectorKey, ActiveConnectorSummary>>> | undefined;
  readonly daneOptions: readonly DaneOption[];
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<DrawerState>(null);

  const environmentIsProd = environment === "PRD";
  const environmentBadgeLabel = environmentIsProd ? "PRD · Producción" : `${environment} · Sandbox`;
  const environmentBadgeTone = environmentIsProd ? "success" : "info";
  const activeWompiSummary: ActiveIntegrationProviderSummary | undefined = activeByProvider?.wompi;
  const activeOperationalProviders = toOperationalSummaryMap(activeByProvider);

  const activeDrawerConnector = drawer
    ? connectorByKey(drawer.mode === "rotate" ? drawer.summary.provider : drawer.provider)
    : null;

  return (
    <div className="min-w-0 space-y-6">
      {mfaStale ? (
        <AdminCard
          headingId="active-connections-mfa-gate"
          title="Estado de integraciones protegido por MFA"
          description="Confirma tu verificación de dos pasos para consultar qué conectores ya tienen credenciales activas y habilitar «Probar conexión»."
          badge={<AdminStatusBadge label="MFA requerido" tone="warning" dot />}
          actions={<MfaStepUpTriggerButton label="Confirmar autenticador para ver estado" />}
        >
          <div className="flex items-start gap-3 text-sm text-muted-foreground">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0 text-warning"
              strokeWidth={2}
              aria-hidden="true"
            />
            <p>
              Tus integraciones activas (por ejemplo Aveonline o Wompi) pueden estar ya registradas
              en {environment}, pero por seguridad no consultamos ni mostramos la bóveda hasta
              validar tu código de 6 dígitos en la{" "}
              <a
                href="#admin-step-up-prompt"
                className="font-medium text-primary underline underline-offset-4"
              >
                verificación reciente de dos pasos
              </a>
              . Al confirmar tu código, cada tarjeta mostrará automáticamente su estado y sus
              acciones operativas.
            </p>
          </div>
        </AdminCard>
      ) : null}

      {!canWrite ? (
        <AdminCard title="Vista de solo lectura">
          <p className="text-sm text-muted-foreground">
            Vista de solo lectura: tu rol puede consultar descriptores y ejecutar pruebas de
            conexión en solo lectura, pero no registrar ni rotar credenciales.
          </p>
        </AdminCard>
      ) : null}

      <div className="space-y-6">
        {connectorGroups.map((group) => {
          const groupConnectors = connectorDefinitions.filter((item) => item.group === group.key);
          const groupHeadingId = `connector-group-${group.key}`;
          const connectedInGroup = groupConnectors.filter(
            (item) => item.key !== "mercado-libre" && Boolean(activeByProvider?.[item.key]),
          ).length;

          return (
            <section key={group.key} aria-labelledby={groupHeadingId} className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <h2
                    id={groupHeadingId}
                    className="text-xs font-bold tracking-wider text-muted-foreground uppercase"
                  >
                    {group.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">{group.description}</p>
                </div>
                {!mfaStale && group.key !== "crecimiento-canales" ? (
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {connectedInGroup}/{groupConnectors.length} activos
                  </span>
                ) : null}
              </div>

              <ul aria-label={group.title} className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                {groupConnectors.map((connector) => {
                  const isExternal = Boolean(connector.managedExternallyHref);
                  const active =
                    !isExternal && !mfaStale
                      ? activeByProvider?.[connector.key as VaultConnectorKey]
                      : undefined;

                  return (
                    <li
                      key={connector.key}
                      data-testid={`integration-status-${connector.key}`}
                      className={`flex min-w-0 flex-col justify-between gap-4 rounded-xl border bg-card p-4 shadow-2xs transition-colors ${
                        active
                          ? "border-success/45"
                          : isExternal
                            ? "border-border/80"
                            : "border-border/80"
                      }`}
                    >
                      <div className="min-w-0 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <ConnectorIcon
                              connectorKey={connector.key}
                              connected={Boolean(active)}
                            />
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-foreground">
                                {connector.title}
                              </h3>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {connector.roleSummary}
                              </p>
                            </div>
                          </div>
                          {isExternal ? (
                            <AdminStatusBadge
                              label="OAuth externo"
                              tone="info"
                              dot
                              className="shrink-0 whitespace-nowrap"
                            />
                          ) : mfaStale ? (
                            <AdminStatusBadge
                              label="MFA requerido"
                              tone="warning"
                              dot
                              className="shrink-0 whitespace-nowrap"
                            />
                          ) : active ? (
                            <AdminStatusBadge
                              status="ACTIVE"
                              label={active.count > 1 ? `Conectado (${active.count})` : "Conectado"}
                              tone="success"
                              dot
                              className="shrink-0 whitespace-nowrap"
                            />
                          ) : (
                            <AdminStatusBadge
                              status="PENDING"
                              label="Sin configurar"
                              tone="neutral"
                              dot
                              className="shrink-0 whitespace-nowrap"
                            />
                          )}
                        </div>

                        {active ? (
                          <p className="rounded-lg border border-success/25 bg-success/5 px-3 py-2 text-xs text-foreground">
                            Activo en {environment} · Clave v{active.keyVersion} · act.{" "}
                            {active.updatedAtLabel}
                          </p>
                        ) : mfaStale && !isExternal ? (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            Estado oculto hasta confirmar tu código de 6 dígitos en este ambiente.
                          </p>
                        ) : (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {connector.description}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2.5 border-t border-border/70 pt-3">
                        {isExternal && connector.managedExternallyHref ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button asChild variant="outline" size="sm">
                              <Link href={connector.managedExternallyHref}>
                                {connector.managedExternallyLabel}
                                <ArrowRight className="ml-1 size-3.5" aria-hidden="true" />
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!hydrated}
                              onClick={() =>
                                setDrawer({ mode: "guide", provider: "mercado-libre" })
                              }
                            >
                              <BookOpen className="mr-1 size-3.5" aria-hidden="true" />
                              Ver guía
                            </Button>
                          </div>
                        ) : mfaStale ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!hydrated}
                              onClick={() => requestAdminMfaReauth()}
                            >
                              <KeyRound className="mr-1.5 size-3.5" aria-hidden="true" />
                              Confirmar código
                            </Button>
                          </div>
                        ) : active ? (
                          <div className="space-y-2.5">
                            {connector.testable ? (
                              <TestCredentialConnectionForm credentialId={active.id} />
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2">
                              {canWrite ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={!hydrated}
                                  onClick={() => setDrawer({ mode: "rotate", summary: active })}
                                >
                                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                                  Rotar secretos
                                </Button>
                              ) : null}
                              {canWrite && connector.supportsMultipleAccounts ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={!hydrated}
                                  onClick={() =>
                                    setDrawer({
                                      mode: "create",
                                      provider: connector.key as VaultConnectorKey,
                                    })
                                  }
                                >
                                  <Plus className="mr-1 size-3.5" aria-hidden="true" />
                                  Otra cuenta
                                  <span className="sr-only"> de {connector.shortName}</span>
                                </Button>
                              ) : null}
                              <Link
                                href="/admin/integraciones?tab=credenciales"
                                className="inline-flex min-h-8 items-center text-xs font-medium text-primary underline underline-offset-4"
                              >
                                Gestionar en bóveda
                              </Link>
                            </div>
                          </div>
                        ) : canWrite ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={!hydrated}
                              onClick={() =>
                                setDrawer({
                                  mode: "create",
                                  provider: connector.key as VaultConnectorKey,
                                })
                              }
                            >
                              Conectar {connector.shortName}
                            </Button>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">Solo lectura</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow={`Bóveda cifrada · ${environment}`}
        title={
          drawer && activeDrawerConnector
            ? drawer.mode === "create"
              ? `Conectar ${activeDrawerConnector.shortName}`
              : drawer.mode === "rotate"
                ? `Rotar secretos de ${activeDrawerConnector.shortName}`
                : `Guía oficial · ${activeDrawerConnector.shortName}`
            : ""
        }
        subtitle={
          drawer && activeDrawerConnector
            ? drawer.mode === "create"
              ? "Los secretos se validan en servidor y se cifran con AES-256-GCM antes de guardarse."
              : drawer.mode === "rotate"
                ? `Credencial activa ${drawer.summary.id} · clave v${drawer.summary.keyVersion}. Los valores previos nunca se muestran.`
                : "Autorización PKCE S256 administrada desde Canales de venta."
            : undefined
        }
        badge={<AdminStatusBadge label={environmentBadgeLabel} tone={environmentBadgeTone} dot />}
        testId={
          drawer
            ? `integration-drawer-${drawer.mode === "rotate" ? drawer.summary.provider : drawer.provider}`
            : undefined
        }
      >
        {drawer?.mode === "create" ? (
          drawer.provider === "wompi" ? (
            <WompiCredentialWizard
              key="drawer-create-wompi"
              environment={environment}
              activeSummary={activeWompiSummary}
              mfaStale={mfaStale}
            />
          ) : (
            <OperationalCredentialForm
              key={`drawer-create-${drawer.provider}`}
              environment={environment}
              initialProvider={drawer.provider}
              lockProvider
              guideHeadingLevel="h3"
              daneOptions={drawer.provider === "dian" ? daneOptions : []}
              activeProviders={activeOperationalProviders}
              mfaStale={mfaStale}
            />
          )
        ) : drawer?.mode === "rotate" ? (
          drawer.summary.provider === "wompi" ? (
            <CredentialRotationForm
              key={`drawer-rotate-${drawer.summary.id}`}
              idPrefix="drawer-"
              guideHeadingLevel="h3"
              credential={{
                id: drawer.summary.id,
                provider: "wompi",
                environment: drawer.summary.environment,
                keyVersion: drawer.summary.keyVersion,
                createdAt: drawer.summary.createdAt,
                updatedAt: drawer.summary.updatedAt,
                revokedAt: null,
              }}
            />
          ) : (
            <OperationalCredentialForm
              key={`drawer-rotate-${drawer.summary.id}`}
              idPrefix="drawer-"
              environment={environment}
              guideHeadingLevel="h3"
              credential={{
                id: drawer.summary.id,
                provider: drawer.summary.provider,
              }}
              daneOptions={drawer.summary.provider === "dian" ? daneOptions : []}
            />
          )
        ) : drawer?.mode === "guide" ? (
          <div className="space-y-4">
            <IntegrationProviderGuide
              provider="mercado-libre"
              environment={environment}
              headingLevel="h3"
            />
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/canales">
                Ir a canales de venta
                <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
