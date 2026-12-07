import { hasAdminPermission } from "@mundonettech/core";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  NewsletterSubscriberFilters,
  NewsletterUnsubscribeForm,
} from "@/components/admin/newsletter-admin-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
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

const subscriberColumns: readonly AdminDataTableColumn[] = [
  { key: "email", header: "Suscriptor", hideOnMobile: true },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "consent", header: "Origen / Ley 1581" },
  { key: "dates", header: "Autorización / Baja" },
  { key: "actions", header: "Acciones", align: "right", hideOnMobile: true },
];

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

  const rows: AdminDataTableRow[] = result.items.map((subscriber) => {
    const isSubscribed = subscriber.status === "SUBSCRIBED";
    const statusBadge = (
      <AdminStatusBadge
        status={subscriber.status}
        label={isSubscribed ? "Suscrito activo" : "Dado de baja"}
        dot
      />
    );
    const crmLink = (
      <Link
        href={`/admin/crm/${subscriber.contactId}`}
        className="text-xs font-medium text-primary underline underline-offset-4"
      >
        Ver ficha en CRM 360
      </Link>
    );
    const unsubscribeAction =
      canWrite && isSubscribed ? (
        <NewsletterUnsubscribeForm
          contactId={subscriber.contactId}
          maskedEmail={subscriber.maskedEmail}
        />
      ) : null;

    return {
      id: subscriber.contactId,
      testId: "admin-newsletter-row",
      mobileTitle: <span className="font-mono break-all">{subscriber.maskedEmail}</span>,
      mobileSubtitle: subscriber.maskedName || undefined,
      mobileBadge: (
        <div className="flex flex-wrap items-center gap-1.5">
          {statusBadge}
          {subscriber.linkedCustomer ? (
            <AdminStatusBadge tone="info" label="Cliente registrado" />
          ) : null}
        </div>
      ),
      mobileFooter: (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {crmLink}
          {unsubscribeAction}
        </div>
      ),
      cells: {
        email: (
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-sm font-semibold break-all text-foreground">
              {subscriber.maskedEmail}
            </p>
            {subscriber.maskedName ? (
              <p className="text-xs text-muted-foreground">{subscriber.maskedName}</p>
            ) : null}
            <div>{crmLink}</div>
          </div>
        ),
        status: (
          <div className="flex flex-wrap items-center gap-1.5">
            {statusBadge}
            {subscriber.linkedCustomer ? (
              <AdminStatusBadge tone="info" label="Cliente registrado" />
            ) : null}
          </div>
        ),
        consent: (
          <div className="text-xs text-muted-foreground">
            <p>
              Origen:{" "}
              <span className="font-medium text-foreground">
                {subscriber.source === "footer"
                  ? "Pie de página"
                  : subscriber.source === "checkout"
                    ? "Checkout"
                    : subscriber.source === "account" || subscriber.source === "customer-account"
                      ? "Mi cuenta"
                      : subscriber.source === "popup"
                        ? "Ventana emergente"
                        : subscriber.source.replaceAll("_", " ").replaceAll("-", " ")}
              </span>
            </p>
            {subscriber.policyVersion ? <p>Ley 1581 v{subscriber.policyVersion}</p> : null}
          </div>
        ),
        dates: (
          <div className="text-xs text-muted-foreground">
            {subscriber.consentedAt ? (
              <p>Autorizado: {dateFormatter.format(new Date(subscriber.consentedAt))}</p>
            ) : null}
            {subscriber.unsubscribedAt ? (
              <p>Baja: {dateFormatter.format(new Date(subscriber.unsubscribedAt))}</p>
            ) : null}
            {!subscriber.consentedAt && !subscriber.unsubscribedAt ? <p>—</p> : null}
          </div>
        ),
        actions: unsubscribeAction ?? <span className="text-xs text-muted-foreground">—</span>,
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Audiencias y consentimiento"
        title="Newsletter y suscriptores"
        description="Suscripciones persistidas en Contactos CRM y Consentimientos Ley 1581 con baja RFC 8058 en 1 clic. Los correos se muestran enmascarados en servidor."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/crm">Abrir consola CRM 360°</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/segmentos">Segmentos</Link>
            </Button>
            {hasAdminPermission(session.profile.role, "communications:read") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/comunicaciones">Comunicaciones</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <section aria-label="Resumen de suscriptores" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Total registrados"
          value={numberFormatter.format(result.stats.total)}
          tone="primary"
        />
        <AdminKpiCard
          label="Suscritos activos"
          value={numberFormatter.format(result.stats.subscribed)}
          tone="success"
        />
        <AdminKpiCard
          label="Dados de baja / suprimidos"
          value={numberFormatter.format(result.stats.unsubscribed)}
          tone="neutral"
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <AdminTabs
        ariaLabel="Gestión de newsletter"
        defaultTabId="subscribers"
        tabs={[
          {
            id: "subscribers",
            label: "Suscriptores",
            badge: numberFormatter.format(result.total),
            content: (
              <div className="min-w-0 space-y-5">
                <NewsletterSubscriberFilters key={`${q}|${estado}`} query={q} status={estado} />
                {result.items.length === 0 ? (
                  <AdminEmptyState
                    title={hasFilters ? "Sin coincidencias" : "Sin suscriptores todavía"}
                    description={
                      hasFilters
                        ? "No hay suscriptores con estos criterios. Ajusta la búsqueda o limpia los filtros."
                        : "Aún no hay suscriptores registrados en el boletín."
                    }
                  />
                ) : (
                  <AdminDataTable
                    caption="Suscriptores del boletín con correo enmascarado"
                    ariaLabel="Lista de suscriptores"
                    columns={subscriberColumns}
                    rows={rows}
                  />
                )}

                {result.total > 0 ? (
                  <nav
                    aria-label="Paginación de suscriptores"
                    className="flex flex-wrap items-center justify-between gap-3"
                  >
                    <span className="text-sm text-muted-foreground">
                      Página {result.page} de {result.totalPages} ·{" "}
                      {numberFormatter.format(result.total)}{" "}
                      {result.total === 1 ? "suscriptor" : "suscriptores"}
                    </span>
                    <div className="flex flex-wrap gap-2">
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
            ),
          },
          {
            id: "privacy",
            label: "Consentimiento y bajas",
            content: (
              <AdminCard
                headingId="newsletter-privacy"
                title="Consentimiento y supresión duradera"
                description="La consulta y las acciones conservan la privacidad y la trazabilidad en servidor."
              >
                <div className="grid gap-4 md:grid-cols-3">
                  <section className="rounded-xl border border-border bg-secondary/20 p-4">
                    <h3 className="font-semibold">Autorización verificable</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Cada suscripción conserva origen, versión de política y fecha. Solo una
                      autorización vigente habilita comunicaciones comerciales.
                    </p>
                  </section>
                  <section className="rounded-xl border border-border bg-secondary/20 p-4">
                    <h3 className="font-semibold">Baja con confirmación</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Dar de baja exige tu permiso de escritura y MFA reciente. La acción revoca el
                      consentimiento, registra supresión RFC 8058 y deja auditoría.
                    </p>
                  </section>
                  <section className="rounded-xl border border-border bg-secondary/20 p-4">
                    <h3 className="font-semibold">Privacidad en la interfaz</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      El servidor enmascara nombres y correos. La búsqueda no cambia ese contrato ni
                      expone destinatarios en registros de Lifecycle.
                    </p>
                  </section>
                </div>
              </AdminCard>
            ),
          },
        ]}
      />
    </div>
  );
}
