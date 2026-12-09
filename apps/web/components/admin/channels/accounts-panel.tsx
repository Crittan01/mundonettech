"use client";

import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";

import { ChannelAccountActions } from "@/components/admin/channel-account-actions";
import { ChannelConnectionForm } from "@/components/admin/channel-connection-form";
import {
  AdminCard,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import {
  maskedSeller,
  providerErrorMessage,
  statusLabels,
  type SerializedChannelAccount,
} from "./channel-presenters";

type ChannelConnectDrawer =
  | { readonly mode: "create" }
  | { readonly mode: "reconnect"; readonly account: SerializedChannelAccount }
  | null;

export function ChannelAccountsPanel({
  environment,
  redirectUri,
  accounts,
  canWrite,
}: {
  readonly environment: string;
  readonly redirectUri: string;
  readonly accounts: readonly SerializedChannelAccount[];
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<ChannelConnectDrawer>(null);

  return (
    <div className="space-y-6">
      {!canWrite ? (
        <AdminCard title="Permisos del módulo">
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>
              Vista de solo lectura: tu rol puede consultar cuentas, publicaciones, tarifas y
              trabajos, pero no modificarlos.
            </p>
            <p className="text-xs">
              URI de retorno OAuth configurada:{" "}
              <span className="font-mono break-all">{redirectUri}</span>
            </p>
          </div>
        </AdminCard>
      ) : null}

      <AdminCard
        headingId="channel-list"
        title="Cuentas conectadas"
        description={
          <span role="status">
            {accounts.length} {accounts.length === 1 ? "cuenta registrada" : "cuentas registradas"}{" "}
            en {environment}
          </span>
        }
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer({ mode: "create" })}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
              Conectar una cuenta de Mercado Libre
            </Button>
          ) : undefined
        }
      >
        {accounts.length === 0 ? (
          <AdminEmptyState
            title={`No hay cuentas de canales en ${environment}`}
            description="Una cuenta aparecerá aquí únicamente después de un intercambio OAuth válido y de la persistencia cifrada de sus tokens."
            action={
              canWrite ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={!hydrated}
                  onClick={() => setDrawer({ mode: "create" })}
                >
                  <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                  Conectar primera cuenta
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-4">
            {accounts.map((account) => (
              <li key={account.id} className="rounded-xl border border-border bg-secondary/25 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold text-foreground">{account.label}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Mercado Libre MCO · Vendedor {maskedSeller(account.externalAccountId)}
                    </p>
                  </div>
                  <AdminStatusBadge
                    status={account.status === "DISCONNECTED" ? "DISABLED" : account.status}
                    label={statusLabels[account.status] ?? account.status}
                    dot
                    className="shrink-0 whitespace-nowrap"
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
                    <dd className="mt-1">{account.tokenExpiresAtLabel}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-foreground">Última renovación</dt>
                    <dd className="mt-1">{account.lastRefreshedAtLabel}</dd>
                  </div>
                </dl>
                {account.lastRefreshError ? (
                  <p className="mt-4 rounded-lg border border-warning/40 bg-card p-3 text-sm text-muted-foreground">
                    {providerErrorMessage(account.lastRefreshError)}
                  </p>
                ) : null}
                {canWrite ? (
                  <div className="mt-4 space-y-3 border-t border-border/70 pt-4">
                    <ChannelAccountActions
                      account={{ id: account.id, label: account.label }}
                      canRefresh={account.status === "ACTIVE"}
                      canDisconnect={account.status !== "DISCONNECTED"}
                    />
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!hydrated}
                        onClick={() => setDrawer({ mode: "reconnect", account })}
                      >
                        <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                        {account.status === "ACTIVE" ? "Reautorizar cuenta" : "Reconectar cuenta"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow={`Mercado Libre MCO · ${environment}`}
        title={
          drawer?.mode === "reconnect"
            ? drawer.account.status === "ACTIVE"
              ? `Reautorizar ${drawer.account.label}`
              : `Reconectar ${drawer.account.label}`
            : "Conectar una cuenta de Mercado Libre"
        }
        subtitle="Registra una aplicación para MCO con la URI de retorno fija y PKCE S256. El intercambio ocurre entre servidores y exige MFA reciente."
        testId="channel-connect-drawer"
      >
        {drawer?.mode === "create" ? (
          <ChannelConnectionForm
            key="channel-connect-new"
            environment={environment}
            redirectUri={redirectUri}
          />
        ) : drawer?.mode === "reconnect" ? (
          <ChannelConnectionForm
            key={`channel-connect-${drawer.account.id}`}
            environment={environment}
            redirectUri={redirectUri}
            account={{ id: drawer.account.id, label: drawer.account.label }}
          />
        ) : null}
      </AdminSlideOver>
    </div>
  );
}
