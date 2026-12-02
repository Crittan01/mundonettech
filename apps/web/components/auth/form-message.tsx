"use client";

import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action-state";

export function FormMessage({ state }: Readonly<{ state: ActionState }>) {
  if (!state.message) return null;
  return (
    <div className="space-y-2">
      <p
        className={
          state.status === "error" ? "text-sm text-destructive" : "text-sm text-foreground"
        }
        role={state.status === "error" ? "alert" : "status"}
      >
        {state.message}
      </p>
      {state.status === "error" && state.mfaStale ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => requestAdminMfaReauth()}>
            Reautenticar aquí (sin perder cambios)
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function FieldErrors({
  id,
  messages,
}: Readonly<{ id: string; messages: readonly string[] | undefined }>) {
  if (!messages?.length) return null;
  return (
    <ul id={id} role="alert" className="space-y-1 text-xs font-medium text-destructive">
      {messages.map((message, index) => (
        <li key={`${index}-${message}`}>{message}</li>
      ))}
    </ul>
  );
}
