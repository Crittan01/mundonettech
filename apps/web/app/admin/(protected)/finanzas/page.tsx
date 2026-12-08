import { formatCopCents, formatSignedCopCents, hasAdminPermission } from "@mundonettech/core";
import { currentYearRange, type FinanceReport } from "@mundonettech/db";
import { Ban, Download, Layers, RotateCcw, Scale, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { AreaTrendChart } from "@/components/admin/charts/area-trend-chart";
import { UvtThresholdMeter } from "@/components/admin/charts/uvt-threshold-meter";
import { CmsStepUp } from "@/components/admin/cms-step-up";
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
import { Label } from "@/components/ui/label";
import { paymentStatusLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { parseFinanceRange } from "@/lib/finance-params";
import { financeService } from "@/lib/finance";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Finanzas y vigilancia UVT" };

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});
const shortDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const extraPaymentLabels: Record<string, string> = {
  VOIDED: "Anulado",
};

const fiscalStatusLabels: Record<string, string> = {
  WITHIN_LIMIT: "Dentro del umbral",
  APPROACHING_LIMIT: "Próximo al umbral",
  THRESHOLD_REACHED: "Umbral alcanzado",
};

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function percentage(bps: number | null): string {
  return bps === null ? "Sin base" : `${numberFormatter.format(bps / 100)} %`;
}

function financePageHref(options: {
  fromDate: string;
  toDate: string;
  year: number;
  page: number;
  historialPagina: number;
}): string {
  const params = new URLSearchParams({
    from: options.fromDate,
    to: options.toDate,
    year: String(options.year),
  });
  if (options.page > 1) params.set("page", String(options.page));
  if (options.historialPagina > 1) {
    params.set("historialPagina", String(options.historialPagina));
  }
  return `/admin/finanzas?${params.toString()}`;
}

export default async function FinancePage({ searchParams }: PageProps<"/admin/finanzas">) {
  const session = await requireAdminPage("finance:read");
  const db = getDatabase();
  const service = financeService();
  const now = await getDatabaseClock(db);
  const currentYear = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric" }).format(now),
  );
  const raw = await searchParams;
  const requestedYear = single(raw.year);
  const requestedPage = parsePositivePage(single(raw.page));
  const requestedHistoryPage = parsePositivePage(single(raw.historialPagina));
  let rangeError: string | null = null;
  let range: ReturnType<typeof parseFinanceRange>;
  try {
    range = parseFinanceRange(
      { from: single(raw.from), to: single(raw.to), year: requestedYear },
      currentYear,
    );
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof TypeError || error instanceof RangeError) {
      rangeError =
        "El rango debe ser válido (desde ≤ hasta); mostramos las operaciones del año fiscal actual.";
      range = {
        ...currentYearRange(currentYear),
        fromDate: `${currentYear}-01-01`,
        toDate: `${currentYear}-12-31`,
        year: currentYear,
      };
    } else {
      throw error;
    }
  }
  const watch = await service.refreshFiscalWatch();
  let report: FinanceReport;
  try {
    report = await service.report(range);
  } catch (error) {
    if (error instanceof RangeError) {
      rangeError =
        "El rango debe ser válido y cubrir máximo 367 días; mostramos el año fiscal actual.";
      range = {
        ...currentYearRange(currentYear),
        fromDate: `${currentYear}-01-01`,
        toDate: `${currentYear}-12-31`,
        year: currentYear,
      };
      report = await service.report(range);
    } else {
      throw error;
    }
  }
  const historyPage = await service.fiscalHistoryPage({
    year: range.year,
    page: requestedHistoryPage,
    pageSize: 12,
  });
  const pageSize = 25;
  const totalRowPages = Math.max(1, Math.ceil(report.rows.length / pageSize));
  const page = Math.max(1, Math.min(totalRowPages, requestedPage));
  const pagedRows = report.rows.slice((page - 1) * pageSize, page * pageSize);

  const mfaAgeMs = session.lastMfaAt ? now.getTime() - session.lastMfaAt.getTime() : null;
  const recentMfa = mfaAgeMs !== null && mfaAgeMs >= -30_000 && mfaAgeMs <= 600_000;
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");

  const threshold = BigInt(watch.thresholdCents);
  const gross = BigInt(watch.grossCapturedCents);
  const progressBps = threshold > 0n ? Number((gross * 10_000n) / threshold) : 10_000;
  const cards: ReadonlyArray<{
    label: string;
    value: string;
    icon: typeof Wallet;
    tone: AdminStatusTone;
  }> = [
    {
      label: "Ingresos capturados",
      value: formatCopCents(report.summary.capturedCents),
      icon: Wallet,
      tone: "primary",
    },
    {
      label: "Anulaciones",
      value: formatCopCents(report.summary.voidedCents),
      icon: Ban,
      tone: BigInt(report.summary.voidedCents) > 0n ? "warning" : "neutral",
    },
    {
      label: "Reembolsos completados",
      value: formatCopCents(report.summary.refundedCents),
      icon: RotateCcw,
      tone: BigInt(report.summary.refundedCents) > 0n ? "warning" : "neutral",
    },
    {
      label: "Ingreso neto",
      value: formatCopCents(report.summary.netRevenueCents),
      icon: TrendingUp,
      tone: "success",
    },
    {
      label: "Costo WAC neto",
      value: formatCopCents(report.summary.wacCostCents),
      icon: Layers,
      tone: "neutral",
    },
    {
      label: "Margen estimado",
      value: formatSignedCopCents(report.summary.marginCents),
      icon: Scale,
      tone: BigInt(report.summary.marginCents) < 0n ? "destructive" : "success",
    },
  ];

  const orderColumns: AdminDataTableColumn[] = [
    { key: "order", header: "Pedido", sortable: true },
    { key: "recognizedAt", header: "Reconocido", sortable: true },
    { key: "gross", header: "Bruto", align: "right", mono: true, sortable: true },
    { key: "refunded", header: "Reembolso", align: "right", mono: true, sortable: true },
    { key: "net", header: "Neto", align: "right", mono: true, sortable: true },
    { key: "wac", header: "WAC", align: "right", mono: true, sortable: true },
    { key: "margin", header: "Margen", align: "right", mono: true, sortable: true },
  ];

  const orderRows: AdminDataTableRow[] = pagedRows.map((record) => {
    const paymentLabel =
      paymentStatusLabels[record.paymentStatus as keyof typeof paymentStatusLabels] ??
      extraPaymentLabels[record.paymentStatus] ??
      record.paymentStatus;
    const recognizedLabel = dateFormatter.format(new Date(record.recognizedAt));
    const orderLink = canReadOrders ? (
      <Link
        href={`/admin/pedidos/${record.orderId}`}
        className="font-semibold text-primary underline underline-offset-4"
      >
        {record.orderNumber}
      </Link>
    ) : (
      <span className="font-semibold">{record.orderNumber}</span>
    );

    return {
      id: record.orderId,
      cells: {
        order: (
          <div>
            {orderLink}
            <span className="block text-xs font-normal text-muted-foreground">{paymentLabel}</span>
          </div>
        ),
        recognizedAt: recognizedLabel,
        gross: formatCopCents(record.grossCapturedCents),
        refunded: formatCopCents(record.refundedCents),
        net: <span className="font-semibold">{formatCopCents(record.netRevenueCents)}</span>,
        wac: formatCopCents(record.wacCostCents),
        margin: formatSignedCopCents(record.marginCents),
      },
      sortValues: {
        order: record.orderNumber,
        recognizedAt: new Date(record.recognizedAt).getTime(),
        gross: BigInt(record.grossCapturedCents),
        refunded: BigInt(record.refundedCents),
        net: BigInt(record.netRevenueCents),
        wac: BigInt(record.wacCostCents),
        margin: BigInt(record.marginCents),
      },
      mobileTitle: orderLink,
      mobileSubtitle: recognizedLabel,
      mobileBadge: <AdminStatusBadge status={record.paymentStatus} label={paymentLabel} />,
    };
  });

  const historyColumns: AdminDataTableColumn[] = [
    { key: "date", header: "Fecha", sortable: true },
    { key: "fiscalYear", header: "Año", mono: true, sortable: true },
    { key: "gross", header: "Bruto", align: "right", mono: true, sortable: true },
    { key: "refunds", header: "Reembolsos", align: "right", mono: true, sortable: true },
    { key: "net", header: "Neto", align: "right", mono: true, sortable: true },
    { key: "status", header: "Estado", sortable: true },
  ];

  const historyRows: AdminDataTableRow[] = historyPage.items.map((record) => {
    const formattedDate = dateFormatter.format(new Date(`${record.snapshotDate}T12:00:00-05:00`));
    const statusLabel = fiscalStatusLabels[record.status] ?? record.status;
    return {
      id: record.id,
      cells: {
        date: formattedDate,
        fiscalYear: record.fiscalYear,
        gross: formatCopCents(record.grossCapturedCents),
        refunds: formatCopCents(record.refundedCents),
        net: <span className="font-semibold">{formatCopCents(record.netRevenueCents)}</span>,
        status: <AdminStatusBadge status={record.status} label={statusLabel} dot />,
      },
      sortValues: {
        date: record.snapshotDate,
        fiscalYear: record.fiscalYear,
        gross: BigInt(record.grossCapturedCents),
        refunds: BigInt(record.refundedCents),
        net: BigInt(record.netRevenueCents),
        status: statusLabel,
      },
      mobileTitle: formattedDate,
      mobileSubtitle: `Año fiscal ${record.fiscalYear}`,
      mobileBadge: <AdminStatusBadge status={record.status} label={statusLabel} dot />,
    };
  });

  const chronologicalHistory = [...historyPage.items].reverse();
  const chartLabels = chronologicalHistory.map((item) =>
    shortDateFormatter.format(new Date(`${item.snapshotDate}T12:00:00-05:00`)),
  );
  const grossCopSeries = chronologicalHistory.map((item) => Number(item.grossCapturedCents) / 100);
  const netCopSeries = chronologicalHistory.map((item) => Number(item.netRevenueCents) / 100);
  const refundCopSeries = chronologicalHistory.map((item) => Number(item.refundedCents) / 100);

  const exportParams = new URLSearchParams({
    from: range.fromDate,
    to: range.toDate,
    year: String(range.year),
  });
  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Tesorería y control tributario"
        title="Finanzas"
        description="Reconocimiento por primera captura, anulaciones y el 100 % de cada reembolso completado. WAC y margen usan aritmética entera, sin PII en el reporte."
        actions={
          recentMfa ? (
            <a
              href={`/admin/finanzas/exportar?${exportParams.toString()}`}
              download
              className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-secondary px-3.5 py-2 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Download className="size-4" aria-hidden="true" />
              <span>Descargar CSV seguro</span>
            </a>
          ) : (
            <p className="max-w-sm rounded-lg border border-border bg-secondary/50 px-3.5 py-2 text-xs leading-5 text-muted-foreground">
              Confirma tu autenticador abajo (
              <a href="#admin-step-up-prompt" className="font-medium text-primary underline">
                verificación reciente de dos pasos
              </a>
              ) para habilitar la descarga del CSV seguro.
            </p>
          )
        }
      />

      <CmsStepUp session={session} />

      <AdminFilterBar
        action="/admin/finanzas"
        formKey={`${range.fromDate}|${range.toDate}`}
        clearHref="/admin/finanzas"
        clearLabel="Año actual"
        gridClassName="flex flex-wrap items-end gap-4"
      >
        <div className="space-y-2">
          <Label htmlFor="finance-from">Desde</Label>
          <Input id="finance-from" name="from" type="date" defaultValue={range.fromDate} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="finance-to">Hasta (inclusive)</Label>
          <Input id="finance-to" name="to" type="date" defaultValue={range.toDate} required />
        </div>
        <Button type="submit">Actualizar reporte</Button>
      </AdminFilterBar>

      {rangeError ? (
        <p role="alert" className="rounded-xl border border-destructive bg-card p-4 text-sm">
          {rangeError}
        </p>
      ) : null}

      <section
        aria-label="Indicadores financieros"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <AdminKpiCard
              key={card.label}
              label={card.label}
              value={card.value}
              tone={card.tone}
              icon={<Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            />
          );
        })}
      </section>

      <AdminCard padding="compact">
        <p className="text-sm text-muted-foreground">
          <strong className="font-mono text-foreground tabular-nums">
            {numberFormatter.format(report.summary.orderCount)}
          </strong>{" "}
          órdenes reconocidas · Margen{" "}
          <strong className="font-mono text-foreground tabular-nums">
            {percentage(report.summary.marginBps)}
          </strong>
          . El costo capturado se prorratea con redondeo simétrico sobre el total de cada orden y
          descuenta las unidades de reembolsos completados.
          {report.summary.orderCount > report.rows.length
            ? ` El detalle consulta las ${report.rows.length} órdenes más recientes; los totales incluyen todo el periodo.`
            : ""}
        </p>
      </AdminCard>

      <AdminCard
        headingId="fiscal-watch"
        title={`Vigilancia anual ${new Intl.NumberFormat("es-CO").format(watch.thresholdUvt)} UVT`}
        description={`UVT ${watch.uvtYear}: ${formatCopCents(watch.uvtValueCents)} · Umbral ${formatCopCents(watch.thresholdCents)} · Corte ${dateFormatter.format(new Date(`${watch.snapshotDate}T12:00:00-05:00`))}`}
        badge={
          <AdminStatusBadge
            status={watch.status}
            label={
              watch.status === "THRESHOLD_REACHED"
                ? "Umbral alcanzado"
                : watch.status === "APPROACHING_LIMIT"
                  ? "Vigilancia próxima al umbral"
                  : "Dentro del umbral"
            }
            dot
          />
        }
      >
        <UvtThresholdMeter
          progressBps={progressBps}
          status={watch.status}
          thresholdUvt={watch.thresholdUvt}
          accumulatedUvt={
            BigInt(watch.uvtValueCents) > 0n ? Number(gross / BigInt(watch.uvtValueCents)) : 0
          }
          remainingFormatted={formatCopCents(watch.remainingCents)}
        />

        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border/80 bg-secondary/50 p-3.5">
            <dt className="text-xs text-muted-foreground">Bruto reconocido</dt>
            <dd className="mt-1 font-mono font-semibold tabular-nums">
              {formatCopCents(watch.grossCapturedCents)}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/50 p-3.5">
            <dt className="text-xs text-muted-foreground">Neto tras reembolsos</dt>
            <dd className="mt-1 font-mono font-semibold tabular-nums">
              {formatCopCents(watch.netRevenueCents)}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/50 p-3.5">
            <dt className="text-xs text-muted-foreground">Exceso de reembolsos</dt>
            <dd className="mt-1 font-mono font-semibold tabular-nums">
              {formatCopCents(watch.refundExcessCents)}
            </dd>
          </div>
          <div className="rounded-xl border border-border/80 bg-secondary/50 p-3.5">
            <dt className="text-xs text-muted-foreground">Restante para el umbral</dt>
            <dd className="mt-1 font-mono font-semibold tabular-nums">
              {formatCopCents(watch.remainingCents)}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          La alerta se evalúa sobre ingresos brutos reconocidos del año; el neto se presenta por
          separado para no ocultar devoluciones. Alcanzar el umbral crea una notificación crítica
          persistente y no cambia automáticamente el régimen tributario.
        </p>
      </AdminCard>

      <AdminTabs
        ariaLabel="Secciones de finanzas"
        sticky
        defaultTabId={
          requestedHistoryPage > 1 || (report.rows.length === 0 && historyPage.items.length > 0)
            ? "cortes"
            : "ordenes"
        }
        tabs={[
          {
            id: "ordenes",
            label: "Órdenes del periodo",
            badge: report.rows.length,
            content: (
              <section aria-labelledby="finance-orders" className="space-y-4">
                <h2 id="finance-orders" className="text-lg font-bold tracking-tight">
                  Órdenes del periodo
                </h2>
                {report.rows.length === 0 ? (
                  <AdminEmptyState>No hay capturas reconocidas en este periodo.</AdminEmptyState>
                ) : (
                  <>
                    <AdminDataTable
                      caption="Detalle financiero por orden sin datos personales"
                      ariaLabel="Tabla de órdenes financieras del periodo"
                      minWidthClass="min-w-[920px]"
                      columns={orderColumns}
                      rows={orderRows}
                    />
                    {totalRowPages > 1 ? (
                      <nav
                        aria-label="Paginación de órdenes financieras"
                        className="flex flex-wrap items-center justify-between gap-3"
                      >
                        <span className="text-sm text-muted-foreground">
                          Página {page} de {totalRowPages}
                        </span>
                        <div className="flex gap-2">
                          {page > 1 ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={financePageHref({
                                  fromDate: range.fromDate,
                                  toDate: range.toDate,
                                  year: range.year,
                                  page: page - 1,
                                  historialPagina: historyPage.page,
                                })}
                              >
                                Anterior
                              </Link>
                            </Button>
                          ) : null}
                          {page < totalRowPages ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={financePageHref({
                                  fromDate: range.fromDate,
                                  toDate: range.toDate,
                                  year: range.year,
                                  page: page + 1,
                                  historialPagina: historyPage.page,
                                })}
                              >
                                Siguiente
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </nav>
                    ) : null}
                  </>
                )}
              </section>
            ),
          },
          {
            id: "cortes",
            label: `Evolución y cortes (${range.year})`,
            badge: historyPage.total,
            content: (
              <div className="space-y-6">
                <AreaTrendChart
                  title={`Evolución acumulada de ingresos (${range.year})`}
                  subtitle="Serie histórica diaria en pesos colombianos (COP) construida desde los cortes fiscales inmutables."
                  labels={chartLabels}
                  currencyCop
                  series={[
                    {
                      key: "gross",
                      label: "Bruto reconocido",
                      tone: "cyan",
                      values: grossCopSeries,
                      formattedValues: chronologicalHistory.map((item) =>
                        formatCopCents(item.grossCapturedCents),
                      ),
                    },
                    {
                      key: "net",
                      label: "Neto tras reembolsos",
                      tone: "success",
                      values: netCopSeries,
                      formattedValues: chronologicalHistory.map((item) =>
                        formatCopCents(item.netRevenueCents),
                      ),
                    },
                    {
                      key: "refunds",
                      label: "Reembolsos",
                      tone: "destructive",
                      values: refundCopSeries,
                      formattedValues: chronologicalHistory.map((item) =>
                        formatCopCents(item.refundedCents),
                      ),
                    },
                  ]}
                  emptyLabel={`Aún no hay cortes históricos con ingresos registrados en ${range.year}.`}
                />

                <section aria-labelledby="fiscal-history" className="space-y-4">
                  <h2 id="fiscal-history" className="text-lg font-bold tracking-tight">
                    Cortes diarios de vigilancia ({range.year})
                  </h2>
                  {historyPage.items.length === 0 ? (
                    <AdminEmptyState>{`No hay cortes históricos registrados para ${range.year}.`}</AdminEmptyState>
                  ) : (
                    <>
                      <AdminDataTable
                        caption="Historial diario de ingresos y umbral fiscal"
                        ariaLabel="Tabla de cortes diarios de vigilancia fiscal"
                        minWidthClass="min-w-[760px]"
                        columns={historyColumns}
                        rows={historyRows}
                      />
                      <nav
                        aria-label="Paginación de cortes diarios de vigilancia"
                        className="flex flex-wrap items-center justify-between gap-3"
                      >
                        <span className="text-sm text-muted-foreground">
                          Página {historyPage.page} de {historyPage.totalPages} ·{" "}
                          {numberFormatter.format(historyPage.total)}{" "}
                          {historyPage.total === 1 ? "instantánea" : "instantáneas"}
                        </span>
                        <div className="flex gap-2">
                          {historyPage.page > 1 ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={financePageHref({
                                  fromDate: range.fromDate,
                                  toDate: range.toDate,
                                  year: range.year,
                                  page,
                                  historialPagina: historyPage.page - 1,
                                })}
                              >
                                Anterior
                              </Link>
                            </Button>
                          ) : null}
                          {historyPage.page < historyPage.totalPages ? (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={financePageHref({
                                  fromDate: range.fromDate,
                                  toDate: range.toDate,
                                  year: range.year,
                                  page,
                                  historialPagina: historyPage.page + 1,
                                })}
                              >
                                Siguiente
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </nav>
                    </>
                  )}
                </section>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
