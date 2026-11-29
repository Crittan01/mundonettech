"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import { unsubscribeNewsletterSubscriberAction } from "@/lib/actions/admin-newsletter";

export function NewsletterUnsubscribeForm({
  contactId,
  maskedEmail,
}: {
  readonly contactId: string;
  readonly maskedEmail: string;
}) {
  const [state, action, pending] = useActionState(
    unsubscribeNewsletterSubscriberAction,
    initialActionState,
  );

  return (
    <form action={action} method="post" aria-busy={pending} className="space-y-2">
      <input type="hidden" name="contactId" value={contactId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Registrando baja…" : "Dar de baja (MFA)"}
        <span className="sr-only"> a {maskedEmail}</span>
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
