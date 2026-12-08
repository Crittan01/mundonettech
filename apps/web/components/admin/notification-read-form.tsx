"use client";

import { CheckCheck } from "lucide-react";
import { startTransition, useActionState, useRef, useState } from "react";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/lib/actions/admin-operations";
import { useHydrated } from "@/lib/use-hydrated";

const numberFormatter = new Intl.NumberFormat("es-CO");

export function NotificationReadForm({
  notificationId,
  title,
}: {
  notificationId: string;
  title?: string;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(markNotificationReadAction, initialActionState);
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="notificationId" value={notificationId} />
      <Button type="submit" variant="outline" size="sm" disabled={!hydrated || pending}>
        {pending ? "Marcando…" : "Marcar como leída"}
        {title ? <span className="sr-only">: {title}</span> : null}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function MarkAllNotificationsReadForm({ unreadCount }: { readonly unreadCount: number }) {
  const hydrated = useHydrated();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await markAllNotificationsReadAction(prev, formData);
    setConfirmOpen(false);
    return result;
  }, initialActionState);

  if (unreadCount <= 0) {
    return state.status !== "idle" ? <FormMessage state={state} /> : null;
  }

  const countDescription =
    unreadCount === 1
      ? "Se marcará como leída la única alerta sin leer activa para tu rol, incluso si está fuera de los filtros actuales."
      : `Se marcarán como leídas todas las ${numberFormatter.format(unreadCount)} alertas sin leer activas para tu rol, incluso las que estén fuera de los filtros o de la página actual.`;

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => event.preventDefault()}
      aria-busy={pending}
      className="space-y-2"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hydrated || pending}
        onClick={() => setConfirmOpen(true)}
      >
        <CheckCheck className="mr-1.5 size-3.5" aria-hidden="true" />
        {pending ? "Marcando…" : "Marcar todas como leídas"}
      </Button>
      <FormMessage state={state} />
      <AdminConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Marcar todas las alertas como leídas"
        description={`${countDescription} Esta acción solo aplica a tu usuario y queda registrada en auditoría.`}
        confirmLabel="Confirmar lectura masiva"
        tone="primary"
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
