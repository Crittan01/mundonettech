"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";

import { RecoveryCodes } from "@/components/admin/admin-auth-forms";
import { AdminConfirmDialog, AdminMfaReauth } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import {
  regenerateAdminRecoveryCodesAction,
  signOutAllAdminSessionsAction,
} from "@/lib/actions/admin-auth";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { initialMfaState } from "@/lib/security/mfa-state";
import { useHydrated } from "@/lib/use-hydrated";

const STEP_UP_WINDOW_MS = 600_000;

export function SecurityManager({
  factorId,
  recent,
  initialRemainingMs,
  checkedAtMs,
}: {
  factorId: string;
  recent: boolean;
  initialRemainingMs?: number;
  checkedAtMs?: number;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const resolvedRemainingMs = initialRemainingMs ?? (recent ? STEP_UP_WINDOW_MS : 0);
  const [expired, setExpired] = useState(() => resolvedRemainingMs <= 0);
  const [dismissedCodes, setDismissedCodes] = useState<readonly string[] | null>(null);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false);
  const [confirmRevokeAllOpen, setConfirmRevokeAllOpen] = useState(false);

  const [regenerated, regenerateAction, regenerating] = useActionState(async () => {
    const result = await regenerateAdminRecoveryCodesAction();
    setConfirmRegenerateOpen(false);
    if (result.mfaStale) {
      setExpired(true);
      requestAdminMfaReauth();
    }
    return result;
  }, initialMfaState);
  const [revokedAll, revokeAllAction, revokingAll] = useActionState(async () => {
    const result = await signOutAllAdminSessionsAction();
    setConfirmRevokeAllOpen(false);
    if (result.mfaStale) {
      setExpired(true);
      requestAdminMfaReauth();
    }
    return result;
  }, initialActionState);

  const confirmed = !expired;
  if (regenerated.recoveryCodes && regenerated.recoveryCodes !== dismissedCodes) {
    return (
      <RecoveryCodes
        codes={regenerated.recoveryCodes}
        returnHref="/admin/seguridad"
        onContinue={() => {
          setDismissedCodes(regenerated.recoveryCodes ?? null);
          router.refresh();
        }}
      />
    );
  }
  return (
    <div className="space-y-6">
      <AdminMfaReauth
        factorId={factorId}
        initialRemainingMs={resolvedRemainingMs}
        checkedAtMs={checkedAtMs}
        onExpiredChange={setExpired}
      />
      <section className="mnt-admin-surface space-y-3 rounded-xl border border-border/80 bg-card p-5">
        <h2 className="text-lg font-semibold">Códigos de recuperación</h2>
        <p className="text-sm text-muted-foreground">
          Regenerar revoca todos los códigos anteriores que no hayas usado.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={!hydrated || !confirmed || regenerating}
          onClick={() => setConfirmRegenerateOpen(true)}
        >
          {regenerating ? "Generando…" : "Regenerar códigos de recuperación"}
        </Button>
        <FormMessage state={regenerated} />
        <AdminConfirmDialog
          open={confirmRegenerateOpen}
          onOpenChange={setConfirmRegenerateOpen}
          title="Regenerar códigos de recuperación"
          description="Esta acción invalida de inmediato todos tus códigos de respaldo anteriores que aún no hayas usado. Asegúrate de guardar el nuevo listado en un lugar seguro."
          confirmLabel="Regenerar códigos"
          tone="primary"
          busy={regenerating}
          onConfirm={() => {
            if (!hydrated || regenerating || !confirmed) return;
            startTransition(() => regenerateAction());
          }}
        />
      </section>
      <section className="mnt-admin-surface space-y-3 rounded-xl border border-border/80 bg-card p-5">
        <h2 className="text-lg font-semibold">Cerrar todas las sesiones</h2>
        <p className="text-sm text-muted-foreground">
          Exige un segundo factor reciente y revoca también las demás sesiones activas de tu cuenta.
        </p>
        <Button
          variant="destructive"
          type="button"
          disabled={!hydrated || !confirmed || revokingAll}
          onClick={() => setConfirmRevokeAllOpen(true)}
        >
          {revokingAll ? "Cerrando sesiones…" : "Cerrar todas las sesiones"}
        </Button>
        <FormMessage state={revokedAll} />
        <AdminConfirmDialog
          open={confirmRevokeAllOpen}
          onOpenChange={setConfirmRevokeAllOpen}
          title="Cerrar todas las sesiones activas"
          description="Se cerrará tu sesión actual y cualquier otra sesión abierta en otros dispositivos. Tendrás que volver a ingresar con contraseña y TOTP."
          confirmLabel="Confirmar cierre global"
          tone="destructive"
          busy={revokingAll}
          onConfirm={() => {
            if (!hydrated || revokingAll || !confirmed) return;
            startTransition(() => revokeAllAction());
          }}
        />
      </section>
    </div>
  );
}
