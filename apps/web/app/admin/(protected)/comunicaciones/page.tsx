import { randomUUID } from "node:crypto";

import { storeConfig } from "@mundonettech/config/store";
import { hasAdminPermission, maskEmail } from "@mundonettech/core";
import type { EmailEventStatus } from "@mundonettech/db";
import { defaultEmailTemplate, emailTemplateKeys } from "@mundonettech/integrations";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  allowedEventStates,
  allowedTopics,
  commNumberFormatter,
  emailErrorLabels,
  emailEventStatusLabels,
  emailStatusTone,
} from "@/components/admin/communications/communications-presenters";
import { EmailEventsPanel } from "@/components/admin/communications/events-panel";
import { EmailTemplatesPanel } from "@/components/admin/communications/templates-panel";
import type { EmailTemplateView } from "@/components/admin/email-template-form";
import {
  AdminCard,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { emailTemplateLabels, emailTopicLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Comunicaciones transaccionales" };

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
        label={emailEventStatusLabels[event.status] ?? event.status}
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
          <span className="text-xs wrap-break-word text-muted-foreground">
            {emailErrorLabels[event.lastError] ?? event.lastError}
          </span>
        ) : (
          "—"
        ),
      },
    };
  });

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
          value={commNumberFormatter.format(total)}
          tone="primary"
          hint={hasFilters ? "Según los filtros activos" : "Total histórico consultable"}
        />
        <AdminKpiCard
          label="Versiones personalizadas"
          value={commNumberFormatter.format(templates.length)}
          tone="info"
          hint="Plantillas con versión propia"
        />
        <AdminKpiCard
          label="Eventos en página"
          value={commNumberFormatter.format(events.length)}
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
                {commNumberFormatter.format(templates.length)}
              </span>
            ),
            content: (
              <EmailTemplatesPanel
                canWrite={canWrite}
                defaults={defaults}
                idempotencyKey={randomUUID()}
                storeName={storeConfig.name}
                templates={templates}
              />
            ),
          },
          {
            id: "eventos",
            label: "Eventos de correo",
            badge: (
              <span className="text-xs tabular-nums">{commNumberFormatter.format(total)}</span>
            ),
            content: (
              <EmailEventsPanel
                q={q}
                estado={estado}
                tema={tema}
                hasFilters={hasFilters}
                eventRows={eventRows}
                total={total}
                page={page}
                totalPages={totalPages}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
