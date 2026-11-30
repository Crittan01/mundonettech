"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { unsubscribeNewsletterSubscriberAction } from "@/lib/actions/admin-newsletter";
import { useHydrated } from "@/lib/use-hydrated";

export function NewsletterUnsubscribeForm({
  contactId,
  maskedEmail,
}: {
  readonly contactId: string;
  readonly maskedEmail: string;
}) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await unsubscribeNewsletterSubscriberAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => event.preventDefault()}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="contactId" value={contactId} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hydrated || pending}
        onClick={() => setConfirmOpen(true)}
      >
        {pending ? "Registrando baja…" : "Dar de baja (MFA)"}
        <span className="sr-only"> a {maskedEmail}</span>
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirmar baja del boletín"
        description={`Se revocará el consentimiento de boletín para ${maskedEmail} y se registrará supresión duradera RFC 8058 con auditoría.`}
        confirmLabel="Confirmar baja"
        tone="destructive"
        busy={pending}
        onConfirm={() => {
          if (!hydrated || pending || !formRef.current) return;
          const formData = new FormData(formRef.current);
          startTransition(() => action(formData));
        }}
      />
    </form>
  );
}
