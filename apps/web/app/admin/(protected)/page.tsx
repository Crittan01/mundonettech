import { storeConfig } from "@mundonettech/config/store";
import { formatCopCents, formatSignedCopCents, hasAdminPermission } from "@mundonettech/core";
import { bogotaDayStart, FunnelService, OperationsService } from "@mundonettech/db";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  CreditCard,
  Inbox,
  KeyRound,
  Package,
  PackageCheck,
  Plug,
  RotateCcw,
  Scale,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  Wallet,
} from "lucide-react";
import Link from "next/link";

import { AreaTrendChart } from "@/components/admin/charts/area-trend-chart";
import { ConversionFunnelChart } from "@/components/admin/charts/conversion-funnel-chart";
import { Sparkline } from "@/components/admin/charts/sparkline";
import { UvtThresholdMeter } from "@/components/admin/charts/uvt-threshold-meter";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminKpiCard,
  AdminLinkTabs,
  AdminOpsCard,
  AdminPageHeader,
  AdminQuickLink,
  AdminStatusBadge,
  AdminTabs,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type AdminStatusTone,
} from "@/components/admin/ui";
import { buildDashboardInsights } from "@/lib/admin-dashboard-insights";
import { getDatabaseClock } from "@/lib/database-clock";
import { getDatabase } from "@/lib/db";
import { financeService } from "@/lib/finance";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard" };

const numberFormatter = new Intl.NumberFormat("es-CO");
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "short",
});
const bogotaIsoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const periods = [7, 30, 90] as const;
const periodPattern = /^(7|30|90)$/;
const maxSafeBigInt = BigInt(Number.MAX_SAFE_INTEGER);

const taxRegimeLabels = {
  NO_RESPONSABLE_IVA: "Régimen no responsable de IVA",
  RESPONSABLE_IVA: "Régimen responsable de IVA",
} as const;

const fiscalStatusLabels: Record<string, string> = {
  WITHIN_LIMIT: "Zona segura",
  APPROACHING_LIMIT: "Próximo al tope",
  THRESHOLD_REACHED: "Umbral alcanzado",
};

function safeBigIntToNumber(value: string | bigint): number {
  const parsed = typeof value === "bigint" ? value : BigInt(value);
  if (parsed >= maxSafeBigInt) return Number.MAX_SAFE_INTEGER;
  if (parsed <= -maxSafeBigInt) return -Number.MAX_SAFE_INTEGER;
  return Number(parsed);
}

function percentage(value: number | null): string {
  return value === null ? "Sin base" : `${numberFormatter.format(value / 100)} %`;
}

function periodFinanceRange(now: Date, days: number): { from: Date; to: Date } {
  const todayIso = bogotaIsoDateFormatter.format(now);
  const todayStart = bogotaDayStart(todayIso);
  const to = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from, to };
}

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  const session = await requireAdminPage();
  const query = await searchParams;
  const rawDays = Array.isArray(query.days) ? query.days[0] : query.days;
  const validDays = rawDays !== undefined && periodPattern.test(rawDays);
  const days: (typeof periods)[number] = validDays
    ? (Number.parseInt(rawDays, 10) as (typeof periods)[number])
    : 30;
  const invalidPeriod = rawDays !== undefined && !validDays;

  const db = getDatabase();
  const canReadFinance = hasAdminPermission(session.profile.role, "finance:read");
  const canReadCatalog = hasAdminPermission(session.profile.role, "catalog:read");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadPayments = hasAdminPermission(session.profile.role, "payments:read");
  const canReadFulfillment = hasAdminPermission(session.profile.role, "fulfillment:read");
  const canReadIntegrations = hasAdminPermission(session.profile.role, "integrations:read");

  const [funnel, operations, financeData] = await Promise.all([
    new FunnelService(db).dashboard(session.profile.id, days),
    new OperationsService(db).snapshot(session.profile.id, {
      notificationsPage: 1,
      notificationsPageSize: 1,
    }),
    canReadFinance
      ? (async () => {
          const service = financeService();
          const [now, history, settings] = await Promise.all([
            getDatabaseClock(db),
            service.fiscalHistory(1),
            db.storeSettings.findUnique({
              where: { key: "default" },
              select: { taxRegime: true },
            }),
          ]);
          const report = await service.report(periodFinanceRange(now, days), 1);
          return {
            summary: report.summary,
            fiscalWatch: history[0] ?? null,
            taxRegime: settings?.taxRegime ?? storeConfig.tax.regime,
          };
        })()
      : Promise.resolve(null),
  ]);

  const insights = buildDashboardInsights({
    days,
    funnel,
    operations,
    financeSummary: financeData?.summary ?? null,
    fiscalWatch: financeData?.fiscalWatch ?? null,
    canReadCatalog,
    canReadOrders,
    canReadPayments,
    canReadFinance,
  });

  const labels = funnel.days.map((day) =>
    dateFormatter.format(new Date(`${day.metricDate}T12:00:00-05:00`)),
  );
  const pageViewsSeries = funnel.days.map((day) => safeBigIntToNumber(day.pageViews));
  const productViewsSeries = funnel.days.map((day) => safeBigIntToNumber(day.productViews));
  const cartSeries = funnel.days.map((day) => safeBigIntToNumber(day.cartAdditions));
  const checkoutSeries = funnel.days.map((day) => safeBigIntToNumber(day.checkoutStarts));
  const ordersSeries = funnel.days.map((day) => safeBigIntToNumber(day.ordersConfirmed));
  const paidSeries = funnel.days.map((day) => safeBigIntToNumber(day.ordersPaid));

  const opsCards: Array<{
    readonly href: string;
    readonly label: string;
    readonly value: string;
    readonly description: string;
    readonly tone: AdminStatusTone;
    readonly urgent: boolean;
    readonly icon: typeof PackageCheck;
  }> = [];

  if (operations.permissions.orders) {
    opsCards.push(
      {
        href: "/admin/pedidos",
        label: "Pedidos por alistar",
        value: numberFormatter.format(operations.totals.pendingOrders),
        description: "Pagados esperando despacho",
        tone: operations.totals.pendingOrders > 0 ? "warning" : "neutral",
        urgent: operations.totals.pendingOrders > 0,
        icon: PackageCheck,
      },
      {
        href: "/admin/logistica",
        label: "Envíos fuera de promesa",
        value: numberFormatter.format(operations.totals.lateShipments),
        description: "Prioridad operativa",
        tone: operations.totals.lateShipments > 0 ? "destructive" : "neutral",
        urgent: operations.totals.lateShipments > 0,
        icon: Clock,
      },
    );
  }

  if (operations.permissions.payments) {
    opsCards.push(
      {
        href: "/admin/pagos",
        label: "Pagos por revisar",
        value: numberFormatter.format(operations.totals.pendingPayments),
        description: "Transferencias y validaciones",
        tone: operations.totals.pendingPayments > 0 ? "warning" : "neutral",
        urgent: operations.totals.pendingPayments > 0,
        icon: CreditCard,
      },
      {
        href: "/admin/pagos#refunds",
        label: "Reembolsos pendientes",
        value: numberFormatter.format(operations.totals.pendingRefunds),
        description: "Por aprobar o conciliar",
        tone: operations.totals.pendingRefunds > 0 ? "warning" : "neutral",
        urgent: operations.totals.pendingRefunds > 0,
        icon: RotateCcw,
      },
    );
  }

  opsCards.push({
    href: "/admin/notificaciones",
    label: "Notificaciones sin leer",
    value: numberFormatter.format(operations.totals.unreadNotifications),
    description: "Alertas habilitadas para tu rol",
    tone: operations.totals.unreadNotifications > 0 ? "info" : "neutral",
    urgent: operations.totals.unreadNotifications > 0,
    icon: Bell,
  });

  const fiscalWatch = financeData?.fiscalWatch ?? null;
  const fiscalThresholdCents = fiscalWatch ? BigInt(fiscalWatch.thresholdCents) : 0n;
  const fiscalGrossCents = fiscalWatch ? BigInt(fiscalWatch.grossCapturedCents) : 0n;
  const fiscalUvtValueCents = fiscalWatch ? BigInt(fiscalWatch.uvtValueCents) : 0n;
  const fiscalProgressBps =
    fiscalWatch && fiscalThresholdCents > 0n
      ? safeBigIntToNumber((fiscalGrossCents * 10_000n) / fiscalThresholdCents)
      : 0;
  const fiscalAccumulatedUvt =
    fiscalWatch && fiscalUvtValueCents > 0n
      ? safeBigIntToNumber(fiscalGrossCents / fiscalUvtValueCents)
      : 0;
  const fiscalThresholdLabel = numberFormatter.format(
    fiscalWatch?.thresholdUvt ?? storeConfig.tax.annualRevenueAlertUvt,
  );

  const heroSparklineValues = paidSeries.some((value) => value > 0)
    ? paidSeries
    : productViewsSeries;

  const funnelCards = [
    {
      label: "Páginas vistas",
      value: funnel.totals.pageViews,
      series: pageViewsSeries,
      tone: "primary" as const,
    },
    {
      label: "Vistas de producto",
      value: funnel.totals.productViews,
      series: productViewsSeries,
      tone: "cyan" as const,
    },
    {
      label: "Adiciones al carrito",
      value: funnel.totals.cartAdditions,
      series: cartSeries,
      tone: "cyan" as const,
    },
    {
      label: "Finalizaciones de compra iniciadas",
      value: funnel.totals.checkoutStarts,
      series: checkoutSeries,
      tone: "primary" as const,
    },
    {
      label: "Pedidos confirmados",
      value: funnel.totals.ordersConfirmed,
      series: ordersSeries,
      tone: "success" as const,
    },
    {
      label: "Pedidos pagados",
      value: funnel.totals.ordersPaid,
      series: paidSeries,
      tone: "success" as const,
    },
  ];
  const funnelEmpty = funnelCards.every((card) => card.value === "0");

  const dailyColumns: AdminDataTableColumn[] = [
    { key: "date", header: "Día", sortable: true, hideOnMobile: true },
    { key: "pageViews", header: "Páginas", align: "right", mono: true, sortable: true },
    { key: "productViews", header: "Producto", align: "right", mono: true, sortable: true },
    { key: "cartAdditions", header: "Carritos", align: "right", mono: true, sortable: true },
    {
      key: "checkoutStarts",
      header: "Finalizaciones de compra",
      align: "right",
      mono: true,
      sortable: true,
    },
    { key: "ordersConfirmed", header: "Pedidos", align: "right", mono: true, sortable: true },
    { key: "ordersPaid", header: "Pagos", align: "right", mono: true, sortable: true },
  ];

  const dailyRows: AdminDataTableRow[] = [...funnel.days].reverse().map((day) => {
    const formattedDate = dateFormatter.format(new Date(`${day.metricDate}T12:00:00-05:00`));
    return {
      id: day.metricDate,
      cells: {
        date: formattedDate,
        pageViews: numberFormatter.format(BigInt(day.pageViews)),
        productViews: numberFormatter.format(BigInt(day.productViews)),
        cartAdditions: numberFormatter.format(BigInt(day.cartAdditions)),
        checkoutStarts: numberFormatter.format(BigInt(day.checkoutStarts)),
        ordersConfirmed: numberFormatter.format(BigInt(day.ordersConfirmed)),
        ordersPaid: numberFormatter.format(BigInt(day.ordersPaid)),
      },
      sortValues: {
        date: day.metricDate,
        pageViews: BigInt(day.pageViews),
        productViews: BigInt(day.productViews),
        cartAdditions: BigInt(day.cartAdditions),
        checkoutStarts: BigInt(day.checkoutStarts),
        ordersConfirmed: BigInt(day.ordersConfirmed),
        ordersPaid: BigInt(day.ordersPaid),
      },
      mobileTitle: formattedDate,
      mobileSubtitle: `${numberFormatter.format(BigInt(day.ordersConfirmed))} ${
        BigInt(day.ordersConfirmed) === 1n ? "pedido" : "pedidos"
      } · ${numberFormatter.format(BigInt(day.ordersPaid))} ${
        BigInt(day.ordersPaid) === 1n ? "pago" : "pagos"
      }`,
    };
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Panel ejecutivo"
        title="Dashboard"
        description={`Rendimiento en tiempo real, vigilancia fiscal ${fiscalThresholdLabel} UVT y hallazgos priorizados en America/Bogota.`}
        actions={
          <AdminLinkTabs
            ariaLabel="Periodo del dashboard"
            items={periods.map((period) => ({
              href: `/admin?days=${period}`,
              label: `${period} días`,
              active: days === period,
            }))}
          />
        }
      />

      {invalidPeriod ? (
        <p role="alert" className="rounded-xl border border-destructive bg-card p-4 text-sm">
          El periodo solicitado no es válido. Mostramos la ventana predeterminada de 30 días.
        </p>
      ) : null}

      {operations.permissions.audit && operations.failedOutbox > 0 ? (
        <section
          role="alert"
          className="flex items-start gap-3.5 rounded-xl border border-destructive bg-card p-4 shadow-2xs sm:p-5"
        >
          <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive text-destructive-foreground">
            <AlertTriangle className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-foreground">
              Integraciones que requieren intervención
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {numberFormatter.format(operations.failedOutbox)}{" "}
              {operations.failedOutbox === 1
                ? "evento agotó sus reintentos"
                : "eventos agotaron sus reintentos"}
              . Revísalos desde{" "}
              <Link
                href="/admin/hoy"
                className="rounded-sm font-semibold text-primary underline outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                Bandeja de hoy
              </Link>{" "}
              antes de reprogramar procesos.
            </p>
          </div>
        </section>
      ) : null}

      {/* Executive Financial Row (when authorized) */}
      {financeData ? (
        <section
          aria-label="Indicadores financieros del periodo"
          className="grid gap-4 md:grid-cols-2"
        >
          <AdminKpiCard
            variant="hero"
            label={`Ingresos netos (${days} d)`}
            value={formatCopCents(financeData.summary.netRevenueCents)}
            tone={BigInt(financeData.summary.netRevenueCents) > 0n ? "success" : "neutral"}
            icon={<Wallet className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            className="mnt-fade-up"
            sparkline={
              <Sparkline
                values={heroSparklineValues}
                tone="cyan"
                size="lg"
                onDark
                label={`Tendencia de actividad en ${days} días`}
              />
            }
            footer={
              <>
                <span>
                  {numberFormatter.format(financeData.summary.orderCount)}{" "}
                  {financeData.summary.orderCount === 1 ? "pedido cobrado" : "pedidos cobrados"}
                </span>
                <span className="font-mono font-semibold text-brand-cyan tabular-nums">
                  Margen {percentage(financeData.summary.marginBps)}
                </span>
              </>
            }
          />
          <AdminKpiCard
            label={`Margen neto (${days} d)`}
            value={formatSignedCopCents(financeData.summary.marginCents)}
            hint={`Margen operativo ${percentage(financeData.summary.marginBps)} sobre costo WAC`}
            tone={
              financeData.summary.marginBps === null
                ? "neutral"
                : financeData.summary.marginBps >= 1500
                  ? "primary"
                  : "warning"
            }
            className="mnt-fade-up mnt-stagger-1"
            icon={<TrendingUp className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            footer={
              <>
                <span>Bruto {formatCopCents(financeData.summary.grossCapturedCents)}</span>
                <Link
                  href="/admin/finanzas"
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Ver finanzas
                </Link>
              </>
            }
          />
        </section>
      ) : null}

      {/* Actionable Operational Strip */}
      <section
        aria-label="Colas operativas accionables"
        className={
          opsCards.length === 1
            ? "grid gap-4"
            : opsCards.length === 2
              ? "grid gap-4 sm:grid-cols-2"
              : opsCards.length === 3
                ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        }
      >
        {opsCards.map((card, index) => {
          const Icon = card.icon;
          const isOddLast =
            opsCards.length > 1 && opsCards.length % 2 === 1 && index === opsCards.length - 1;
          return (
            <AdminOpsCard
              key={card.label}
              href={card.href}
              label={card.label}
              value={card.value}
              description={card.description}
              tone={card.tone}
              urgent={card.urgent}
              className={isOddLast ? "sm:col-span-2 lg:col-span-1" : undefined}
              icon={<Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />}
            />
          );
        })}
      </section>

      <AdminTabs
        ariaLabel="Secciones del tablero"
        sticky
        tabs={[
          {
            id: "resumen",
            label: "Resumen ejecutivo",
            content: (
              <div className="space-y-6">
                <div
                  className={
                    fiscalWatch
                      ? "grid grid-cols-1 items-start gap-5 xl:grid-cols-12"
                      : "grid grid-cols-1 gap-5"
                  }
                >
                  <div className={fiscalWatch ? "min-w-0 xl:col-span-8" : "min-w-0"}>
                    <AreaTrendChart
                      title={`Evolución comercial (${days} días)`}
                      subtitle="Pasa el cursor o usa las flechas del teclado para inspeccionar el detalle exacto por fecha."
                      labels={labels}
                      series={[
                        {
                          key: "productViews",
                          label: "Vistas de producto",
                          tone: "primary",
                          values: productViewsSeries,
                          formattedValues: funnel.days.map((day) =>
                            numberFormatter.format(BigInt(day.productViews)),
                          ),
                        },
                        {
                          key: "cartAdditions",
                          label: "Adiciones al carrito",
                          tone: "warning",
                          values: cartSeries,
                          formattedValues: funnel.days.map((day) =>
                            numberFormatter.format(BigInt(day.cartAdditions)),
                          ),
                        },
                        {
                          key: "ordersPaid",
                          label: "Pedidos pagados",
                          tone: "success",
                          values: paidSeries,
                          formattedValues: funnel.days.map((day) =>
                            numberFormatter.format(BigInt(day.ordersPaid)),
                          ),
                        },
                      ]}
                      emptyLabel="Todavía no hay actividad diaria para graficar en este periodo."
                    />
                  </div>

                  {fiscalWatch && financeData ? (
                    <div className="min-w-0 xl:col-span-4">
                      <AdminCard
                        headingId="dashboard-uvt-title"
                        title={`Tope Fiscal ${numberFormatter.format(fiscalWatch.thresholdUvt)} UVT`}
                        description={`Año gravable ${fiscalWatch.fiscalYear} · ${taxRegimeLabels[financeData.taxRegime]}`}
                        badge={
                          <AdminStatusBadge
                            status={fiscalWatch.status}
                            label={fiscalStatusLabels[fiscalWatch.status] ?? fiscalWatch.status}
                            dot
                          />
                        }
                        actions={
                          <Link
                            href="/admin/finanzas#fiscal-watch"
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary/40 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Scale className="size-3.5" aria-hidden="true" />
                            <span>Detalle</span>
                          </Link>
                        }
                        padding="compact"
                      >
                        <UvtThresholdMeter
                          progressBps={fiscalProgressBps}
                          status={fiscalWatch.status}
                          thresholdUvt={fiscalWatch.thresholdUvt}
                          accumulatedUvt={fiscalAccumulatedUvt}
                          remainingFormatted={formatCopCents(fiscalWatch.remainingCents)}
                          compact
                        />
                      </AdminCard>
                    </div>
                  ) : null}
                </div>

                <AdminCard
                  headingId="dashboard-insights-title"
                  title="Insights del periodo"
                  description="Hallazgos priorizados sobre tus datos reales."
                  padding="compact"
                  actions={
                    <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-secondary px-2 py-1 text-[11px] font-semibold text-muted-foreground">
                      <Sparkles className="size-3 text-primary" aria-hidden="true" />
                      <span>{days} d</span>
                    </span>
                  }
                >
                  <div
                    className={
                      insights.length === 1
                        ? "grid gap-3"
                        : insights.length === 2
                          ? "grid gap-3 md:grid-cols-2"
                          : insights.length === 3
                            ? "grid gap-3 md:grid-cols-3"
                            : "grid gap-3 md:grid-cols-2 xl:grid-cols-4"
                    }
                  >
                    {insights.map((insight) => (
                      <article
                        key={insight.id}
                        data-testid={`dashboard-insight-${insight.id}`}
                        className="group flex flex-col justify-between gap-2.5 rounded-xl border border-border/80 bg-secondary/45 p-4 transition-colors duration-150 hover:border-primary/40 hover:bg-card"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <AdminStatusBadge tone={insight.tone} label={insight.category} dot />
                            <span className="rounded-md border border-border/80 bg-card px-2 py-0.5 font-mono text-[11px] font-bold text-foreground tabular-nums">
                              {insight.metric}
                            </span>
                          </div>
                          <h3 className="text-xs font-bold tracking-tight text-foreground sm:text-sm">
                            {insight.title}
                          </h3>
                          <p className="text-xs leading-5 text-muted-foreground">
                            {insight.summary}
                          </p>
                        </div>
                        <div>
                          <Link
                            href={insight.href}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1 text-xs font-semibold text-primary shadow-2xs outline-hidden transition-colors duration-150 group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span>{insight.actionLabel}</span>
                            <ArrowRight
                              className="size-3.5 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                </AdminCard>

                <section aria-labelledby="commercial-activity-title" className="space-y-4">
                  <div>
                    <h2
                      id="commercial-activity-title"
                      className="text-base font-bold tracking-tight text-foreground sm:text-lg"
                    >
                      Actividad comercial ({days} días)
                    </h2>
                    <p className="text-xs text-muted-foreground sm:text-sm">
                      Contadores diarios agregados en America/Bogota, sin cookies ni telemetría
                      individual.
                    </p>
                  </div>

                  {funnelEmpty ? (
                    <AdminEmptyState>
                      Todavía no hay actividad agregada en este periodo.
                    </AdminEmptyState>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {funnelCards.map((card) => (
                      <AdminCard
                        key={card.label}
                        interactive
                        padding="compact"
                        className="flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                            {card.label}
                          </h3>
                          <Sparkline
                            values={card.series}
                            tone={card.tone}
                            label={`Tendencia de ${card.label} en ${days} días`}
                          />
                        </div>
                        <p className="font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums">
                          {numberFormatter.format(BigInt(card.value))}
                        </p>
                      </AdminCard>
                    ))}
                  </div>
                </section>

                <AdminCard
                  headingId="conversion-title"
                  title="Conversión por etapa"
                  description="Progresión comercial y tasas de paso entre vistas, carritos, pedidos y recaudo."
                  actions={
                    canReadFinance ? (
                      <Link
                        href="/admin/finanzas"
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-primary outline-hidden transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>Ver ingresos en Finanzas</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : undefined
                  }
                >
                  <dl className="grid gap-3 sm:grid-cols-3">
                    {[
                      ["Producto → carrito", funnel.productToCartBps],
                      ["Finalización de compra → pedido", funnel.checkoutToOrderBps],
                      ["Pedido → pago", funnel.orderToPaidBps],
                    ].map(([label, value]) => (
                      <div
                        key={label as string}
                        className="rounded-xl border border-border/80 bg-secondary/45 px-4 py-3"
                      >
                        <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                        <dd className="mt-1 font-mono text-xl font-bold text-foreground tabular-nums sm:text-2xl">
                          {percentage(value as number | null)}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-5 border-t border-border/70 pt-5">
                    <ConversionFunnelChart
                      steps={[
                        {
                          label: "Vistas de producto",
                          count: safeBigIntToNumber(funnel.totals.productViews),
                          formattedCount: numberFormatter.format(
                            BigInt(funnel.totals.productViews),
                          ),
                        },
                        {
                          label: "Adiciones al carrito",
                          count: safeBigIntToNumber(funnel.totals.cartAdditions),
                          formattedCount: numberFormatter.format(
                            BigInt(funnel.totals.cartAdditions),
                          ),
                          conversionLabel: percentage(funnel.productToCartBps),
                        },
                        {
                          label: "Finalizaciones de compra iniciadas",
                          count: safeBigIntToNumber(funnel.totals.checkoutStarts),
                          formattedCount: numberFormatter.format(
                            BigInt(funnel.totals.checkoutStarts),
                          ),
                        },
                        {
                          label: "Pedidos confirmados",
                          count: safeBigIntToNumber(funnel.totals.ordersConfirmed),
                          formattedCount: numberFormatter.format(
                            BigInt(funnel.totals.ordersConfirmed),
                          ),
                          conversionLabel: percentage(funnel.checkoutToOrderBps),
                        },
                        {
                          label: "Pedidos pagados",
                          count: safeBigIntToNumber(funnel.totals.ordersPaid),
                          formattedCount: numberFormatter.format(BigInt(funnel.totals.ordersPaid)),
                          conversionLabel: percentage(funnel.orderToPaidBps),
                        },
                      ]}
                    />
                  </div>
                </AdminCard>
              </div>
            ),
          },
          {
            id: "serie-diaria",
            label: "Serie diaria",
            badge: funnel.days.length,
            content: (
              <section aria-labelledby="daily-title" className="space-y-3.5">
                <h2 id="daily-title" className="text-base font-bold tracking-tight text-foreground">
                  Serie diaria ({days} días)
                </h2>
                <AdminDataTable
                  caption="Contadores agregados por día en el periodo seleccionado"
                  ariaLabel="Tabla de serie diaria comercial"
                  minWidthClass="min-w-[760px]"
                  columns={dailyColumns}
                  rows={dailyRows}
                />
              </section>
            ),
          },
          {
            id: "accesos",
            label: "Accesos rápidos",
            content: (
              <section aria-labelledby="quick-links-title" className="space-y-3.5">
                <h2
                  id="quick-links-title"
                  className="text-base font-bold tracking-tight text-foreground"
                >
                  Accesos rápidos por módulo
                </h2>
                <nav
                  aria-label="Accesos rápidos administrativos"
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                >
                  <AdminQuickLink
                    href="/admin/hoy"
                    label="Bandeja de hoy"
                    description="Colas diarias de alistamiento, entregas, pagos y alertas."
                    icon={<Inbox className="size-4" aria-hidden="true" />}
                  />
                  <AdminQuickLink
                    href="/admin/notificaciones"
                    label="Notificaciones"
                    description="Buzón de alertas operativas por severidad y estado."
                    icon={<Bell className="size-4" aria-hidden="true" />}
                  />
                  {canReadOrders ? (
                    <AdminQuickLink
                      href="/admin/pedidos"
                      label="Pedidos"
                      description="Órdenes retail y B2B, reservas, recibos y reembolsos."
                      icon={<ShoppingBag className="size-4" aria-hidden="true" />}
                    />
                  ) : null}
                  {canReadCatalog ? (
                    <AdminQuickLink
                      href="/admin/catalogo"
                      label="Catálogo"
                      description="Productos, variantes, inventario, precios y medios."
                      icon={<Package className="size-4" aria-hidden="true" />}
                    />
                  ) : null}
                  {canReadFulfillment ? (
                    <AdminQuickLink
                      href="/admin/logistica"
                      label="Logística"
                      description="Alistamiento, empaque multi-bulto, guías y seriales."
                      icon={<Truck className="size-4" aria-hidden="true" />}
                    />
                  ) : null}
                  {canReadFinance ? (
                    <AdminQuickLink
                      href="/admin/finanzas"
                      label="Finanzas"
                      description="Ingresos netos, WAC, margen y vigilancia anual UVT."
                      icon={<TrendingUp className="size-4" aria-hidden="true" />}
                    />
                  ) : null}
                  {canReadIntegrations ? (
                    <AdminQuickLink
                      href="/admin/integraciones"
                      label="Integraciones"
                      description="Bóveda cifrada Wompi, Aveonline, feeds y Meta CAPI."
                      icon={<Plug className="size-4" aria-hidden="true" />}
                    />
                  ) : null}
                  <AdminQuickLink
                    href="/admin/seguridad"
                    label="Seguridad y MFA"
                    description="Autenticador TOTP, códigos de recuperación y sesiones."
                    icon={<KeyRound className="size-4" aria-hidden="true" />}
                  />
                </nav>
              </section>
            ),
          },
        ]}
      />
    </div>
  );
}
