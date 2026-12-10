"use client";

import { Banknote } from "lucide-react";
import { useActionState, useEffect } from "react";

import { AdminCard, AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { toggleCodEnabledAction } from "@/lib/actions/admin-payments";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

export function CodToggleCard({
  codEnabled,
  canWrite,
}: {
  codEnabled: boolean;
  canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(toggleCodEnabledAction, initialActionState);

  useEffect(() => {
    if (state.mfaStale) requestAdminMfaReauth();
  }, [state]);

  return (
    <AdminCard
      headingId="cod-policy-heading"
      title="Pago contraentrega (COD)"
      description="Activa o desactiva el recaudo en efectivo al recibir. Se sincroniza al instante con el checkout y Configuración."
      actions={
        <AdminStatusBadge
          label={codEnabled ? "Activo en checkout" : "Desactivado"}
          tone={codEnabled ? "success" : "neutral"}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary/50 text-primary"
            aria-hidden="true"
          >
            <Banknote className="size-4" />
          </span>
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-medium text-foreground">
              {codEnabled
                ? "Tus clientes pueden elegir pago contraentrega en el checkout."
                : "Solo se ofrecen medios digitales activos (como Wompi, transferencia o crédito)."}
            </p>
            <p className="text-xs text-muted-foreground">
              {codEnabled
                ? "Los pedidos COD existentes continúan su conciliación en la pestaña Recaudo y remesas."
                : "Desactivarlo no afecta pedidos contraentrega ya registrados ni su conciliación."}
            </p>
          </div>
        </div>
        {canWrite ? (
          <form method="post" action={action} aria-busy={pending} className="shrink-0">
            <input type="hidden" name="codEnabled" value={codEnabled ? "false" : "true"} />
            <Button
              type="submit"
              variant={codEnabled ? "outline" : "default"}
              disabled={!hydrated || pending}
              aria-busy={pending}
              data-testid="toggle-cod-button"
            >
              {pending
                ? "Guardando…"
                : codEnabled
                  ? "Desactivar contraentrega"
                  : "Activar contraentrega"}
            </Button>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Solo lectura para tu rol.</p>
        )}
      </div>
      <div className="mt-3">
        <FormMessage state={state} />
      </div>
    </AdminCard>
  );
}
