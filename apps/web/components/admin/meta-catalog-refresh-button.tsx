"use client";

import { startTransition, useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { refreshMetaCatalogFeedAction } from "@/lib/actions/admin-meta-capi";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

export function MetaCatalogRefreshButton() {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(refreshMetaCatalogFeedAction, initialActionState);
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
