import Link from "next/link";

import {
  CredentialRotationForm,
  ReencryptCredentialForm,
  RevokeCredentialForm,
  TestCredentialConnectionForm,
  type IntegrationCredentialView,
} from "@/components/admin/integration-credential-forms";
import { IntegrationProviderGuide } from "@/components/admin/integration-provider-guide";
import { OperationalCredentialForm } from "@/components/admin/operational-credential-form";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import type { DaneOption } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { integrationProviderLabels } from "@/lib/admin-presenters";

const numberFormatter = new Intl.NumberFormat("es-CO");
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

function credentialsHref(options: {
  cursor?: string | undefined;
  capiEstado?: string | undefined;
  capiPagina?: number | undefined;
}): string {
  const params = new URLSearchParams();
  params.set("tab", "credenciales");
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.capiEstado) params.set("capiEstado", options.capiEstado);
  if (options.capiPagina && options.capiPagina > 1) {
    params.set("capiPagina", String(options.capiPagina));
  }
  return `/admin/integraciones?${params.toString()}`;
}

export function VaultCredentialsPanel({
  protectedAccess,
  environment,
  items,
  canWrite,
  daneOptions,
  invalidCursor,
  cursor,
  nextCursor,
  capiEstado,
  capiPagina,
}: {
  readonly protectedAccess: boolean;
  readonly environment: string;
  readonly items: readonly IntegrationCredentialView[];
  readonly canWrite: boolean;
  readonly daneOptions: readonly DaneOption[];
  readonly invalidCursor: boolean;
  readonly cursor: string | null;
  readonly nextCursor: string | null;
  readonly capiEstado: string | undefined;
  readonly capiPagina: number | undefined;
}) {
  if (!protectedAccess) {
    return (
      <div className="min-w-0 space-y-6">
        <AdminCard
          id="credentials-mfa-gate"
          headingId="credentials-mfa-gate-title"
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
            ) para consultar los descriptores registrados, recifrar o revocar credenciales de{" "}
            {environment}.
          </p>
        </AdminCard>
      </div>
    );
  }

  return (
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
          {invalidCursor ? (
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
              description="Las integraciones de pago, logística, correo, facturación, copiloto B2B y Meta permanecerán inactivas hasta que un administrador autorizado conecte cada servicio desde la pestaña Conexiones y guías."
            />
          ) : (
            <ul className="space-y-4">
              {items.map((credential) => {
                const providerLabel = Object.hasOwn(integrationProviderLabels, credential.provider)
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
                                    daneOptions={credential.provider === "dian" ? daneOptions : []}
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
                                    Este proveedor usa un contrato de rotación administrado por su
                                    integración.
                                  </p>
                                )}
                              </div>
                            </details>
                            {credential.provider === "mercado-libre" ? (
                              <p className="text-sm text-muted-foreground">
                                Para desvincular o reconectar Mercado Libre de forma segura,
                                administra la cuenta en{" "}
                                <Link className="underline" href="/admin/canales">
                                  Canales de venta
                                </Link>
                                .
                              </p>
                            ) : (
                              <details>
                                <summary className="cursor-pointer text-sm font-medium text-destructive">
                                  Revocar credencial
                                </summary>
                                <div className="mt-4">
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

          {cursor || nextCursor ? (
            <nav
              aria-label="Paginación de credenciales"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4 text-sm"
            >
              <div>
                {cursor ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={credentialsHref({ capiEstado, capiPagina })}>Primera página</Link>
                  </Button>
                ) : null}
              </div>
              <div>
                {nextCursor ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={credentialsHref({
                        cursor: nextCursor,
                        capiEstado,
                        capiPagina,
                      })}
                    >
                      Siguiente página
                    </Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>
    </div>
  );
}
