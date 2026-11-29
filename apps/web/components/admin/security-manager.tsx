"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useId, useState } from "react";

import { RecoveryCodes } from "@/components/admin/admin-auth-forms";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { useStepUpDeadline } from "@/components/admin/ui/admin-mfa-reauth";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  regenerateAdminRecoveryCodesAction,
  signOutAllAdminSessionsAction,
  stepUpAdminAction,
} from "@/lib/actions/admin-auth";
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
  const codeId = useId();
  const hydrated = useHydrated();
  const [dismissedCodes, setDismissedCodes] = useState<readonly string[] | null>(null);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false);
  const [confirmRevokeAllOpen, setConfirmRevokeAllOpen] = useState(false);

  const { expired, confirmedMessage, markConfirmed, markStale } = useStepUpDeadline({
    initialRemainingMs: initialRemainingMs ?? (recent ? STEP_UP_WINDOW_MS : 0),
    checkedAtMs,
  });
  const [stepUp, stepUpAction, stepping] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const result = await stepUpAdminAction(prev, formData);
      if (result.status === "success") {
        markConfirmed(result.message ?? "Identidad confirmada por diez minutos.");
      }
      return result;
    },
    initialActionState,
  );
  const [regenerated, regenerateAction, regenerating] = useActionState(async () => {
    const result = await regenerateAdminRecoveryCodesAction();
    if (result.mfaStale) markStale();
    setConfirmRegenerateOpen(false);
    return result;
  }, initialMfaState);
  const [revokedAll, revokeAllAction, revokingAll] = useActionState(async () => {
    const result = await signOutAllAdminSessionsAction();
    if (result.mfaStale) markStale();
    setConfirmRevokeAllOpen(false);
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
      {!confirmed ? (
        <form
          id="admin-step-up-prompt"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || stepping) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => stepUpAction(formData));
          }}
          aria-busy={stepping}
          className="space-y-4 rounded-2xl border border-warning/45 bg-card p-5 shadow-xs"
        >
          <h2 className="font-semibold">Confirma tu identidad</h2>
          <p className="text-sm text-muted-foreground">
            Han pasado más de diez minutos desde tu último segundo factor.
          </p>
          <input type="hidden" name="factorId" value={factorId} />
          <div className="space-y-2">
            <Label htmlFor={codeId}>Código actual del autenticador</Label>
            <Input
              id={codeId}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              disabled={stepping}
              className="max-w-xs font-mono tracking-widest tabular-nums"
            />
          </div>
          {stepUp.status === "error" ? <FormMessage state={stepUp} /> : null}
          <Button type="submit" disabled={!hydrated || stepping}>
            {stepping ? "Confirmando…" : "Confirmar identidad"}
          </Button>
        </form>
      ) : confirmedMessage ? (
        <p
          className="rounded-2xl border border-success/40 bg-card p-4 text-sm text-foreground shadow-xs"
          role="status"
        >
          {confirmedMessage}
        </p>
      ) : null}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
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
      <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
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
