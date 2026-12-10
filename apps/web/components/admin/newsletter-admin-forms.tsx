"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useRef, useState, useTransition } from "react";

import { focusFirstGrowthError, GrowthTextField } from "@/components/admin/growth-form-controls";
import { growthNewsletterQueryError } from "@/components/admin/growth-validation";
import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { unsubscribeNewsletterSubscriberAction } from "@/lib/actions/admin-newsletter";
import { useHydrated } from "@/lib/use-hydrated";

export type NewsletterSubscriberFilter = "ALL" | "SUBSCRIBED" | "UNSUBSCRIBED";

export function newsletterFilterHref(query: string, status: NewsletterSubscriberFilter): string {
  const params = new URLSearchParams();
  const normalizedQuery = query.trim();
  if (normalizedQuery) params.set("q", normalizedQuery);
  if (status !== "ALL") params.set("estado", status);
  const serialized = params.toString();
  return serialized ? `/admin/newsletter?${serialized}` : "/admin/newsletter";
}

export function NewsletterSubscriberFilters({
  query: initialQuery,
  status: initialStatus,
}: {
  readonly query: string;
  readonly status: NewsletterSubscriberFilter;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState<NewsletterSubscriberFilter>(initialStatus);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [pending, startNavigation] = useTransition();
  const queryError = growthNewsletterQueryError(query);
  const hasFilters = Boolean(query || status !== "ALL");

  return (
    <form
      action="/admin/newsletter"
      method="get"
      noValidate
      aria-busy={pending}
      className="mnt-admin-surface rounded-xl border border-border/80 bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setAttemptedSubmit(true);
        const form = event.currentTarget;
        if (queryError || !form.checkValidity()) {
          focusFirstGrowthError(form);
          return;
        }
        const href = newsletterFilterHref(query, status);
        startNavigation(() => {
          router.push(href);
        });
      }}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <div className="w-full min-w-0 flex-1 sm:min-w-64">
          <GrowthTextField
            id="newsletter-q"
            name="q"
            label="Buscar suscriptores"
            value={query}
            onChange={setQuery}
            onBlur={() => setQuery((current) => current.trim())}
            touched={attemptedSubmit}
            error={queryError}
            maxLength={120}
            showCounter
            disabled={pending}
            placeholder="Nombre, origen o correo"
            description="La búsqueda se ejecuta en servidor y el resultado siempre muestra correos enmascarados."
            impact="Consulta de consentimiento sin revelar PII adicional."
          />
        </div>
        <div className="w-full min-w-0 space-y-2 sm:w-56">
          <Label htmlFor="newsletter-status">Estado de suscripción</Label>
          <Select
            id="newsletter-status"
            name="estado"
            value={status}
            disabled={pending}
            onChange={(event) => setStatus(event.currentTarget.value as NewsletterSubscriberFilter)}
          >
            <option value="ALL">Todos los estados</option>
            <option value="SUBSCRIBED">Suscritos activos</option>
            <option value="UNSUBSCRIBED">Dados de baja</option>
          </Select>
        </div>
        <div className="flex min-h-11 flex-wrap items-center gap-3 sm:mt-7">
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Filtrando…" : "Filtrar"}
          </Button>
          {hasFilters ? (
            <Link
              href="/admin/newsletter"
              prefetch={false}
              className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Limpiar
            </Link>
          ) : null}
        </div>
      </div>
    </form>
  );
}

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
