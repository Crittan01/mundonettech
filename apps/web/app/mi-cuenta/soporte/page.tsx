import { randomUUID } from "node:crypto";

import type { SupportTicketStatus } from "@mundonettech/db";
import { LifeBuoy } from "lucide-react";
import Link from "next/link";

import { SupportReplyForm, SupportTicketForm } from "@/components/orders/postsale-forms";
import { postSaleService } from "@/lib/account";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata = {
  title: "Mis PQR",
  robots: { index: false, follow: false, nocache: true },
};

const pageSize = 10;
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const ticketStatusLabels: Record<SupportTicketStatus, string> = {
  OPEN: "Abierta",
  IN_PROGRESS: "En gestión",
  WAITING_CUSTOMER: "Espera tu respuesta",
  RESOLVED: "Resuelta",
  CLOSED: "Cerrada",
};

function ticketStatusClasses(status: SupportTicketStatus): string {
  switch (status) {
    case "RESOLVED":
    case "CLOSED":
      return "bg-success text-success-foreground";
    case "WAITING_CUSTOMER":
      return "bg-warning text-warning-foreground";
    default:
      return "border border-border bg-secondary text-secondary-foreground";
  }
}

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function supportHref(pagina: number): string {
  return pagina > 1 ? `/mi-cuenta/soporte?pagina=${pagina}` : "/mi-cuenta/soporte";
}

export default async function SupportPage({ searchParams }: PageProps<"/mi-cuenta/soporte">) {
  const [{ profile }, raw] = await Promise.all([requireCustomerPage(), searchParams]);
  const rawPagina = Array.isArray(raw.pagina) ? raw.pagina[0] : raw.pagina;
  const rawLegacyPage = Array.isArray(raw.page) ? raw.page[0] : raw.page;
  const requestedPage = parsePositivePage(rawPagina ?? rawLegacyPage);
  const result = await postSaleService().listSupportTicketsPage(
    { kind: "CUSTOMER", customerId: profile.id },
    { page: requestedPage, pageSize },
  );

  return (
    <div className="space-y-8">
      <header className="mnt-store-surface flex flex-wrap items-start justify-between gap-4 rounded-[24px] border border-border/80 p-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Peticiones, quejas y reclamos</h1>
          <p className="max-w-3xl text-muted-foreground">
            Radica y sigue tus PQR con constancia persistente. Las consultas tienen un plazo máximo
            de respuesta de diez días hábiles y las quejas, reclamos y recursos, de quince.
          </p>
          <p className="text-sm text-muted-foreground">
            Antes de radicar, también puedes consultar las{" "}
            <Link href="/ayuda" className="font-semibold text-primary underline underline-offset-4">
              guías del Centro de ayuda
            </Link>
            .
          </p>
        </div>
        {result.total > 0 ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-studio-canvas px-3.5 py-1.5 text-xs font-semibold text-foreground tabular-nums">
            <LifeBuoy className="size-3.5 text-primary" aria-hidden="true" />
            <span>
              {numberFormatter.format(result.total)}{" "}
              {result.total === 1 ? "solicitud" : "solicitudes"}
            </span>
          </span>
        ) : null}
      </header>
      <section aria-labelledby="new-ticket" className="space-y-4">
        <h2 id="new-ticket" className="text-2xl font-semibold">
          Nueva PQR
        </h2>
        <SupportTicketForm
          channel={{ channel: "account", orderId: "" }}
          idempotencyKey={randomUUID()}
        />
      </section>
      <section aria-labelledby="ticket-history" className="space-y-4">
        <h2 id="ticket-history" className="text-2xl font-semibold">
          Historial y respuestas
        </h2>
        {result.total === 0 ? (
          <p className="mnt-store-surface rounded-[22px] border border-border/80 p-5 text-muted-foreground">
            No has radicado PQR desde esta cuenta.
          </p>
        ) : (
          <>
            {result.items.map((ticket) => (
              <article
                key={ticket.id}
                className="mnt-store-surface space-y-4 rounded-[22px] border border-border/80 p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-mono text-base font-semibold break-all text-foreground">
                      {ticket.ticketNumber}
                    </h3>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {ticket.subject}
                      {ticket.order ? ` · Pedido ${ticket.order.orderNumber}` : ""} · Respuesta
                      máxima {dateFormatter.format(ticket.slaDueAt)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${ticketStatusClasses(ticket.status)}`}
                  >
                    {ticketStatusLabels[ticket.status]}
                  </span>
                </div>
                <ol className="space-y-3">
                  {ticket.messages.map((message) => (
                    <li key={message.id} className="rounded-xl bg-secondary p-3.5 text-sm">
                      <p className="font-medium tabular-nums">
                        {message.authorType === "ADMIN" ? "Soporte" : "Tú"} ·{" "}
                        {dateFormatter.format(message.createdAt)}
                      </p>
                      <p className="mt-1 break-words whitespace-pre-wrap">{message.body}</p>
                    </li>
                  ))}
                </ol>
                {!["RESOLVED", "CLOSED"].includes(ticket.status) ? (
                  <SupportReplyForm
                    channel={{ channel: "account", orderId: ticket.orderId ?? "" }}
                    ticketId={ticket.id}
                    expectedVersion={ticket.version}
                    idempotencyKey={`${randomUUID()}:${ticket.id}`}
                  />
                ) : null}
              </article>
            ))}
            <nav
              aria-label="Paginación de PQR"
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <span className="text-muted-foreground tabular-nums">
                Página {result.page} de {result.totalPages} · {numberFormatter.format(result.total)}{" "}
                {result.total === 1 ? "solicitud" : "solicitudes"}
              </span>
              <div className="flex flex-wrap gap-3">
                {result.page > 1 ? (
                  <Link
                    href={supportHref(result.page - 1)}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Página anterior
                  </Link>
                ) : null}
                {result.page < result.totalPages ? (
                  <Link
                    href={supportHref(result.page + 1)}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Siguiente página
                  </Link>
                ) : null}
              </div>
            </nav>
          </>
        )}
      </section>
    </div>
  );
}
