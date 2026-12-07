import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { hasAdminPermission, maskEmail } from "@mundonettech/core";
import type { EmailEventStatus } from "@mundonettech/db";
import { defaultEmailTemplate, emailTemplateKeys } from "@mundonettech/integrations";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { EmailTemplateForm, type EmailTemplateView } from "@/components/admin/email-template-form";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { emailTemplateLabels, emailTopicLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Comunicaciones transaccionales" };

const numberFormatter = new Intl.NumberFormat("es-CO");

const statusLabels: Record<EmailEventStatus, string> = {
  QUEUED: "En cola",
  SENDING: "Enviando",
  SENT: "Enviado",
  DELIVERY_DELAYED: "Demorado",
  DELIVERED: "Entregado",
  BOUNCED: "Rebotado",
  COMPLAINED: "Reportado como spam",
  SUPPRESSED: "Suprimido",
  CANCELLED: "Cancelado",
  FAILED: "Fallido",
};

const allowedEventStates = Object.keys(statusLabels) as EmailEventStatus[];
const allowedTopics = Object.keys(emailTopicLabels);

const templateStatusLabels: Record<string, string> = {
  DRAFT: "Borrador",
  PUBLISHED: "Publicada",
  ARCHIVED: "Archivada",
};

const eventColumns: readonly AdminDataTableColumn[] = [
  { key: "template", header: "Plantilla / Tema", hideOnMobile: true },
  { key: "recipient", header: "Destinatario" },
  { key: "order", header: "Pedido", mono: true },
  { key: "attempts", header: "Intentos", align: "right", mono: true },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "error", header: "Detalle" },
];

function emailStatusTone(status: EmailEventStatus): AdminStatusTone {
  if (status === "DELIVERED" || status === "SENT") return "success";
  if (
    status === "BOUNCED" ||
    status === "COMPLAINED" ||
    status === "FAILED" ||
    status === "SUPPRESSED" ||
    status === "CANCELLED"
  ) {
    return "destructive";
  }
  if (status === "DELIVERY_DELAYED") return "warning";
  return "info";
}

function communicationsHref(q: string, estado: string, tema: string, page: number): string {
  const params = new URLSearchParams({ tab: "eventos" });
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (tema) params.set("tema", tema);
  if (page > 1) params.set("page", String(page));
  return `/admin/comunicaciones?${params.toString()}`;
}

export default async function CommunicationsPage({
  searchParams,
}: PageProps<"/admin/comunicaciones">) {
  const session = await requireAdminPage("communications:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 100);
  const rawEstado = single(raw.estado) ?? "";
  const estado = allowedEventStates.includes(rawEstado as EmailEventStatus)
    ? (rawEstado as EmailEventStatus)
    : "";
  const rawTema = single(raw.tema) ?? "";
  const tema = allowedTopics.includes(rawTema) ? rawTema : "";
  const rawPage = single(raw.page)?.trim() ?? "";
  const parsedPage = /^[1-9]\d*$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
  const requestedPage = Math.max(
    1,
    Math.min(10_000, Number.isSafeInteger(parsedPage) ? parsedPage : 1),
  );
  const defaultTab = single(raw.tab) === "eventos" ? "eventos" : "plantillas";
  const pageSize = 25;

  const eventWhere = {
    ...(estado ? { status: estado } : {}),
    ...(tema ? { topic: tema } : {}),
    ...(q
      ? {
          OR: [
            { order: { orderNumber: { contains: q, mode: "insensitive" as const } } },
            { templateKey: { contains: q, mode: "insensitive" as const } },
            { topic: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const db = getDatabase();
  const [total, templates] = await Promise.all([
    db.emailEvent.count({ where: eventWhere }),
    db.emailTemplateOverride.findMany({
      select: { id: true, templateKey: true, version: true, status: true, subject: true },
      orderBy: [{ templateKey: "asc" }, { version: "desc" }],
      take: 100,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const events =
    total > 0
      ? await db.emailEvent.findMany({
          where: eventWhere,
          select: {
            id: true,
            templateKey: true,
            topic: true,
            status: true,
            attemptCount: true,
            recipientEmail: true,
            anonymizedAt: true,
            lastError: true,
            order: { select: { id: true, orderNumber: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : [];

  const defaults = Object.fromEntries(
    emailTemplateKeys
      .filter((key) => key !== "lifecycle.campaign")
      .map((key) => {
        const template = defaultEmailTemplate(key);
        return [
          key,
          {
            subject: template.subject,
            htmlBody: template.htmlBody,
            textBody: template.textBody,
            variables: template.variables,
          } satisfies EmailTemplateView,
        ];
      }),
  );
  const canWrite = hasAdminPermission(session.profile.role, "communications:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const hasFilters = Boolean(q || estado || tema);

  const eventRows: AdminDataTableRow[] = events.map((event) => {
    const templateLabel = emailTemplateLabels[event.templateKey] ?? event.templateKey;
    const topicLabel = emailTopicLabels[event.topic] ?? event.topic;
    const recipient = event.anonymizedAt ? "Cuenta anonimizada" : maskEmail(event.recipientEmail);
    const statusBadge = (
      <AdminStatusBadge
        tone={emailStatusTone(event.status)}
        label={statusLabels[event.status] ?? event.status}
        dot
      />
    );
    const orderCell = event.order ? (
      canReadOrders ? (
        <Link
          href={`/admin/pedidos/${event.order.id}`}
          className="font-mono text-primary underline underline-offset-4"
        >
          {event.order.orderNumber}
        </Link>
      ) : (
        <span className="font-mono">{event.order.orderNumber}</span>
      )
    ) : (
      "—"
    );

    return {
      id: event.id,
      mobileTitle: templateLabel,
      mobileSubtitle: topicLabel,
      mobileBadge: statusBadge,
      cells: {
        template: (
          <div className="space-y-0.5">
            <p className="font-semibold text-foreground">{templateLabel}</p>
            <p className="text-xs text-muted-foreground">{topicLabel}</p>
          </div>
        ),
        recipient: <span className="font-mono text-xs break-all">{recipient}</span>,
        order: orderCell,
        attempts: event.attemptCount,
        status: statusBadge,
        error: event.lastError ? (
          <span className="text-xs break-words text-muted-foreground">
            {(
              {
                EMAIL_SEND_DISABLED: "Envío externo deshabilitado en este ambiente",
                SUPPRESSED: "Destinatario dado de baja o suprimido",
                NO_CONSENT: "Sin consentimiento vigente (Ley 1581)",
                BOUNCED: "Rebotado por el servidor de destino",
                COMPLAINED: "Reportado como spam por el destinatario",
                NETWORK_UNCERTAIN: "Error de red o respuesta incierta del proveedor",
                HTTP_ERROR: "Rechazo HTTP del proveedor de correo",
                RATE_LIMITED: "Límite de envíos alcanzado en el proveedor",
                CREDENTIAL_MISSING: "Credencial de correo no configurada",
              } as Record<string, string>
            )[event.lastError] ?? event.lastError}
          </span>
        ) : (
          "—"
        ),
      },
    };
  });

  const templatesPanel = (
    <div className="min-w-0 space-y-6">
      {canWrite ? (
        <AdminCard headingId="template-editor" title="Nueva versión de plantilla">
          <EmailTemplateForm
            templates={defaults}
            idempotencyKey={randomUUID()}
            previewValues={{ storeName: storeConfig.name }}
          />
        </AdminCard>
      ) : null}
      <AdminCard headingId="template-history" title="Versiones personalizadas">
        {templates.length === 0 ? (
          <AdminEmptyState description="Las plantillas predeterminadas están vigentes; aún no hay versiones personalizadas." />
        ) : (
          <ul className="space-y-3">
            {templates.map((template) => (
              <li
                key={template.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-secondary/25 p-4"
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold break-words">
                    {emailTemplateLabels[template.templateKey] ?? template.templateKey} · versión{" "}
                    {template.version}
                  </h3>
                  <p className="text-sm break-words text-muted-foreground">{template.subject}</p>
                </div>
                <AdminStatusBadge
                  status={template.status}
                  label={templateStatusLabels[template.status] ?? template.status}
                  dot
                />
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
    </div>
  );

  const eventsPanel = (
    <AdminCard headingId="email-events" title="Eventos recientes">
      <div className="space-y-4">
        <AdminFilterBar
          action="/admin/comunicaciones"
          formKey={`${q}|${estado}|${tema}`}
          clearHref={hasFilters ? "/admin/comunicaciones?tab=eventos" : undefined}
          clearLabel="Limpiar"
        >
          <input type="hidden" name="tab" value="eventos" />
          <div className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-56">
            <label htmlFor="comm-q" className="sr-only">
              Buscar eventos de correo
            </label>
            <Input
              id="comm-q"
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder="Número de pedido, clave de plantilla o tema"
            />
          </div>
          <Select
            name="estado"
            defaultValue={estado}
            aria-label="Filtrar por estado de envío"
            fullWidth={false}
          >
            <option value="">Todos los estados</option>
            {allowedEventStates.map((st) => (
              <option key={st} value={st}>
                {statusLabels[st]}
              </option>
            ))}
          </Select>
          <Select name="tema" defaultValue={tema} aria-label="Filtrar por tema" fullWidth={false}>
            <option value="">Todos los temas</option>
            {allowedTopics.map((tp) => (
              <option key={tp} value={tp}>
                {emailTopicLabels[tp]}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
        </AdminFilterBar>

        {events.length === 0 ? (
          <AdminEmptyState
            description={
              hasFilters
                ? "No hay correos que coincidan con estos filtros."
                : "Aún no hay correos transaccionales registrados."
            }
          />
        ) : (
          <AdminDataTable
            caption="Eventos recientes de correo transaccional"
            ariaLabel="Tabla de eventos de correo transaccional"
            columns={eventColumns}
            rows={eventRows}
          />
        )}

        {total > 0 ? (
          <nav
            aria-label="Paginación de eventos de correo"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <span className="text-sm text-muted-foreground">
              Página {page} de {totalPages} · {numberFormatter.format(total)}{" "}
              {total === 1 ? "correo" : "correos"}
            </span>
            <div className="flex gap-2">
              {page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={communicationsHref(q, estado, tema, page - 1)}>Anterior</Link>
                </Button>
              ) : null}
              {page < totalPages ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={communicationsHref(q, estado, tema, page + 1)}>Siguiente</Link>
                </Button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>
    </AdminCard>
  );

  return (
    <div className="min-w-0 space-y-8">
      <AdminPageHeader
        eyebrow="Correo operativo y plantillas"
        title="Comunicaciones transaccionales"
        description="Resend idempotente, eventos Svix monotónicos, supresión permanente por tema y baja de un clic. Cada correo conserva su contenido sellado para reintentos seguros."
        links={
          hasAdminPermission(session.profile.role, "crm:read") ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/newsletter">Newsletter</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/lifecycle">Recorridos de ciclo de vida</Link>
              </Button>
            </>
          ) : undefined
        }
      />

      <section aria-label="Resumen de comunicaciones" className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Eventos registrados"
          value={numberFormatter.format(total)}
          tone="primary"
          hint={hasFilters ? "Según los filtros activos" : "Total histórico consultable"}
        />
        <AdminKpiCard
          label="Versiones personalizadas"
          value={numberFormatter.format(templates.length)}
          tone="info"
          hint="Plantillas con versión propia"
        />
        <AdminKpiCard
          label="Eventos en página"
          value={numberFormatter.format(events.length)}
          tone="neutral"
          hint={`Página ${page} de ${totalPages}`}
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
        key={defaultTab}
        ariaLabel="Secciones de comunicaciones"
        defaultTabId={defaultTab}
        tabs={[
          {
            id: "plantillas",
            label: "Plantillas y versiones",
            badge: (
              <span className="text-xs tabular-nums">
                {numberFormatter.format(templates.length)}
              </span>
            ),
            content: templatesPanel,
          },
          {
            id: "eventos",
            label: "Eventos de correo",
            badge: <span className="text-xs tabular-nums">{numberFormatter.format(total)}</span>,
            content: eventsPanel,
          },
        ]}
      />
    </div>
  );
}
