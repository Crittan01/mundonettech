import Link from "next/link";

import { B2bCopilotForm } from "@/components/admin/b2b-proposal-forms";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { formatPercentageBps } from "@/components/forms/numeric-utils";

import {
  b2bDateFormatter,
  copilotOutput,
  copilotRunTone,
  formatCopilotFailure,
} from "./b2b-presenters";

interface CopilotRunRecord {
  readonly id: string;
  readonly model: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly output: unknown;
  readonly failureCode: string | null;
}

export function B2bCopilotPanel({
  opportunityId,
  requestId,
  canWrite,
  copilotAuthorized,
  canReadIntegrations,
  credentials,
  copilotRuns,
}: {
  readonly opportunityId: string;
  readonly requestId: string;
  readonly canWrite: boolean;
  readonly copilotAuthorized: boolean;
  readonly canReadIntegrations: boolean;
  readonly credentials: Array<{ id: string; accountName: string }>;
  readonly copilotRuns: readonly CopilotRunRecord[];
}) {
  return (
    <AdminCard
      id="copiloto"
      headingId="b2b-copilot"
      title="Copiloto 0-PII"
      description="Clasifica prioridad y siguiente acción usando solo agregados numéricos y estados. No modifica precios ni oportunidades."
    >
      <div className="space-y-4">
        {canWrite ? (
          !copilotAuthorized ? (
            <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
              Confirma tu autenticador para habilitar el Copiloto 0-PII y leer las credenciales
              disponibles.
            </p>
          ) : credentials.length > 0 ? (
            <B2bCopilotForm
              opportunityId={opportunityId}
              requestId={requestId}
              credentials={credentials}
            />
          ) : canReadIntegrations ? (
            <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
              Configura una credencial Google Gemini en{" "}
              <Link
                href="/admin/integraciones"
                className="text-primary underline underline-offset-4"
              >
                Integraciones
              </Link>{" "}
              para habilitar el análisis real.
            </p>
          ) : (
            <p className="rounded-xl border border-border bg-secondary/25 p-4 text-sm text-muted-foreground">
              Solicita a un rol con permisos de integraciones configurar una credencial Google
              Gemini activa para habilitar el análisis real.
            </p>
          )
        ) : null}

        {copilotRuns.length === 0 ? (
          <AdminEmptyState title="Sin ejecuciones" description="No hay ejecuciones del Copiloto." />
        ) : (
          <ul className="space-y-3">
            {copilotRuns.map((run) => {
              const output = copilotOutput(run.output);
              const runLabel =
                run.status === "SUCCEEDED"
                  ? "Clasificación completada"
                  : run.status === "FAILED"
                    ? "Ejecución fallida"
                    : "Ejecución solicitada";
              return (
                <li
                  key={run.id}
                  className="rounded-xl border border-border bg-card p-4 text-sm shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-xs font-medium text-foreground">{run.model}</p>
                    <AdminStatusBadge
                      tone={copilotRunTone(run.status)}
                      label={runLabel}
                      dot
                      className="shrink-0 whitespace-nowrap"
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {b2bDateFormatter.format(run.createdAt)}
                  </p>
                  {output ? (
                    <p className="mt-2">
                      Prioridad <strong>{output.priority}</strong> · Siguiente acción:{" "}
                      <strong>{output.action}</strong> · confianza{" "}
                      {formatPercentageBps(BigInt(output.confidence))}
                    </p>
                  ) : null}
                  {output && output.reasons.length > 0 ? (
                    <p className="mt-1 text-muted-foreground">
                      Motivos: {output.reasons.join(", ")}
                    </p>
                  ) : null}
                  {run.failureCode ? (
                    <p className="mt-2 text-destructive">{formatCopilotFailure(run.failureCode)}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AdminCard>
  );
}
