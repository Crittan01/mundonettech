import {
  abandonedCartReminderOutcomeLabels,
  formatCopCents,
  hasAdminPermission,
} from "@mundonettech/core";
import Link from "next/link";

import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminPageHeader,
  AdminStatusBadge,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { FieldHelpHint } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { single } from "@/lib/admin-search-params";
import { growthService } from "@/lib/growth";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Carritos abandonados" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const abandonedStatusLabels = {
  DETECTED: "Detectado",
  RECOVERED: "Recuperado",
  EXPIRED: "Vencido",
} as const;

type AbandonedStatusKey = keyof typeof abandonedStatusLabels;

function abandonedTone(status: AbandonedStatusKey): AdminStatusTone {
  switch (status) {
    case "RECOVERED":
      return "success";
    case "EXPIRED":
      return "destructive";
    case "DETECTED":
      return "warning";
  }
}

const cartColumns: readonly AdminDataTableColumn[] = [
  { key: "detectedAt", header: "Detectado", sortable: true },
  { key: "customerEmail", header: "Cliente", hideOnMobile: true },
  { key: "cart", header: "Carrito" },
  { key: "status", header: "Estado", hideOnMobile: true },
  { key: "outcome", header: "Último resultado" },
  { key: "reminderCount", header: "Recordatorios", align: "right", mono: true, sortable: true },
];

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function pageHref(pagina: number): string {
  return pagina > 1
    ? `/admin/carritos-abandonados?pagina=${pagina}`
    : "/admin/carritos-abandonados";
}

export default async function AbandonedCartsAdminPage({
  searchParams,
}: PageProps<"/admin/carritos-abandonados">) {
  const session = await requireAdminPage("crm:read");
  const raw = await searchParams;
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");

  const overview = await growthService().getAdminOverview(session.profile.id, {
    tab: "CARTS",
    page: requestedPage,
    pageSize: 20,
  });

  const { pagination, abandonedCarts, totals } = overview;
  const totalPages = Math.max(1, Math.ceil(totals.abandonedCarts / 20));
  const recoveredOnPage = abandonedCarts.filter((c) => c.status === "RECOVERED").length;
  const detectedOnPage = abandonedCarts.filter((c) => c.status === "DETECTED").length;
  const remindersOnPage = abandonedCarts.reduce((sum, c) => sum + c.reminderCount, 0);

  const cartRows: AdminDataTableRow[] = abandonedCarts.map((abandoned) => {
    const badge = (
      <AdminStatusBadge
        tone={abandonedTone(abandoned.status)}
        label={abandonedStatusLabels[abandoned.status]}
        dot
      />
    );
    return {
      id: abandoned.id,
      sortValues: {
        detectedAt: abandoned.detectedAt.getTime(),
        reminderCount: abandoned.reminderCount,
      },
      mobileTitle: abandoned.customerEmail,
      mobileSubtitle: dateFormatter.format(abandoned.detectedAt),
      mobileBadge: badge,
      cells: {
        detectedAt: (
          <span className="whitespace-nowrap tabular-nums">
            {dateFormatter.format(abandoned.detectedAt)}
          </span>
        ),
        customerEmail: abandoned.customerEmail,
        cart: (
          <span className="whitespace-nowrap tabular-nums">
            {abandoned.itemCount} {abandoned.itemCount === 1 ? "unidad" : "unidades"} ·{" "}
            {formatCopCents(abandoned.totalCents)}
          </span>
        ),
        status: badge,
        outcome: abandoned.lastReminderOutcome
          ? abandonedCartReminderOutcomeLabels[abandoned.lastReminderOutcome]
          : "Sin intento",
        reminderCount: abandoned.reminderCount,
      },
    };
  });

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Marketing"
        title="Carritos abandonados"
        description="Seguimiento de carritos detectados, recordatorios consentidos y recuperación automática. Los correos permanecen enmascarados en el servidor."
        links={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/lifecycle">Automatizaciones</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/segmentos">Segmentos</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/fidelizacion">Fidelización</Link>
            </Button>
            {canReadFinance ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/analitica-rfm">Analítica RFM</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <AdminKpiCard
          label="Carritos registrados"
          value={numberFormatter.format(totals.abandonedCarts)}
          tone="primary"
          hint="Historial de detección y recuperación"
        />
        <AdminKpiCard
          label="Pendientes / recuperados en página"
          value={`${numberFormatter.format(detectedOnPage)} / ${numberFormatter.format(recoveredOnPage)}`}
          tone={recoveredOnPage > 0 ? "success" : "info"}
          hint={`Página ${pagination.page} de ${totalPages}`}
        />
        <AdminKpiCard
          label="Recordatorios en página"
          value={numberFormatter.format(remindersOnPage)}
          tone="neutral"
          hint="Envíos con verificación de consentimiento"
        />
      </div>

      <AdminCard
        headingId="admin-abandoned"
        title={`Carritos y recordatorios (${numberFormatter.format(totals.abandonedCarts)})`}
        description={
          totals.abandonedCarts > 0
            ? `Mostrando ${numberFormatter.format(cartRows.length)} de ${numberFormatter.format(totals.abandonedCarts)}`
            : undefined
        }
      >
        <div className="space-y-4">
          <FieldHelpHint
            id="carts-impact"
            description="Cada recordatorio vuelve a validar actividad, consentimiento y supresión antes de encolar y antes de entregar al proveedor."
            impact="Recuperación consentida y cancelación de comunicaciones."
          />
          {cartRows.length === 0 ? (
            <AdminEmptyState
              title="Sin carritos para recuperar"
              description={
                totals.abandonedCarts > 0
                  ? `No hay más carritos en la página ${pagination.page} (${numberFormatter.format(totals.abandonedCarts)} en total).`
                  : "No hay carritos abandonados o recuperados registrados."
              }
            />
          ) : (
            <AdminDataTable
              columns={cartColumns}
              rows={cartRows}
              caption="Estado de carritos y recuperación por correo"
              ariaLabel="Tabla de carritos y recordatorios"
            />
          )}

          {totals.abandonedCarts > 0 ? (
            <nav
              aria-label="Paginación de carritos abandonados"
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <span className="text-sm text-muted-foreground">
                Página {pagination.page} de {totalPages}
              </span>
              <div className="flex flex-wrap gap-2">
                {pagination.page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(pagination.page - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                {pagination.page < totalPages ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(pagination.page + 1)}>Siguiente</Link>
                  </Button>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>
      </AdminCard>
    </div>
  );
}
