"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  disconnectChannelAccountAction,
  refreshChannelAccountAction,
} from "@/lib/actions/admin-channels";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

export function ChannelAccountActions({
  account,
  canRefresh,
  canDisconnect,
}: {
  readonly account: { readonly id: string; readonly label: string };
  readonly canRefresh: boolean;
  readonly canDisconnect: boolean;
}) {
  const hydrated = useHydrated();
  const [refreshState, refreshAction, refreshing] = useActionState(
    refreshChannelAccountAction,
    initialActionState,
  );
  const [disconnectState, disconnectAction, disconnecting] = useActionState(
    disconnectChannelAccountAction,
    initialActionState,
  );
  const disconnectFormRef = useRef<HTMLFormElement>(null);
  const handledDisconnectSuccess = useRef<ActionState | null>(null);
  const pendingDisconnectDataRef = useRef<FormData | null>(null);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);

  useEffect(() => {
    if (
      disconnectState.status === "success" &&
      handledDisconnectSuccess.current !== disconnectState
    ) {
      handledDisconnectSuccess.current = disconnectState;
      disconnectFormRef.current?.reset();
    }
  }, [disconnectState]);

  if (!canRefresh && !canDisconnect && !disconnectState.message) {
    return null;
  }
  return (
    <div className="mt-5 space-y-4 border-t border-border pt-4">
      {canRefresh ? (
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || refreshing) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => refreshAction(formData));
          }}
          className="space-y-3"
          aria-busy={refreshing}
        >
          <input type="hidden" name="accountId" value={account.id} />
          <Button
            type="submit"
            variant="outline"
            disabled={!hydrated || refreshing}
            aria-label={`Renovar token ahora de ${account.label}`}
          >
            {refreshing ? "Renovando token…" : "Renovar token ahora"}
          </Button>
          <FormMessage state={refreshState} />
        </form>
      ) : null}
      {canDisconnect ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-destructive">
            Desvincular {account.label}
          </summary>
          <form
            ref={disconnectFormRef}
            method="post"
            onSubmit={(event) => {
              event.preventDefault();
              if (!hydrated || disconnecting) return;
              pendingDisconnectDataRef.current = new FormData(event.currentTarget);
              setConfirmDisconnectOpen(true);
            }}
            className="mt-4 max-w-md space-y-3"
            aria-busy={disconnecting}
          >
            <input type="hidden" name="accountId" value={account.id} />
            <p className="text-xs text-muted-foreground">
              Se revocará el acceso local y se solicitará la revocación a Mercado Libre. Si el
              proveedor no confirma, el acceso local quedará bloqueado igualmente y se indicará la
              incertidumbre.
            </p>
            <div className="space-y-2">
              <Label htmlFor={`disconnect-${account.id}`}>Escribe DESVINCULAR para confirmar</Label>
              <Input
                id={`disconnect-${account.id}`}
                name="confirmation"
                minLength={11}
                maxLength={11}
                autoComplete="off"
                disabled={disconnecting}
                required
              />
            </div>
            <Button type="submit" variant="destructive" disabled={!hydrated || disconnecting}>
              {disconnecting ? "Desvinculando cuenta…" : "Desvincular cuenta"}
            </Button>
            <FormMessage state={disconnectState} />
          </form>
          <AdminConfirmDialog
            open={confirmDisconnectOpen}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) pendingDisconnectDataRef.current = null;
              setConfirmDisconnectOpen(nextOpen);
            }}
            title="Desvincular cuenta de Mercado Libre"
            description={`Se revocará el acceso local de ${account.label}, se pausarán sus publicaciones activas en el registro local y se solicitará la revocación remota en Mercado Libre.`}
            confirmLabel="Confirmar desvinculación"
            tone="destructive"
            busy={disconnecting}
            onConfirm={() => {
              const data = pendingDisconnectDataRef.current;
              pendingDisconnectDataRef.current = null;
              setConfirmDisconnectOpen(false);
              if (data) startTransition(() => disconnectAction(data));
            }}
          />
        </details>
      ) : (
        <FormMessage state={disconnectState} />
      )}
    </div>
  );
}
