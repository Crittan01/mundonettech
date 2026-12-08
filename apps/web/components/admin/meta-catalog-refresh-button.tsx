"use client";

import { startTransition, useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { refreshMetaCatalogFeedAction } from "@/lib/actions/admin-meta-capi";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

async function refreshMetaCatalogFeedWithReauth(previous: ActionState): Promise<ActionState> {
  const result = await refreshMetaCatalogFeedAction(previous);
  if (result.mfaStale) {
    requestAdminMfaReauth();
  }
  return result;
}

export function MetaCatalogRefreshButton() {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    refreshMetaCatalogFeedWithReauth,
    initialActionState,
  );
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        startTransition(() => action());
      }}
      className="space-y-2"
      aria-busy={pending}
    >
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Actualizando…" : "Actualizar feed"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
