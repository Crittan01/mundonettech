import { hasAdminPermission } from "@mundonettech/core";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { EmptyState as Empty } from "@/components/admin/empty-state";
import { NewsletterUnsubscribeForm } from "@/components/admin/newsletter-admin-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { single } from "@/lib/admin-search-params";
import { newsletterService } from "@/lib/newsletter";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Suscriptores de Newsletter" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedStatuses = ["ALL", "SUBSCRIBED", "UNSUBSCRIBED"] as const;
type SubscriberFilterStatus = (typeof allowedStatuses)[number];

const pageSize = 20;

function parsePositivePage(value: string | undefined): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return 1;
  return Math.max(1, Math.min(10_000, parsed));
}

function newsletterHref(q: string, estado: SubscriberFilterStatus, pagina: number): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado !== "ALL") params.set("estado", estado);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `/admin/newsletter?${qs}` : "/admin/newsletter";
}

export default async function AdminNewsletterPage({
  searchParams,
}: PageProps<"/admin/newsletter">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  const rawEstado = single(raw.estado) ?? "ALL";
  const estado: SubscriberFilterStatus = allowedStatuses.includes(
    rawEstado as SubscriberFilterStatus,
  )
    ? (rawEstado as SubscriberFilterStatus)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));
  const canWrite = hasAdminPermission(session.profile.role, "crm:write");

  const result = await newsletterService().listSubscribersPage(session.profile.id, {
    ...(q ? { q } : {}),
    status: estado,
    page: requestedPage,
    pageSize,
  });
  const hasFilters = Boolean(q || estado !== "ALL");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">Newsletter y suscriptores</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Suscripciones persistidas en Contactos CRM y Consentimientos Ley 1581 con baja RFC 8058 en
          1 clic. Los correos se muestran enmascarados en servidor.
        </p>
      </div>

      <section aria-label="Resumen de suscriptores" className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Total registrados
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {numberFormatter.format(result.stats.total)}
          </p>
        </article>
        <article className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Suscritos activos
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-success tabular-nums">
            {numberFormatter.format(result.stats.subscribed)}
          </p>
        </article>
        <article className="rounded-xl border border-border bg-card p-5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Dados de baja / suprimidos
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-muted-foreground tabular-nums">
            {numberFormatter.format(result.stats.unsubscribed)}
          </p>
        </article>
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Vista de solo lectura para tu rol actual.
        </p>
      )}

      <form
        key={`${q}|${estado}`}
        action="/admin/newsletter"
        className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"
      >
        <label htmlFor="newsletter-q" className="sr-only">
          Buscar suscriptores
        </label>
        <Input
          id="newsletter-q"
          name="q"
          defaultValue={q}
          maxLength={120}
          placeholder="Buscar por nombre, origen o correo"
          className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-60"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado de suscripción"
          fullWidth={false}
        >
          <option value="ALL">Todos los estados</option>
          <option value="SUBSCRIBED">Suscritos activos</option>
          <option value="UNSUBSCRIBED">Dados de baja</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
        {hasFilters ? (
          <Link
            href="/admin/newsletter"
            className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-primary underline underline-offset-4"
          >
            Limpiar
          </Link>
        ) : null}
      </form>

      {result.items.length === 0 ? (
        <Empty>
          {hasFilters
            ? "No hay suscriptores con estos criterios."
            : "Aún no hay suscriptores registrados en el boletín."}
        </Empty>
      ) : (
        <section aria-label="Lista de suscriptores" className="space-y-4">
          {result.items.map((subscriber) => (
            <article
              key={subscriber.contactId}
              data-testid="admin-newsletter-row"
              className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-mono text-sm font-semibold text-foreground">
                    {subscriber.maskedEmail}
                  </p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      subscriber.status === "SUBSCRIBED"
                        ? "border border-success/40 bg-card text-success"
                        : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {subscriber.status === "SUBSCRIBED" ? "Suscrito activo" : "Dado de baja"}
                  </span>
                  {subscriber.linkedCustomer ? (
                    <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                      Cliente registrado
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  {subscriber.maskedName ? `${subscriber.maskedName} · ` : ""}
                  Origen: <span className="font-mono">{subscriber.source}</span>
                  {subscriber.policyVersion ? ` · Ley 1581 v${subscriber.policyVersion}` : ""}
                  {subscriber.consentedAt
                    ? ` · Autorizado: ${dateFormatter.format(new Date(subscriber.consentedAt))}`
                    : ""}
                  {subscriber.unsubscribedAt
                    ? ` · Baja: ${dateFormatter.format(new Date(subscriber.unsubscribedAt))}`
                    : ""}
                </p>
                <p className="text-xs">
                  <Link
                    href={`/admin/crm?contacto=${subscriber.contactId}`}
                    className="text-primary underline underline-offset-4"
                  >
                    Ver ficha en CRM 360
                  </Link>
                </p>
              </div>

              {canWrite && subscriber.status === "SUBSCRIBED" ? (
                <div className="shrink-0">
                  <NewsletterUnsubscribeForm
                    contactId={subscriber.contactId}
                    maskedEmail={subscriber.maskedEmail}
                  />
                </div>
              ) : null}
            </article>
          ))}
        </section>
      )}

      {result.total > 0 ? (
        <nav
          aria-label="Paginación de suscriptores"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground">
            Página {result.page} de {result.totalPages} · {numberFormatter.format(result.total)}{" "}
            {result.total === 1 ? "suscriptor" : "suscriptores"}
          </span>
          <div className="flex gap-2">
            {result.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={newsletterHref(q, estado, result.page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {result.page < result.totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={newsletterHref(q, estado, result.page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
