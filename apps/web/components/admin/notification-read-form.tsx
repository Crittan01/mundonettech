"use client";

import { CheckCheck } from "lucide-react";
import { useActionState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState } from "@/lib/action-state";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/lib/actions/admin-operations";

export function NotificationReadForm({
  notificationId,
  title,
}: {
  notificationId: string;
  title?: string;
}) {
  const [state, action, pending] = useActionState(markNotificationReadAction, initialActionState);
  return (
    <form action={action} aria-busy={pending} className="space-y-2">
      <input type="hidden" name="notificationId" value={notificationId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Marcando…" : "Marcar como leída"}
        {title ? <span className="sr-only">: {title}</span> : null}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function MarkAllNotificationsReadForm({ unreadCount }: { readonly unreadCount: number }) {
  const [state, action, pending] = useActionState(
    markAllNotificationsReadAction,
    initialActionState,
  );
  if (unreadCount <= 0) return null;
  return (
    <form action={action} aria-busy={pending} className="space-y-2">
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <CheckCheck className="mr-1.5 size-3.5" aria-hidden="true" />
        {pending ? "Marcando…" : "Marcar todas como leídas"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
